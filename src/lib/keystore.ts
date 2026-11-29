const DB_NAME = 'family-budget-keystore';
const DB_VERSION = 1;
const STORE_NAME = 'keys';
const VAULT_KEY_ID = 'vault_key';

/** Запись с криптоключом и солью, сохраняемая в IndexedDB или памяти сессии. */
export interface StoredVaultKey {
  key: CryptoKey;
  salt: string;
}

let memoryFallback: StoredVaultKey | null = null;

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
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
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
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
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

/** Сохраняет неизвлекаемый `CryptoKey` и соль в IndexedDB; при отказе хранит их в памяти сессии. */
export async function saveVaultKey(key: CryptoKey, salt: string): Promise<void> {
  const record: StoredVaultKey = { key, salt };
  try {
    await runStoreTransaction('readwrite', (store) => store.put(record, VAULT_KEY_ID));
    memoryFallback = null;
  } catch {
    memoryFallback = record;
  }
}

/** Загружает `CryptoKey` и соль из IndexedDB или резервного хранилища текущей сессии. */
export async function loadVaultKey(): Promise<StoredVaultKey | null> {
  try {
    const result = await runStoreTransaction<unknown>('readonly', (store) =>
      store.get(VAULT_KEY_ID),
    );
    if (isStoredVaultKey(result)) {
      return result;
    }
    return memoryFallback;
  } catch {
    return memoryFallback;
  }
}

/** Удаляет сохраненный ключ из IndexedDB и памяти сессии. */
export async function clearVaultKey(): Promise<void> {
  memoryFallback = null;
  try {
    await runStoreTransaction('readwrite', (store) => store.delete(VAULT_KEY_ID));
  } catch {
    // При недоступном IndexedDB достаточно очистки памяти сессии.
  }
}
