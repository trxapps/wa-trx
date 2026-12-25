export type BackendMode = "supabase" | "preview_server";

export interface SessionState {
  token: string;
  expiresAt: string;
}

export interface LoginBootstrapResponse {
  ok: boolean;
  backend_mode: BackendMode;
  setup_required: boolean;
  pin_env_configured: boolean;
}

export interface LoginSuccessResponse {
  ok: true;
  session_token: string;
  expires_at: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
}

export interface SettingsStatus {
  ok: boolean;
  backend_mode: BackendMode;
  whatsapp_connected: boolean;
  phone_number_id_masked: string | null;
  waba_id_masked: string | null;
  api_version: string;
  webhook_configured: boolean;
  verify_token_configured: boolean;
  app_secret_configured: boolean;
  access_token_configured: boolean;
  api_healthy: boolean;
  database_healthy: boolean;
  last_webhook_at: string | null;
  webhook_event_count: number;
}
