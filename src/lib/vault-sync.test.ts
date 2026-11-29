import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CATEGORIES } from '../hooks/useBudget';
import { DecryptionError, deriveKey, generateSalt } from './crypto';
import {
  clearVaultKey,
  loadEncryptedSnapshot,
  loadVaultKey,
  saveEncryptedSnapshot,
  saveVaultKey,
} from './keystore';
import { syncVaultWithRecovery } from './vault-sync';

describe('syncVaultWithRecovery', () => {
  beforeEach(async () => {
    await clearVaultKey();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('clears stale IndexedDB key and cache on DecryptionError, re-fetches /api/vault, and retries with fresh key', async () => {
    const salt = generateSalt();
    const staleKey = await deriveKey('old-stale-passphrase', salt);
    const actualPassphrase = 'fresh-family-passphrase';

    await saveVaultKey(staleKey, salt);
    await saveEncryptedSnapshot({
      kdfSalt: salt,
      settingsEnvelope: null,
      transactions: [],
    });

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          initialized: true,
          kdfSalt: salt,
          vaultKey: actualPassphrase,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    let attempts = 0;
    const expectedSettings = {
      monthlyLimit: 5_000_000,
      categories: DEFAULT_CATEGORIES,
    };

    const result = await syncVaultWithRecovery({
      savedKey: { key: staleKey, salt },
      initialVault: {
        initialized: true,
        kdfSalt: salt,
        vaultKey: actualPassphrase,
      },
      fetchServerData: async (candidateKey) => {
        attempts += 1;
        if (candidateKey === staleKey) {
          throw new DecryptionError('Key mismatch');
        }
        return {
          nextSettings: expectedSettings,
          decryptedTransactions: [],
        };
      },
    });

    expect(attempts).toBe(2);
    expect(result.recoveredFromDecryptionError).toBe(true);
    expect(result.nextSettings).toEqual(expectedSettings);
    expect(result.key).not.toBe(staleKey);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Старый кеш очищен, а в IndexedDB сохранен новый ключ
    await expect(loadEncryptedSnapshot()).resolves.toBeNull();
    const persisted = await loadVaultKey();
    expect(persisted?.salt).toBe(salt);
    expect(persisted?.key).not.toBe(staleKey);
  });
});
