import type {
  LoginBootstrapResponse,
  LoginSuccessResponse,
  SettingsStatus,
} from "../types/auth";
import { callApi, isSupabaseConfigured } from "./api";

export async function getLoginBootstrap(): Promise<LoginBootstrapResponse> {
  if (isSupabaseConfigured) {
    return {
      ok: true,
      backend_mode: "supabase",
      setup_required: false,
      pin_env_configured: true,
    };
  }
  return callApi<LoginBootstrapResponse>("wa-login", { method: "GET" });
}

export async function loginWithPin(pin: string): Promise<LoginSuccessResponse> {
  return callApi<LoginSuccessResponse>("wa-login", {
    method: "POST",
    body: { pin },
  });
}

export async function setupInitialPreviewPin(pin: string): Promise<LoginSuccessResponse> {
  return callApi<LoginSuccessResponse>("wa-setup-pin", {
    method: "POST",
    body: { pin },
  });
}

export async function validateSession(
  token: string,
  onUnauthorized?: () => void
): Promise<{ ok: boolean; expires_at: string }> {
  return callApi<{ ok: boolean; expires_at: string }>("wa-session", {
    method: "GET",
    token,
    onUnauthorized,
  });
}

export async function logoutSession(token: string): Promise<void> {
  try {
    await callApi("wa-logout", { method: "POST", token });
  } catch {
    // Clearing in-memory session proceeds even if server token already expired.
  }
}

export async function fetchSettingsStatus(
  token: string,
  onUnauthorized?: () => void
): Promise<SettingsStatus> {
  return callApi<SettingsStatus>("wa-settings", {
    method: "GET",
    token,
    onUnauthorized,
  });
}
