import { useRef, type Dispatch, type SetStateAction } from "react";
import {
  RECEIPT_STATES,
  RECEIPT_TYPES,
  type ReceiptState,
  type ReceiptType,
} from "../core/constants";
import type { ChatMessage, ReceiptResponse } from "../core/models";
import { chatApi } from "../core/chat-api";

interface UseMessageReceiptsOptions {
  setMessagesByConversation: Dispatch<
    SetStateAction<Record<string, ChatMessage[]>>
  >;
}

const receiptStateRank: Record<ReceiptState, number> = {
  [RECEIPT_STATES.SENT]: 0,
  [RECEIPT_STATES.DELIVERED]: 1,
  [RECEIPT_STATES.READ]: 2,
};

export function useMessageReceipts({
  setMessagesByConversation,
}: UseMessageReceiptsOptions) {
  const applyReceiptEvent = (receipt: ReceiptResponse) => {
    const nextState = receipt.receiptState;
    if (nextState == null) {
      return;
    }

    setMessagesByConversation((state) => {
      for (const [conversationId, messages] of Object.entries(state)) {
        const index = messages.findIndex(
          (message) => message.id === receipt.messageId,
        );
        if (index === -1) {
          continue;
        }

        const message = messages[index];
        const currentState = message.receiptState ?? RECEIPT_STATES.SENT;
        if (receiptStateRank[nextState] <= receiptStateRank[currentState]) {
          return state;
        }

        const updatedMessages = messages.slice();
        updatedMessages[index] = { ...message, receiptState: nextState };
        return { ...state, [conversationId]: updatedMessages };
      }

      return state;
    });
  };

  const acknowledgeReceipt = async (
    conversationId: string,
    messageId: string,
    type: ReceiptType,
  ) => {
    try {
      const receipt = await chatApi.acknowledgeReceipt(
        conversationId,
        messageId,
        type,
      );

      applyReceiptEvent(receipt);
    } catch {}
  };

  return {
    applyReceiptEvent,
    acknowledgeReceipt,
  };
}
