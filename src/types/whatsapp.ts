export type MessageDirection = "inbound" | "outbound";

export type MessageStatus =
  | "pending"
  | "accepted"
  | "sent"
  | "delivered"
  | "read"
  | "failed";

export interface ConversationSummary {
  id: string;
  contact_id: string;
  contact_name: string;
  phone_number: string;
  wa_id: string;
  last_message_at: string | null;
  last_message_preview: string;
  last_message_direction: MessageDirection | null;
  last_message_status: MessageStatus | null;
  unread_count: number;
}

export interface ConversationDetail {
  id: string;
  contact_name: string;
  phone_number: string;
  wa_id: string;
}

export interface InteractiveReplyPayload {
  type: "button_reply" | "list_reply" | string;
  id?: string | null;
  title?: string;
  description?: string | null;
}

export interface FlowResponsePayload {
  flow_token: string | null;
  name: string;
  response_json: Record<string, unknown>;
  original_message_wamid: string | null;
}

export interface MessageItem {
  id: string;
  conversation_id: string;
  wamid: string | null;
  direction: MessageDirection;
  message_type: string;
  message_content: Record<string, unknown>;
  message_status: MessageStatus;
  interactive_response: InteractiveReplyPayload | null;
  flow_response: FlowResponsePayload | null;
  error_message: string | null;
  created_at: string;
  updated_at?: string;
}

export interface ReplyButtonDraft {
  id: string;
  title: string;
}

export interface ListRowDraft {
  id: string;
  title: string;
  description: string;
}

export interface ListSectionDraft {
  title: string;
  rows: ListRowDraft[];
}

export type ComposerMode = "text" | "button" | "list" | "flow";

export interface SendMessageResponse {
  ok: boolean;
  wamid?: string | null;
  status?: MessageStatus;
  conversation_id?: string;
  flow_token?: string;
  duplicate?: boolean;
  message?: MessageItem;
  error?: { code: string; message: string };
}
