import { useMemo, useRef, useState } from "react";
import type { AuthResponse } from "../core/models";
import { useConversations } from "./useConversations";
import { useChatSelection } from "./useChatSelection";
import { useMessages } from "./useMessages";
import { useUnreadMessages } from "./useUnreadMessages";
import { useChatActions } from "./useChatActions";
import { useBlockStatus } from "./useBlockStatus";
import { useChatRealtime } from "./useChatRealtime";
import { useMessageReceipts } from "./useMessageReceipts";
import { useContactPresence } from "./useContactPresence";
import { useTypingIndicators } from "./useTypingIndicators";
import { useTypingPublisher } from "./useTypingPublisher";
import { useReconnectCatchUp } from "./useReconnectCatchUp";
import { isConversationBlocked } from "../utils/conversation-utils";
import { getChatStatus } from "../utils/presence-utils";

interface UseChatWorkspaceOptions {
  accessToken: AuthResponse["accessToken"];
  currentUserId: AuthResponse["userId"];
  onError: (message: string) => void;
}

export function useChatWorkspace({
  accessToken,
  currentUserId,
  onError,
}: UseChatWorkspaceOptions) {
  const [connected, setConnected] = useState(false);
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(null);
  const selectionVersion = useRef(0);

  const {
    conversations,
    getConversation,
    loadConversations,
    updateConversationPreview,
    upsertConversations,
    removeConversation,
    applyReadProgress,
  } = useConversations({ currentUserId, onError });

  const { blockedByUserId, loadBlockStatus, updateBlockedState } =
    useBlockStatus(currentUserId);
  const { presenceByUser, onlineCount, totalContacts } = useContactPresence(
    conversations, currentUserId, connected, blockedByUserId,
  );
  const selectedConversation = useMemo(
    () => conversations.find(({ id }) => id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );
  const { typingNames, applyTypingEvent } = useTypingIndicators(selectedConversation, currentUserId, blockedByUserId);
  const blockedByMe = isConversationBlocked(selectedConversation, currentUserId, blockedByUserId);
  const chatStatus = getChatStatus(selectedConversation, currentUserId, presenceByUser, typingNames, blockedByMe);

  const {
    messagesByConversation,
    setMessagesByConversation,
    selectedMessages,
    historyControls,
    loadMessages,
    catchUpConversation,
    appendMessage,
    removeConversationMessages,
  } = useMessages({
    getConversation,
    onUpdateConversationPreview: updateConversationPreview,
    currentUserId,
    selectedConversationId,
    onError,
  });

  const unreadByConversation = useUnreadMessages({
    currentUserId,
    conversations,
    messagesByConversation,
  });

  const { queueDelivered, applyReceiptEvent, queueReadThrough } =
    useMessageReceipts({
      setMessagesByConversation,
      currentUserId,
      connected,
      getConversation,
      unreadByConversation,
      onReadProgress: applyReadProgress,
    });

  const { publishTyping } = useChatRealtime({
    accessToken,
    setConnected,
    appendMessage,
    conversations,
    loadConversations,
    removeConversation,
    upsertConversation: upsertConversations,
    currentUserId,
    applyReceiptEvent,
    queueDelivered,
    applyReadProgress,
    applyTypingEvent,
  });
  const onTypingChange = useTypingPublisher(selectedConversationId, connected, publishTyping);

  const cancelCatchUp = useReconnectCatchUp(connected, async (signal) => {
    if (!selectedConversationId) return true;
    const conversationId = selectedConversationId;
    const cachedIds = new Set(messagesByConversation[conversationId]?.map((message) => message.id));
    const recovered = await catchUpConversation(conversationId, signal);
    if (signal.aborted) return true;
    if (!recovered) return false;

    for (const message of recovered) {
      if (message.type === "TEXT" && message.senderId !== currentUserId && !cachedIds.has(message.id)) {
        queueDelivered(conversationId, message.id);
      }
    }
    return true;
  });

  const { selectConversation } = useChatSelection({
    setSelectedConversationId: (conversationId) => {
      cancelCatchUp();
      selectionVersion.current += 1;
      setSelectedConversationId(conversationId);
    },
    loadMessages,
    loadBlockStatus,
  });

  const {
    sendMessage: sendChatMessage,
    deleteConversation,
    handlePickedUser: executePickedUser,
    renameGroup,
    removeGroupMember,
    blockUser,
    unblockUser,
  } = useChatActions({
    currentUserId,
    selectedConversation,
    conversations,
    upsertConversation: upsertConversations,
    selectConversation,
    appendMessage,
    onBlockedStateChange: updateBlockedState,
    removeConversation,
    removeConversationMessages,
    onError,
  });

  const sendMessage = async (content: string) => {
    const version = selectionVersion.current;
    const message = await sendChatMessage(content);
    return selectionVersion.current === version ? message : undefined;
  };

  return {
    conversations,
    getConversation,
    selectedConversation,
    selectedConversationId,
    selectedMessages,
    historyControls,
    selectConversation,
    onlineCount,
    totalContacts,
    chatStatus,
    onTypingChange,
    unreadByConversation,
    queueReadThrough,
    blockedByMe,
    sendMessage,
    deleteConversation,
    executePickedUser,
    renameGroup,
    removeGroupMember,
    blockUser,
    unblockUser,
  };
}
