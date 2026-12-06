import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { AuthResponse } from "../core/models";
import { useConversations } from "./useConversations";
import { useChatSelection } from "./useChatSelection";
import { useMessages } from "./useMessages";
import { useUnreadMessages } from "./useUnreadMessages";
import { useChatActions } from "./useChatActions";
import { useBlockStatus } from "./useBlockStatus";
import { useChatRealtime } from "./useChatRealtime";
import { useMessageReceipts } from "./useMessageReceipts";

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
  const catchUpRequest = useRef<AbortController | null>(null);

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

  const { selectConversation } = useChatSelection({
    setSelectedConversationId: (conversationId) => {
      catchUpRequest.current?.abort();
      selectionVersion.current += 1;
      setSelectedConversationId(conversationId);
    },
    loadMessages,
    loadBlockStatus,
  });

  useChatRealtime({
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
  });

  const catchUpOpenConversation = useEffectEvent(async (signal: AbortSignal) => {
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

  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    catchUpRequest.current = controller;
    let retry: number | undefined;
    const run = async () => {
      if (controller.signal.aborted) return;
      const done = await catchUpOpenConversation(controller.signal);
      if (!done && !controller.signal.aborted) retry = window.setTimeout(() => void run(), 2_000);
    };
    void run();
    return () => {
      controller.abort();
      window.clearTimeout(retry);
      catchUpRequest.current = null;
    };
  }, [connected]);

  const selectedConversation = useMemo(
    () =>
      conversations.find(
        (conversation) => conversation.id === selectedConversationId,
      ) ?? null,
    [conversations, selectedConversationId],
  );

  const connectedUsersCount = useMemo(() => {
    if (!currentUserId) {
      return 0;
    }
    const connectedUserIds = new Set<string>();
    conversations.forEach((conversation) => {
      conversation.members
        .filter((member) => member.userId !== currentUserId)
        .forEach((member) => connectedUserIds.add(member.userId));
    });
    return connectedUserIds.size;
  }, [conversations, currentUserId]);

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
    connectedUsersCount,
    unreadByConversation,
    queueReadThrough,
    blockedByUserId,
    sendMessage,
    deleteConversation,
    executePickedUser,
    renameGroup,
    removeGroupMember,
    blockUser,
    unblockUser,
  };
}
