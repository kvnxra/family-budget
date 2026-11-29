import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionPayload } from '../types/budget';
import { decryptPayload, encryptPayload, generateSalt } from './crypto';
import { clearVaultKey, loadVaultKey, saveVaultKey } from './keystore';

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

  it('returns null when no key is stored', async () => {
    await expect(loadVaultKey()).resolves.toBeNull();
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

  it('falls back to in-memory storage when IndexedDB rejects access', async () => {
    const key = await createNonExtractableKey();
    const salt = generateSalt();

    vi.spyOn(globalThis.indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('IndexedDB disabled in private mode', 'SecurityError');
    });

    await expect(saveVaultKey(key, salt)).resolves.toBeUndefined();

    const loaded = await loadVaultKey();
    expect(loaded).toEqual({ key, salt });
    expect(loaded?.key.extractable).toBe(false);

    await clearVaultKey();
    await expect(loadVaultKey()).resolves.toBeNull();
  });
});
