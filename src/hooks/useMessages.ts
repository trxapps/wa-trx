import { useCallback, useEffect, useState } from "react";
import { fetchMessages } from "../services/whatsapp";
import type { ConversationDetail, MessageItem } from "../types/whatsapp";

const POLL_INTERVAL_MS = 5000;

export function useMessages(
  token: string | null,
  conversationId: string | null,
  onUnauthorized: () => void
) {
  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!token || !conversationId) return;
      if (!silent) setLoading(true);
      try {
        const data = await fetchMessages(token, conversationId, true, onUnauthorized);
        setConversation(data.conversation);
        setMessages(data.messages);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load messages.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token, conversationId, onUnauthorized]
  );

  useEffect(() => {
    if (!token || !conversationId) {
      setConversation(null);
      setMessages([]);
      setError(null);
      return;
    }
    void load(false);
    const timer = window.setInterval(() => {
      void load(true);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [token, conversationId, load]);

  return {
    conversation,
    messages,
    loading,
    error,
    refresh: () => load(false),
    silentRefresh: () => load(true),
  };
}
