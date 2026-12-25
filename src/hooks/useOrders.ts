import { useCallback, useEffect, useState } from "react";
import { fetchOrders } from "../services/orders";
import { subscribeToWaRealtime } from "../services/realtime";
import type { TrxOrder } from "../types/orders";

const FALLBACK_SYNC_INTERVAL_MS = 30000;

export function useOrders(
  token: string | null,
  searchQuery: string,
  waStatusFilter: string,
  onUnauthorized: () => void
) {
  const [orders, setOrders] = useState<TrxOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!token) return;
      if (!silent) setLoading(true);
      try {
        const list = await fetchOrders(
          token,
          { q: searchQuery, wa_status: waStatusFilter },
          onUnauthorized
        );
        setOrders(list);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load orders.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token, searchQuery, waStatusFilter, onUnauthorized]
  );

  useEffect(() => {
    if (!token) {
      setOrders([]);
      return;
    }

    void load(false);

    const unsubscribe = subscribeToWaRealtime({
      channelName: "wa-orders-feed",
      eventType: "order_changed",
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
    orders,
    loading,
    error,
    refresh: () => load(false),
    silentRefresh: () => load(true),
  };
}
