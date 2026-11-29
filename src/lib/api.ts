import type { ApiTransactionRecord, EncryptedEnvelope } from '../types/budget';
import { getTelegramInitData } from './telegram';

export const REQUEST_TIMEOUT_MS = 10_000;

/** Ответ GET /api/vault и POST /api/vault/init. */
export interface VaultStateResponse {
  initialized: boolean;
  kdfSalt: string | null;
  vaultKey?: string;
}

/** Параметры фильтрации списка трат. */
export interface ListTransactionsParams {
  from?: string;
  to?: string;
  limit?: number;
}

/** Зашифрованные настройки с серверной меткой времени обновления. */
export interface ApiSettingsResponse extends EncryptedEnvelope {
  updated_at: string;
}

/** Ошибка HTTP или сетевого взаимодействия с API воркера. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ApiError';
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

function resolveBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL;
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.trim().replace(/\/+$/, '');
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const parsed = (await response.json()) as { error?: unknown };
    if (typeof parsed?.error === 'string' && parsed.error.length > 0) {
      return parsed.error;
    }
  } catch {
    // Ответ может быть без JSON-тела.
  }
  return `HTTP ${response.status}`;
}

async function performRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const baseUrl = resolveBaseUrl();
  const headers = new Headers(init.headers);
  headers.set('X-Telegram-Init-Data', getTelegramInitData());
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const callerSignal = init.signal;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  try {
    return await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new ApiError(0, 'Сеть отвечает слишком долго', { cause: error });
    }
    throw new ApiError(0, 'Сетевая ошибка при обращении к серверу', { cause: error });
  } finally {
    globalThis.clearTimeout(timeoutId);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await performRequest(path, init);
  if (!response.ok) {
    const message = await readErrorMessage(response);
    throw new ApiError(response.status, message);
  }
  return (await response.json()) as T;
}

/** Запрашивает статус инициализации хранилища и публичную соль. */
export function getVault(): Promise<VaultStateResponse> {
  return requestJson<VaultStateResponse>('/api/vault', { method: 'GET' });
}

/** Однократно сохраняет публичную соль в новом хранилище. */
export function initVault(kdfSalt: string): Promise<{ initialized: boolean; kdfSalt: string }> {
  return requestJson<{ initialized: boolean; kdfSalt: string }>('/api/vault/init', {
    method: 'POST',
    body: JSON.stringify({ kdfSalt }),
  });
}

/** Загружает зашифрованные записи трат с опциональной фильтрацией по датам и лимиту. */
export function listTransactions(
  params?: ListTransactionsParams,
): Promise<ApiTransactionRecord[]> {
  const query = new URLSearchParams();
  if (params?.from) {
    query.set('from', params.from);
  }
  if (params?.to) {
    query.set('to', params.to);
  }
  if (params?.limit !== undefined) {
    query.set('limit', String(params.limit));
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return requestJson<ApiTransactionRecord[]>(`/api/transactions${suffix}`, {
    method: 'GET',
  });
}

/** Сохраняет зашифрованную трату на сервере. */
export function createTransaction(
  envelope: EncryptedEnvelope,
  createdAt?: string,
): Promise<ApiTransactionRecord> {
  const payload =
    createdAt !== undefined
      ? {
          iv: envelope.iv,
          ciphertext: envelope.ciphertext,
          version: envelope.version,
          createdAt,
        }
      : {
          iv: envelope.iv,
          ciphertext: envelope.ciphertext,
          version: envelope.version,
        };

  return requestJson<ApiTransactionRecord>('/api/transactions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** Удаляет трату по идентификатору. */
export function deleteTransaction(id: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson<{ deleted: boolean; id: string }>(
    `/api/transactions/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

/** Загружает зашифрованные настройки бюджета; возвращает `null`, если настройки еще не созданы. */
export async function getSettings(): Promise<ApiSettingsResponse | null> {
  const response = await performRequest('/api/settings', { method: 'GET' });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const message = await readErrorMessage(response);
    throw new ApiError(response.status, message);
  }
  return (await response.json()) as ApiSettingsResponse;
}

/** Сохраняет или обновляет зашифрованные настройки бюджета. */
export function putSettings(envelope: EncryptedEnvelope): Promise<ApiSettingsResponse> {
  return requestJson<ApiSettingsResponse>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({
      iv: envelope.iv,
      ciphertext: envelope.ciphertext,
      version: envelope.version,
    }),
  });
}
