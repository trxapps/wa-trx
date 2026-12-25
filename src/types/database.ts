export interface WaSessionRow {
  id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export interface WaContactRow {
  id: string;
  phone_number: string;
  wa_id: string;
  display_name: string;
  profile_metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface WaConversationRow {
  id: string;
  contact_id: string;
  last_message_at: string | null;
  unread_count: number;
  created_at: string;
  updated_at: string;
}

export interface WaMessageRow {
  id: string;
  conversation_id: string;
  wamid: string | null;
  direction: "inbound" | "outbound";
  message_type: string;
  message_content: Record<string, unknown>;
  message_status: "pending" | "accepted" | "sent" | "delivered" | "read" | "failed";
  interactive_response: Record<string, unknown> | null;
  flow_response: Record<string, unknown> | null;
  raw_metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface WaWebhookEventRow {
  id: string;
  event_key: string;
  event_type: string;
  payload: Record<string, unknown>;
  processing_status: "received" | "processed" | "ignored" | "failed";
  error_message: string | null;
  received_at: string;
  processed_at: string | null;
}
