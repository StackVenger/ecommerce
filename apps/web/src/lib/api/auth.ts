import { apiClient } from './client';

import type {
  ApiResponse,
  AuthResponse,
  AuthTokens,
  AuthUser,
  ChangePasswordRequest,
  ForgotPasswordRequest,
  LoginRequest,
  RegisterRequest,
  ResetPasswordRequest,
  UpdateProfileInput,
} from '@ecommerce/types';

// ──────────────────────────────────────────────────────────
// Helpers — normalise the API response into the shape the
// frontend AuthResponse type expects.
// ──────────────────────────────────────────────────────────

/** Default access-token lifetime in seconds (15 min) used when the API doesn't return expiresIn. */
const DEFAULT_EXPIRES_IN = 900;

/** Convert a duration string like '7d' or '30d' to seconds. Returns undefined for unrecognised formats. */
function parseDurationToSeconds(duration: string | undefined): number | undefined {
  if (!duration) {
    return undefined;
  }
  const match = duration.match(/^(\d+)([dhms])$/);
  if (!match) {
    return undefined;
  }
  const value = parseInt(match[1], 10);
  switch (match[2]) {
    case 'd':
      return value * 86400;
    case 'h':
      return value * 3600;
    case 'm':
      return value * 60;
    case 's':
      return value;
    default:
      return undefined;
  }
}

function normalizeAuthResponse(raw: any): AuthResponse & { refreshMaxAge?: number } {
  // The API returns { user, accessToken, refreshToken } (flat)
  // but the frontend type expects { user, tokens: { accessToken, refreshToken, expiresIn, tokenType } }
  const user: AuthUser = {
    id: raw.user.id,
    email: raw.user.email,
    firstName: raw.user.firstName,
    lastName: raw.user.lastName,
    fullName: `${raw.user.firstName} ${raw.user.lastName}`,
    role: raw.user.role,
    avatar: raw.user.avatar ?? undefined,
    emailVerified: raw.user.emailVerified ?? false,
    phone: raw.user.phone ?? undefined,
    hasPassword: raw.user.hasPassword ?? undefined,
    createdAt: raw.user.createdAt,
    // Custom staff role (null = full access); decides the admin menu.
    staffRoleName: raw.user.staffRoleName ?? null,
    staffPermissions: raw.user.staffPermissions ?? null,
  };

  const tokens: AuthTokens = raw.tokens
    ? raw.tokens
    : {
        accessToken: raw.accessToken,
        refreshToken: raw.refreshToken,
        expiresIn: raw.expiresIn ?? DEFAULT_EXPIRES_IN,
        tokenType: 'Bearer' as const,
      };

  const refreshMaxAge = parseDurationToSeconds(raw.refreshExpiresIn as string | undefined);

  return { user, tokens, refreshMaxAge };
}

// ──────────────────────────────────────────────────────────
// Auth API functions
// ──────────────────────────────────────────────────────────

/**
 * Authenticate a user with email and password.
 */
export async function login(
  payload: LoginRequest,
): Promise<AuthResponse & { refreshMaxAge?: number }> {
  const { data } = await apiClient.post<ApiResponse<any>>('/auth/login', payload);
  return normalizeAuthResponse(data.data);
}

/**
 * Register a new customer account.
 */
export async function register(
  payload: RegisterRequest,
): Promise<AuthResponse & { verificationEmailSent: boolean }> {
  const { data } = await apiClient.post<ApiResponse<any>>('/auth/register', payload);
  // Older APIs did not report this; assume the email went out.
  return {
    ...normalizeAuthResponse(data.data),
    verificationEmailSent: data.data?.verificationEmailSent !== false,
  };
}

/**
 * Exchange a refresh token for a new token pair.
 */
export async function refreshTokens(refreshToken: string): Promise<AuthTokens> {
  const { data } = await apiClient.post<ApiResponse<any>>('/auth/refresh', { refreshToken });

  // The refresh endpoint also returns flat tokens
  const raw = data.data;
  return raw.tokens
    ? raw.tokens
    : {
        accessToken: raw.accessToken,
        refreshToken: raw.refreshToken,
        expiresIn: raw.expiresIn ?? DEFAULT_EXPIRES_IN,
        tokenType: 'Bearer' as const,
      };
}

/**
 * Verify an email address using the token sent to the user's inbox.
 */
export async function verifyEmail(token: string, email?: string): Promise<{ message: string }> {
  // Sending the account's email binds the code to it (and lets earlier
  // guest orders be added to the account).
  const { data } = await apiClient.post<ApiResponse<{ message: string }>>('/auth/verify-email', {
    token,
    ...(email ? { email } : {}),
  });
  return data.data;
}

/**
 * Resend the email verification OTP for the given email address.
 */
export async function resendVerificationEmail(email: string): Promise<{ message: string }> {
  const { data } = await apiClient.post<ApiResponse<{ message: string }>>(
    '/auth/resend-verification',
    { email },
  );
  return data.data;
}

/**
 * Request a password reset link to be sent to the given email.
 */
export async function forgotPassword(payload: ForgotPasswordRequest): Promise<{ message: string }> {
  const { data } = await apiClient.post<ApiResponse<{ message: string }>>(
    '/auth/forgot-password',
    payload,
  );
  return data.data;
}

/**
 * Reset password using the token from the password-reset email.
 */
export async function resetPassword(payload: ResetPasswordRequest): Promise<{ message: string }> {
  const { data } = await apiClient.post<ApiResponse<{ message: string }>>(
    '/auth/reset-password',
    payload,
  );
  return data.data;
}

/**
 * Change the password for the currently logged-in user.
 * Requires the current password for verification.
 */
export async function changePassword(payload: ChangePasswordRequest): Promise<{ message: string }> {
  const { data } = await apiClient.post<ApiResponse<{ message: string }>>(
    '/auth/change-password',
    payload,
  );
  return data.data;
}

/**
 * Retrieve the currently authenticated user's profile.
 * API endpoint is /auth/me (not /auth/profile).
 */
export async function getProfile(): Promise<AuthUser> {
  const { data } = await apiClient.get<ApiResponse<any>>('/auth/me');
  const raw = data.data;
  return {
    id: raw.id,
    email: raw.email,
    firstName: raw.firstName,
    lastName: raw.lastName,
    fullName: `${raw.firstName} ${raw.lastName}`,
    role: raw.role,
    avatar: raw.avatar ?? undefined,
    emailVerified: raw.emailVerified ?? false,
    phone: raw.phone ?? undefined,
    hasPassword: raw.hasPassword ?? undefined,
    createdAt: raw.createdAt,
    staffRoleName: raw.staffRoleName ?? null,
    staffPermissions: raw.staffPermissions ?? null,
  };
}

/**
 * Update the currently authenticated user's profile fields.
 * API endpoint is /auth/me (not /auth/profile).
 */
export async function updateProfile(payload: UpdateProfileInput): Promise<AuthUser> {
  const { data } = await apiClient.patch<ApiResponse<any>>('/auth/me', payload);
  const raw = data.data;
  return {
    id: raw.id,
    email: raw.email,
    firstName: raw.firstName,
    lastName: raw.lastName,
    fullName: `${raw.firstName} ${raw.lastName}`,
    role: raw.role,
    avatar: raw.avatar ?? undefined,
    emailVerified: raw.emailVerified ?? false,
    phone: raw.phone ?? undefined,
    createdAt: raw.createdAt,
    staffRoleName: raw.staffRoleName ?? null,
    staffPermissions: raw.staffPermissions ?? null,
  };
}

/**
 * Authenticate with any Firebase ID token — Google, Facebook, etc. The backend
 * reads the provider from the token's sign_in_provider claim.
 */
export async function firebaseLogin(idToken: string): Promise<AuthResponse> {
  const { data } = await apiClient.post<ApiResponse<any>>('/auth/firebase', {
    idToken,
  });
  return normalizeAuthResponse(data.data);
}

/**
 * Invalidate the current session / refresh token on the server.
 */
export async function logout(): Promise<void> {
  await apiClient.post('/auth/logout');
}

/**
 * Permanently delete the authenticated user's account. The `password` field
 * is required for password-backed accounts and ignored for social-only ones.
 */
export async function deleteAccount(password?: string): Promise<{ message: string }> {
  const { data } = await apiClient.delete<ApiResponse<{ message: string }>>('/auth/me', {
    data: password ? { password } : {},
  });
  return data.data;
}
