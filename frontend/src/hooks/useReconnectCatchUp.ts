import { useEffect, useEffectEvent, useRef } from "react";

export function useReconnectCatchUp(
  connected: boolean,
  catchUp: (signal: AbortSignal) => Promise<boolean>,
) {
  const request = useRef<AbortController | null>(null);
  const syncOpenChat = useEffectEvent(catchUp);

  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    request.current = controller;
    let retry: number | undefined;
    const run = async () => {
      if (controller.signal.aborted) return;
      const done = await syncOpenChat(controller.signal);
      if (!done && !controller.signal.aborted) retry = window.setTimeout(() => void run(), 2_000);
    };
    void run();
    return () => {
      controller.abort();
      window.clearTimeout(retry);
      request.current = null;
    };
  }, [connected]);

  return () => request.current?.abort();
}
