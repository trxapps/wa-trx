import { getCorsHeaders } from "./cors.ts";

export function jsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function errorResponse(
  req: Request,
  code: string,
  message: string,
  status = 400,
  extra?: Record<string, unknown>
): Response {
  return jsonResponse(
    req,
    {
      ok: false,
      error: { code, message },
      ...(extra ?? {}),
    },
    status
  );
}

export async function readJsonBody<T = Record<string, unknown>>(
  req: Request,
  maxBytes = 256 * 1024
): Promise<{ ok: true; data: T } | { ok: false; message: string; status: number }> {
  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (contentLength > maxBytes) {
    return { ok: false, message: "Request body exceeds maximum allowed size.", status: 413 };
  }

  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > maxBytes) {
      return { ok: false, message: "Request body exceeds maximum allowed size.", status: 413 };
    }
    if (!raw.trim()) {
      return { ok: false, message: "Request body is required.", status: 400 };
    }
    return { ok: true, data: JSON.parse(raw) as T };
  } catch {
    return { ok: false, message: "Invalid JSON payload.", status: 400 };
  }
}

export function methodNotAllowed(req: Request, allowed: string): Response {
  return new Response(
    JSON.stringify({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: `Use ${allowed}.` } }),
    {
      status: 405,
      headers: {
        ...getCorsHeaders(req),
        "Content-Type": "application/json; charset=utf-8",
        Allow: allowed,
      },
    }
  );
}
