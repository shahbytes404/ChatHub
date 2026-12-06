import { useCallback, useEffect, useRef } from "react";

const REFRESH_MS = 2_500;
const IDLE_MS = 2_000;

export function useTypingPublisher(
  conversationId: string | null,
  connected: boolean,
  publish: (conversationId: string, typing: boolean) => void,
) {
  const activity = useRef<{ conversationId: string; refreshedAt: number; idleTimer: number } | null>(null);

  const stop = useCallback(() => {
    if (!activity.current) return;
    window.clearTimeout(activity.current.idleTimer);
    publish(activity.current.conversationId, false);
    activity.current = null;
  }, [publish]);

  useEffect(() => stop, [conversationId, connected, stop]);
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [stop]);

  return (hasText: boolean) => {
    if (!hasText || !conversationId || !connected || document.visibilityState === "hidden") {
      stop();
      return;
    }
    if (activity.current && activity.current.conversationId !== conversationId) stop();

    const previous = activity.current;
    const now = Date.now();
    // Keep long bursts alive without publishing on every keystroke.
    const shouldRefresh = !previous || now - previous.refreshedAt >= REFRESH_MS;
    if (shouldRefresh) publish(conversationId, true);
    if (previous) window.clearTimeout(previous.idleTimer);
    activity.current = {
      conversationId,
      refreshedAt: shouldRefresh ? now : previous.refreshedAt,
      idleTimer: window.setTimeout(stop, IDLE_MS),
    };
  };
}
