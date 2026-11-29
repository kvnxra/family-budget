import type { BudgetSettingsPayload, DecryptedTransaction } from '../types/budget';

const AMOUNT_WITH_INTEGER_REGEX = /^(\d+)(?:[.,](\d{1,2}))?$/;
const AMOUNT_FRACTION_ONLY_REGEX = /^[.,](\d{1,2})$/;

/** Разбивка трат за месяц по одной категории. */
export interface CategoryBreakdownItem {
  categoryId: string;
  label: string;
  icon: string;
  total: number;
  count: number;
}

/** Разбивка трат за месяц по участнику семьи. */
export interface AuthorBreakdownItem {
  author_tg_id: number;
  name: string;
  total: number;
  count: number;
}

/** Сводка бюджета за текущий календарный месяц. */
export interface MonthlyBudgetSummary {
  totalSpent: number;
  remainingLimit: number;
  remainingDays: number;
  dailyAllowance: number;
  byCategory: CategoryBreakdownItem[];
  byAuthor: AuthorBreakdownItem[];
}

/**
 * Преобразует строковую сумму в рублях (с точкой или запятой) в целое число копеек
 * без промежуточных вычислений с плавающей запятой.
 */
export function parseAmountToKopecks(raw: string): number | null {
  const cleaned = raw.trim().replace(/[\s\u00A0]+/g, '');
  if (cleaned.length === 0) {
    return null;
  }

  let rublesText = '0';
  let kopecksText = '';

  const fullMatch = AMOUNT_WITH_INTEGER_REGEX.exec(cleaned);
  if (fullMatch !== null) {
    rublesText = fullMatch[1]!;
    kopecksText = fullMatch[2] ?? '';
  } else {
    const fracMatch = AMOUNT_FRACTION_ONLY_REGEX.exec(cleaned);
    if (fracMatch === null) {
      return null;
    }
    kopecksText = fracMatch[1]!;
  }

  const rubles = Number(rublesText);
  const kopecks = Number(kopecksText.padEnd(2, '0'));
  const total = rubles * 100 + kopecks;

  if (!Number.isSafeInteger(total)) {
    return null;
  }
  return total;
}

/** Форматирует сумму в копейках в строку вида `1 500 ₽` или `450,50 ₽`. */
export function formatRubles(kopecks: number): string {
  const rounded = Math.round(kopecks);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const rubles = Math.floor(abs / 100);
  const frac = abs % 100;
  const formattedRubles = rubles.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  if (frac === 0) {
    return `${sign}${formattedRubles} ₽`;
  }
  return `${sign}${formattedRubles},${String(frac).padStart(2, '0')} ₽`;
}

/** Рассчитывает итоги бюджета, дневной остаток и разбивки за календарный месяц даты `now`. */
export function calculateMonthlySummary(
  transactions: DecryptedTransaction[],
  settings: BudgetSettingsPayload,
  now: Date = new Date(),
): MonthlyBudgetSummary {
  const targetYear = now.getFullYear();
  const targetMonth = now.getMonth();
  const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const remainingDays = Math.max(1, daysInMonth - now.getDate() + 1);

  const categoryMeta = new Map(
    settings.categories.map((category) => [category.id, category]),
  );
  const categoryTotals = new Map<string, { total: number; count: number }>();
  const authorTotals = new Map<number, { total: number; count: number }>();

  let totalSpent = 0;

  for (const tx of transactions) {
    const spentDate = new Date(tx.spentAt);
    if (Number.isNaN(spentDate.getTime())) {
      continue;
    }
    if (
      spentDate.getFullYear() !== targetYear ||
      spentDate.getMonth() !== targetMonth
    ) {
      continue;
    }

    totalSpent += tx.amount;

    const currentCat = categoryTotals.get(tx.category) ?? { total: 0, count: 0 };
    currentCat.total += tx.amount;
    currentCat.count += 1;
    categoryTotals.set(tx.category, currentCat);

    const currentAuthor = authorTotals.get(tx.author_tg_id) ?? { total: 0, count: 0 };
    currentAuthor.total += tx.amount;
    currentAuthor.count += 1;
    authorTotals.set(tx.author_tg_id, currentAuthor);
  }

  const remainingLimit = settings.monthlyLimit - totalSpent;
  const dailyAllowance =
    remainingLimit > 0 ? Math.floor(remainingLimit / remainingDays) : 0;

  const byCategory: CategoryBreakdownItem[] = Array.from(
    categoryTotals.entries(),
    ([categoryId, stats]) => {
      const meta = categoryMeta.get(categoryId);
      return {
        categoryId,
        label: meta?.label ?? categoryId,
        icon: meta?.icon ?? categoryId,
        total: stats.total,
        count: stats.count,
      };
    },
  ).sort((a, b) => b.total - a.total);

  const byAuthor: AuthorBreakdownItem[] = Array.from(
    authorTotals.entries(),
    ([authorTgId, stats]) => {
      const customName = settings.memberNames?.[String(authorTgId)]?.trim();
      return {
        author_tg_id: authorTgId,
        name: customName && customName.length > 0 ? customName : `Участник ${authorTgId}`,
        total: stats.total,
        count: stats.count,
      };
    },
  ).sort((a, b) => b.total - a.total);

  return {
    totalSpent,
    remainingLimit,
    remainingDays,
    dailyAllowance,
    byCategory,
    byAuthor,
  };
}

/**
 * Возвращает уникальные названия магазинов из истории, отфильтрованные по подстроке
 * без учета регистра (включая кириллицу) и отсортированные по частоте и свежести.
 */
export function suggestMerchants(
  transactions: DecryptedTransaction[],
  query: string,
  limit = 5,
): string[] {
  if (limit <= 0) {
    return [];
  }

  const normalizedQuery = query.trim().toLocaleLowerCase('ru-RU');
  const statsByMerchant = new Map<
    string,
    { displayName: string; count: number; latestTimestamp: number }
  >();

  for (const tx of transactions) {
    const trimmedName = tx.merchant.trim();
    if (trimmedName.length === 0) {
      continue;
    }

    const normalizedName = trimmedName.toLocaleLowerCase('ru-RU');
    const spentMs = Date.parse(tx.spentAt);
    const createdMs = Date.parse(tx.created_at);
    const timestamp = Number.isNaN(spentMs)
      ? Number.isNaN(createdMs)
        ? 0
        : createdMs
      : spentMs;

    const existing = statsByMerchant.get(normalizedName);
    if (!existing) {
      statsByMerchant.set(normalizedName, {
        displayName: trimmedName,
        count: 1,
        latestTimestamp: timestamp,
      });
    } else {
      existing.count += 1;
      if (timestamp >= existing.latestTimestamp) {
        existing.latestTimestamp = timestamp;
        existing.displayName = trimmedName;
      }
    }
  }

  return Array.from(statsByMerchant.entries())
    .filter(([normalizedName]) =>
      normalizedQuery.length === 0 ? true : normalizedName.includes(normalizedQuery),
    )
    .sort(([, a], [, b]) => b.count - a.count || b.latestTimestamp - a.latestTimestamp)
    .slice(0, limit)
    .map(([, entry]) => entry.displayName);
}

/** Удаляет участника из словаря локальных имен без мутации исходного объекта. */
export function removeMemberEntry(
  members: Record<string, string>,
  tgId: string,
): Record<string, string> {
  const next = { ...members };
  delete next[tgId];
  return next;
}
