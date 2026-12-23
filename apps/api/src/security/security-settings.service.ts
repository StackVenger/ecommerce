import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';

import { UpdateSecuritySettingsDto } from './dto/security-settings.dto';
import { normalizeIp } from './identity';
import { describeChanges, SecurityConfig, withDefaults } from './security-config';
import { Actor, SecurityEventsService } from './security-events.service';
import { TurnstileService } from './turnstile.service';
import { decryptSecret, encryptSecret, parseEncryptionKey } from '../common/crypto/secret-box';
import { PrismaService } from '../prisma/prisma.service';

const ROW = { id: 'default' };
const SECRET_CONTEXT = 'TURNSTILE';

export interface LoadedSecurity {
  config: SecurityConfig;
  /** Set only when the CAPTCHA is on and fully set up. */
  captchaSecret: string | null;
}

@Injectable()
export class SecuritySettingsService {
  private readonly logger = new Logger(SecuritySettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly env: ConfigService,
    private readonly events: SecurityEventsService,
    private readonly turnstile: TurnstileService,
  ) {}

  /** Read for every order, so a saved change applies to the very next one. */
  async load(): Promise<LoadedSecurity> {
    const row = await this.prisma.securitySettings.findUnique({ where: ROW });
    const config = withDefaults(row?.config);
    const on = config.captcha.enabled && !!config.captcha.siteKey;
    return { config, captchaSecret: on ? this.open(row?.turnstileSecret) : null };
  }

  /** For the checkout page: the public site key only. */
  async publicCaptcha(): Promise<{ siteKey: string | null }> {
    const { config, captchaSecret } = await this.load();
    return { siteKey: captchaSecret ? config.captcha.siteKey : null };
  }

  async view() {
    const row = await this.prisma.securitySettings.findUnique({ where: ROW });
    return {
      config: withDefaults(row?.config),
      hasTurnstileSecret: !!row?.turnstileSecret,
      updatedAt: row?.updatedAt ?? null,
    };
  }

  async update(dto: UpdateSecuritySettingsDto, actor: Actor) {
    const row = await this.prisma.securitySettings.findUnique({ where: ROW });
    const before = withDefaults(row?.config);
    // Only the sections that were sent change.
    const { turnstileSecret, ...sections } = dto;
    const after = withDefaults({
      ...before,
      ...(JSON.parse(JSON.stringify(sections)) as Partial<SecurityConfig>),
    });
    this.check(after);

    const typed = turnstileSecret?.trim();
    if (after.captcha.enabled && !(after.captcha.siteKey && (typed || row?.turnstileSecret))) {
      throw new BadRequestException(
        'Enter the Turnstile site key and secret key before turning the CAPTCHA on.',
      );
    }
    if (typed && (await this.turnstile.isSecretValid(typed)) === false) {
      throw new BadRequestException('Cloudflare does not recognise this Turnstile secret key.');
    }

    const data = {
      config: after as unknown as Prisma.InputJsonObject,
      ...(typed ? { turnstileSecret: encryptSecret(typed, this.key(), SECRET_CONTEXT) } : {}),
      updatedById: actor.id,
    };
    await this.prisma.securitySettings.upsert({
      where: ROW,
      update: data,
      create: { ...ROW, ...data },
    });

    const changes = describeChanges(before, after);
    if (typed) {
      changes.push('Turnstile secret key replaced');
    }
    if (changes.length > 0) {
      await this.events.record('SETTINGS_CHANGE', changes.join('; '), {
        actorId: actor.id,
        actorName: actor.name,
      });
    }
    return this.view();
  }

  /** Asks Cloudflare whether the saved secret key works. */
  async testCaptcha(): Promise<{ ok: boolean; message: string }> {
    const row = await this.prisma.securitySettings.findUnique({ where: ROW });
    if (!row?.turnstileSecret) {
      throw new BadRequestException('Save the Turnstile secret key first.');
    }
    const secret = this.open(row.turnstileSecret);
    if (!secret) {
      return { ok: false, message: 'The saved secret key can no longer be read. Enter it again.' };
    }
    const valid = await this.turnstile.isSecretValid(secret);
    if (valid === null) {
      return { ok: false, message: 'Cloudflare did not answer. Try again in a minute.' };
    }
    return valid
      ? { ok: true, message: 'Cloudflare accepted the secret key.' }
      : { ok: false, message: 'Cloudflare does not recognise the saved secret key.' };
  }

  private check(config: SecurityConfig): void {
    const { medium, high, critical } = config.risk.thresholds;
    if (!(medium < high && high < critical)) {
      throw new BadRequestException(
        'Risk levels must rise: medium below high, high below critical.',
      );
    }
    const ids = config.rateLimits.map((r) => r.id);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Two order limits have the same id.');
    }
    const d = config.duplicates;
    if (d.enabled && !d.matchPhone && !d.matchEmail && !d.matchAddress) {
      throw new BadRequestException(
        'Choose at least one of phone, email or address for finding duplicate orders.',
      );
    }
    config.trustedIps = [
      ...new Set(
        config.trustedIps.map((raw) => {
          const ip = normalizeIp(raw);
          if (!ip) {
            throw new BadRequestException(`"${raw}" is not an IP address.`);
          }
          return ip;
        }),
      ),
    ];
  }

  private open(sealed: string | null | undefined): string | null {
    const key = parseEncryptionKey(this.env.get<string>('CREDENTIALS_ENCRYPTION_KEY'));
    if (!sealed || !key) {
      return null;
    }
    try {
      return decryptSecret(sealed, key, SECRET_CONTEXT);
    } catch {
      this.logger.error('The saved Turnstile secret key could not be decrypted');
      return null;
    }
  }

  private key(): Buffer {
    const key = parseEncryptionKey(this.env.get<string>('CREDENTIALS_ENCRYPTION_KEY'));
    if (!key) {
      throw new ServiceUnavailableException(
        'The secret key cannot be saved yet: CREDENTIALS_ENCRYPTION_KEY is not set on the server.',
      );
    }
    return key;
  }
}
