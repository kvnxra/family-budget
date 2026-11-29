import { beforeAll, describe, expect, it } from 'vitest';
import type { BudgetSettingsPayload, TransactionPayload } from '../types/budget';
import {
  DecryptionError,
  base64ToBytes,
  bytesToBase64,
  decryptPayload,
  deriveKey,
  encryptPayload,
  generateSalt,
} from './crypto';

function flipSingleByte(base64: string, index: number): string {
  const bytes = base64ToBytes(base64);
  const tampered = new Uint8Array(bytes);
  tampered[index] ^= 0x01;
  return bytesToBase64(tampered);
}

describe('crypto module', () => {
  const passphrase = 'семейная-фраза-пароль-2026';
  let salt: string;
  let key: CryptoKey;

  const sampleTransaction: TransactionPayload = {
    amount: 45050,
    category: 'Продукты',
    merchant: 'Пятерочка',
    note: 'Молоко, хлеб и яблоки',
    spentAt: '2026-11-29T12:30:00.000Z',
  };

  beforeAll(async () => {
    salt = generateSalt();
    key = await deriveKey(passphrase, salt);
  });

  it('generates 16-byte Base64 salt and derives non-extractable AES-256-GCM key', () => {
    const firstSalt = generateSalt();
    const secondSalt = generateSalt();

    expect(base64ToBytes(firstSalt).byteLength).toBe(16);
    expect(firstSalt).not.toBe(secondSalt);

    expect(key.type).toBe('secret');
    expect(key.extractable).toBe(false);
    expect(key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    expect(key.usages).toEqual(expect.arrayContaining(['encrypt', 'decrypt']));
  });

  it('round-trips binary byte arrays and Cyrillic UTF-8 JSON via Base64 helpers', () => {
    const binary = new Uint8Array(256);
    for (let i = 0; i < binary.length; i += 1) {
      binary[i] = i;
    }

    const encodedBinary = bytesToBase64(binary);
    expect(base64ToBytes(encodedBinary)).toEqual(binary);

    const utf8 = new TextEncoder().encode(JSON.stringify(sampleTransaction));
    const encodedUtf8 = bytesToBase64(utf8);
    const decodedJson = new TextDecoder('utf-8', { fatal: true }).decode(
      base64ToBytes(encodedUtf8),
    );
    expect(JSON.parse(decodedJson)).toEqual(sampleTransaction);
  });

  it('encrypts and decrypts TransactionPayload with Cyrillic text', async () => {
    const envelope = await encryptPayload(key, sampleTransaction);

    expect(envelope.version).toBe(1);
    expect(base64ToBytes(envelope.iv).byteLength).toBe(12);
    expect(base64ToBytes(envelope.ciphertext).byteLength).toBeGreaterThan(16);

    const decrypted = await decryptPayload<TransactionPayload>(key, envelope);
    expect(decrypted).toEqual(sampleTransaction);
  });

  it('encrypts and decrypts BudgetSettingsPayload', async () => {
    const settings: BudgetSettingsPayload = {
      monthlyLimit: 15_000_000,
      categories: [
        { id: 'food', label: 'Продукты', icon: 'shopping-basket' },
        { id: 'home', label: 'Дом', icon: 'home' },
      ],
    };

    const envelope = await encryptPayload(key, settings);
    const decrypted = await decryptPayload<BudgetSettingsPayload>(key, envelope);

    expect(decrypted).toEqual(settings);
  });

  it('produces different iv and ciphertext on consecutive encryptPayload calls with identical data', async () => {
    const firstEnvelope = await encryptPayload(key, sampleTransaction);
    const secondEnvelope = await encryptPayload(key, sampleTransaction);

    expect(firstEnvelope.iv).not.toBe(secondEnvelope.iv);
    expect(firstEnvelope.ciphertext).not.toBe(secondEnvelope.ciphertext);

    expect(await decryptPayload<TransactionPayload>(key, firstEnvelope)).toEqual(
      sampleTransaction,
    );
    expect(await decryptPayload<TransactionPayload>(key, secondEnvelope)).toEqual(
      sampleTransaction,
    );
  });

  it('throws DecryptionError when decrypting with a key derived from wrong passphrase or wrong salt', async () => {
    const envelope = await encryptPayload(key, sampleTransaction);

    const wrongPassphraseKey = await deriveKey('неверный-пароль', salt);
    await expect(decryptPayload(wrongPassphraseKey, envelope)).rejects.toBeInstanceOf(
      DecryptionError,
    );

    const differentSaltKey = await deriveKey(passphrase, generateSalt());
    await expect(decryptPayload(differentSaltKey, envelope)).rejects.toBeInstanceOf(
      DecryptionError,
    );
  });

  it('throws DecryptionError when a single byte in ciphertext or iv is modified', async () => {
    const envelope = await encryptPayload(key, sampleTransaction);

    const tamperedCiphertextEnvelope = {
      ...envelope,
      ciphertext: flipSingleByte(envelope.ciphertext, 0),
    };
    await expect(
      decryptPayload(key, tamperedCiphertextEnvelope),
    ).rejects.toBeInstanceOf(DecryptionError);

    const ciphertextBytes = base64ToBytes(envelope.ciphertext);
    const tamperedTagEnvelope = {
      ...envelope,
      ciphertext: flipSingleByte(envelope.ciphertext, ciphertextBytes.length - 1),
    };
    await expect(decryptPayload(key, tamperedTagEnvelope)).rejects.toBeInstanceOf(
      DecryptionError,
    );

    const tamperedIvEnvelope = {
      ...envelope,
      iv: flipSingleByte(envelope.iv, 0),
    };
    await expect(decryptPayload(key, tamperedIvEnvelope)).rejects.toBeInstanceOf(
      DecryptionError,
    );
  });
});
