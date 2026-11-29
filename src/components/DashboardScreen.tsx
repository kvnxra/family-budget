import { useState } from 'react';
import { calculateMonthlySummary, formatRubles } from '../lib/budget-math';
import { triggerHapticImpact } from '../lib/telegram';
import type { BudgetSettingsPayload, DecryptedTransaction } from '../types/budget';
import { CategoryIcon } from './CategoryIcon';
import { ExpressiveBackdrop } from './ExpressiveBackdrop';
import { CloseIcon, PlusIcon, RefreshIcon, SettingsIcon } from './UiIcons';

interface DashboardScreenProps {
  transactions: DecryptedTransaction[];
  settings: BudgetSettingsPayload;
  busy: boolean;
  isSyncing?: boolean;
  errorMessage: string | null;
  onAddClick: () => void;
  onSettingsClick: () => void;
  onRefresh: () => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
}

function formatMonthHeading(date: Date): string {
  const monthName = date.toLocaleDateString('ru-RU', { month: 'long' });
  const capitalized = monthName.charAt(0).toUpperCase() + monthName.slice(1);
  return `${capitalized} ${date.getFullYear()}`;
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getLimitProgressTone(
  totalSpent: number,
  monthlyLimit: number,
): 'normal' | 'warning' | 'danger' {
  if (monthlyLimit <= 0 || totalSpent > monthlyLimit) {
    return totalSpent > 0 ? 'danger' : 'normal';
  }
  const ratio = totalSpent / monthlyLimit;
  if (ratio >= 0.8) {
    return 'warning';
  }
  return 'normal';
}

/** Главный экран Material 3 Expressive: сводка за месяц, чипы категорий и лента трат. */
export function DashboardScreen({
  transactions,
  settings,
  busy,
  isSyncing = false,
  errorMessage,
  onAddClick,
  onSettingsClick,
  onRefresh,
  onDeleteTransaction,
}: DashboardScreenProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [now] = useState(() => new Date());

  const summary = calculateMonthlySummary(transactions, settings, now);
  const categoryMap = new Map(settings.categories.map((cat) => [cat.id, cat]));
  const progressTone = getLimitProgressTone(summary.totalSpent, settings.monthlyLimit);
  const progressPercent =
    settings.monthlyLimit > 0
      ? Math.min(100, Math.round((summary.totalSpent / settings.monthlyLimit) * 100))
      : 0;

  return (
    <section className="screen dashboard-screen">
      <ExpressiveBackdrop variant="screen" />

      <div className="dashboard-content">
        <header className="top-bar">
          <div className="row">
            <h1 className="top-bar-title">{formatMonthHeading(now)}</h1>
            {isSyncing && (
              <span className="sync-pill" aria-live="polite">
                Синхронизация
              </span>
            )}
          </div>
          <div className="row">
            <button
              type="button"
              className="md-icon-btn"
              aria-label="Обновить данные"
              aria-busy={isSyncing}
              onClick={() => {
                triggerHapticImpact('light');
                void onRefresh();
              }}
              disabled={busy || isSyncing}
            >
              <RefreshIcon size={20} className={isSyncing ? 'is-spinning' : undefined} />
            </button>
            <button
              type="button"
              className="md-icon-btn"
              aria-label="Настройки"
              onClick={() => {
                triggerHapticImpact('light');
                onSettingsClick();
              }}
              disabled={busy}
            >
              <SettingsIcon size={20} />
            </button>
          </div>
        </header>

        <div className="md-hero-card">
          <ExpressiveBackdrop variant="card" />
          <div className="hero-card-content">
            <span className="label-muted">Потрачено</span>
            <div className="hero-amount tabular-nums">{formatRubles(summary.totalSpent)}</div>

            <div
              className="md-progress-track"
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`md-progress-fill tone-${progressTone}`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <div className="row space-between">
              <span className="body-muted tabular-nums">
                Лимит: {formatRubles(settings.monthlyLimit)}
              </span>
              <span className={`tabular-nums tone-text-${progressTone}`}>
                {summary.remainingLimit >= 0
                  ? `Остаток: ${formatRubles(summary.remainingLimit)}`
                  : `Перерасход: ${formatRubles(Math.abs(summary.remainingLimit))}`}
              </span>
            </div>
          </div>
        </div>

        {errorMessage && (
          <p className="md-error-banner" role="alert">
            {errorMessage}
          </p>
        )}

        {summary.byCategory.length > 0 && (
          <section className="stack-sm">
            <h2 className="section-title">Категории</h2>
            <div className="chips-wrap">
              {summary.byCategory.map((item) => (
                <div key={item.categoryId} className="md-stat-chip">
                  <CategoryIcon categoryId={item.categoryId} size={18} />
                  <span>{item.label}</span>
                  <strong className="tabular-nums">{formatRubles(item.total)}</strong>
                </div>
              ))}
            </div>
          </section>
        )}

        {summary.byAuthor.length > 0 && (
          <section className="stack-sm">
            <h2 className="section-title">Участники</h2>
            <div className="chips-wrap">
              {summary.byAuthor.map((member) => (
                <div key={member.author_tg_id} className="md-stat-chip">
                  <span>{member.name}</span>
                  <strong className="tabular-nums">{formatRubles(member.total)}</strong>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="stack-sm">
          <h2 className="section-title">Последние траты</h2>
          <div className="md-expressive-card">
            {transactions.length === 0 ? (
              <p className="body-muted">Пока нет трат</p>
            ) : (
              <ul className="tx-list">
                {transactions.map((tx) => {
                  const cat = categoryMap.get(tx.category);
                  const categoryLabel = cat?.label ?? tx.category;
                  const trimmedMerchant = tx.merchant.trim();
                  const hasMerchant = trimmedMerchant.length > 0;
                  const title = hasMerchant ? trimmedMerchant : categoryLabel;
                  const authorName =
                    settings.memberNames?.[String(tx.author_tg_id)]?.trim() ||
                    `Участник ${tx.author_tg_id}`;
                  const isConfirming = confirmDeleteId === tx.id;
                  const metaText = hasMerchant
                    ? `${categoryLabel} · ${authorName} · ${formatShortDate(tx.spentAt)}`
                    : `${authorName} · ${formatShortDate(tx.spentAt)}`;

                  return (
                    <li key={tx.id} className="tx-row">
                      <div className="row space-between">
                        <span className="tx-merchant">
                          <CategoryIcon categoryId={tx.category} size={18} />
                          <span>{title}</span>
                        </span>
                        <strong className="tx-amount tabular-nums">
                          {formatRubles(tx.amount)}
                        </strong>
                      </div>

                      <div className="row space-between">
                        <span className="tx-meta">{metaText}</span>

                        {isConfirming ? (
                          <div className="row">
                            <button
                              type="button"
                              className="md-danger-chip-btn"
                              onClick={() => {
                                triggerHapticImpact('medium');
                                setConfirmDeleteId(null);
                                void onDeleteTransaction(tx.id);
                              }}
                              disabled={busy}
                            >
                              Подтвердить
                            </button>
                            <button
                              type="button"
                              className="md-ghost-chip-btn"
                              onClick={() => {
                                triggerHapticImpact('light');
                                setConfirmDeleteId(null);
                              }}
                              disabled={busy}
                            >
                              Отмена
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="md-icon-btn"
                            aria-label="Удалить трату"
                            onClick={() => {
                              triggerHapticImpact('light');
                              setConfirmDeleteId(tx.id);
                            }}
                            disabled={busy}
                          >
                            <CloseIcon size={20} />
                          </button>
                        )}
                      </div>

                      {tx.note && <p className="tx-note">{tx.note}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>

      <button
        type="button"
        className="md-fab"
        onClick={() => {
          triggerHapticImpact('light');
          onAddClick();
        }}
        disabled={busy}
      >
        <PlusIcon size={20} />
        <span>Новая трата</span>
      </button>
    </section>
  );
}
