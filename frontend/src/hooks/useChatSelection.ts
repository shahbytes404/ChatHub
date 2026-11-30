import type { Conversation } from "../core/models";

interface UseChatSelectionOptions {
  currentUserId: string | undefined;
  setSelectedConversationId: (conversationId: string | null) => void;
  loadMessages: (conversationId: string) => void | Promise<void>;
  loadBlockStatus: (conversation: Conversation) => void | Promise<void>;
}

export function useChatSelection({
  currentUserId,
  setSelectedConversationId,
  loadMessages,
  loadBlockStatus,
}: UseChatSelectionOptions) {
  const selectConversation = async (conversation: Conversation) => {
    setSelectedConversationId(conversation.id);

    void loadMessages(conversation.id);
    void loadBlockStatus(conversation);
  };

  return {
    selectConversation,
  };
}
