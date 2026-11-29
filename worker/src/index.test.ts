import { describe, expect, it } from 'vitest';
import { type Env, handleRequest } from './index';
import { createSignedInitData } from './test-helpers';

interface StoredVaultMeta {
  key: string;
  value: string;
  created_at: string;
}

interface StoredTransaction {
  id: string;
  author_tg_id: number;
  created_at: string;
  iv: string;
  ciphertext: string;
  version: number;
}

interface StoredSettings {
  key_name: string;
  iv: string;
  ciphertext: string;
  version: number;
  updated_at: string;
}

function makeD1Result<T>(results: T[], changes = 0): D1Result<T> {
  return {
    success: true,
    results,
    meta: {
      duration: 0,
      size_after: 0,
      rows_read: results.length,
      rows_written: changes,
      last_row_id: 0,
      changed_db: changes > 0,
      changes,
    },
  };
}

function createMockD1(): D1Database {
  const vaultMeta = new Map<string, StoredVaultMeta>();
  const transactions = new Map<string, StoredTransaction>();
  const settings = new Map<string, StoredSettings>();

  function execute(sql: string, bindings: unknown[]): D1Result<Record<string, unknown>> {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'SELECT value FROM vault_meta WHERE key = ?') {
      const key = String(bindings[0]);
      const row = vaultMeta.get(key);
      return makeD1Result(row ? [{ value: row.value }] : []);
    }

    if (
      normalized ===
      'INSERT OR IGNORE INTO vault_meta (key, value, created_at) VALUES (?, ?, ?)'
    ) {
      const [key, value, createdAt] = bindings as [string, string, string];
      if (vaultMeta.has(key)) {
        return makeD1Result([], 0);
      }
      vaultMeta.set(key, { key, value, created_at: createdAt });
      return makeD1Result([], 1);
    }

    if (
      normalized ===
      'INSERT INTO transactions (id, author_tg_id, created_at, iv, ciphertext, version) VALUES (?, ?, ?, ?, ?, ?)'
    ) {
      const [id, authorTgId, createdAt, iv, ciphertext, version] = bindings as [
        string,
        number,
        string,
        string,
        string,
        number,
      ];
      if (transactions.has(id)) {
        throw new Error(`UNIQUE constraint failed: transactions.id (${id})`);
      }
      transactions.set(id, {
        id,
        author_tg_id: authorTgId,
        created_at: createdAt,
        iv,
        ciphertext,
        version,
      });
      return makeD1Result([], 1);
    }

    if (
      normalized.startsWith(
        'SELECT id, author_tg_id, created_at, iv, ciphertext, version FROM transactions',
      )
    ) {
      let argIndex = 0;
      const fromIso = normalized.includes('created_at >= ?')
        ? String(bindings[argIndex++])
        : null;
      const toIso = normalized.includes('created_at <= ?')
        ? String(bindings[argIndex++])
        : null;
      const limit = Number(bindings[argIndex]);

      const rows = Array.from(transactions.values())
        .filter((row) => {
          if (fromIso !== null && row.created_at < fromIso) {
            return false;
          }
          if (toIso !== null && row.created_at > toIso) {
            return false;
          }
          return true;
        })
        .sort((a, b) =>
          a.created_at > b.created_at ? -1 : a.created_at < b.created_at ? 1 : 0,
        )
        .slice(0, limit)
        .map((row) => ({ ...row }));

      return makeD1Result(rows);
    }

    if (normalized === 'DELETE FROM transactions WHERE id = ?') {
      const id = String(bindings[0]);
      const deleted = transactions.delete(id);
      return makeD1Result([], deleted ? 1 : 0);
    }

    if (
      normalized ===
      'SELECT iv, ciphertext, version, updated_at FROM settings WHERE key_name = ?'
    ) {
      const keyName = String(bindings[0]);
      const row = settings.get(keyName);
      return makeD1Result(
        row
          ? [
              {
                iv: row.iv,
                ciphertext: row.ciphertext,
                version: row.version,
                updated_at: row.updated_at,
              },
            ]
          : [],
      );
    }

    if (normalized.startsWith('INSERT INTO settings (key_name, iv, ciphertext, version, updated_at)')) {
      const [keyName, iv, ciphertext, version, updatedAt] = bindings as [
        string,
        string,
        string,
        number,
        string,
      ];
      settings.set(keyName, {
        key_name: keyName,
        iv,
        ciphertext,
        version,
        updated_at: updatedAt,
      });
      return makeD1Result([], 1);
    }

    throw new Error(`Unsupported SQL in mock D1: ${normalized}`);
  }

  function createStatement(sql: string, boundValues: unknown[] = []): D1PreparedStatement {
    return {
      bind(...values: unknown[]) {
        return createStatement(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const result = execute(sql, boundValues);
        const row = result.results[0];
        if (!row) {
          return null;
        }
        if (colName !== undefined) {
          return (row[colName] as T | undefined) ?? null;
        }
        return row as T;
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        return execute(sql, boundValues) as D1Result<T>;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        return execute(sql, boundValues) as D1Result<T>;
      },
      async raw<T = unknown[]>(): Promise<T[]> {
        throw new Error('raw() is not implemented in mock D1');
      },
    } as D1PreparedStatement;
  }

  return {
    prepare(query: string) {
      return createStatement(query);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      return Promise.all(statements.map((stmt) => stmt.run<T>()));
    },
    async exec(): Promise<D1ExecResult> {
      return { count: 0, duration: 0 };
    },
    withSession(): D1DatabaseSession {
      throw new Error('withSession() is not implemented in mock D1');
    },
    async dump(): Promise<ArrayBuffer> {
      return new ArrayBuffer(0);
    },
  };
}

function encodeBytesBase64(length: number, fillByte = 0xab): string {
  const bytes = new Uint8Array(length);
  bytes.fill(fillByte);
  return btoa(String.fromCharCode(...bytes));
}

describe('worker HTTP handler', () => {
  const botToken = '123456789:worker-test-token';
  const allowedOrigin = 'https://budget.example.com';
  const nowSeconds = 1_760_000_000;

  function createEnv(): Env {
    return {
      DB: createMockD1(),
      BOT_TOKEN: botToken,
      ALLOWED_TG_IDS: '1001, 1002',
      ALLOWED_ORIGIN: allowedOrigin,
      MAX_AUTH_AGE_SECONDS: '3600',
    };
  }

  async function signedHeader(userId = 1001): Promise<string> {
    return createSignedInitData({
      botToken,
      authDate: nowSeconds - 15,
      user: { id: userId, first_name: 'Иван' },
    });
  }

  it('serves GET /api/health without authentication', async () => {
    const env = createEnv();
    const response = await handleRequest(
      new Request('https://api.example.com/api/health', { method: 'GET' }),
      env,
      nowSeconds,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it('enforces strict CORS headers for allowed and foreign origins', async () => {
    const env = createEnv();

    const preflightAllowed = await handleRequest(
      new Request('https://api.example.com/api/transactions', {
        method: 'OPTIONS',
        headers: { Origin: allowedOrigin },
      }),
      env,
      nowSeconds,
    );
    expect(preflightAllowed.status).toBe(204);
    expect(preflightAllowed.headers.get('Access-Control-Allow-Origin')).toBe(allowedOrigin);
    expect(preflightAllowed.headers.get('Access-Control-Allow-Headers')).toContain(
      'X-Telegram-Init-Data',
    );
    expect(preflightAllowed.headers.get('Access-Control-Allow-Headers')).toContain(
      'Content-Type',
    );

    const allowedHealth = await handleRequest(
      new Request('https://api.example.com/api/health', {
        method: 'GET',
        headers: { Origin: allowedOrigin },
      }),
      env,
      nowSeconds,
    );
    expect(allowedHealth.headers.get('Access-Control-Allow-Origin')).toBe(allowedOrigin);

    const foreignOrigin = 'https://evil.example.com';
    const foreignPreflight = await handleRequest(
      new Request('https://api.example.com/api/transactions', {
        method: 'OPTIONS',
        headers: { Origin: foreignOrigin },
      }),
      env,
      nowSeconds,
    );
    expect(foreignPreflight.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const foreignHealth = await handleRequest(
      new Request('https://api.example.com/api/health', {
        method: 'GET',
        headers: { Origin: foreignOrigin },
      }),
      env,
      nowSeconds,
    );
    expect(foreignHealth.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('initializes vault once and returns 409 on duplicate /api/vault/init', async () => {
    const env = createEnv();
    const initData = await signedHeader(1001);
    const kdfSalt = encodeBytesBase64(16, 0x2a);

    const initialStateRes = await handleRequest(
      new Request('https://api.example.com/api/vault', {
        method: 'GET',
        headers: { 'X-Telegram-Init-Data': initData },
      }),
      env,
      nowSeconds,
    );
    expect(initialStateRes.status).toBe(200);
    expect(await initialStateRes.json()).toEqual({ initialized: false, kdfSalt: null });

    const firstInitRes = await handleRequest(
      new Request('https://api.example.com/api/vault/init', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify({ kdfSalt }),
      }),
      env,
      nowSeconds,
    );
    expect(firstInitRes.status).toBe(201);
    expect(await firstInitRes.json()).toEqual({ initialized: true, kdfSalt });

    const readyStateRes = await handleRequest(
      new Request('https://api.example.com/api/vault', {
        method: 'GET',
        headers: { 'X-Telegram-Init-Data': initData },
      }),
      env,
      nowSeconds,
    );
    expect(readyStateRes.status).toBe(200);
    expect(await readyStateRes.json()).toEqual({ initialized: true, kdfSalt });

    const duplicateInitRes = await handleRequest(
      new Request('https://api.example.com/api/vault/init', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify({ kdfSalt: encodeBytesBase64(16, 0x3b) }),
      }),
      env,
      nowSeconds,
    );
    expect(duplicateInitRes.status).toBe(409);

    const invalidSaltRes = await handleRequest(
      new Request('https://api.example.com/api/vault/init', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify({ kdfSalt: encodeBytesBase64(8, 0x3b) }),
      }),
      env,
      nowSeconds,
    );
    expect(invalidSaltRes.status).toBe(400);
  });

  it('rejects unauthenticated or unauthorized requests on protected /api/* routes', async () => {
    const env = createEnv();

    const missingHeaderRes = await handleRequest(
      new Request('https://api.example.com/api/vault', { method: 'GET' }),
      env,
      nowSeconds,
    );
    expect(missingHeaderRes.status).toBe(401);

    const outsiderInitData = await createSignedInitData({
      botToken,
      authDate: nowSeconds - 10,
      user: { id: 7777, first_name: 'Чужой' },
    });
    const forbiddenRes = await handleRequest(
      new Request('https://api.example.com/api/vault', {
        method: 'GET',
        headers: { 'X-Telegram-Init-Data': outsiderInitData },
      }),
      env,
      nowSeconds,
    );
    expect(forbiddenRes.status).toBe(403);
  });

  it('creates, lists, and deletes transactions using author_tg_id from initData', async () => {
    const env = createEnv();
    const initDataUser2 = await signedHeader(1002);
    const validIv = encodeBytesBase64(12, 0x11);
    const validCiphertext = encodeBytesBase64(48, 0x22);

    const createOlderRes = await handleRequest(
      new Request('https://api.example.com/api/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initDataUser2,
        },
        body: JSON.stringify({
          author_tg_id: 999999,
          iv: validIv,
          ciphertext: validCiphertext,
          version: 1,
          createdAt: '2026-11-28T10:00:00.000Z',
        }),
      }),
      env,
      nowSeconds,
    );
    expect(createOlderRes.status).toBe(201);
    const olderTx = (await createOlderRes.json()) as StoredTransaction;
    expect(olderTx.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(olderTx.author_tg_id).toBe(1002);
    expect(olderTx.created_at).toBe('2026-11-28T10:00:00.000Z');

    const createNewerRes = await handleRequest(
      new Request('https://api.example.com/api/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': await signedHeader(1001),
        },
        body: JSON.stringify({
          iv: encodeBytesBase64(12, 0x33),
          ciphertext: encodeBytesBase64(48, 0x44),
          version: 1,
          createdAt: '2026-11-29T10:00:00.000Z',
        }),
      }),
      env,
      nowSeconds,
    );
    expect(createNewerRes.status).toBe(201);
    const newerTx = (await createNewerRes.json()) as StoredTransaction;
    expect(newerTx.author_tg_id).toBe(1001);

    const listRes = await handleRequest(
      new Request('https://api.example.com/api/transactions?limit=10', {
        method: 'GET',
        headers: { 'X-Telegram-Init-Data': initDataUser2 },
      }),
      env,
      nowSeconds,
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as StoredTransaction[];
    expect(listBody.map((tx) => tx.id)).toEqual([newerTx.id, olderTx.id]);

    const filteredRes = await handleRequest(
      new Request(
        'https://api.example.com/api/transactions?from=2026-11-29T00:00:00Z&to=2026-11-29T23:59:59Z',
        {
          method: 'GET',
          headers: { 'X-Telegram-Init-Data': initDataUser2 },
        },
      ),
      env,
      nowSeconds,
    );
    expect(filteredRes.status).toBe(200);
    expect((await filteredRes.json()) as StoredTransaction[]).toEqual([newerTx]);

    const deleteRes = await handleRequest(
      new Request(`https://api.example.com/api/transactions/${olderTx.id}`, {
        method: 'DELETE',
        headers: { 'X-Telegram-Init-Data': initDataUser2 },
      }),
      env,
      nowSeconds,
    );
    expect(deleteRes.status).toBe(200);

    const deleteMissingRes = await handleRequest(
      new Request(`https://api.example.com/api/transactions/${olderTx.id}`, {
        method: 'DELETE',
        headers: { 'X-Telegram-Init-Data': initDataUser2 },
      }),
      env,
      nowSeconds,
    );
    expect(deleteMissingRes.status).toBe(404);
  });

  it('returns 400 on malformed iv or oversized ciphertext', async () => {
    const env = createEnv();
    const initData = await signedHeader(1001);

    const badIvRes = await handleRequest(
      new Request('https://api.example.com/api/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify({
          iv: encodeBytesBase64(8, 0x01),
          ciphertext: encodeBytesBase64(32, 0x02),
          version: 1,
        }),
      }),
      env,
      nowSeconds,
    );
    expect(badIvRes.status).toBe(400);

    const oversizedCiphertext = 'A'.repeat(16388);
    const oversizedRes = await handleRequest(
      new Request('https://api.example.com/api/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify({
          iv: encodeBytesBase64(12, 0x01),
          ciphertext: oversizedCiphertext,
          version: 1,
        }),
      }),
      env,
      nowSeconds,
    );
    expect(oversizedRes.status).toBe(400);
  });

  it('reads and updates encrypted budget settings via UPSERT', async () => {
    const env = createEnv();
    const initData = await signedHeader(1001);

    const notFoundRes = await handleRequest(
      new Request('https://api.example.com/api/settings', {
        method: 'GET',
        headers: { 'X-Telegram-Init-Data': initData },
      }),
      env,
      nowSeconds,
    );
    expect(notFoundRes.status).toBe(404);

    const firstEnvelope = {
      iv: encodeBytesBase64(12, 0x55),
      ciphertext: encodeBytesBase64(64, 0x66),
      version: 1,
    };
    const putFirstRes = await handleRequest(
      new Request('https://api.example.com/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify(firstEnvelope),
      }),
      env,
      nowSeconds,
    );
    expect(putFirstRes.status).toBe(200);

    const updatedEnvelope = {
      iv: encodeBytesBase64(12, 0x77),
      ciphertext: encodeBytesBase64(80, 0x88),
      version: 1,
    };
    const putUpdatedRes = await handleRequest(
      new Request('https://api.example.com/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify(updatedEnvelope),
      }),
      env,
      nowSeconds + 60,
    );
    expect(putUpdatedRes.status).toBe(200);

    const getRes = await handleRequest(
      new Request('https://api.example.com/api/settings', {
        method: 'GET',
        headers: { 'X-Telegram-Init-Data': initData },
      }),
      env,
      nowSeconds + 60,
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      ...updatedEnvelope,
      updated_at: new Date((nowSeconds + 60) * 1000).toISOString(),
    });
  });
});
