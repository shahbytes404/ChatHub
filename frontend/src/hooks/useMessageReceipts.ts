import {
  useEffect, useEffectEvent, useReducer, useRef,
  type Dispatch, type SetStateAction,
} from "react";
import { RECEIPT_STATES, type ReceiptState } from "../core/constants";
import type { ChatMessage, Conversation, ConversationReadProgress, ReceiptResponse } from "../core/models";
import { chatApi } from "../core/chat-api";
import { loadPendingReceipts, saveReceiptChange } from "../core/pending-receipts";

interface UseMessageReceiptsOptions {
  setMessagesByConversation: Dispatch<SetStateAction<Record<string, ChatMessage[]>>>;
  currentUserId: string | undefined;
  connected: boolean;
  getConversation: (conversationId: string) => Conversation | undefined;
  unreadByConversation: Record<string, number>;
  onReadProgress: (progress: ConversationReadProgress) => void;
}

interface RetryState {
  sending: boolean;
  retryAt: number;
}

const BATCH_DELAY_MS = 120;
const RETRY_DELAY_MS = 2_000;
const MAX_DELIVERY_BATCH = 100;
const receiptStateRank: Record<ReceiptState, number> = {
  [RECEIPT_STATES.SENT]: 0,
  [RECEIPT_STATES.DELIVERED]: 1,
  [RECEIPT_STATES.READ]: 2,
};

function canRetry(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return status === undefined || status >= 500 || status === 408 || status === 429;
}

export function useMessageReceipts({
  setMessagesByConversation,
  currentUserId,
  connected,
  getConversation,
  unreadByConversation,
  onReadProgress,
}: UseMessageReceiptsOptions) {
  const reads = useRef(new Map<string, RetryState & { through: number }>());
  const deliveries = useRef(new Map<string, RetryState & { ids: Set<string> }>());
  const session = useRef<AbortController | null>(null);
  const diskOperations = useRef(0);
  const [revision, wake] = useReducer((value: number) => value + 1, 0);

  useEffect(() => {
    const controller = new AbortController();
    const pendingReads = reads.current;
    const pendingDeliveries = deliveries.current;
    diskOperations.current = currentUserId ? 1 : 0;
    session.current = controller;
    if (currentUserId) {
      void loadPendingReceipts(currentUserId).then((rows) => {
        if (controller.signal.aborted) return;
        for (const row of rows) {
          const read = pendingReads.get(row.conversationId);
          if (row.readThrough > (read?.through ?? 0)) {
            pendingReads.set(row.conversationId, { through: row.readThrough, sending: false, retryAt: 0 });
          }
          if (row.deliveryIds.length) {
            const ids = new Set([...(pendingDeliveries.get(row.conversationId)?.ids ?? []), ...row.deliveryIds]);
            pendingDeliveries.set(row.conversationId, { ids, sending: false, retryAt: 0 });
          }
        }
      }, () => {
        // In-memory retries still work when browser storage is unavailable.
      }).finally(() => {
        if (!controller.signal.aborted) {
          diskOperations.current--;
          wake();
        }
      });
    }
    return () => {
      controller.abort();
      pendingReads.clear();
      pendingDeliveries.clear();
    };
  }, [currentUserId]);

  const persistChange = (conversationId: string, change: Parameters<typeof saveReceiptChange>[2]) => {
    const active = session.current;
    if (!currentUserId || !active || active.signal.aborted) return;

    diskOperations.current++;
    // Commit queued work to storage before the corresponding HTTP requests can start.
    void saveReceiptChange(currentUserId, conversationId, change).catch(() => {}).finally(() => {
      if (!active.signal.aborted) {
        diskOperations.current--;
        wake();
      }
    });
  };

  const queueReadThrough = (conversationId: string, sequence: number) => {
    if (!unreadByConversation[conversationId]) {
      return;
    }
    const member = getConversation(conversationId)?.members.find(({ userId }) => userId === currentUserId);
    const pending = reads.current.get(conversationId);
    if (!member || sequence <= Math.max(member.lastReadSequence, pending?.through ?? 0)) {
      return;
    }
    if (pending) {
      reads.current.set(conversationId, { ...pending, through: sequence });
    } else {
      reads.current.set(conversationId, { through: sequence, sending: false, retryAt: Date.now() + BATCH_DELAY_MS });
    }
    persistChange(conversationId, { kind: "queueRead", through: sequence });
    wake();
  };

  const queueDelivered = (conversationId: string, messageId: string) => {
    const pending = deliveries.current.get(conversationId) ?? {
      ids: new Set<string>(),
      sending: false,
      retryAt: Date.now() + BATCH_DELAY_MS,
    };
    if (!pending.ids.has(messageId)) {
      deliveries.current.set(conversationId, { ...pending, ids: new Set([...pending.ids, messageId]) });
      persistChange(conversationId, { kind: "queueDelivery", messageId });
      wake();
    }
  };

  const applyReceiptEvent = (conversationId: string, receipt: ReceiptResponse) => {
    const nextState = receipt.receiptState;
    if (!nextState) {
      return;
    }
    setMessagesByConversation((state) => {
      const messages = state[conversationId];
      const index = messages?.findIndex((message) => message.id === receipt.messageId) ?? -1;
      if (index === -1 || receiptStateRank[nextState] <= receiptStateRank[messages[index].receiptState ?? RECEIPT_STATES.SENT]) {
        return state;
      }
      const updated = messages.slice();
      updated[index] = { ...updated[index], receiptState: nextState };
      return { ...state, [conversationId]: updated };
    });
  };

  const flush = useEffectEvent(() => {
    const signal = session.current?.signal;
    if (!currentUserId || !signal || signal.aborted || diskOperations.current || !navigator.onLine) {
      return;
    }

    const now = Date.now();
    for (const [conversationId, pending] of reads.current) {
      if (pending.sending || pending.retryAt > now) {
        continue;
      }
      // Read progress can move higher while the earlier request is in flight.
      const sentThrough = pending.through;
      reads.current.set(conversationId, { ...pending, sending: true });
      const settle = (completedThrough: number, retry: boolean) => {
        if (signal.aborted) return;
        const latest = reads.current.get(conversationId);
        if (!latest) return;
        if (!retry) persistChange(conversationId, { kind: "confirmRead", through: completedThrough });
        if (!retry && latest.through <= completedThrough) {
          reads.current.delete(conversationId);
        } else {
          reads.current.set(conversationId, {
            ...latest, sending: false, retryAt: retry ? Date.now() + RETRY_DELAY_MS : 0,
          });
        }
        wake();
      };
      void chatApi.markConversationRead(conversationId, sentThrough, signal).then(
        (progress) => {
          if (signal.aborted) return;
          onReadProgress(progress);
          settle(Math.max(sentThrough, progress.lastReadSequence), false);
        },
        (error: unknown) => settle(sentThrough, canRetry(error)),
      );
    }

    for (const [conversationId, pending] of deliveries.current) {
      if (pending.sending || pending.retryAt > now) {
        continue;
      }
      const batch = Array.from(pending.ids).slice(0, MAX_DELIVERY_BATCH);
      deliveries.current.set(conversationId, { ...pending, sending: true });
      const settle = (retry: boolean) => {
        if (signal.aborted) return;
        const latest = deliveries.current.get(conversationId);
        if (!latest) return;
        const ids = new Set(latest.ids);
        if (!retry) {
          batch.forEach((messageId) => ids.delete(messageId));
          persistChange(conversationId, { kind: "confirmDelivery", messageIds: batch });
        }
        if (!ids.size) {
          deliveries.current.delete(conversationId);
        } else {
          deliveries.current.set(conversationId, {
            ids, sending: false, retryAt: retry ? Date.now() + RETRY_DELAY_MS : 0,
          });
        }
        wake();
      };
      void chatApi.acknowledgeDelivered(conversationId, batch, signal).then(
        () => settle(false),
        (error: unknown) => settle(canRetry(error)),
      );
    }
  });

  const resume = useEffectEvent(() => {
    for (const [id, pending] of reads.current) reads.current.set(id, { ...pending, retryAt: 0 });
    for (const [id, pending] of deliveries.current) deliveries.current.set(id, { ...pending, retryAt: 0 });
    wake();
  });

  useEffect(() => {
    if (connected) resume();
  }, [connected]);

  useEffect(() => {
    const onOnline = () => resume();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  useEffect(() => {
    const pending = [...reads.current.values(), ...deliveries.current.values()].filter((item) => !item.sending);
    if (!pending.length || diskOperations.current || !navigator.onLine) {
      return;
    }
    const retryAt = Math.min(...pending.map((item) => item.retryAt));
    // New events join a pending batch without extending its original send deadline.
    const timer = window.setTimeout(() => flush(), Math.max(0, retryAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [revision]);

  return { applyReceiptEvent, queueDelivered, queueReadThrough };
}
