import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  createTransaction,
  deleteTransaction,
  getSettings,
  getVault,
  initVault,
  listTransactions,
  putSettings,
} from '../lib/api';
import {
  DecryptionError,
  decryptPayload,
  deriveKey,
  encryptPayload,
  generateSalt,
} from '../lib/crypto';
import {
  clearEncryptedSnapshot,
  clearVaultKey,
  loadEncryptedSnapshot,
  loadVaultKey,
  saveEncryptedSnapshot,
  saveVaultKey,
  type EncryptedSnapshot,
} from '../lib/keystore';
import { initTelegramWebApp, triggerHapticNotification } from '../lib/telegram';
import type {
  ApiTransactionRecord,
  BudgetCategory,
  BudgetSettingsPayload,
  DecryptedTransaction,
  TransactionPayload,
} from '../types/budget';

export type BudgetStatus =
  | 'loading'
  | 'setup'
  | 'unlock'
  | 'ready'
  | 'forbidden'
  | 'error';

export const DEFAULT_CATEGORIES: BudgetCategory[] = [
  { id: 'groceries', label: 'Продукты', icon: 'groceries' },
  { id: 'home', label: 'Дом и ЖКХ', icon: 'home' },
  { id: 'transport', label: 'Транспорт', icon: 'transport' },
  { id: 'pharmacy', label: 'Аптека', icon: 'pharmacy' },
  { id: 'clothes', label: 'Одежда', icon: 'clothes' },
  { id: 'cafe', label: 'Кафе', icon: 'cafe' },
  { id: 'other', label: 'Разное', icon: 'other' },
];

const DEFAULT_SETTINGS: BudgetSettingsPayload = {
  monthlyLimit: 0,
  categories: DEFAULT_CATEGORIES,
};

async function decryptRecords(
  key: CryptoKey,
  records: ApiTransactionRecord[],
): Promise<DecryptedTransaction[]> {
  return Promise.all(
    records.map(async (record) => {
      const payload = await decryptPayload<TransactionPayload>(key, record);
      return {
        ...payload,
        id: record.id,
        author_tg_id: record.author_tg_id,
        created_at: record.created_at,
      };
    }),
  );
}

async function decryptSnapshot(
  key: CryptoKey,
  snapshot: EncryptedSnapshot,
): Promise<{
  nextSettings: BudgetSettingsPayload;
  decryptedTransactions: DecryptedTransaction[];
}> {
  const nextSettings = snapshot.settingsEnvelope
    ? await decryptPayload<BudgetSettingsPayload>(key, snapshot.settingsEnvelope)
    : DEFAULT_SETTINGS;

  const decryptedTransactions = await decryptRecords(key, snapshot.transactions);
  return { nextSettings, decryptedTransactions };
}

function sortByCreatedDesc(items: DecryptedTransaction[]): DecryptedTransaction[] {
  return [...items].sort((a, b) =>
    a.created_at > b.created_at ? -1 : a.created_at < b.created_at ? 1 : 0,
  );
}

export interface SetupOptions {
  holdScreen?: boolean;
}

export interface UseBudgetResult {
  status: BudgetStatus;
  busy: boolean;
  isSyncing: boolean;
  errorMessage: string | null;
  settings: BudgetSettingsPayload;
  transactions: DecryptedTransaction[];
  setup: (
    passphrase: string,
    monthlyLimitKopecks: number,
    options?: SetupOptions,
  ) => Promise<boolean>;
  completeSetup: () => void;
  unlock: (passphrase: string) => Promise<void>;
  addTransaction: (payload: TransactionPayload) => Promise<void>;
  removeTransaction: (id: string) => Promise<void>;
  saveSettings: (nextSettings: BudgetSettingsPayload) => Promise<void>;
  refresh: () => Promise<void>;
  lockVault: () => Promise<void>;
  retryBootstrap: () => void;
}

/** Управляет жизненным циклом ключа, шифрованием и синхронизацией бюджета с сервером. */
export function useBudget(): UseBudgetResult {
  const [status, setStatus] = useState<BudgetStatus>('loading');
  const [busy, setBusy] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [settings, setSettings] = useState<BudgetSettingsPayload>(DEFAULT_SETTINGS);
  const [transactions, setTransactions] = useState<DecryptedTransaction[]>([]);
  const [bootstrapTick, setBootstrapTick] = useState(0);

  const vaultKeyRef = useRef<CryptoKey | null>(null);
  const kdfSaltRef = useRef<string | null>(null);
  const snapshotRef = useRef<EncryptedSnapshot | null>(null);

  const fetchAndDecryptAll = useCallback(async (key: CryptoKey, kdfSalt: string) => {
    const [encryptedSettings, records] = await Promise.all([
      getSettings(),
      listTransactions(),
    ]);

    const snapshot: EncryptedSnapshot = {
      kdfSalt,
      settingsEnvelope: encryptedSettings,
      transactions: records,
    };
    const decrypted = await decryptSnapshot(key, snapshot);
    await saveEncryptedSnapshot(snapshot);
    snapshotRef.current = snapshot;
    return decrypted;
  }, []);

  const applyServerError = useCallback((error: unknown, fallbackMessage: string) => {
    if (error instanceof ApiError && error.status === 403) {
      setStatus('forbidden');
      setErrorMessage(error.message);
      return;
    }
    if (error instanceof ApiError) {
      setStatus('error');
      setErrorMessage(error.message);
      return;
    }
    setStatus('error');
    setErrorMessage(fallbackMessage);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      setStatus('loading');
      setIsSyncing(false);
      setErrorMessage(null);
      initTelegramWebApp();

      let renderedFromCache = false;

      try {
        const [saved, cachedSnapshot] = await Promise.all([
          loadVaultKey(),
          loadEncryptedSnapshot(),
        ]);
        if (cancelled) {
          return;
        }

        if (saved && cachedSnapshot && saved.salt === cachedSnapshot.kdfSalt) {
          try {
            const cached = await decryptSnapshot(saved.key, cachedSnapshot);
            if (cancelled) {
              return;
            }
            vaultKeyRef.current = saved.key;
            kdfSaltRef.current = saved.salt;
            snapshotRef.current = cachedSnapshot;
            setSettings(cached.nextSettings);
            setTransactions(cached.decryptedTransactions);
            setStatus('ready');
            setIsSyncing(true);
            renderedFromCache = true;
          } catch (cacheError) {
            if (cacheError instanceof DecryptionError) {
              await clearEncryptedSnapshot();
            }
          }
        }

        const vault = await getVault();
        if (cancelled) {
          return;
        }

        if (!vault.initialized || !vault.kdfSalt) {
          await clearVaultKey();
          if (cancelled) {
            return;
          }
          vaultKeyRef.current = null;
          kdfSaltRef.current = null;
          snapshotRef.current = null;
          setSettings(DEFAULT_SETTINGS);
          setTransactions([]);
          setIsSyncing(false);
          setStatus('setup');
          return;
        }

        kdfSaltRef.current = vault.kdfSalt;

        if (saved && saved.salt === vault.kdfSalt) {
          try {
            const { nextSettings, decryptedTransactions } = await fetchAndDecryptAll(
              saved.key,
              vault.kdfSalt,
            );
            if (cancelled) {
              return;
            }
            vaultKeyRef.current = saved.key;
            setSettings(nextSettings);
            setTransactions(decryptedTransactions);
            setIsSyncing(false);
            setStatus('ready');
            return;
          } catch (error) {
            if (cancelled) {
              return;
            }
            if (error instanceof DecryptionError) {
              await clearVaultKey();
              vaultKeyRef.current = null;
              snapshotRef.current = null;
              setIsSyncing(false);
              setErrorMessage('Сохраненный ключ не подходит, введите семейную фразу заново');
              setStatus('unlock');
              return;
            }
            throw error;
          }
        }

        if (renderedFromCache) {
          await clearVaultKey();
          vaultKeyRef.current = null;
          snapshotRef.current = null;
        }
        setIsSyncing(false);
        setStatus('unlock');
      } catch (error) {
        if (cancelled) {
          return;
        }
        setIsSyncing(false);
        if (renderedFromCache) {
          if (error instanceof ApiError && error.status === 403) {
            setStatus('forbidden');
          }
          setErrorMessage(
            error instanceof Error ? error.message : 'Не удалось синхронизировать данные',
          );
          return;
        }
        applyServerError(error, 'Не удалось подключиться к серверу бюджета');
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [applyServerError, bootstrapTick, fetchAndDecryptAll]);

  const setup = useCallback(
    async (
      passphrase: string,
      monthlyLimitKopecks: number,
      options?: SetupOptions,
    ): Promise<boolean> => {
      setBusy(true);
      setErrorMessage(null);

      try {
        const salt = generateSalt();
        try {
          await initVault(salt);
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            const vault = await getVault();
            kdfSaltRef.current = vault.kdfSalt;
            setStatus('unlock');
            setErrorMessage(
              'Хранилище уже создано другим участником. Введите общую семейную фразу.',
            );
            triggerHapticNotification('error');
            return false;
          }
          throw error;
        }

        const key = await deriveKey(passphrase, salt);
        const initialSettings: BudgetSettingsPayload = {
          monthlyLimit: monthlyLimitKopecks,
          categories: DEFAULT_CATEGORIES,
        };
        const encryptedSettings = await encryptPayload(key, initialSettings);
        const savedSettings = await putSettings(encryptedSettings);
        await saveVaultKey(key, salt);

        const initialSnapshot: EncryptedSnapshot = {
          kdfSalt: salt,
          settingsEnvelope: savedSettings,
          transactions: [],
        };
        await saveEncryptedSnapshot(initialSnapshot);

        vaultKeyRef.current = key;
        kdfSaltRef.current = salt;
        snapshotRef.current = initialSnapshot;
        setSettings(initialSettings);
        setTransactions([]);
        triggerHapticNotification('success');

        if (!options?.holdScreen) {
          setStatus('ready');
        }
        return true;
      } catch (error) {
        triggerHapticNotification('error');
        if (error instanceof ApiError && error.status === 403) {
          setStatus('forbidden');
          setErrorMessage(error.message);
          return false;
        }
        setErrorMessage(
          error instanceof Error ? error.message : 'Не удалось создать хранилище',
        );
        return false;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const completeSetup = useCallback(() => {
    if (vaultKeyRef.current) {
      setStatus('ready');
    }
  }, []);

  const unlock = useCallback(
    async (passphrase: string) => {
      setBusy(true);
      setErrorMessage(null);

      try {
        let salt = kdfSaltRef.current;
        if (!salt) {
          const vault = await getVault();
          salt = vault.kdfSalt;
          kdfSaltRef.current = salt;
        }
        if (!salt) {
          setStatus('setup');
          return;
        }

        const key = await deriveKey(passphrase, salt);
        const { nextSettings, decryptedTransactions } = await fetchAndDecryptAll(
          key,
          salt,
        );

        await saveVaultKey(key, salt);
        vaultKeyRef.current = key;
        setSettings(nextSettings);
        setTransactions(decryptedTransactions);
        setStatus('ready');
        triggerHapticNotification('success');
      } catch (error) {
        triggerHapticNotification('error');
        if (error instanceof DecryptionError) {
          setErrorMessage('Неверная семейная фраза-пароль');
          return;
        }
        if (error instanceof ApiError && error.status === 403) {
          setStatus('forbidden');
          setErrorMessage(error.message);
          return;
        }
        setErrorMessage(
          error instanceof Error ? error.message : 'Не удалось разблокировать хранилище',
        );
      } finally {
        setBusy(false);
      }
    },
    [fetchAndDecryptAll],
  );

  const addTransaction = useCallback(async (payload: TransactionPayload) => {
    const key = vaultKeyRef.current;
    if (!key) {
      throw new Error('Хранилище заблокировано');
    }

    setBusy(true);
    setErrorMessage(null);
    try {
      const envelope = await encryptPayload(key, payload);
      const record = await createTransaction(envelope, payload.spentAt);
      const added: DecryptedTransaction = {
        ...payload,
        id: record.id,
        author_tg_id: record.author_tg_id,
        created_at: record.created_at,
      };
      setTransactions((prev) => sortByCreatedDesc([added, ...prev]));

      if (snapshotRef.current) {
        const nextSnapshot: EncryptedSnapshot = {
          ...snapshotRef.current,
          transactions: [record, ...snapshotRef.current.transactions],
        };
        snapshotRef.current = nextSnapshot;
        await saveEncryptedSnapshot(nextSnapshot);
      }

      triggerHapticNotification('success');
    } catch (error) {
      triggerHapticNotification('error');
      throw error;
    } finally {
      setBusy(false);
    }
  }, []);

  const removeTransaction = useCallback(async (id: string) => {
    setBusy(true);
    setErrorMessage(null);
    try {
      await deleteTransaction(id);
      setTransactions((prev) => prev.filter((item) => item.id !== id));

      if (snapshotRef.current) {
        const nextSnapshot: EncryptedSnapshot = {
          ...snapshotRef.current,
          transactions: snapshotRef.current.transactions.filter((item) => item.id !== id),
        };
        snapshotRef.current = nextSnapshot;
        await saveEncryptedSnapshot(nextSnapshot);
      }

      triggerHapticNotification('success');
    } catch (error) {
      triggerHapticNotification('error');
      if (error instanceof ApiError && error.status === 403) {
        setStatus('forbidden');
      }
      setErrorMessage(
        error instanceof Error ? error.message : 'Не удалось удалить трату',
      );
    } finally {
      setBusy(false);
    }
  }, []);

  const saveSettings = useCallback(async (nextSettings: BudgetSettingsPayload) => {
    const key = vaultKeyRef.current;
    if (!key) {
      throw new Error('Хранилище заблокировано');
    }

    setBusy(true);
    setErrorMessage(null);
    try {
      const envelope = await encryptPayload(key, nextSettings);
      const saved = await putSettings(envelope);
      setSettings(nextSettings);

      if (snapshotRef.current) {
        const nextSnapshot: EncryptedSnapshot = {
          ...snapshotRef.current,
          settingsEnvelope: saved,
        };
        snapshotRef.current = nextSnapshot;
        await saveEncryptedSnapshot(nextSnapshot);
      }

      triggerHapticNotification('success');
    } catch (error) {
      triggerHapticNotification('error');
      throw error;
    } finally {
      setBusy(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    const key = vaultKeyRef.current;
    const salt = kdfSaltRef.current;
    if (!key || !salt) {
      return;
    }

    setIsSyncing(true);
    setErrorMessage(null);
    try {
      const { nextSettings, decryptedTransactions } = await fetchAndDecryptAll(key, salt);
      setSettings(nextSettings);
      setTransactions(decryptedTransactions);
    } catch (error) {
      triggerHapticNotification('error');
      if (error instanceof DecryptionError) {
        await clearVaultKey();
        vaultKeyRef.current = null;
        snapshotRef.current = null;
        setStatus('unlock');
        setErrorMessage('Ключ больше не подходит к данным, введите фразу заново');
        return;
      }
      if (error instanceof ApiError && error.status === 403) {
        setStatus('forbidden');
      }
      setErrorMessage(
        error instanceof Error ? error.message : 'Не удалось обновить данные',
      );
    } finally {
      setIsSyncing(false);
    }
  }, [fetchAndDecryptAll]);

  const lockVault = useCallback(async () => {
    await clearVaultKey();
    vaultKeyRef.current = null;
    snapshotRef.current = null;
    setTransactions([]);
    setSettings(DEFAULT_SETTINGS);
    setErrorMessage(null);
    setIsSyncing(false);
    setStatus('unlock');
  }, []);

  const retryBootstrap = useCallback(() => {
    setBootstrapTick((prev) => prev + 1);
  }, []);

  return {
    status,
    busy,
    isSyncing,
    errorMessage,
    settings,
    transactions,
    setup,
    completeSetup,
    unlock,
    addTransaction,
    removeTransaction,
    saveSettings,
    refresh,
    lockVault,
    retryBootstrap,
  };
}
