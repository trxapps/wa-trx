export function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  const allowedRaw = Deno.env.get("ALLOWED_ORIGINS") ?? "";
  const appUrl = Deno.env.get("APP_URL") ?? "";
  const allowed = new Set(
    [...allowedRaw.split(","), appUrl]
      .map((entry) => entry.trim().replace(/\/$/, ""))
      .filter(Boolean)
  );

  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  };

  if (origin && allowed.has(origin.replace(/\/$/, ""))) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

export function handleCorsPreflight(req: Request): Response | null {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: getCorsHeaders(req) });
  }
  return null;
}
