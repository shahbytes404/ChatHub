import { useMemo } from "react";
import type { ChatMessage, Conversation } from "../core/models";
import { calculateUnreadCount } from "../utils/conversation-utils";

interface UseUnreadMessagesOptions {
  currentUserId: string | undefined;

  conversations: Conversation[];
  messagesByConversation: Record<string, ChatMessage[]>;
}

export function useUnreadMessages({
  currentUserId,
  conversations,
  messagesByConversation,
}: UseUnreadMessagesOptions) {
  return useMemo(
    () => Object.fromEntries(conversations.map((conversation) => [
      conversation.id,
      calculateUnreadCount(
        conversation,
        messagesByConversation[conversation.id] ?? [],
        currentUserId,
      ),
    ])),
    [conversations, messagesByConversation, currentUserId],
  );
}
