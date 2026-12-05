import type { ChatMessage, Conversation } from "../core/models";

export function mergeLocalReadProgress(
  converstaion: Conversation,
  existingConv: Conversation | undefined,
  currentUserId: string | undefined,
): Conversation {
  if (!currentUserId || !existingConv) {
    return converstaion;
  }

  const existingMember = existingConv.members.find(
    (member) => member.userId === currentUserId,
  );

  if (!existingMember) {
    return converstaion;
  }

  const incomingRead = converstaion.members.find((member) => member.userId === currentUserId)?.lastReadSequence ?? 0;
  // A list request can finish after a newer private read-progress event.
  const snapshot = existingMember.lastReadSequence > incomingRead ? existingConv : converstaion;
  return {
    ...converstaion,
    // Shared conversation events can omit the viewer's unread count.
    unreadCount: snapshot.unreadCount ?? existingConv.unreadCount,
    unreadThroughSequence:
      snapshot.unreadThroughSequence ?? existingConv.unreadThroughSequence,
    members: converstaion.members.map((member) =>
      member.userId === currentUserId
        ? {
            ...member,
            lastReadSequence: Math.max(
              member.lastReadSequence,
              existingMember.lastReadSequence,
            ),
          }
        : member,
    ),
  };
}

export const getConversationTitle = (
  conversation: Conversation,
  currentUserId: string | undefined,
) => {
  if (conversation.type === "GROUP" && conversation.title) {
    return conversation.title;
  }

  // for groups, use "," otherwise one for direct
  return conversation.members
    .filter((member) => member.userId !== currentUserId)
    .map((member) => member.displayName)
    .join(", ");
};

export function calculateUnreadCount(
  conversation: Conversation | undefined,
  messages: ChatMessage[],
  currentUserId: string | undefined,
): number {
  if (!conversation || !currentUserId) {
    return 0;
  }

  const myself = conversation.members.find(
    (member) => member.userId === currentUserId,
  );

  if (!myself) {
    return 0;
  }

  const readThrough = Math.max(
    myself.lastReadSequence,
    myself.hiddenAfterSequence ?? 0,
  );
  // Use the server's sequence cutoff to count overlapping live events only once.
  const countedThrough = conversation.unreadThroughSequence ?? 0;
  const initialCount = countedThrough > readThrough ? conversation.unreadCount ?? 0 : 0;
  const liveAfter = Math.max(countedThrough, readThrough);
  const liveCount = messages.filter(
    (message) => message.senderId !== currentUserId && message.sequenceNumber > liveAfter,
  ).length;
  return initialCount + liveCount;
}

export function getOtherMember(
  conversation: Conversation | null | undefined,
  currentUserId: string | undefined,
) {
  if (!conversation || conversation.type !== "DIRECT" || !currentUserId) {
    return undefined;
  }

  return conversation.members.find((member) => member.userId !== currentUserId);
}

export function isConversationBlocked(
  conversation: Conversation | null,
  currentUserId: string | undefined,
  blockedByUserId: Record<string, boolean>,
): boolean {
  const otherUserId = conversation
    ? getOtherMember(conversation, currentUserId)?.userId
    : undefined;

  return otherUserId ? !!blockedByUserId[otherUserId] : false;
}
