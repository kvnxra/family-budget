import { describe, expect, it } from 'vitest';
import { buildBackupPayload, formatBackupFilename } from './backup';

describe('backup helpers', () => {
  it('formats UTC backup filename as family-budget-backup-YYYY-MM-DD.json', () => {
    const date = new Date('2026-11-29T18:30:00.000Z');
    expect(formatBackupFilename(date)).toBe('family-budget-backup-2026-11-29.json');
  });

  it('builds structured encrypted backup JSON payload without plaintext secrets', () => {
    const now = new Date('2026-11-29T19:00:00.000Z');
    const payload = buildBackupPayload({
      kdfSalt: 'c2FsdC0xNi1ieXRlcw==',
      settings: {
        iv: 'AAAAAAAAAAAAAAAA',
        ciphertext: 'ZW5jcnlwdGVkLXNldHRpbmdz',
        version: 1,
        updated_at: '2026-11-29T18:00:00.000Z',
      },
      transactions: [
        {
          id: 'tx-1',
          author_tg_id: 1001,
          created_at: '2026-11-29T18:10:00.000Z',
          iv: 'BBBBBBBBBBBBBBBB',
          ciphertext: 'ZW5jcnlwdGVkLXR4',
          version: 1,
        },
      ],
      now,
    });

    expect(payload).toEqual({
      version: 1,
      exportedAt: '2026-11-29T19:00:00.000Z',
      kdfSalt: 'c2FsdC0xNi1ieXRlcw==',
      settings: {
        iv: 'AAAAAAAAAAAAAAAA',
        ciphertext: 'ZW5jcnlwdGVkLXNldHRpbmdz',
        version: 1,
        updated_at: '2026-11-29T18:00:00.000Z',
      },
      transactions: [
        {
          id: 'tx-1',
          author_tg_id: 1001,
          created_at: '2026-11-29T18:10:00.000Z',
          iv: 'BBBBBBBBBBBBBBBB',
          ciphertext: 'ZW5jcnlwdGVkLXR4',
          version: 1,
        },
      ],
    });
  });
});
