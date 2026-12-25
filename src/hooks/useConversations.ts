import { useCallback, useEffect, useState } from "react";
import { fetchConversations } from "../services/whatsapp";
import type { ConversationSummary } from "../types/whatsapp";

const POLL_INTERVAL_MS = 8000;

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
    const timer = window.setInterval(() => {
      void load(true);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [token, load]);

  return {
    conversations,
    loading,
    error,
    refresh: () => load(false),
    silentRefresh: () => load(true),
  };
}
