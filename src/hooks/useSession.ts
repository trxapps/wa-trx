import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../services/api";
import {
  getLoginBootstrap,
  loginWithPin,
  logoutSession,
  setupInitialPreviewPin,
} from "../services/auth";
import type { BackendMode, SessionState } from "../types/auth";

export function useSession() {
  // Strictly held in React state memory only. Never persisted in localStorage/sessionStorage.
  const [session, setSession] = useState<SessionState | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [backendMode, setBackendMode] = useState<BackendMode>("preview_server");
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lockoutUntilMs, setLockoutUntilMs] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const info = await getLoginBootstrap();
        if (!active) return;
        setSetupRequired(info.setup_required);
        setBackendMode(info.backend_mode);
      } catch {
        // Keep safe defaults; user can retry on submit.
      } finally {
        if (active) setBootstrapping(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const clearSession = useCallback((reason?: string) => {
    setSession(null);
    if (reason) setAuthError(reason);
  }, []);

  const handleUnauthorized = useCallback(() => {
    setSession(null);
    setAuthError("Your session expired. Enter your PIN to sign in again.");
  }, []);

  const submitPin = useCallback(async (pin: string): Promise<boolean> => {
    setSubmitting(true);
    setAuthError(null);
    try {
      const res = await loginWithPin(pin);
      setSession({ token: res.session_token, expiresAt: res.expires_at });
      setLockoutUntilMs(null);
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        setAuthError(err.message);
        if (err.code === "RATE_LIMITED" && err.retryAfterSeconds) {
          setLockoutUntilMs(Date.now() + err.retryAfterSeconds * 1000);
        }
        if (err.code === "SETUP_REQUIRED") {
          setSetupRequired(true);
        }
      } else {
        setAuthError("Unable to verify PIN right now.");
      }
      return false;
    } finally {
      setSubmitting(false);
    }
  }, []);

  const submitInitialPin = useCallback(async (pin: string): Promise<boolean> => {
    setSubmitting(true);
    setAuthError(null);
    try {
      const res = await setupInitialPreviewPin(pin);
      setSetupRequired(false);
      setSession({ token: res.session_token, expiresAt: res.expires_at });
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        setAuthError(err.message);
      } else {
        setAuthError("Unable to save initial PIN.");
      }
      return false;
    } finally {
      setSubmitting(false);
    }
  }, []);

  const logout = useCallback(async () => {
    const token = session?.token;
    setSession(null);
    setAuthError(null);
    if (token) {
      await logoutSession(token);
    }
  }, [session?.token]);

  return {
    session,
    bootstrapping,
    setupRequired,
    backendMode,
    authError,
    submitting,
    lockoutUntilMs,
    submitPin,
    submitInitialPin,
    logout,
    clearSession,
    handleUnauthorized,
    clearAuthError: () => setAuthError(null),
  };
}
