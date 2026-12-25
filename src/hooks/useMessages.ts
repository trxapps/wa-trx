import { useCallback, useEffect, useState } from "react";
import { subscribeToWaRealtime } from "../services/realtime";
import { fetchMessages } from "../services/whatsapp";
import type { ConversationDetail, MessageItem } from "../types/whatsapp";

// Fallback sync interval in case a WebSocket reconnects or table migration isn't applied yet.
const FALLBACK_SYNC_INTERVAL_MS = 20000;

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

    const unsubscribe = subscribeToWaRealtime({
      channelName: `wa-messages-${conversationId}`,
      conversationId,
      onEvent: () => {
        void load(true);
      },
    });

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void load(true);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const fallbackTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void load(true);
      }
    }, FALLBACK_SYNC_INTERVAL_MS);

    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(fallbackTimer);
    };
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
