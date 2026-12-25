import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./api";

let realtimeClient: SupabaseClient | null = null;

function getRealtimeClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (realtimeClient) return realtimeClient;

  realtimeClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 5,
      },
    },
  });

  return realtimeClient;
}

export interface WaRealtimeSubscriptionOptions {
  channelName: string;
  conversationId?: string;
  eventType?: "message_changed" | "conversation_changed" | "order_changed";
  onEvent: () => void;
  debounceMs?: number;
}

/**
 * Subscribes to non-PII change signals on `public.wa_realtime_events`.
 * Callers must refetch actual conversation/message/order payloads through
 * authenticated Edge Functions using the custom PIN_LOGIN session token.
 */
export function subscribeToWaRealtime({
  channelName,
  conversationId,
  eventType,
  onEvent,
  debounceMs = 150,
}: WaRealtimeSubscriptionOptions): () => void {
  const client = getRealtimeClient();
  if (!client) {
    return () => {};
  }

  let debounceTimer: number | null = null;
  const trigger = () => {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      onEvent();
    }, debounceMs);
  };

  const filter = conversationId
    ? `conversation_id=eq.${conversationId}`
    : eventType
    ? `event_type=eq.${eventType}`
    : undefined;

  const channel: RealtimeChannel = client
    .channel(channelName)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "wa_realtime_events",
        ...(filter ? { filter } : {}),
      },
      trigger
    )
    .subscribe();

  return () => {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    void client.removeChannel(channel);
  };
}
