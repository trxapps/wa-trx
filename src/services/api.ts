const DEFAULT_SUPABASE_URL = "https://axednjikcambzbkxyqpp.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Vysddy5_b0uZ3iKgnkDTIw_X5O1pBEd";

const SUPABASE_URL = (
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || DEFAULT_SUPABASE_URL
).replace(/\/$/, "");
const SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
  DEFAULT_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export class ApiError extends Error {
  code: string;
  status: number;
  retryAfterSeconds?: number;

  constructor(code: string, message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function buildFunctionUrl(functionName: string, query?: Record<string, string | undefined>): string {
  const base = isSupabaseConfigured
    ? `${SUPABASE_URL}/functions/v1/${functionName}`
    : `/api/${functionName}`;

  if (!query) return base;
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== undefined && v !== "") params.set(k, v);
  });
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function getWebhookDisplayUrl(): string {
  if (isSupabaseConfigured) {
    return `${SUPABASE_URL}/functions/v1/wa-webhook`;
  }
  if (typeof window !== "undefined") {
    return `${window.location.origin}/api/wa-webhook`;
  }
  return "/api/wa-webhook";
}

export async function callApi<T>(
  functionName: string,
  options: {
    method?: "GET" | "POST";
    token?: string | null;
    body?: Record<string, unknown>;
    query?: Record<string, string | undefined>;
    onUnauthorized?: () => void;
  } = {}
): Promise<T> {
  const { method = "GET", token, body, query, onUnauthorized } = options;
  const url = buildFunctionUrl(functionName, query);

  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (isSupabaseConfigured && SUPABASE_PUBLISHABLE_KEY) {
    headers["apikey"] = SUPABASE_PUBLISHABLE_KEY;
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "omit",
    });
  } catch {
    throw new ApiError(
      "NETWORK_ERROR",
      "Unable to reach the server. Check your connection and try again.",
      0
    );
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }

  if (!response.ok || payload.ok === false) {
    const errObj = payload.error as Record<string, unknown> | undefined;
    const code = typeof errObj?.code === "string" ? errObj.code : `HTTP_${response.status}`;
    const message =
      typeof errObj?.message === "string"
        ? errObj.message
        : `Request failed with HTTP ${response.status}.`;
    const retryAfter =
      typeof payload.retry_after_seconds === "number"
        ? payload.retry_after_seconds
        : undefined;

    if (response.status === 401 && token && onUnauthorized) {
      onUnauthorized();
    }

    throw new ApiError(code, message, response.status, retryAfter);
  }

  return payload as T;
}
