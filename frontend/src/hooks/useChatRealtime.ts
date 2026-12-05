import {
  useEffect,
  useEffectEvent,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import type {
  ChatMessage,
  Conversation,
  RealtimeEvent,
  ReceiptResponse,
} from "../core/models";
import { RealtimeClient } from "../core/realtime-client";
import {
  REALTIME_EVENTS,
  RECEIPT_TYPES,
  type ReceiptType,
} from "../core/constants";

interface UseChatRealtimeOptions {
  accessToken: string | undefined;
  setConnected: Dispatch<SetStateAction<boolean>>;
  conversations: Conversation[];
  selectedConversationId: string | null;
  loadConversations: () => void | Promise<Conversation[] | undefined>;
  upsertConversation: (conversation: Conversation) => void;
  removeConversation: (conversationId: string) => void;
  selectConversation: (conversation: Conversation) => void;
  appendMessage: (message: ChatMessage, conversation?: Conversation) => boolean;
  setUnreadByConversation: Dispatch<SetStateAction<Record<string, number>>>;
  currentUserId: string | undefined;
  acknowledgeReceipt: (
    conversationId: string,
    messageId: string,
    type: ReceiptType,
  ) => void | Promise<void>;
  applyReceiptEvent: (receipt: ReceiptResponse) => void;
}

export function useChatRealtime({
  accessToken,
  setConnected,
  appendMessage,
  conversations,
  loadConversations,
  selectedConversationId,
  setUnreadByConversation,
  currentUserId,
  upsertConversation,
  selectConversation,
  removeConversation,
  acknowledgeReceipt,
  applyReceiptEvent,
}: UseChatRealtimeOptions) {
  const realtimeRef = useRef<RealtimeClient | null>(null);

  // Read the current selection when the message is ready to append.
  const appendRealtimeMessage = useEffectEvent(
    (message: ChatMessage, conversation: Conversation) => {
      const added = appendMessage(message, conversation);
      const isIncoming = message.senderId !== currentUserId;

      if (added && message.type === "TEXT" && isIncoming) {
        void acknowledgeReceipt(
          message.conversationId,
          message.id,
          RECEIPT_TYPES.DELIVERED,
        );
      }

      if (
        added &&
        isIncoming &&
        message.conversationId !== selectedConversationId
      ) {
        setUnreadByConversation((state) => ({
          ...state,
          [message.conversationId]: (state[message.conversationId] ?? 0) + 1,
        }));
      }
    },
  );

  const handleMessageCreated = useEffectEvent(async (event: RealtimeEvent) => {
    if (!event.payload) {
      return;
    }

    const message = event.payload as ChatMessage;
    let conversation = conversations.find(
      (item) => item.id === message.conversationId,
    );

    if (!conversation) {
      const realtime = realtimeRef.current;
      const loaded = await loadConversations();

      if (realtimeRef.current !== realtime) {
        return;
      }

      conversation = loaded?.find((item) => item.id === message.conversationId);

      if (!conversation) {
        return;
      }
    }

    appendRealtimeMessage(message, conversation);
  });

  const handleMessageReceipt = async (event: RealtimeEvent) => {
    if (!event?.payload) {
      return;
    }
    applyReceiptEvent(event.payload as ReceiptResponse);
    return;
  };

  const handleConversationCreated = async (event: RealtimeEvent) => {
    if (!event?.payload) {
      return;
    }
  };

  const handleConversationUpdated = async (event: RealtimeEvent) => {
    if (!event?.payload) {
      return;
    }

    const conversation = event.payload as Conversation;

    upsertConversation(conversation);

    return;
  };

  const handleConversationRemoved = async (event: RealtimeEvent) => {
    const payload = event.payload as {
      conversationId: string;
    };

    removeConversation(payload.conversationId || event.conversationId);

    return;
  };

  const handleTypingRealtimeEvent = async (event: RealtimeEvent) => {};

  // Main dispatcher
  const handleRealtimeEvent = useEffectEvent(async (event: RealtimeEvent) => {
    switch (event.type) {
      case REALTIME_EVENTS.MESSAGE_CREATED:
        await handleMessageCreated(event);
        break;

      case REALTIME_EVENTS.MESSAGE_DELIVERED:
      case REALTIME_EVENTS.MESSAGE_READ:
        handleMessageReceipt(event);
        break;

      case REALTIME_EVENTS.CONVERSATION_CREATED:
        handleConversationCreated(event);
        break;

      case REALTIME_EVENTS.CONVERSATION_UPDATED:
        handleConversationUpdated(event);
        break;

      case REALTIME_EVENTS.CONVERSATION_REMOVED:
        handleConversationRemoved(event);
        break;

      case REALTIME_EVENTS.TYPING_STARTED:
      case REALTIME_EVENTS.TYPING_STOPPED:
        handleTypingRealtimeEvent(event);
        break;
    }
  });

  useEffect(() => {
    if (!accessToken) {
      return;
    }

    const realtime = new RealtimeClient();

    realtimeRef.current = realtime;

    realtime.connect(
      accessToken,
      (event) => {
        if (realtimeRef.current === realtime) {
          void handleRealtimeEvent(event);
        }
      },
      setConnected,
    );

    return () => {
      realtime.disconnect();
      realtimeRef.current = null;
    };
  }, [accessToken, setConnected]);

  return {
    realtimeRef,
  };
}
