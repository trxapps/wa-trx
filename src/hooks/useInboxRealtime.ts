import { useEffect, useRef } from "react";
import { realtimeClient } from "../services/realtime";

export function useInboxRealtime(enabled: boolean, onInboxUpdated: () => void) {
  const onInboxUpdatedRef = useRef(onInboxUpdated);

  useEffect(() => {
    onInboxUpdatedRef.current = onInboxUpdated;
  }, [onInboxUpdated]);

  useEffect(() => {
    if (!enabled || !realtimeClient) return;

    const channel = realtimeClient
      .channel("wa-inbox", {
        config: {
          broadcast: { self: false },
          private: false,
        },
      })
      .on("broadcast", { event: "inbox_updated" }, () => {
        onInboxUpdatedRef.current();
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          // Refresh once after initial connection or automatic reconnection.
          onInboxUpdatedRef.current();
        }
      });

    return () => {
      void realtimeClient.removeChannel(channel);
    };
  }, [enabled]);
}
