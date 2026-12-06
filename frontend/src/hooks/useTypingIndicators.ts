import { useEffect, useState } from "react";
import { REALTIME_EVENTS } from "../core/constants";
import type { Conversation, RealtimeEvent, TypingPayload } from "../core/models";

const TYPING_TTL_MS = 5_000;

interface TypingSession {
  conversationId: string;
  actorId: string;
  eventTime: number;
  stopped: boolean;
  expiresAt: number;
  discardAt: number;
}

export function useTypingIndicators(
  conversation: Conversation | null,
  currentUserId: string,
  blockedByUserId: Record<string, boolean>,
) {
  const [state, setState] = useState(() => ({ now: 0, sessions: new Map<string, TypingSession>() }));

  const applyTypingEvent = (event: RealtimeEvent) => {
    if (event.actorUserId === currentUserId) return;

    const payload = event.payload as TypingPayload | undefined;
    const now = Date.now();
    const eventTime = Date.parse(event.occurredAt) || now;
    const stopped = event.type === REALTIME_EVENTS.TYPING_STOPPED;
    const ttl = (payload?.expiresInSeconds ?? TYPING_TTL_MS / 1_000) * 1_000;
    const expiresAt = stopped ? now : now + ttl;
    const key = JSON.stringify([event.conversationId, event.actorUserId, payload?.sessionId]);

    setState((previous) => {
      const session = previous.sessions.get(key);
      // Keep stopped sessions briefly so delayed start events cannot restore the indicator.
      if (session && (session.eventTime > eventTime || (
        session.eventTime === eventTime && session.stopped && !stopped
      ))) {
        return previous;
      }
      const sessions = new Map(previous.sessions);
      sessions.set(key, {
        conversationId: event.conversationId,
        actorId: event.actorUserId,
        eventTime,
        stopped,
        expiresAt,
        discardAt: expiresAt + TYPING_TTL_MS,
      });
      return { now, sessions };
    });
  };

  useEffect(() => {
    let next = Infinity;
    for (const session of state.sessions.values()) {
      next = Math.min(next, session.expiresAt > state.now ? session.expiresAt : session.discardAt);
    }
    if (!Number.isFinite(next)) return;

    const expire = () => {
      const now = Date.now();
      setState((previous) => ({
        now,
        sessions: new Map(Array.from(previous.sessions).filter(([, session]) => session.discardAt > now)),
      }));
    };
    const timer = window.setTimeout(expire, Math.max(0, next - Date.now()));
    document.addEventListener("visibilitychange", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [state]);

  const activeUsers = new Set(Array.from(state.sessions.values())
    .filter((session) => session.conversationId === conversation?.id && session.expiresAt > state.now)
    .map((session) => session.actorId));
  const typingNames = conversation?.members
    .filter(({ userId }) => !blockedByUserId[userId] && activeUsers.has(userId))
    .map(({ displayName }) => displayName) ?? [];

  return { typingNames, applyTypingEvent };
}
