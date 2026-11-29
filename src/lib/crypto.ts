import type { EncryptedEnvelope } from '../types/budget';

const SALT_LENGTH_BYTES = 16;
const IV_LENGTH_BYTES = 12;
const PBKDF2_ITERATIONS = 600_000;
const AES_KEY_LENGTH_BITS = 256;
const ENVELOPE_VERSION = 1;
const BASE64_CHUNK_SIZE = 0x8000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

/** Ошибка расшифровки при неверном ключе, повреждении или подмене данных. */
export class DecryptionError extends Error {
  constructor(message = 'Failed to decrypt payload', options?: ErrorOptions) {
    super(message, options);
    this.name = 'DecryptionError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Кодирует массив байтов в Base64 блоками, избегая переполнения стека на больших буферах. */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_SIZE) {
    const chunk = bytes.subarray(offset, offset + BASE64_CHUNK_SIZE);
    chunks.push(String.fromCharCode(...chunk));
  }
  return btoa(chunks.join(''));
}

/** Декодирует строку Base64 в бинарный массив `Uint8Array<ArrayBuffer>`. */
export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Генерирует криптографически случайную 16-байтную соль в формате Base64. */
export function generateSalt(): string {
  const salt = new Uint8Array(SALT_LENGTH_BYTES);
  crypto.getRandomValues(salt);
  return bytesToBase64(salt);
}

/** Выводит неизвлекаемый 256-битный ключ AES-GCM из фразы-пароля и соли через PBKDF2 (SHA-256). */
export async function deriveKey(
  passphrase: string,
  saltBase64: string,
): Promise<CryptoKey> {
  const salt = base64ToBytes(saltBase64);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: AES_KEY_LENGTH_BITS,
    },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Сериализует данные в UTF-8 JSON и шифрует алгоритмом AES-GCM со свежим 12-байтным IV. */
export async function encryptPayload<T>(
  key: CryptoKey,
  data: T,
): Promise<EncryptedEnvelope> {
  const json = JSON.stringify(data);
  if (json === undefined) {
    throw new TypeError('Cannot encrypt undefined payload');
  }

  const iv = new Uint8Array(IV_LENGTH_BYTES);
  crypto.getRandomValues(iv);

  const plaintext = textEncoder.encode(json);
  const encryptedBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
    },
    key,
    plaintext,
  );

  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    version: ENVELOPE_VERSION,
  };
}

/** Расшифровывает и проверяет целостность `EncryptedEnvelope`, возвращая исходный объект. */
export async function decryptPayload<T>(
  key: CryptoKey,
  envelope: EncryptedEnvelope,
): Promise<T> {
  if (envelope.version !== ENVELOPE_VERSION) {
    throw new DecryptionError(
      `Unsupported encrypted envelope version: ${String(envelope.version)}`,
    );
  }

  try {
    if (typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string') {
      throw new DecryptionError('Malformed encrypted envelope');
    }

    const iv = base64ToBytes(envelope.iv);
    if (iv.byteLength !== IV_LENGTH_BYTES) {
      throw new DecryptionError(
        `Invalid IV length: expected ${IV_LENGTH_BYTES} bytes, got ${iv.byteLength}`,
      );
    }

    const ciphertext = base64ToBytes(envelope.ciphertext);
    const decryptedBuffer = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
      },
      key,
      ciphertext,
    );

    const json = textDecoder.decode(decryptedBuffer);
    return JSON.parse(json) as T;
  } catch (error) {
    if (error instanceof DecryptionError) {
      throw error;
    }
    throw new DecryptionError('Failed to decrypt payload', { cause: error });
  }
}
