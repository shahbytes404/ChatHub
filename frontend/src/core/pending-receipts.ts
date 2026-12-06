interface PendingReceipts {
  userId: string;
  conversationId: string;
  readThrough: number;
  deliveryIds: string[];
}

type ReceiptChange =
  | { kind: "queueRead"; through: number }
  | { kind: "confirmRead"; through: number }
  | { kind: "queueDelivery"; messageId: string }
  | { kind: "confirmDelivery"; messageIds: string[] };

const storeName = "pending";
let databasePromise: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (!databasePromise) {
    databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("chathub-receipts", 1);
      request.onupgradeneeded = () => {
        const table = request.result.createObjectStore(storeName, {
          keyPath: ["userId", "conversationId"],
        });
        table.createIndex("userId", "userId");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

export async function loadPendingReceipts(userId: string) {
  const database = await openDatabase();
  return new Promise<PendingReceipts[]>((resolve, reject) => {
    const request = database.transaction(storeName).objectStore(storeName).index("userId").getAll(userId);
    request.onsuccess = () => resolve(request.result as PendingReceipts[]);
    request.onerror = () => reject(request.error);
  });
}

export async function saveReceiptChange(userId: string, conversationId: string, change: ReceiptChange) {
  const database = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    // Read and change the row in one transaction so two tabs cannot overwrite each other's work.
    const transaction = database.transaction(storeName, "readwrite");
    const table = transaction.objectStore(storeName);
    const key = [userId, conversationId];
    const request = table.get(key);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    request.onsuccess = () => {
      const row: PendingReceipts = request.result ?? {
        userId, conversationId, readThrough: 0, deliveryIds: [],
      };
      switch (change.kind) {
        case "queueRead":
          row.readThrough = Math.max(row.readThrough, change.through);
          break;
        case "confirmRead":
          if (row.readThrough <= change.through) row.readThrough = 0;
          break;
        case "queueDelivery":
          if (!row.deliveryIds.includes(change.messageId)) row.deliveryIds.push(change.messageId);
          break;
        case "confirmDelivery": {
          const confirmed = new Set(change.messageIds);
          row.deliveryIds = row.deliveryIds.filter((id) => !confirmed.has(id));
          break;
        }
      }

      if (row.readThrough || row.deliveryIds.length) table.put(row);
      else table.delete(key);
    };
  });
}
