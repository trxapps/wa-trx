import { requireSession } from "../_shared/auth.ts";
import { handleCorsPreflight } from "../_shared/cors.ts";
import { errorResponse, jsonResponse, methodNotAllowed } from "../_shared/http.ts";
import { getServiceClient } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return methodNotAllowed(req, "POST");

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const supabase = getServiceClient();
  const { error } = await supabase
    .from("wa_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", auth.session.id);

  if (error) {
    return errorResponse(req, "LOGOUT_FAILED", "Could not revoke session.", 500);
  }

  return jsonResponse(req, { ok: true, revoked: true });
});
