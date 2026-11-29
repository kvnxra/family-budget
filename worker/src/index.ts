import { AuthError, verifyInitData } from './auth';

const DEFAULT_MAX_AUTH_AGE_SECONDS = 3600;
const SALT_BYTES_LENGTH = 16;
const IV_BYTES_LENGTH = 12;
const MAX_CIPHERTEXT_LENGTH = 16384;
const ENVELOPE_VERSION = 1;
const DEFAULT_TRANSACTIONS_LIMIT = 100;
const MAX_TRANSACTIONS_LIMIT = 200;
const VAULT_SALT_KEY = 'kdf_salt';
const SETTINGS_KEY = 'budget_settings';

const STRICT_BASE64_REGEX =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/;

/** Переменные окружения и привязки Cloudflare Worker. */
export interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  ALLOWED_TG_IDS: string;
  ALLOWED_ORIGIN: string;
  VAULT_KEY: string;
  MAX_AUTH_AGE_SECONDS?: string;
}

interface TransactionRow {
  id: string;
  author_tg_id: number;
  created_at: string;
  iv: string;
  ciphertext: string;
  version: number;
}

interface SettingsRow {
  iv: string;
  ciphertext: string;
  version: number;
  updated_at: string;
}

interface ValidatedEnvelope {
  iv: string;
  ciphertext: string;
  version: 1;
}

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function buildCorsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers();
  headers.set('Vary', 'Origin');

  const origin = request.headers.get('Origin');
  if (
    origin !== null &&
    typeof env.ALLOWED_ORIGIN === 'string' &&
    env.ALLOWED_ORIGIN.length > 0 &&
    origin === env.ALLOWED_ORIGIN
  ) {
    headers.set('Access-Control-Allow-Origin', env.ALLOWED_ORIGIN);
  }

  return headers;
}

function jsonResponse(data: unknown, status: number, corsHeaders: Headers): Response {
  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status, headers });
}

function decodeStrictBase64(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || value.length === 0 || !STRICT_BASE64_REGEX.test(value)) {
    return null;
  }

  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function parseIsoTimestamp(
  value: unknown,
  dateOnlyBound: 'start' | 'end' = 'start',
): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const dateOnlyMatch = ISO_DATE_ONLY_REGEX.exec(value);
  if (dateOnlyMatch !== null) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return null;
    }
    const suffix = dateOnlyBound === 'end' ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    return `${dateOnlyMatch[1]}-${dateOnlyMatch[2]}-${dateOnlyMatch[3]}${suffix}`;
  }

  const dateTimeMatch = ISO_DATETIME_REGEX.exec(value);
  if (dateTimeMatch === null) {
    return null;
  }

  const year = Number(dateTimeMatch[1]);
  const month = Number(dateTimeMatch[2]);
  const day = Number(dateTimeMatch[3]);
  const hour = Number(dateTimeMatch[4]);
  const minute = Number(dateTimeMatch[5]);
  const second = Number(dateTimeMatch[6]);

  if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  if (dateTimeMatch[8] !== 'Z') {
    const offsetHour = Number(dateTimeMatch[10]);
    const offsetMinute = Number(dateTimeMatch[11]);
    if (offsetHour > 23 || offsetMinute > 59) {
      return null;
    }
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function currentIsoTimestamp(nowSeconds?: number): string {
  return nowSeconds !== undefined
    ? new Date(nowSeconds * 1000).toISOString()
    : new Date().toISOString();
}

function parseAllowedIds(rawAllowedIds: string | undefined): Set<number> {
  const ids = new Set<number>();
  if (!rawAllowedIds) {
    return ids;
  }

  for (const part of rawAllowedIds.split(',')) {
    const trimmed = part.trim();
    if (!trimmed || !/^\d+$/.test(trimmed)) {
      continue;
    }
    const id = Number(trimmed);
    if (Number.isSafeInteger(id) && id > 0) {
      ids.add(id);
    }
  }
  return ids;
}

function parseMaxAuthAgeSeconds(rawMaxAge: string | undefined): number {
  if (rawMaxAge === undefined || rawMaxAge.trim() === '') {
    return DEFAULT_MAX_AUTH_AGE_SECONDS;
  }
  const trimmed = rawMaxAge.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new HttpError(500, 'Invalid MAX_AUTH_AGE_SECONDS configuration');
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new HttpError(500, 'Invalid MAX_AUTH_AGE_SECONDS configuration');
  }
  return parsed;
}

async function parseJsonObject(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new HttpError(400, 'Malformed JSON body');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

function validateEnvelopeFields(body: Record<string, unknown>): ValidatedEnvelope {
  const ivBytes = decodeStrictBase64(body.iv);
  if (ivBytes === null || ivBytes.byteLength !== IV_BYTES_LENGTH) {
    throw new HttpError(400, 'Invalid iv: expected 12-byte Base64 string');
  }

  if (
    typeof body.ciphertext !== 'string' ||
    body.ciphertext.length === 0 ||
    body.ciphertext.length > MAX_CIPHERTEXT_LENGTH
  ) {
    throw new HttpError(
      400,
      `Invalid ciphertext: expected non-empty Base64 up to ${MAX_CIPHERTEXT_LENGTH} chars`,
    );
  }
  const ciphertextBytes = decodeStrictBase64(body.ciphertext);
  if (ciphertextBytes === null || ciphertextBytes.byteLength === 0) {
    throw new HttpError(400, 'Invalid ciphertext: malformed Base64');
  }

  if (body.version !== ENVELOPE_VERSION) {
    throw new HttpError(400, 'Invalid version: expected 1');
  }

  return {
    iv: body.iv as string,
    ciphertext: body.ciphertext,
    version: ENVELOPE_VERSION,
  };
}

async function handleGetVault(
  env: Env,
  corsHeaders: Headers,
  nowSeconds?: number,
): Promise<Response> {
  if (!env.VAULT_KEY || env.VAULT_KEY.length === 0) {
    throw new HttpError(500, 'VAULT_KEY is not configured');
  }

  let row = await env.DB.prepare('SELECT value FROM vault_meta WHERE key = ?')
    .bind(VAULT_SALT_KEY)
    .first<{ value: string }>();

  if (!row) {
    const saltBytes = new Uint8Array(SALT_BYTES_LENGTH);
    crypto.getRandomValues(saltBytes);
    const generatedSalt = btoa(String.fromCharCode(...saltBytes));
    await env.DB.prepare(
      'INSERT OR IGNORE INTO vault_meta (key, value, created_at) VALUES (?, ?, ?)',
    )
      .bind(VAULT_SALT_KEY, generatedSalt, currentIsoTimestamp(nowSeconds))
      .run();

    row = await env.DB.prepare('SELECT value FROM vault_meta WHERE key = ?')
      .bind(VAULT_SALT_KEY)
      .first<{ value: string }>();
  }

  if (!row) {
    throw new HttpError(500, 'Failed to read vault salt');
  }

  return jsonResponse(
    { initialized: true, kdfSalt: row.value, vaultKey: env.VAULT_KEY },
    200,
    corsHeaders,
  );
}

async function handleInitVault(
  request: Request,
  env: Env,
  corsHeaders: Headers,
  nowSeconds?: number,
): Promise<Response> {
  const body = await parseJsonObject(request);
  const saltBytes = decodeStrictBase64(body.kdfSalt);
  if (saltBytes === null || saltBytes.byteLength !== SALT_BYTES_LENGTH) {
    throw new HttpError(400, 'Invalid kdfSalt: expected 16-byte Base64 string');
  }

  const kdfSalt = body.kdfSalt as string;
  const createdAt = currentIsoTimestamp(nowSeconds);
  const result = await env.DB.prepare(
    'INSERT OR IGNORE INTO vault_meta (key, value, created_at) VALUES (?, ?, ?)',
  )
    .bind(VAULT_SALT_KEY, kdfSalt, createdAt)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    return jsonResponse({ error: 'Vault is already initialized' }, 409, corsHeaders);
  }

  return jsonResponse({ initialized: true, kdfSalt }, 201, corsHeaders);
}

async function handleGetTransactions(
  url: URL,
  env: Env,
  corsHeaders: Headers,
): Promise<Response> {
  const rawFrom = url.searchParams.get('from');
  const fromIso = rawFrom !== null ? parseIsoTimestamp(rawFrom, 'start') : null;
  if (rawFrom !== null && fromIso === null) {
    throw new HttpError(400, 'Invalid query parameter: from');
  }

  const rawTo = url.searchParams.get('to');
  const toIso = rawTo !== null ? parseIsoTimestamp(rawTo, 'end') : null;
  if (rawTo !== null && toIso === null) {
    throw new HttpError(400, 'Invalid query parameter: to');
  }

  const rawLimit = url.searchParams.get('limit');
  let limit = DEFAULT_TRANSACTIONS_LIMIT;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit)) {
      throw new HttpError(400, 'Invalid query parameter: limit');
    }
    const parsedLimit = Number(rawLimit);
    if (
      !Number.isSafeInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > MAX_TRANSACTIONS_LIMIT
    ) {
      throw new HttpError(
        400,
        `Invalid query parameter: limit must be between 1 and ${MAX_TRANSACTIONS_LIMIT}`,
      );
    }
    limit = parsedLimit;
  }

  const conditions: string[] = [];
  const bindings: (string | number)[] = [];

  if (fromIso !== null) {
    conditions.push('created_at >= ?');
    bindings.push(fromIso);
  }
  if (toIso !== null) {
    conditions.push('created_at <= ?');
    bindings.push(toIso);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `SELECT id, author_tg_id, created_at, iv, ciphertext, version FROM transactions ${whereClause} ORDER BY created_at DESC LIMIT ?`;
  bindings.push(limit);

  const result = await env.DB.prepare(sql)
    .bind(...bindings)
    .all<TransactionRow>();

  return jsonResponse(result.results, 200, corsHeaders);
}

async function handleCreateTransaction(
  request: Request,
  env: Env,
  userId: number,
  corsHeaders: Headers,
  nowSeconds?: number,
): Promise<Response> {
  const body = await parseJsonObject(request);
  const envelope = validateEnvelopeFields(body);

  let createdAt: string;
  if (body.createdAt !== undefined) {
    const parsedCreatedAt = parseIsoTimestamp(body.createdAt, 'start');
    if (parsedCreatedAt === null) {
      throw new HttpError(400, 'Invalid createdAt: expected ISO 8601 timestamp');
    }
    createdAt = parsedCreatedAt;
  } else {
    createdAt = currentIsoTimestamp(nowSeconds);
  }

  const record: TransactionRow = {
    id: crypto.randomUUID(),
    author_tg_id: userId,
    created_at: createdAt,
    iv: envelope.iv,
    ciphertext: envelope.ciphertext,
    version: envelope.version,
  };

  await env.DB.prepare(
    'INSERT INTO transactions (id, author_tg_id, created_at, iv, ciphertext, version) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(
      record.id,
      record.author_tg_id,
      record.created_at,
      record.iv,
      record.ciphertext,
      record.version,
    )
    .run();

  return jsonResponse(record, 201, corsHeaders);
}

async function handleDeleteTransaction(
  id: string,
  env: Env,
  corsHeaders: Headers,
): Promise<Response> {
  const result = await env.DB.prepare('DELETE FROM transactions WHERE id = ?')
    .bind(id)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    return jsonResponse({ error: 'Transaction not found' }, 404, corsHeaders);
  }

  return jsonResponse({ deleted: true, id }, 200, corsHeaders);
}

async function handleGetSettings(env: Env, corsHeaders: Headers): Promise<Response> {
  const row = await env.DB.prepare(
    'SELECT iv, ciphertext, version, updated_at FROM settings WHERE key_name = ?',
  )
    .bind(SETTINGS_KEY)
    .first<SettingsRow>();

  if (!row) {
    return jsonResponse({ error: 'Settings not found' }, 404, corsHeaders);
  }

  return jsonResponse(row, 200, corsHeaders);
}

async function handlePutSettings(
  request: Request,
  env: Env,
  corsHeaders: Headers,
  nowSeconds?: number,
): Promise<Response> {
  const body = await parseJsonObject(request);
  const envelope = validateEnvelopeFields(body);
  const updatedAt = currentIsoTimestamp(nowSeconds);

  await env.DB.prepare(
    `INSERT INTO settings (key_name, iv, ciphertext, version, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key_name) DO UPDATE SET
       iv = excluded.iv,
       ciphertext = excluded.ciphertext,
       version = excluded.version,
       updated_at = excluded.updated_at`,
  )
    .bind(SETTINGS_KEY, envelope.iv, envelope.ciphertext, envelope.version, updatedAt)
    .run();

  const saved: SettingsRow = {
    iv: envelope.iv,
    ciphertext: envelope.ciphertext,
    version: envelope.version,
    updated_at: updatedAt,
  };

  return jsonResponse(saved, 200, corsHeaders);
}

/** Обрабатывает HTTP-запросы к API семейного бюджета и применяет CORS и проверку initData. */
export async function handleRequest(
  request: Request,
  env: Env,
  nowSeconds?: number,
): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    if (corsHeaders.has('Access-Control-Allow-Origin')) {
      corsHeaders.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      corsHeaders.set('Access-Control-Allow-Headers', 'X-Telegram-Init-Data, Content-Type');
      corsHeaders.set('Access-Control-Max-Age', '86400');
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(request.url);
  const { pathname } = url;

  if (pathname === '/api/health') {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
    }
    return jsonResponse({ ok: true }, 200, corsHeaders);
  }

  if (!pathname.startsWith('/api/')) {
    return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
  }

  try {
    const allowedIds = parseAllowedIds(env.ALLOWED_TG_IDS);
    const maxAuthAgeSeconds = parseMaxAuthAgeSeconds(env.MAX_AUTH_AGE_SECONDS);
    const initData = request.headers.get('X-Telegram-Init-Data') ?? '';
    const auth = await verifyInitData(
      initData,
      env.BOT_TOKEN,
      allowedIds,
      maxAuthAgeSeconds,
      nowSeconds,
    );

    if (pathname === '/api/vault') {
      if (request.method !== 'GET') {
        return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
      }
      return await handleGetVault(env, corsHeaders, nowSeconds);
    }

    if (pathname === '/api/vault/init') {
      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
      }
      return await handleInitVault(request, env, corsHeaders, nowSeconds);
    }

    if (pathname === '/api/transactions') {
      if (request.method === 'GET') {
        return await handleGetTransactions(url, env, corsHeaders);
      }
      if (request.method === 'POST') {
        return await handleCreateTransaction(request, env, auth.userId, corsHeaders, nowSeconds);
      }
      return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
    }

    const deleteMatch = /^\/api\/transactions\/([^/]+)$/.exec(pathname);
    if (deleteMatch !== null) {
      if (request.method !== 'DELETE') {
        return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
      }
      let transactionId: string;
      try {
        transactionId = decodeURIComponent(deleteMatch[1]!);
      } catch {
        throw new HttpError(400, 'Invalid transaction id');
      }
      if (!transactionId) {
        throw new HttpError(400, 'Invalid transaction id');
      }
      return await handleDeleteTransaction(transactionId, env, corsHeaders);
    }

    if (pathname === '/api/settings') {
      if (request.method === 'GET') {
        return await handleGetSettings(env, corsHeaders);
      }
      if (request.method === 'PUT') {
        return await handlePutSettings(request, env, corsHeaders, nowSeconds);
      }
      return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
    }

    return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
  } catch (error) {
    if (error instanceof AuthError || error instanceof HttpError) {
      return jsonResponse({ error: error.message }, error.status, corsHeaders);
    }
    return jsonResponse({ error: 'Internal server error' }, 500, corsHeaders);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
} satisfies ExportedHandler<Env>;
