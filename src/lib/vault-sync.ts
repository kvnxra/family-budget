import type { BudgetSettingsPayload, DecryptedTransaction } from '../types/budget';
import { getVault, type VaultStateResponse } from './api';
import { DecryptionError, deriveKey } from './crypto';
import { clearVaultKey, saveVaultKey, type StoredVaultKey } from './keystore';

export interface SyncedVaultResult {
  key: CryptoKey;
  kdfSalt: string;
  nextSettings: BudgetSettingsPayload;
  decryptedTransactions: DecryptedTransaction[];
  recoveredFromDecryptionError: boolean;
}

/**
 * Синхронизирует данные с сервером; при `DecryptionError` со старым ключом
 * очищает IndexedDB, повторно запрашивает `/api/vault`, выводит новый ключ и повторяет попытку.
 */
export async function syncVaultWithRecovery(params: {
  savedKey: StoredVaultKey | null;
  initialVault: VaultStateResponse;
  fetchServerData: (
    key: CryptoKey,
    kdfSalt: string,
  ) => Promise<{
    nextSettings: BudgetSettingsPayload;
    decryptedTransactions: DecryptedTransaction[];
  }>;
}): Promise<SyncedVaultResult> {
  const { savedKey, initialVault, fetchServerData } = params;

  if (!initialVault.kdfSalt || !initialVault.vaultKey) {
    throw new Error('Сервер не вернул параметры ключа хранилища');
  }

  const usedSavedKey = savedKey !== null && savedKey.salt === initialVault.kdfSalt;
  let activeKey = usedSavedKey
    ? savedKey.key
    : await deriveKey(initialVault.vaultKey, initialVault.kdfSalt);

  if (!usedSavedKey) {
    await saveVaultKey(activeKey, initialVault.kdfSalt);
  }

  try {
    const synced = await fetchServerData(activeKey, initialVault.kdfSalt);
    return {
      key: activeKey,
      kdfSalt: initialVault.kdfSalt,
      ...synced,
      recoveredFromDecryptionError: false,
    };
  } catch (error) {
    if (!(error instanceof DecryptionError) || !usedSavedKey) {
      throw error;
    }

    await clearVaultKey();
    const freshVault = await getVault();
    if (!freshVault.kdfSalt || !freshVault.vaultKey) {
      throw new Error('Сервер не вернул параметры ключа хранилища');
    }

    const freshKey = await deriveKey(freshVault.vaultKey, freshVault.kdfSalt);
    await saveVaultKey(freshKey, freshVault.kdfSalt);

    const synced = await fetchServerData(freshKey, freshVault.kdfSalt);
    return {
      key: freshKey,
      kdfSalt: freshVault.kdfSalt,
      ...synced,
      recoveredFromDecryptionError: true,
    };
  }
}
