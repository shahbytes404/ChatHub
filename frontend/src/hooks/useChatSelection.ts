import type { Conversation } from "../core/models";

interface UseChatSelectionOptions {
  currentUserId: string | undefined;
  setSelectedConversationId: (conversationId: string | null) => void;
  loadMessages: (conversationId: string) => void | Promise<void>;
  loadBlockStatus: (conversation: Conversation) => void | Promise<void>;
  onClearUnread: (conversationId: string) => void;
}

export function useChatSelection({
  currentUserId,
  setSelectedConversationId,
  loadMessages,
  loadBlockStatus,
  onClearUnread,
}: UseChatSelectionOptions) {
  const selectConversation = async (conversation: Conversation) => {
    setSelectedConversationId(conversation.id);

    const messagesLoaded = loadMessages(conversation.id);
    void loadBlockStatus(conversation);

    onClearUnread(conversation.id);
    await messagesLoaded;
  };

  return {
    selectConversation,
  };
}
