import { useState } from "react";
import { getOtherMember } from "../utils/conversation-utils";
import { chatApi } from "../core/chat-api";
import type { Conversation } from "../core/models";

export function useBlockStatus(currentUserId: string | undefined) {
  const [blockedByUserId, setBlockedByUserId] = useState<
    Record<string, boolean>
  >({});

  const loadBlockStatus = async (conversation: Conversation) => {
    const otherUserId = getOtherMember(conversation, currentUserId)?.userId;

    if (!otherUserId) {
      return;
    }

    try {
      const status = await chatApi.blockStatus(otherUserId);

      setBlockedByUserId((state) => ({
        ...state,
        [otherUserId]: status.blockedByMe,
      }));
    } catch {
      // Background block-status loading failures are intentionally ignored.
    }
  };

  const updateBlockedState = (userId: string, blocked: boolean) => {
    setBlockedByUserId((state) => ({
      ...state,
      [userId]: blocked,
    }));
  };

  const clearBlockStatus = () => {
    setBlockedByUserId({});
  };

  return {
    blockedByUserId,
    loadBlockStatus,
    updateBlockedState,
    clearBlockStatus,
  };
}
