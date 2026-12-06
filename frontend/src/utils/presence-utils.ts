import type { Conversation, Presence } from "../core/models";
import { getOtherMember } from "./conversation-utils";
import { formatShortTime } from "./utils";

export interface ChatStatus {
  text: string;
  active: boolean;
}

export function getChatStatus(
  conversation: Conversation | null,
  currentUserId: string,
  presence: ReadonlyMap<string, Presence>,
  typingNames: readonly string[],
  blockedByMe: boolean,
): ChatStatus | null {
  if (!conversation || (conversation.type === "DIRECT" && blockedByMe)) return null;
  if (typingNames.length) {
    return { text: `${typingNames.join(", ")} ${typingNames.length === 1 ? "is" : "are"} typing…`, active: true };
  }

  if (conversation.type === "GROUP") {
    const online = conversation.members.filter(({ userId }) => userId !== currentUserId && presence.get(userId)?.online);
    return online.length
      ? { text: `${online.map(({ displayName }) => displayName).join(", ")} online`, active: true }
      : { text: `${conversation.members.length} members`, active: false };
  }

  const other = getOtherMember(conversation, currentUserId);
  const status = other && presence.get(other.userId);
  if (!status) return null;
  if (status.online) return { text: "Online", active: true };
  if (!status.lastSeenAt) return { text: "Offline", active: false };

  const date = new Date(status.lastSeenAt);
  const day = date.toDateString() === new Date().toDateString()
    ? "today"
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return { text: `Last seen ${day} at ${formatShortTime(status.lastSeenAt)}`, active: false };
}
