'use client';

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';


import * as authApi from '@/lib/api/auth';
import { ApiClientError, renewSession } from '@/lib/api/client';
import { clearTokens, getAccessToken, getRefreshToken, setTokens } from '@/lib/auth/tokens';
import { firebasePasswordLogin } from '@/lib/firebase-password-login';

import type { AuthUser, LoginRequest, RegisterRequest } from '@ecommerce/types';

/** Loaded when someone signs in, not with every page. */
const firebaseLoginCode = () => import('@/lib/firebase-login');

// ──────────────────────────────────────────────────────────
// Context value shape
// ──────────────────────────────────────────────────────────

export interface AuthContextValue {
  /** The currently authenticated user, or `null` if logged out. */
  user: AuthUser | null;
  /** `true` while the initial auth check is in progress. */
  isLoading: boolean;
  /** `true` when any auth mutation (login, register, logout) is in flight. */
  isSubmitting: boolean;
  /** Whether the user is authenticated (user !== null). */
  isAuthenticated: boolean;
  /** Log in with email and password. */
  login: (payload: LoginRequest) => Promise<void>;
  /**
   * Create a new account. Signs in at once, or with Firebase passwords only
   * after the email address is confirmed.
   */
  /** Resolves with whether the verification email could be sent. */
  register: (payload: RegisterRequest) => Promise<{ verificationEmailSent: boolean }>;
  /** Log in with a Firebase ID token (Google, or email and password). */
  loginWithFirebase: (idToken: string, rememberMe?: boolean) => Promise<void>;
  /** Log out and clear tokens. */
  logout: () => Promise<void>;
  /** Permanently delete the current account, then sign out locally. */
  deleteAccount: (password?: string) => Promise<void>;
  /** Re-fetch the user profile from the server. */
  refreshUser: () => Promise<void>;
}

// ──────────────────────────────────────────────────────────
// Context (exported for direct consumption if needed)
// ──────────────────────────────────────────────────────────

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// ──────────────────────────────────────────────────────────
// Token refresh interval — refresh 2 minutes before expiry.
// Default access token lifetime is 15 min, so we refresh
// every 13 minutes.
// ──────────────────────────────────────────────────────────

const REFRESH_INTERVAL_MS = 13 * 60 * 1000;

/** How often a page on screen asks whether its login still stands. */
const SESSION_CHECK_MS = 30_000;
/** Coming back to a tab checks at once, but not more often than this. */
const SESSION_CHECK_GAP_MS = 5_000;

/** Waits between tries when the login can't be checked (no connection). */
const RETRY_DELAYS_MS = [1_000, 3_000, 10_000, 30_000];

/** The server said no, as opposed to not being reachable. */
function isSignedOut(error: unknown): boolean {
  return error instanceof ApiClientError && [401, 403, 404].includes(error.status);
}

// ──────────────────────────────────────────────────────────
// Provider component
// ──────────────────────────────────────────────────────────

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Helpers ──────────────────────────────────────────────

  const startAutoRefresh = useCallback(() => {
    stopAutoRefresh();
    refreshTimerRef.current = setInterval(async () => {
      try {
        if (!(await renewSession())) {
          setUser(null);
          stopAutoRefresh();
        }
      } catch {
        // No connection: stay signed in, the next request tries again.
      }
    }, REFRESH_INTERVAL_MS);
  }, []);

  function stopAutoRefresh() {
    if (refreshTimerRef.current) {
      clearInterval(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }

  // ── Initial auth check ──────────────────────────────────

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    async function initAuth(attempt = 0) {
      try {
        // Back after a break (or a phone dropped the tab): the access token
        // has expired but the login has not, so renew it first.
        const profile =
          (getAccessToken() ?? (await renewSession())) ? await authApi.getProfile() : null;
        if (cancelled) {
          return;
        }
        setUser(profile);
        if (profile) {
          startAutoRefresh();
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (isSignedOut(error)) {
          clearTokens();
          setUser(null);
        } else {
          // Couldn't ask the server: keep the login and try again.
          const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
          retryTimer = setTimeout(() => void initAuth(attempt + 1), delay);
          if (attempt === 0) {
            return; // one quick retry before the page shows as signed out
          }
        }
      }
      setIsLoading(false);
    }

    if (getAccessToken() || getRefreshToken()) {
      void initAuth();
    } else {
      setIsLoading(false); // a guest: nothing to check
    }

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      stopAutoRefresh();
    };
  }, [startAutoRefresh]);

  // ── Signed out from elsewhere ───────────────────────────

  // A password change ends every login at once. A page that is just open
  // makes no request that would tell it, so it asks: when it is looked at
  // again, and now and then while it is on screen.
  const signedInId = user?.id;
  useEffect(() => {
    if (!signedInId) {
      return;
    }
    let lastCheck = Date.now();
    async function check() {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < SESSION_CHECK_GAP_MS) {
        return;
      }
      lastCheck = Date.now();
      try {
        // Refused: the API client clears the login and opens the login page.
        await authApi.getProfile();
      } catch (error) {
        if (isSignedOut(error)) {
          clearTokens();
          setUser(null);
          stopAutoRefresh();
        }
      }
    }
    const timer = setInterval(check, SESSION_CHECK_MS);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [signedInId]);

  // ── Auth actions ────────────────────────────────────────

  const loginWithFirebase = useCallback(
    async (idToken: string, rememberMe?: boolean) => {
      setIsSubmitting(true);
      try {
        const response = await authApi.firebaseLogin(idToken, rememberMe);
        const { tokens, user: authUser, refreshMaxAge } = response;
        setTokens(tokens.accessToken, tokens.refreshToken, tokens.expiresIn, refreshMaxAge);
        setUser(authUser);
        startAutoRefresh();
      } finally {
        // Signed in or refused, Firebase's own login has done its job.
        await firebaseLoginCode()
          .then(({ leaveFirebase }) => leaveFirebase())
          .catch(() => undefined);
        setIsSubmitting(false);
      }
    },
    [startAutoRefresh],
  );

  const login = useCallback(
    async (payload: LoginRequest) => {
      setIsSubmitting(true);
      try {
        const response = await authApi.login(payload);
        const { tokens, user: authUser, refreshMaxAge } = response;
        setTokens(tokens.accessToken, tokens.refreshToken, tokens.expiresIn, refreshMaxAge);
        setUser(authUser);
        startAutoRefresh();
      } catch (error) {
        // Staff sign in at the shop, customers' passwords are at Firebase.
        // The shop is asked first, so staff never depend on Firebase.
        if (!firebasePasswordLogin || !(error instanceof ApiClientError) || error.status !== 401) {
          throw error;
        }
        const { passwordIdToken } = await firebaseLoginCode();
        await loginWithFirebase(
          await passwordIdToken(payload.email, payload.password),
          payload.rememberMe === true,
        );
      } finally {
        setIsSubmitting(false);
      }
    },
    [loginWithFirebase, startAutoRefresh],
  );

  const register = useCallback(
    async (payload: RegisterRequest) => {
      setIsSubmitting(true);
      try {
        if (firebasePasswordLogin) {
          const { registerWithFirebase } = await firebaseLoginCode();
          return await registerWithFirebase(payload);
        }
        const response = await authApi.register(payload);
        const { tokens, user: authUser } = response;
        setTokens(tokens.accessToken, tokens.refreshToken, tokens.expiresIn);
        setUser(authUser);
        startAutoRefresh();
        return { verificationEmailSent: response.verificationEmailSent };
      } finally {
        setIsSubmitting(false);
      }
    },
    [startAutoRefresh],
  );

  const logout = useCallback(async () => {
    setIsSubmitting(true);
    try {
      await authApi.logout();
    } catch {
      // Even if the server request fails, clear local state
    } finally {
      clearTokens();
      setUser(null);
      stopAutoRefresh();
      setIsSubmitting(false);
      toast.success('Logged out successfully');
      window.location.href = '/';
    }
  }, []);

  const deleteAccount = useCallback(async (password?: string) => {
    setIsSubmitting(true);
    try {
      await authApi.deleteAccount(password);
      // Server has already invalidated the user; clear local auth state.
      clearTokens();
      setUser(null);
      stopAutoRefresh();
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const profile = await authApi.getProfile();
      setUser(profile);
    } catch (error) {
      if (isSignedOut(error)) {
        clearTokens();
        setUser(null);
        stopAutoRefresh();
      }
    }
  }, []);

  // ── Context value (memoized to prevent needless re-renders) ──

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isSubmitting,
      isAuthenticated: user !== null,
      login,
      register,
      loginWithFirebase,
      logout,
      deleteAccount,
      refreshUser,
    }),
    [
      user,
      isLoading,
      isSubmitting,
      login,
      register,
      loginWithFirebase,
      logout,
      deleteAccount,
      refreshUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
