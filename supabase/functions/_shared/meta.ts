import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export interface MetaConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion: string;
  businessAccountId?: string;
}

export function getMetaConfig(): MetaConfig | null {
  const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN")?.trim();
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")?.trim();
  const apiVersion = Deno.env.get("WHATSAPP_API_VERSION")?.trim() || "v22.0";
  const businessAccountId = Deno.env.get("WHATSAPP_BUSINESS_ACCOUNT_ID")?.trim();

  if (!accessToken || !phoneNumberId) {
    return null;
  }

  return { accessToken, phoneNumberId, apiVersion, businessAccountId };
}

export async function sendMetaMessage(
  config: MetaConfig,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  wamid?: string;
  raw?: Record<string, unknown>;
  errorMessage?: string;
}> {
  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!response.ok) {
    const errObj = data.error as Record<string, unknown> | undefined;
    const message =
      typeof errObj?.message === "string"
        ? errObj.message
        : `WhatsApp Cloud API returned HTTP ${response.status}.`;
    return { ok: false, status: response.status, raw: data, errorMessage: message };
  }

  const messages = Array.isArray(data.messages) ? data.messages : [];
  const firstMsg = messages[0] as Record<string, unknown> | undefined;
  const wamid = typeof firstMsg?.id === "string" ? firstMsg.id : undefined;

  return { ok: true, status: response.status, wamid, raw: data };
}

export async function ensureConversationForContact(
  supabase: SupabaseClient,
  phoneNumber: string,
  displayName?: string
): Promise<{ contactId: string; conversationId: string }> {
  const waId = phoneNumber.replace(/\D/g, "");
  const fallbackName = displayName?.trim() || `+${waId}`;

  const { data: existingContact } = await supabase
    .from("wa_contacts")
    .select("id, display_name")
    .eq("wa_id", waId)
    .maybeSingle();

  let contactId: string;
  if (existingContact) {
    contactId = existingContact.id;
    if (displayName?.trim() && existingContact.display_name !== displayName.trim()) {
      await supabase
        .from("wa_contacts")
        .update({ display_name: displayName.trim() })
        .eq("id", contactId);
    }
  } else {
    const { data: insertedContact, error: insertContactError } = await supabase
      .from("wa_contacts")
      .insert({
        phone_number: waId,
        wa_id: waId,
        display_name: fallbackName,
      })
      .select("id")
      .single();

    if (insertContactError || !insertedContact) {
      throw new Error(insertContactError?.message || "Failed to create contact.");
    }
    contactId = insertedContact.id;
  }

  const { data: existingConv } = await supabase
    .from("wa_conversations")
    .select("id")
    .eq("contact_id", contactId)
    .maybeSingle();

  if (existingConv) {
    return { contactId, conversationId: existingConv.id };
  }

  const { data: insertedConv, error: insertConvError } = await supabase
    .from("wa_conversations")
    .insert({ contact_id: contactId })
    .select("id")
    .single();

  if (insertConvError || !insertedConv) {
    throw new Error(insertConvError?.message || "Failed to create conversation.");
  }

  return { contactId, conversationId: insertedConv.id };
}
