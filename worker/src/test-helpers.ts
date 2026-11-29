const textEncoder = new TextEncoder();

export interface SignedInitDataOptions {
  botToken: string;
  user: Record<string, unknown>;
  authDate: number;
  extraParams?: Record<string, string>;
}

/** Генерирует подписанную строку Telegram WebApp initData через Web Crypto API. */
export async function createSignedInitData(
  options: SignedInitDataOptions,
): Promise<string> {
  const params = new URLSearchParams();
  params.set('auth_date', String(options.authDate));
  params.set('user', JSON.stringify(options.user));

  if (options.extraParams) {
    for (const [key, value] of Object.entries(options.extraParams)) {
      params.set(key, value);
    }
  }

  const pairs: [string, string][] = [];
  for (const [key, value] of params.entries()) {
    pairs.push([key, value]);
  }
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.map(([key, value]) => `${key}=${value}`).join('\n');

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
    textEncoder.encode(options.botToken),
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
  const hash = Array.from(new Uint8Array(signature), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

  params.set('hash', hash);
  return params.toString();
}
