import { describe, expect, it } from 'vitest';
import { AuthError, verifyInitData } from './auth';
import { createSignedInitData } from './test-helpers';

describe('verifyInitData', () => {
  const botToken = '123456789:test-bot-token';
  const allowedIds = new Set<number>([1001, 1002]);
  const nowSeconds = 1_760_000_000;
  const maxAuthAgeSeconds = 3600;

  it('verifies valid initData from an allowlisted user', async () => {
    const authDate = nowSeconds - 120;
    const initData = await createSignedInitData({
      botToken,
      authDate,
      user: { id: 1001, first_name: 'Анна' },
      extraParams: { query_id: 'AAHdF6IQAAAAAN0XohDhrOrc' },
    });

    const result = await verifyInitData(
      initData,
      botToken,
      allowedIds,
      maxAuthAgeSeconds,
      nowSeconds,
    );

    expect(result).toEqual({ userId: 1001, authDate });
  });

  it('throws AuthError(401) when a single character in user field is tampered', async () => {
    const initData = await createSignedInitData({
      botToken,
      authDate: nowSeconds - 30,
      user: { id: 1001, first_name: 'Анна' },
    });

    const params = new URLSearchParams(initData);
    const originalUser = params.get('user')!;
    const tamperedUser = originalUser.replace('1001', '1002');
    expect(tamperedUser).not.toBe(originalUser);
    params.set('user', tamperedUser);

    await expect(
      verifyInitData(
        params.toString(),
        botToken,
        allowedIds,
        maxAuthAgeSeconds,
        nowSeconds,
      ),
    ).rejects.toMatchObject({
      name: 'AuthError',
      status: 401,
    });
  });

  it('throws AuthError(401) when auth_date is expired or too far in the future', async () => {
    const expiredInitData = await createSignedInitData({
      botToken,
      authDate: nowSeconds - maxAuthAgeSeconds - 1,
      user: { id: 1001, first_name: 'Анна' },
    });

    await expect(
      verifyInitData(
        expiredInitData,
        botToken,
        allowedIds,
        maxAuthAgeSeconds,
        nowSeconds,
      ),
    ).rejects.toMatchObject({
      name: 'AuthError',
      status: 401,
    });

    const futureInitData = await createSignedInitData({
      botToken,
      authDate: nowSeconds + 61,
      user: { id: 1001, first_name: 'Анна' },
    });

    await expect(
      verifyInitData(
        futureInitData,
        botToken,
        allowedIds,
        maxAuthAgeSeconds,
        nowSeconds,
      ),
    ).rejects.toBeInstanceOf(AuthError);
  });

  it('throws AuthError(403) for valid signature when user.id is not in allowlist', async () => {
    const initData = await createSignedInitData({
      botToken,
      authDate: nowSeconds - 10,
      user: { id: 9999, first_name: 'Посторонний' },
    });

    await expect(
      verifyInitData(
        initData,
        botToken,
        allowedIds,
        maxAuthAgeSeconds,
        nowSeconds,
      ),
    ).rejects.toMatchObject({
      name: 'AuthError',
      status: 403,
    });
  });

  it('throws AuthError(401) when hash is missing or malformed', async () => {
    const initData = await createSignedInitData({
      botToken,
      authDate: nowSeconds - 10,
      user: { id: 1001, first_name: 'Анна' },
    });

    const params = new URLSearchParams(initData);
    params.delete('hash');

    await expect(
      verifyInitData(
        params.toString(),
        botToken,
        allowedIds,
        maxAuthAgeSeconds,
        nowSeconds,
      ),
    ).rejects.toMatchObject({
      name: 'AuthError',
      status: 401,
    });
  });
});
