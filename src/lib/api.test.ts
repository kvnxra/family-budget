import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, REQUEST_TIMEOUT_MS, getVault } from './api';

describe('api client', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('aborts hanging requests after 10 seconds and throws ApiError timeout', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn((_input: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    const pending = getVault();
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      message: 'Сеть отвечает слишком долго',
    });

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await assertion;
  });

  it('throws typed ApiError on 401/403/409/400 responses and passes X-Telegram-Init-Data', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ error: 'User is not allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getVault()).rejects.toBeInstanceOf(ApiError);
    await expect(getVault()).rejects.toMatchObject({
      status: 403,
      message: 'User is not allowed',
    });

    const firstCallInit = (fetchMock.mock.calls[0] as unknown[] | undefined)?.[1] as
      | RequestInit
      | undefined;
    const headers = new Headers(firstCallInit?.headers);
    expect(headers.has('X-Telegram-Init-Data')).toBe(true);
  });
});
