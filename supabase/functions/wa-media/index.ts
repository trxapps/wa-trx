import { requireSession } from "../_shared/auth.ts";
import { getCorsHeaders, handleCorsPreflight } from "../_shared/cors.ts";
import { errorResponse, methodNotAllowed } from "../_shared/http.ts";
import { getMetaConfig } from "../_shared/meta.ts";

const MEDIA_ID_PATTERN = /^[0-9A-Za-z_-]{4,64}$/;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const ALLOWED_META_HOST_SUFFIXES = [
  ".fbsbx.com",
  ".facebook.com",
  ".whatsapp.net",
  ".cdninstagram.com",
];

function isAllowedMetaMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_META_HOST_SUFFIXES.some(
      (suffix) => host.endsWith(suffix) || host === suffix.slice(1)
    );
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "GET") return methodNotAllowed(req, "GET");

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const mediaId = (url.searchParams.get("media_id") ?? "").trim();
  if (!MEDIA_ID_PATTERN.test(mediaId)) {
    return errorResponse(req, "INVALID_MEDIA_ID", "Valid media_id query parameter is required.", 400);
  }

  const metaConfig = getMetaConfig();
  if (!metaConfig) {
    return errorResponse(
      req,
      "WHATSAPP_NOT_CONFIGURED",
      "Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Supabase Secrets.",
      503
    );
  }

  try {
    // Step 1: Retrieve short-lived media URL from Graph API
    const metaResp = await fetch(
      `https://graph.facebook.com/${metaConfig.apiVersion}/${encodeURIComponent(mediaId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${metaConfig.accessToken}`,
        },
      }
    );

    if (!metaResp.ok) {
      return errorResponse(
        req,
        "MEDIA_LOOKUP_FAILED",
        `Meta Graph API returned HTTP ${metaResp.status} while looking up media.`,
        metaResp.status === 404 ? 404 : 502
      );
    }

    const metaData = (await metaResp.json()) as {
      url?: string;
      mime_type?: string;
      file_size?: number;
    };

    if (!metaData.url || !isAllowedMetaMediaUrl(metaData.url)) {
      return errorResponse(req, "INVALID_MEDIA_URL", "Returned media URL is not an allowed Meta host.", 502);
    }

    // Step 2: Download binary from Meta CDN with Bearer token (never exposed to browser)
    const binResp = await fetch(metaData.url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${metaConfig.accessToken}`,
      },
    });

    if (!binResp.ok || !binResp.body) {
      return errorResponse(
        req,
        "MEDIA_DOWNLOAD_FAILED",
        `Could not download media bytes (HTTP ${binResp.status}).`,
        502
      );
    }

    const rawMime = (binResp.headers.get("content-type") ?? metaData.mime_type ?? "application/octet-stream")
      .split(";")[0]
      .trim()
      .toLowerCase();

    if (!ALLOWED_MIME_TYPES.has(rawMime)) {
      return errorResponse(req, "UNSUPPORTED_MEDIA_TYPE", `Unsupported image mime type: ${rawMime}`, 415);
    }

    return new Response(binResp.body, {
      status: 200,
      headers: {
        ...getCorsHeaders(req),
        "Content-Type": rawMime === "image/jpg" ? "image/jpeg" : rawMime,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("wa-media error:", err instanceof Error ? err.message : "unknown");
    return errorResponse(req, "MEDIA_PROXY_ERROR", "Failed to load WhatsApp media.", 502);
  }
});
