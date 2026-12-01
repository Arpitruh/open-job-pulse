"use client";

import { useEffect, useRef } from "react";

type SSEHandler = (data: any) => void;

export function useSSE(eventHandlers: Record<string, SSEHandler>, enabled = true) {
  const handlersRef = useRef(eventHandlers);
  useEffect(() => { handlersRef.current = eventHandlers; }, [eventHandlers]);

  useEffect(() => {
    if (!enabled) return;
    let connection: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const keys = new Set([...Object.keys(handlersRef.current), "connected", "unavailable"]);
    const reconnect = () => {
      connection?.close();
      handlersRef.current.disconnected?.({});
      if (disposed || retry) return;
      // Bound failed stream reconnects when Redis is offline.
      retry = setTimeout(() => { retry = undefined; connect(); }, 30000);
    };
    function connect() {
      if (disposed) return;
      connection = new EventSource("/api/stream");
      for (const event of keys) {
        if (event === "disconnected") continue;
        connection.addEventListener(event, (e: MessageEvent) => {
          try { handlersRef.current[event]?.(JSON.parse(e.data)); } catch { /* malformed event */ }
          if (event === "unavailable") reconnect();
        });
      }
      connection.onerror = reconnect;
    }
    connect();
    return () => {
      disposed = true;
      connection?.close();
      if (retry) clearTimeout(retry);
    };
  }, [enabled]);
}
