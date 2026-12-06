import { useEffect, useMemo, useState } from "react";
import { chatApi } from "../core/chat-api";
import type { Conversation, Presence } from "../core/models";

const REFRESH_MS = 15_000;
const emptyPresence: ReadonlyMap<string, Presence> = new Map();

export function useContactPresence(
  conversations: Conversation[],
  currentUserId: string,
  connected: boolean,
  blockedByUserId: Record<string, boolean>,
) {
  const contacts = useMemo(() => Array.from(new Set(conversations.flatMap(({ members }) =>
    members.filter(({ userId }) => userId !== currentUserId).map(({ userId }) => userId),
  ))).sort(), [conversations, currentUserId]);
  const key = JSON.stringify([currentUserId, contacts, contacts.filter((id) => blockedByUserId[id])]);
  const hasContacts = contacts.length > 0;
  const [snapshot, setSnapshot] = useState<{ key: string; contacts: Map<string, Presence> } | null>(null);

  useEffect(() => {
    if (!hasContacts) {
      return;
    }
    let pending: AbortController | undefined;
    const refresh = async () => {
      if (pending || document.visibilityState !== "visible") {
        return;
      }
      const request = new AbortController();
      pending = request;
      try {
        const peers = await chatApi.contactPresence(request.signal);
        if (!request.signal.aborted) {
          setSnapshot({ key, contacts: new Map(peers.map((peer) => [peer.userId, peer])) });
        }
      } catch {
        if (!request.signal.aborted) setSnapshot(null);
      } finally {
        pending = undefined;
      }
    };

    // Poll one shared snapshot for the sidebar and chat header, including after reconnect.
    void refresh();
    const interval = window.setInterval(() => void refresh(), REFRESH_MS);
    const onVisibility = () => void refresh();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      pending?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [connected, hasContacts, key]);

  const available = snapshot?.key === key;
  const presenceByUser = available ? snapshot.contacts : emptyPresence;
  const onlineCount = !hasContacts
    ? 0
    : available ? contacts.filter((id) => presenceByUser.get(id)?.online).length : null;

  return { presenceByUser, onlineCount, totalContacts: contacts.length };
}
