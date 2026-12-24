import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';

import { accountDeactivatedError } from './account-deactivated';
import { AuthService } from './auth.service';
import { FirebaseAdminService, FirebaseUserDisabledError } from './firebase/firebase-admin.service';
import { readFirebaseToken, type FirebaseProfile } from './firebase/firebase-login';
import { FirebasePasswordService } from './firebase/firebase-password.service';
import { firebasePasswordLink, isStaff } from './firebase/password-account';
import { providerPicture } from './provider-picture';
import { SessionsService } from './sessions.service';
import { PrismaService } from '../prisma/prisma.service';

import type { User } from '@prisma/client';
import type { auth } from 'firebase-admin';

interface SocialProfile {
  provider: string;
  providerAccountId: string;
  email?: string;
  firstName: string;
  lastName: string;
  avatar?: string;
  phone?: string;
  /** True only when the provider says the email address is confirmed. */
  emailVerifiedByProvider?: boolean;
}

@Injectable()
export class SocialAuthService {
  private readonly logger = new Logger(SocialAuthService.name);
  private readonly googleClient: OAuth2Client;
  private readonly googleClientId: string;
  private readonly facebookAppId: string;
  private readonly facebookAppSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
    private readonly sessions: SessionsService,
    private readonly firebase: FirebaseAdminService,
    private readonly firebasePasswords: FirebasePasswordService,
  ) {
    this.googleClientId = this.configService.get<string>('GOOGLE_CLIENT_ID', '');
    this.googleClient = new OAuth2Client(this.googleClientId);

    this.facebookAppId = this.configService.get<string>('FACEBOOK_APP_ID', '');
    this.facebookAppSecret = this.configService.get<string>('FACEBOOK_APP_SECRET', '');
  }

  // ──────────────────────────────────────────────────────────
  // Google Login
  // ──────────────────────────────────────────────────────────

  // ID tokens only: they name the app they were issued to. An access token
  // from any other app a person uses would otherwise work here too.
  async googleLogin(idToken: string) {
    if (!this.googleClientId) {
      throw new BadRequestException('Google login is not configured');
    }

    let payload: TokenPayload | undefined;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken,
        audience: this.googleClientId,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Invalid Google ID token');
    }

    if (!payload?.email) {
      throw new BadRequestException('Google account does not have an email address');
    }

    const profile: SocialProfile = {
      provider: 'GOOGLE',
      providerAccountId: payload.sub,
      email: payload.email,
      emailVerifiedByProvider: payload.email_verified === true,
      firstName: payload.given_name || payload.name?.split(' ')[0] || 'User',
      lastName: payload.family_name || payload.name?.split(' ').slice(1).join(' ') || '',
      avatar: payload.picture,
    };

    return this.findOrCreateSocialUser(profile);
  }

  // ──────────────────────────────────────────────────────────
  // Facebook Login
  // ──────────────────────────────────────────────────────────

  async facebookLogin(accessToken: string) {
    // Verify token with Facebook debug endpoint
    const debugUrl = `https://graph.facebook.com/debug_token?input_token=${accessToken}&access_token=${this.facebookAppId}|${this.facebookAppSecret}`;

    let debugData: any;
    try {
      const debugRes = await fetch(debugUrl);
      debugData = await debugRes.json();
    } catch {
      throw new UnauthorizedException('Failed to verify Facebook token');
    }

    if (!debugData?.data?.is_valid) {
      throw new UnauthorizedException('Invalid Facebook token');
    }

    // Fetch user profile
    const profileUrl = `https://graph.facebook.com/me?fields=id,first_name,last_name,email,picture.type(large)&access_token=${accessToken}`;

    let fbProfile: any;
    try {
      const profileRes = await fetch(profileUrl);
      fbProfile = await profileRes.json();
    } catch {
      throw new UnauthorizedException('Failed to fetch Facebook profile');
    }

    if (!fbProfile?.email) {
      throw new BadRequestException(
        'Your Facebook account does not have an email address. Please use a different login method.',
      );
    }

    const profile: SocialProfile = {
      provider: 'FACEBOOK',
      providerAccountId: fbProfile.id,
      email: fbProfile.email,
      firstName: fbProfile.first_name || 'User',
      lastName: fbProfile.last_name || '',
      avatar: fbProfile.picture?.data?.url,
    };

    return this.findOrCreateSocialUser(profile);
  }

  // ──────────────────────────────────────────────────────────
  // Firebase Login (Google / Facebook via Firebase Auth)
  //
  // The Firebase ID token tells us which provider was used via
  // `decoded.firebase.sign_in_provider` ("google.com", "facebook.com", etc.),
  // so a single endpoint handles every Firebase-backed social login.
  // ──────────────────────────────────────────────────────────

  async firebaseLogin(
    idToken: string,
    { rememberMe, ipAddress }: { rememberMe?: boolean; ipAddress?: string } = {},
  ) {
    const token = await this.verifyFirebaseToken(idToken);
    const profile = readFirebaseToken(token, { passwordLogin: this.firebase.passwordLogin });

    let user: User;
    try {
      user = await this.firebaseCustomer(profile);
    } catch (error) {
      // Two first sign-ins at once (a double click): the other one made the
      // account, so this time it is found.
      if ((error as { code?: string }).code !== 'P2002') {
        throw error;
      }
      user = await this.firebaseCustomer(profile);
    }
    return this.loginSocialUser(user, {
      // Google has no "remember me" box and stays signed in, as before.
      remember: profile.provider !== 'PASSWORD' || rememberMe === true,
      ipAddress,
    });
  }

  private async verifyFirebaseToken(idToken: string): Promise<auth.DecodedIdToken> {
    try {
      return await this.firebase.verify(idToken);
    } catch (error) {
      if (error instanceof FirebaseUserDisabledError) {
        throw await accountDeactivatedError(this.prisma);
      }
      throw error;
    }
  }

  /** The customer for a verified Firebase login, created at the first one. */
  private async firebaseCustomer(profile: FirebaseProfile): Promise<User> {
    const linked =
      (await this.prisma.user.findUnique({ where: { firebaseUid: profile.uid } })) ??
      (
        await this.prisma.account.findUnique({
          where: {
            provider_providerAccountId: {
              provider: profile.provider,
              providerAccountId: profile.uid,
            },
          },
          include: { user: true },
        })
      )?.user;
    if (linked) {
      await this.assertActive(linked);
      return this.linkFirebase(linked, profile);
    }

    const sameEmail = await this.prisma.user.findFirst({
      where: { email: { equals: profile.email, mode: 'insensitive' } },
    });
    if (sameEmail) {
      // Access to the admin panel must not hang on a mailbox or on Firebase.
      if (isStaff(sameEmail)) {
        throw new ForbiddenException({
          statusCode: 403,
          message: 'Please sign in with your email and shop password.',
          errorCode: 'STAFF_PASSWORD_LOGIN',
        });
      }
      await this.assertActive(sameEmail);
      if (!sameEmail.emailVerified) {
        // Nobody showed that they own this address before, so whoever made
        // the account may be someone else: their password and logins go.
        await this.prisma.account.deleteMany({ where: { userId: sameEmail.id } });
        await this.sessions.endAll(sameEmail.id, {
          password: null,
          resetToken: null,
          resetTokenExp: null,
          verifyToken: null,
          verifyTokenExp: null,
        });
        sameEmail.password = null;
      }
      return this.linkFirebase(sameEmail, profile);
    }

    const created = await this.prisma.user.create({
      data: {
        email: profile.email,
        firstName: profile.firstName,
        lastName: profile.lastName,
        avatar: providerPicture(profile.avatar),
        emailVerified: true,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        ...(this.firebase.passwordLogin ? { firebaseUid: profile.uid } : {}),
        accounts: {
          create: {
            type: profile.provider === 'PASSWORD' ? 'credentials' : 'oauth',
            provider: profile.provider,
            providerAccountId: profile.uid,
          },
        },
      },
    });
    this.logger.log(`New customer via Firebase ${profile.provider}: ${created.id}`);
    await this.authService.linkGuestOrders(created.id, created.email);
    return created;
  }

  /** Record the sign-in method, and what a confirmed email now allows. */
  private async linkFirebase(user: User, profile: FirebaseProfile): Promise<User> {
    if (profile.provider === 'PASSWORD') {
      if (user.password && !(await this.firebasePasswords.holdsPassword(user.id))) {
        // The owner of the mailbox chose a new password in Firebase; the old
        // one stops working, like any password change.
        await this.firebasePasswords.handOver(user.id, profile.uid);
      } else {
        await this.prisma.account.upsert(firebasePasswordLink(user.id, profile.uid));
        await this.firebasePasswords.endLoginsBeforeReset(user.id, profile.uid);
      }
    } else {
      const key = { provider: profile.provider, providerAccountId: profile.uid };
      await this.prisma.account.upsert({
        where: { provider_providerAccountId: key },
        create: { userId: user.id, type: 'oauth', ...key },
        update: {},
      });
    }

    const picture = user.avatar ? null : providerPicture(profile.avatar);
    const confirmed =
      !user.emailVerified && user.email.toLowerCase() === profile.email.toLowerCase();
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        ...(this.firebase.passwordLogin ? { firebaseUid: profile.uid } : {}),
        ...(picture ? { avatar: picture } : {}),
        ...(confirmed ? { emailVerified: true } : {}),
      },
    });
    if (confirmed) {
      await this.authService.linkGuestOrders(user.id, user.email);
    }
    return updated;
  }

  private async assertActive(user: { status: string }): Promise<void> {
    if (user.status !== 'ACTIVE') {
      throw await accountDeactivatedError(this.prisma);
    }
  }

  // ──────────────────────────────────────────────────────────
  // Phone (Firebase) Login
  // ──────────────────────────────────────────────────────────

  async phoneLogin(idToken: string) {
    const decoded = await this.verifyFirebaseToken(idToken);

    const phone = decoded.phone_number;
    if (!phone) {
      throw new BadRequestException('Firebase token does not contain a phone number');
    }

    const profile: SocialProfile = {
      provider: 'PHONE',
      providerAccountId: decoded.uid,
      phone,
      firstName: 'User',
      lastName: '',
    };

    return this.findOrCreatePhoneUser(profile);
  }

  // ──────────────────────────────────────────────────────────
  // Shared: find or create social user (Google / Facebook)
  // ──────────────────────────────────────────────────────────

  private async findOrCreateSocialUser(profile: SocialProfile) {
    // 1. Check if this provider account is already linked
    const existingAccount = await this.prisma.account.findUnique({
      where: {
        provider_providerAccountId: {
          provider: profile.provider,
          providerAccountId: profile.providerAccountId,
        },
      },
      include: { user: true },
    });

    if (existingAccount) {
      return this.loginSocialUser(existingAccount.user);
    }

    // 2. Check if a user with the same email already exists
    if (profile.email) {
      const existingUser = await this.prisma.user.findUnique({
        where: { email: profile.email },
      });

      if (existingUser) {
        // An address the provider didn't confirm proves nothing, and staff
        // sign in with their shop password.
        if (profile.emailVerifiedByProvider !== true || isStaff(existingUser)) {
          throw new ForbiddenException(
            'An account with this email already exists. Please sign in with your password.',
          );
        }
        // Link new provider to existing user
        await this.prisma.account.create({
          data: {
            userId: existingUser.id,
            type: 'oauth',
            provider: profile.provider,
            providerAccountId: profile.providerAccountId,
          },
        });

        // Update avatar if user doesn't have one
        const picture = providerPicture(profile.avatar);
        if (!existingUser.avatar && picture) {
          await this.prisma.user.update({
            where: { id: existingUser.id },
            data: { avatar: picture },
          });
        }

        this.logger.log(
          `Linked ${profile.provider} account to existing user: ${existingUser.email}`,
        );

        return this.loginSocialUser(existingUser);
      }
    }

    // 3. Create a brand new user + account
    const newUser = await this.prisma.user.create({
      data: {
        email: profile.email!,
        firstName: profile.firstName,
        lastName: profile.lastName,
        avatar: providerPicture(profile.avatar),
        emailVerified: profile.emailVerifiedByProvider === true,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        accounts: {
          create: {
            type: 'oauth',
            provider: profile.provider,
            providerAccountId: profile.providerAccountId,
          },
        },
      },
    });

    this.logger.log(`New user created via ${profile.provider}: ${newUser.email}`);
    // Attach earlier guest orders only when the provider itself confirmed
    // that this person owns the email address.
    if (profile.emailVerifiedByProvider === true) {
      await this.authService.linkGuestOrders(newUser.id, newUser.email);
    }

    return this.loginSocialUser(newUser);
  }

  // ──────────────────────────────────────────────────────────
  // Shared: find or create phone user
  // ──────────────────────────────────────────────────────────

  private async findOrCreatePhoneUser(profile: SocialProfile) {
    // 1. Check if this Firebase UID is already linked
    const existingAccount = await this.prisma.account.findUnique({
      where: {
        provider_providerAccountId: {
          provider: profile.provider,
          providerAccountId: profile.providerAccountId,
        },
      },
      include: { user: true },
    });

    if (existingAccount) {
      return this.loginSocialUser(existingAccount.user);
    }

    // 2. Check if a user with the same phone already exists
    if (profile.phone) {
      const existingUser = await this.prisma.user.findFirst({
        where: { phone: profile.phone },
      });

      if (existingUser) {
        // Link phone provider to existing user
        await this.prisma.account.create({
          data: {
            userId: existingUser.id,
            type: 'oauth',
            provider: profile.provider,
            providerAccountId: profile.providerAccountId,
          },
        });

        // Mark phone as verified
        await this.prisma.user.update({
          where: { id: existingUser.id },
          data: { phoneVerified: true },
        });

        this.logger.log(`Linked phone account to existing user: ${existingUser.email}`);

        return this.loginSocialUser(existingUser);
      }
    }

    // 3. Create a brand new user with placeholder email
    const placeholderEmail = `phone_${profile.providerAccountId}@placeholder.local`;

    const newUser = await this.prisma.user.create({
      data: {
        email: placeholderEmail,
        firstName: profile.firstName,
        lastName: profile.lastName,
        phone: profile.phone,
        phoneVerified: true,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        accounts: {
          create: {
            type: 'oauth',
            provider: profile.provider,
            providerAccountId: profile.providerAccountId,
          },
        },
      },
    });

    this.logger.log(`New phone user created: ${newUser.phone}`);

    return this.loginSocialUser(newUser);
  }

  // ──────────────────────────────────────────────────────────
  // Generate tokens and return login response
  // ──────────────────────────────────────────────────────────

  private async loginSocialUser(
    user: User,
    { remember = true, ipAddress }: { remember?: boolean; ipAddress?: string } = {},
  ) {
    await this.assertActive(user);

    const tokens = await this.sessions.start(user, { remember });
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        ...(ipAddress ? { lastLoginIp: ipAddress } : {}),
      },
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        status: user.status,
        emailVerified: user.emailVerified,
        avatar: user.avatar,
        createdAt: user.createdAt,
      },
      ...tokens,
    };
  }
}
