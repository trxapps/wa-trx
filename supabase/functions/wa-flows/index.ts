import { requireSession } from "../_shared/auth.ts";
import { handleCorsPreflight } from "../_shared/cors.ts";
import { errorResponse, jsonResponse, methodNotAllowed, readJsonBody } from "../_shared/http.ts";
import { getMetaConfig } from "../_shared/meta.ts";

const FLOW_ID_PATTERN = /^[0-9]{4,32}$/;

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const metaConfig = getMetaConfig();
  if (!metaConfig || !metaConfig.businessAccountId) {
    return errorResponse(
      req,
      "WABA_NOT_CONFIGURED",
      "Configure WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, and WHATSAPP_BUSINESS_ACCOUNT_ID in Supabase Secrets.",
      503
    );
  }

  // GET: List existing Flows under this WABA
  if (req.method === "GET") {
    try {
      const endpoint = `https://graph.facebook.com/${metaConfig.apiVersion}/${metaConfig.businessAccountId}/flows?fields=id,name,status,categories,validation_errors`;
      const resp = await fetch(endpoint, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${metaConfig.accessToken}`,
        },
      });
      const data = (await resp.json()) as Record<string, unknown>;
      if (!resp.ok) {
        const errMsg =
          typeof (data.error as Record<string, unknown> | undefined)?.message === "string"
            ? ((data.error as Record<string, unknown>).message as string)
            : `Graph API returned HTTP ${resp.status}.`;
        return errorResponse(req, "META_API_ERROR", errMsg, resp.status >= 400 ? resp.status : 502);
      }
      return jsonResponse(req, {
        ok: true,
        flows: Array.isArray(data.data) ? data.data : [],
      });
    } catch (err) {
      console.error("wa-flows list error:", err instanceof Error ? err.message : "unknown");
      return errorResponse(req, "META_API_ERROR", "Could not fetch Flows from Meta.", 502);
    }
  }

  if (req.method !== "POST") return methodNotAllowed(req, "GET, POST");

  const parsed = await readJsonBody<{
    action?: unknown;
    name?: unknown;
    categories?: unknown;
    flow_json?: unknown;
    publish?: unknown;
    flow_id?: unknown;
  }>(req, 512 * 1024);

  if (!parsed.ok) {
    return errorResponse(req, "INVALID_REQUEST", parsed.message, parsed.status);
  }

  const action = parsed.data.action === "publish" ? "publish" : "create";

  // POST action=publish
  if (action === "publish") {
    const flowId = typeof parsed.data.flow_id === "string" ? parsed.data.flow_id.trim() : "";
    if (!FLOW_ID_PATTERN.test(flowId)) {
      return errorResponse(req, "VALIDATION_ERROR", "Valid numeric Flow ID is required.", 400);
    }

    const resp = await fetch(
      `https://graph.facebook.com/${metaConfig.apiVersion}/${flowId}/publish`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${metaConfig.accessToken}`,
        },
      }
    );
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      const errMsg =
        typeof (data.error as Record<string, unknown> | undefined)?.message === "string"
          ? ((data.error as Record<string, unknown>).message as string)
          : `Could not publish Flow (HTTP ${resp.status}).`;
      return errorResponse(req, "META_API_ERROR", errMsg, resp.status >= 400 ? resp.status : 502);
    }

    return jsonResponse(req, { ok: true, flow_id: flowId, published: Boolean(data.success ?? true) });
  }

  // POST action=create
  const name = typeof parsed.data.name === "string" ? parsed.data.name.trim() : "";
  const categories = Array.isArray(parsed.data.categories)
    ? parsed.data.categories.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
    : ["OTHER"];
  const rawFlowJson =
    typeof parsed.data.flow_json === "string"
      ? parsed.data.flow_json
      : parsed.data.flow_json && typeof parsed.data.flow_json === "object"
      ? JSON.stringify(parsed.data.flow_json)
      : "";
  const publish = Boolean(parsed.data.publish);

  if (!name || name.length > 100) {
    return errorResponse(req, "VALIDATION_ERROR", "Flow name is required (max 100 characters).", 400);
  }
  if (!rawFlowJson) {
    return errorResponse(req, "VALIDATION_ERROR", "flow_json is required.", 400);
  }

  try {
    JSON.parse(rawFlowJson);
  } catch {
    return errorResponse(req, "VALIDATION_ERROR", "flow_json must be valid JSON.", 400);
  }

  try {
    const resp = await fetch(
      `https://graph.facebook.com/${metaConfig.apiVersion}/${metaConfig.businessAccountId}/flows`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${metaConfig.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name,
          categories: categories.length > 0 ? categories : ["OTHER"],
          flow_json: rawFlowJson,
          publish,
        }),
      }
    );
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      const errObj = data.error as Record<string, unknown> | undefined;
      const errMsg =
        typeof errObj?.error_user_msg === "string"
          ? errObj.error_user_msg
          : typeof errObj?.message === "string"
          ? errObj.message
          : `Meta Flows API returned HTTP ${resp.status}.`;
      return errorResponse(req, "META_API_ERROR", errMsg, resp.status >= 400 ? resp.status : 502, {
        validation_errors: data.validation_errors ?? null,
      });
    }

    return jsonResponse(req, {
      ok: true,
      flow_id: data.id ?? null,
      success: Boolean(data.success ?? true),
      validation_errors: data.validation_errors ?? [],
    });
  } catch (err) {
    console.error("wa-flows create error:", err instanceof Error ? err.message : "unknown");
    return errorResponse(req, "META_API_ERROR", "Failed to create Flow on Meta.", 502);
  }
});
