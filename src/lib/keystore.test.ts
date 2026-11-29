import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionPayload } from '../types/budget';
import { decryptPayload, encryptPayload, generateSalt } from './crypto';
import {
  type EncryptedSnapshot,
  clearEncryptedSnapshot,
  clearVaultKey,
  loadEncryptedSnapshot,
  loadVaultKey,
  saveEncryptedSnapshot,
  saveVaultKey,
} from './keystore';

async function createNonExtractableKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

describe('keystore', () => {
  beforeEach(async () => {
    await clearVaultKey();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns null when no key or snapshot is stored', async () => {
    await expect(loadVaultKey()).resolves.toBeNull();
    await expect(loadEncryptedSnapshot()).resolves.toBeNull();
  });

  it('saves, loads, and clears non-extractable CryptoKey via IndexedDB', async () => {
    const key = await createNonExtractableKey();
    const salt = generateSalt();

    await saveVaultKey(key, salt);

    const loaded = await loadVaultKey();
    expect(loaded).not.toBeNull();
    expect(loaded?.salt).toBe(salt);
    expect(loaded?.key.extractable).toBe(false);
    expect(loaded?.key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });

    const payload: TransactionPayload = {
      amount: 12500,
      category: 'Продукты',
      merchant: 'Пятерочка',
      spentAt: '2026-11-29T15:00:00.000Z',
    };
    const envelope = await encryptPayload(loaded!.key, payload);
    const decrypted = await decryptPayload<TransactionPayload>(loaded!.key, envelope);
    expect(decrypted).toEqual(payload);

    await clearVaultKey();
    await expect(loadVaultKey()).resolves.toBeNull();
  });

  it('saves, loads, and clears encrypted snapshot in cache store and clears it on clearVaultKey', async () => {
    const key = await createNonExtractableKey();
    const salt = generateSalt();
    const snapshot: EncryptedSnapshot = {
      kdfSalt: salt,
      settingsEnvelope: {
        iv: 'AAAAAAAAAAAAAAAA',
        ciphertext: 'c2V0dGluZ3M=',
        version: 1,
        updated_at: '2026-11-29T18:00:00.000Z',
      },
      transactions: [
        {
          id: 'tx-1',
          author_tg_id: 1001,
          created_at: '2026-11-29T18:00:00.000Z',
          iv: 'BBBBBBBBBBBBBBBB',
          ciphertext: 'dHJhbnNhY3Rpb24=',
          version: 1,
        },
      ],
    };

    await saveVaultKey(key, salt);
    await saveEncryptedSnapshot(snapshot);
    await expect(loadEncryptedSnapshot()).resolves.toEqual(snapshot);

    await clearVaultKey();
    await expect(loadVaultKey()).resolves.toBeNull();
    await expect(loadEncryptedSnapshot()).resolves.toBeNull();

    await saveEncryptedSnapshot(snapshot);
    await clearEncryptedSnapshot();
    await expect(loadEncryptedSnapshot()).resolves.toBeNull();
  });

  it('falls back to in-memory storage when IndexedDB rejects access', async () => {
    const key = await createNonExtractableKey();
    const salt = generateSalt();
    const snapshot: EncryptedSnapshot = {
      kdfSalt: salt,
      settingsEnvelope: null,
      transactions: [],
    };

    vi.spyOn(globalThis.indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('IndexedDB disabled in private mode', 'SecurityError');
    });

    await expect(saveVaultKey(key, salt)).resolves.toBeUndefined();
    await expect(saveEncryptedSnapshot(snapshot)).resolves.toBeUndefined();

    const loaded = await loadVaultKey();
    expect(loaded).toEqual({ key, salt });
    expect(loaded?.key.extractable).toBe(false);
    await expect(loadEncryptedSnapshot()).resolves.toEqual(snapshot);

    await clearVaultKey();
    await expect(loadVaultKey()).resolves.toBeNull();
    await expect(loadEncryptedSnapshot()).resolves.toBeNull();
  });
});
