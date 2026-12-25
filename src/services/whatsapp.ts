import type {
  ConversationDetail,
  ConversationSummary,
  ListSectionDraft,
  MessageItem,
  ReplyButtonDraft,
  SendMessageResponse,
} from "../types/whatsapp";
import { callApi } from "./api";

export async function fetchConversations(
  token: string,
  searchQuery = "",
  onUnauthorized?: () => void
): Promise<ConversationSummary[]> {
  const res = await callApi<{ ok: boolean; conversations: ConversationSummary[] }>(
    "wa-get-conversations",
    {
      method: "GET",
      token,
      query: searchQuery.trim() ? { q: searchQuery.trim() } : undefined,
      onUnauthorized,
    }
  );
  return res.conversations ?? [];
}

export async function fetchMessages(
  token: string,
  conversationId: string,
  markRead = true,
  onUnauthorized?: () => void
): Promise<{ conversation: ConversationDetail; messages: MessageItem[] }> {
  const res = await callApi<{
    ok: boolean;
    conversation: ConversationDetail;
    messages: MessageItem[];
  }>("wa-get-messages", {
    method: "GET",
    token,
    query: { conversation_id: conversationId, mark_read: markRead ? "true" : "false" },
    onUnauthorized,
  });
  return { conversation: res.conversation, messages: res.messages ?? [] };
}

export async function sendTextMessage(
  token: string,
  params: { to: string; body: string; preview_url?: boolean; client_request_id?: string },
  onUnauthorized?: () => void
): Promise<SendMessageResponse> {
  return callApi<SendMessageResponse>("wa-send-message", {
    method: "POST",
    token,
    body: params,
    onUnauthorized,
  });
}

export async function sendReplyButtonsMessage(
  token: string,
  params: {
    to: string;
    header?: string;
    body: string;
    footer?: string;
    buttons: ReplyButtonDraft[];
    client_request_id?: string;
  },
  onUnauthorized?: () => void
): Promise<SendMessageResponse> {
  return callApi<SendMessageResponse>("wa-send-interactive", {
    method: "POST",
    token,
    body: {
      interactive_type: "button",
      ...params,
    },
    onUnauthorized,
  });
}

export async function sendListMessage(
  token: string,
  params: {
    to: string;
    header?: string;
    body: string;
    footer?: string;
    button_text: string;
    sections: ListSectionDraft[];
    client_request_id?: string;
  },
  onUnauthorized?: () => void
): Promise<SendMessageResponse> {
  return callApi<SendMessageResponse>("wa-send-interactive", {
    method: "POST",
    token,
    body: {
      interactive_type: "list",
      ...params,
    },
    onUnauthorized,
  });
}

export async function sendFlowMessage(
  token: string,
  params: {
    to: string;
    header?: string;
    body: string;
    footer?: string;
    flow_id: string;
    flow_cta: string;
    flow_token?: string;
    flow_action: "navigate" | "data_exchange";
    mode: "published" | "draft";
    screen?: string;
    data?: Record<string, unknown>;
    client_request_id?: string;
  },
  onUnauthorized?: () => void
): Promise<SendMessageResponse> {
  return callApi<SendMessageResponse>("wa-send-flow", {
    method: "POST",
    token,
    body: params,
    onUnauthorized,
  });
}
