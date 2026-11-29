import { describe, expect, it } from 'vitest';
import type { BudgetSettingsPayload, DecryptedTransaction } from '../types/budget';
import {
  calculateMonthlySummary,
  formatRubles,
  parseAmountToKopecks,
  removeMemberEntry,
  suggestMerchants,
} from './budget-math';

function makeTx(
  overrides: Partial<DecryptedTransaction> & { id: string },
): DecryptedTransaction {
  return {
    amount: 10000,
    category: 'groceries',
    merchant: 'Пятерочка',
    spentAt: '2026-11-15T12:00:00',
    author_tg_id: 1001,
    created_at: '2026-11-15T12:00:00.000Z',
    ...overrides,
  };
}

describe('parseAmountToKopecks', () => {
  it('parses dot, comma, integer, and fractional amounts without float error', () => {
    expect(parseAmountToKopecks('450.50')).toBe(45050);
    expect(parseAmountToKopecks('450,50')).toBe(45050);
    expect(parseAmountToKopecks('450,5')).toBe(45050);
    expect(parseAmountToKopecks('19.99')).toBe(1999);
    expect(parseAmountToKopecks('1 250,05')).toBe(125005);
    expect(parseAmountToKopecks('0,99')).toBe(99);
    expect(parseAmountToKopecks(',50')).toBe(50);
    expect(parseAmountToKopecks('1000')).toBe(100000);
  });

  it('rejects invalid formats, negative numbers, and more than two decimals', () => {
    expect(parseAmountToKopecks('')).toBeNull();
    expect(parseAmountToKopecks('   ')).toBeNull();
    expect(parseAmountToKopecks('12.345')).toBeNull();
    expect(parseAmountToKopecks('-100')).toBeNull();
    expect(parseAmountToKopecks('12.')).toBeNull();
    expect(parseAmountToKopecks(',')).toBeNull();
    expect(parseAmountToKopecks('12,3.4')).toBeNull();
    expect(parseAmountToKopecks('abc')).toBeNull();
  });
});

describe('formatRubles', () => {
  it('formats whole rubles, kopecks, and negative values', () => {
    expect(formatRubles(0)).toBe('0 ₽');
    expect(formatRubles(150000)).toBe('1 500 ₽');
    expect(formatRubles(45050)).toBe('450,50 ₽');
    expect(formatRubles(45005)).toBe('450,05 ₽');
    expect(formatRubles(-25050)).toBe('-250,50 ₽');
  });
});

describe('calculateMonthlySummary', () => {
  const settings: BudgetSettingsPayload = {
    monthlyLimit: 100_000, // 1 000 ₽
    categories: [
      { id: 'groceries', label: 'Продукты', icon: 'groceries' },
      { id: 'cafe', label: 'Кафе', icon: 'cafe' },
    ],
    memberNames: {
      '1001': 'Мама',
      '1002': 'Папа',
    },
  };

  it('calculates remaining days including current day at month end and daily allowance', () => {
    const transactions: DecryptedTransaction[] = [
      makeTx({
        id: '1',
        amount: 30_000,
        category: 'groceries',
        merchant: '',
        author_tg_id: 1001,
        spentAt: '2026-11-10T10:00:00',
      }),
      makeTx({
        id: '2',
        amount: 25_050,
        category: 'cafe',
        author_tg_id: 1002,
        spentAt: '2026-11-30T09:00:00',
      }),
      makeTx({
        id: 'prev-month',
        amount: 99_999,
        category: 'groceries',
        author_tg_id: 1001,
        spentAt: '2026-10-31T23:00:00',
      }),
    ];

    const endOfMonth = new Date(2026, 10, 30, 18, 0, 0);
    const summary = calculateMonthlySummary(transactions, settings, endOfMonth);

    expect(summary.totalSpent).toBe(55_050);
    expect(summary.remainingLimit).toBe(44_950);
    expect(summary.remainingDays).toBe(1);
    expect(summary.dailyAllowance).toBe(44_950);
    expect(summary.byCategory).toEqual([
      {
        categoryId: 'groceries',
        label: 'Продукты',
        icon: 'groceries',
        total: 30_000,
        count: 1,
      },
      {
        categoryId: 'cafe',
        label: 'Кафе',
        icon: 'cafe',
        total: 25_050,
        count: 1,
      },
    ]);
    expect(summary.byAuthor).toEqual([
      { author_tg_id: 1001, name: 'Мама', total: 30_000, count: 1 },
      { author_tg_id: 1002, name: 'Папа', total: 25_050, count: 1 },
    ]);
  });

  it('handles budget overspend with negative remainingLimit and zero dailyAllowance', () => {
    const transactions: DecryptedTransaction[] = [
      makeTx({
        id: '1',
        amount: 125_050,
        spentAt: '2026-11-20T12:00:00',
      }),
    ];

    const midMonth = new Date(2026, 10, 20, 12, 0, 0);
    const summary = calculateMonthlySummary(transactions, settings, midMonth);

    expect(summary.totalSpent).toBe(125_050);
    expect(summary.remainingLimit).toBe(-25_050);
    expect(summary.remainingDays).toBe(11);
    expect(summary.dailyAllowance).toBe(0);
  });
});

describe('suggestMerchants', () => {
  const transactions: DecryptedTransaction[] = [
    makeTx({ id: '1', merchant: 'Пятерочка', spentAt: '2026-11-01T10:00:00Z' }),
    makeTx({ id: '2', merchant: 'пятерочка', spentAt: '2026-11-20T10:00:00Z' }),
    makeTx({ id: '3', merchant: 'Пятерочка', spentAt: '2026-11-25T10:00:00Z' }),
    makeTx({ id: '4', merchant: 'Перекресток', spentAt: '2026-11-24T10:00:00Z' }),
    makeTx({ id: '5', merchant: 'ВкусВилл', spentAt: '2026-11-26T10:00:00Z' }),
    makeTx({ id: '6', merchant: 'Аптека Ригла', spentAt: '2026-11-18T10:00:00Z' }),
    makeTx({ id: '7', merchant: 'ВкусВилл', spentAt: '2026-11-27T10:00:00Z' }),
  ];

  it('sorts unique merchants by frequency then recency', () => {
    expect(suggestMerchants(transactions, '', 5)).toEqual([
      'Пятерочка', // 3 раза
      'ВкусВилл', // 2 раза, 27 ноя
      'Перекресток', // 1 раз, 24 ноя
      'Аптека Ригла', // 1 раз, 18 ноя
    ]);
  });

  it('filters Cyrillic merchant names case-insensitively and ignores empty merchants', () => {
    const withEmpty = [...transactions, makeTx({ id: '8', merchant: '' })];
    expect(suggestMerchants(withEmpty, 'пЯт', 5)).toEqual(['Пятерочка']);
    expect(suggestMerchants(withEmpty, 'ВКУС', 5)).toEqual(['ВкусВилл']);
    expect(suggestMerchants(withEmpty, 'пере', 5)).toEqual(['Перекресток']);
    expect(suggestMerchants(withEmpty, '', 10)).not.toContain('');
  });
});

describe('removeMemberEntry', () => {
  it('removes a member by telegram_id without mutating the original map', () => {
    const initial = { '1001': 'Мама', '1002': 'Папа' };
    const updated = removeMemberEntry(initial, '1002');

    expect(updated).toEqual({ '1001': 'Мама' });
    expect(initial).toEqual({ '1001': 'Мама', '1002': 'Папа' });
  });
});
