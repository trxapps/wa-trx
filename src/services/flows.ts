import type { FlowCategory, MetaFlowSummary } from "../types/flows";
import { callApi } from "./api";

export async function listMetaFlows(
  token: string,
  onUnauthorized?: () => void
): Promise<MetaFlowSummary[]> {
  const res = await callApi<{ ok: boolean; flows: MetaFlowSummary[] }>("wa-flows", {
    method: "GET",
    token,
    onUnauthorized,
  });
  return res.flows ?? [];
}

export async function createMetaFlow(
  token: string,
  params: {
    name: string;
    categories: FlowCategory[];
    flow_json: string;
    publish: boolean;
  },
  onUnauthorized?: () => void
): Promise<{
  ok: boolean;
  flow_id: string | null;
  validation_errors?: Array<{ message?: string; error?: string }>;
}> {
  return callApi("wa-flows", {
    method: "POST",
    token,
    body: { action: "create", ...params },
    onUnauthorized,
  });
}

export async function publishMetaFlow(
  token: string,
  flowId: string,
  onUnauthorized?: () => void
): Promise<{ ok: boolean; flow_id: string; published: boolean }> {
  return callApi("wa-flows", {
    method: "POST",
    token,
    body: { action: "publish", flow_id: flowId },
    onUnauthorized,
  });
}
