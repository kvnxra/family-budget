import type { ApiTransactionRecord } from '../types/budget';
import type { ApiSettingsResponse } from './api';

const DB_NAME = 'family-budget-keystore';
const DB_VERSION = 2;
const KEYS_STORE_NAME = 'keys';
const CACHE_STORE_NAME = 'cache';
const VAULT_KEY_ID = 'vault_key';
const SNAPSHOT_CACHE_ID = 'latest_snapshot';

/** Запись с криптоключом и солью, сохраняемая в IndexedDB или памяти сессии. */
export interface StoredVaultKey {
  key: CryptoKey;
  salt: string;
}

/** Локальный сырой зашифрованный снимок последнего ответа сервера. */
export interface EncryptedSnapshot {
  kdfSalt: string;
  settingsEnvelope: ApiSettingsResponse | null;
  transactions: ApiTransactionRecord[];
}

let memoryKeyFallback: StoredVaultKey | null = null;
let memorySnapshotFallback: EncryptedSnapshot | null = null;

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let factory: IDBFactory | undefined;
    try {
      factory = globalThis.indexedDB;
    } catch (error) {
      reject(error);
      return;
    }

    if (!factory) {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KEYS_STORE_NAME)) {
        db.createObjectStore(KEYS_STORE_NAME);
      }
      if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) {
        db.createObjectStore(CACHE_STORE_NAME);
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };

    request.onblocked = () => {
      reject(new Error('IndexedDB open request is blocked'));
    };
  });
}

async function runStoreTransaction<T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openKeystoreDb();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      db.close();
      fn();
    };

    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const request = operation(store);

      request.onerror = () => {
        finish(() => reject(request.error ?? new Error('IndexedDB request failed')));
      };

      tx.oncomplete = () => {
        finish(() => resolve(request.result));
      };

      tx.onerror = () => {
        finish(() => reject(tx.error ?? new Error('IndexedDB transaction failed')));
      };

      tx.onabort = () => {
        finish(() => reject(tx.error ?? new Error('IndexedDB transaction aborted')));
      };
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

function isStoredVaultKey(value: unknown): value is StoredVaultKey {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<StoredVaultKey>;
  return typeof candidate.salt === 'string' && candidate.key !== undefined;
}

function isEncryptedSnapshot(value: unknown): value is EncryptedSnapshot {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<EncryptedSnapshot>;
  return (
    typeof candidate.kdfSalt === 'string' &&
    Array.isArray(candidate.transactions) &&
    candidate.settingsEnvelope !== undefined
  );
}

/** Сохраняет неизвлекаемый `CryptoKey` и соль в IndexedDB; при отказе хранит их в памяти сессии. */
export async function saveVaultKey(key: CryptoKey, salt: string): Promise<void> {
  const record: StoredVaultKey = { key, salt };
  try {
    await runStoreTransaction(KEYS_STORE_NAME, 'readwrite', (store) =>
      store.put(record, VAULT_KEY_ID),
    );
    memoryKeyFallback = null;
  } catch {
    memoryKeyFallback = record;
  }
}

/** Загружает `CryptoKey` и соль из IndexedDB или резервного хранилища текущей сессии. */
export async function loadVaultKey(): Promise<StoredVaultKey | null> {
  try {
    const result = await runStoreTransaction<unknown>(KEYS_STORE_NAME, 'readonly', (store) =>
      store.get(VAULT_KEY_ID),
    );
    if (isStoredVaultKey(result)) {
      return result;
    }
    return memoryKeyFallback;
  } catch {
    return memoryKeyFallback;
  }
}

/** Сохраняет сырой зашифрованный снимок сервера в IndexedDB или памяти сессии. */
export async function saveEncryptedSnapshot(snapshot: EncryptedSnapshot): Promise<void> {
  try {
    await runStoreTransaction(CACHE_STORE_NAME, 'readwrite', (store) =>
      store.put(snapshot, SNAPSHOT_CACHE_ID),
    );
    memorySnapshotFallback = null;
  } catch {
    memorySnapshotFallback = snapshot;
  }
}

/** Загружает последний зашифрованный снимок из IndexedDB или памяти сессии. */
export async function loadEncryptedSnapshot(): Promise<EncryptedSnapshot | null> {
  try {
    const result = await runStoreTransaction<unknown>(
      CACHE_STORE_NAME,
      'readonly',
      (store) => store.get(SNAPSHOT_CACHE_ID),
    );
    if (isEncryptedSnapshot(result)) {
      return result;
    }
    return memorySnapshotFallback;
  } catch {
    return memorySnapshotFallback;
  }
}

/** Очищает локальный зашифрованный снимок в IndexedDB и памяти сессии. */
export async function clearEncryptedSnapshot(): Promise<void> {
  memorySnapshotFallback = null;
  try {
    await runStoreTransaction(CACHE_STORE_NAME, 'readwrite', (store) =>
      store.delete(SNAPSHOT_CACHE_ID),
    );
  } catch {
    // При недоступном IndexedDB достаточно очистки памяти сессии.
  }
}

/** Удаляет сохраненный ключ и зашифрованный кеш из IndexedDB и памяти сессии. */
export async function clearVaultKey(): Promise<void> {
  memoryKeyFallback = null;
  try {
    await runStoreTransaction(KEYS_STORE_NAME, 'readwrite', (store) =>
      store.delete(VAULT_KEY_ID),
    );
  } catch {
    // При недоступном IndexedDB достаточно очистки памяти сессии.
  }
  await clearEncryptedSnapshot();
}
