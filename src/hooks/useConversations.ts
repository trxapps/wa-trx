import { useCallback, useEffect, useState } from "react";
import { subscribeToWaRealtime } from "../services/realtime";
import { fetchConversations } from "../services/whatsapp";
import type { ConversationSummary } from "../types/whatsapp";

// Fallback sync interval in case a WebSocket reconnects or table migration isn't applied yet.
const FALLBACK_SYNC_INTERVAL_MS = 30000;

export function useConversations(
  token: string | null,
  searchQuery: string,
  onUnauthorized: () => void
) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!token) return;
      if (!silent) setLoading(true);
      try {
        const list = await fetchConversations(token, searchQuery, onUnauthorized);
        setConversations(list);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load conversations.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token, searchQuery, onUnauthorized]
  );

  useEffect(() => {
    if (!token) {
      setConversations([]);
      return;
    }

    void load(false);

    const unsubscribe = subscribeToWaRealtime({
      channelName: "wa-conversations-feed",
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
  }, [token, load]);

  return {
    conversations,
    loading,
    error,
    refresh: () => load(false),
    silentRefresh: () => load(true),
  };
}
