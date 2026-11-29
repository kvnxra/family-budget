const textEncoder = new TextEncoder();

/** Ошибка проверки подлинности или прав доступа Telegram Mini App. */
export class AuthError extends Error {
  readonly status: 401 | 403;

  constructor(status: 401 | 403, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'AuthError';
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Проверенные данные пользователя из Telegram WebApp initData. */
export interface VerifiedInitData {
  userId: number;
  authDate: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = textEncoder.encode(a);
  const bBytes = textEncoder.encode(b);
  if (aBytes.length !== bBytes.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i]! ^ bBytes[i]!;
  }
  return diff === 0;
}

async function computeTelegramHash(
  dataCheckString: string,
  botToken: string,
): Promise<string> {
  const webAppKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const secretKey = await crypto.subtle.sign(
    'HMAC',
    webAppKey,
    textEncoder.encode(botToken),
  );

  const checkKey = await crypto.subtle.importKey(
    'raw',
    secretKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    checkKey,
    textEncoder.encode(dataCheckString),
  );
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Проверяет криптографическую подпись Telegram initData, срок действия auth_date
 * и наличие идентификатора пользователя в белом списке allowedIds.
 */
export async function verifyInitData(
  initData: string,
  botToken: string,
  allowedIds: Set<number>,
  maxAuthAgeSeconds: number,
  nowSeconds?: number,
): Promise<VerifiedInitData> {
  if (!initData || !botToken) {
    throw new AuthError(401, 'Missing initData or bot token');
  }
  if (!Number.isFinite(maxAuthAgeSeconds) || maxAuthAgeSeconds < 0) {
    throw new AuthError(401, 'Invalid maxAuthAgeSeconds configuration');
  }

  const params = new URLSearchParams(initData);
  const hashes = params.getAll('hash');
  if (hashes.length !== 1) {
    throw new AuthError(401, 'Missing or duplicate hash');
  }

  const hash = hashes[0]!;
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    throw new AuthError(401, 'Malformed hash');
  }

  const pairs: [string, string][] = [];
  for (const [key, value] of params.entries()) {
    if (key !== 'hash') {
      pairs.push([key, value]);
    }
  }
  if (pairs.length === 0) {
    throw new AuthError(401, 'Empty initData payload');
  }

  // Telegram требует сортировку по кодам символов ключа (ASCII/UTF-16), без учета локали.
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.map(([key, value]) => `${key}=${value}`).join('\n');

  const expectedHash = await computeTelegramHash(dataCheckString, botToken);
  if (!constantTimeEqual(hash, expectedHash)) {
    throw new AuthError(401, 'Invalid initData signature');
  }

  const authDateValues = params.getAll('auth_date');
  if (authDateValues.length !== 1 || !/^\d+$/.test(authDateValues[0]!)) {
    throw new AuthError(401, 'Missing or invalid auth_date');
  }
  const authDate = Number(authDateValues[0]!);
  if (!Number.isSafeInteger(authDate)) {
    throw new AuthError(401, 'Invalid auth_date');
  }

  const currentSeconds = nowSeconds ?? Math.floor(Date.now() / 1000);
  const ageSeconds = currentSeconds - authDate;
  if (ageSeconds > maxAuthAgeSeconds || ageSeconds < -60) {
    throw new AuthError(401, 'Expired or future auth_date');
  }

  const userValues = params.getAll('user');
  if (userValues.length !== 1) {
    throw new AuthError(401, 'Missing or duplicate user field');
  }

  let parsedUser: unknown;
  try {
    parsedUser = JSON.parse(userValues[0]!);
  } catch {
    throw new AuthError(401, 'Malformed user JSON');
  }

  if (typeof parsedUser !== 'object' || parsedUser === null) {
    throw new AuthError(401, 'Invalid user payload');
  }

  const rawId = (parsedUser as { id?: unknown }).id;
  if (typeof rawId !== 'number' || !Number.isSafeInteger(rawId) || rawId <= 0) {
    throw new AuthError(401, 'Invalid user id');
  }

  if (!allowedIds.has(rawId)) {
    throw new AuthError(403, 'User is not allowed');
  }

  return { userId: rawId, authDate };
}
