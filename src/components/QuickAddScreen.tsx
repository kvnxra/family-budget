import { useState, type FormEvent } from 'react';
import { parseAmountToKopecks, suggestMerchants } from '../lib/budget-math';
import { triggerHapticImpact, triggerHapticNotification } from '../lib/telegram';
import type {
  BudgetCategory,
  DecryptedTransaction,
  TransactionPayload,
} from '../types/budget';

interface QuickAddScreenProps {
  categories: BudgetCategory[];
  transactions: DecryptedTransaction[];
  busy: boolean;
  onSubmit: (payload: TransactionPayload) => Promise<void>;
  onBack: () => void;
}

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫'];

/** Экран быстрого добавления траты одной рукой с цифровой клавиатурой и чипами подсказок. */
export function QuickAddScreen({
  categories,
  transactions,
  busy,
  onSubmit,
  onBack,
}: QuickAddScreenProps) {
  const [amountInput, setAmountInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(
    categories[0]?.id ?? 'other',
  );
  const [merchant, setMerchant] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const suggestions = suggestMerchants(transactions, merchant, 5);

  function handleKeypadPress(key: string) {
    setError(null);
    triggerHapticImpact('light');

    if (key === '⌫') {
      setAmountInput((prev) => prev.slice(0, -1));
      return;
    }
    if (key === ',') {
      setAmountInput((prev) => {
        if (prev.includes(',') || prev.includes('.')) {
          return prev;
        }
        return prev.length === 0 ? '0,' : `${prev},`;
      });
      return;
    }

    setAmountInput((prev) => {
      const sepIndex = Math.max(prev.indexOf(','), prev.indexOf('.'));
      if (sepIndex !== -1 && prev.length - sepIndex > 2) {
        return prev;
      }
      if (prev === '0') {
        return key;
      }
      return `${prev}${key}`;
    });
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const kopecks = parseAmountToKopecks(amountInput);
    if (kopecks === null || kopecks <= 0) {
      setError('Введите сумму больше нуля');
      triggerHapticNotification('error');
      return;
    }

    const trimmedMerchant = merchant.trim();
    if (trimmedMerchant.length === 0) {
      setError('Укажите магазин или назначение траты');
      triggerHapticNotification('error');
      return;
    }

    const trimmedNote = note.trim();
    const payload: TransactionPayload = {
      amount: kopecks,
      category: selectedCategory,
      merchant: trimmedMerchant,
      spentAt: new Date().toISOString(),
      ...(trimmedNote.length > 0 ? { note: trimmedNote } : {}),
    };

    try {
      await onSubmit(payload);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'Не удалось сохранить трату',
      );
    }
  }

  return (
    <section className="screen quick-add-screen">
      <header className="top-bar">
        <button
          type="button"
          className="md-tonal-pill-btn"
          onClick={() => {
            triggerHapticImpact('light');
            onBack();
          }}
          disabled={busy}
        >
          Назад
        </button>
        <h1 className="top-bar-title">Новая трата</h1>
        <span aria-hidden="true" className="top-bar-spacer" />
      </header>

      <form className="quick-add-form" onSubmit={handleFormSubmit}>
        <div className="quick-amount-box" aria-label="Сумма в рублях">
          <span className="quick-amount-value tabular-nums">
            {amountInput.length > 0 ? amountInput : '0'}
          </span>
          <span className="quick-amount-currency">₽</span>
        </div>

        <div className="quick-middle-section">
          <div className="category-grid" role="radiogroup" aria-label="Категория">
            {categories.map((cat) => {
              const active = cat.id === selectedCategory;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={active ? 'md-filter-chip is-selected' : 'md-filter-chip'}
                  onClick={() => {
                    triggerHapticImpact('light');
                    setSelectedCategory(cat.id);
                  }}
                  disabled={busy}
                >
                  <span>{cat.icon}</span>
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>

          <input
            className="md-input"
            type="text"
            value={merchant}
            onChange={(event) => setMerchant(event.target.value)}
            placeholder="Магазин (например, Пятерочка)"
            aria-label="Магазин"
            disabled={busy}
          />

          {suggestions.length > 0 && (
            <div className="chips-wrap" aria-label="Подсказки магазинов">
              {suggestions.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="md-assist-chip"
                  onClick={() => {
                    triggerHapticImpact('light');
                    setMerchant(item);
                  }}
                  disabled={busy}
                >
                  {item}
                </button>
              ))}
            </div>
          )}

          <input
            className="md-input"
            type="text"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Заметка (опционально)"
            aria-label="Заметка"
            disabled={busy}
          />
        </div>

        {error && (
          <p className="md-error-banner" role="alert">
            {error}
          </p>
        )}

        <div className="quick-bottom-dock">
          <div className="keypad-grid" role="group" aria-label="Цифровая клавиатура">
            {KEYPAD_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                className="md-keypad-btn"
                onClick={() => handleKeypadPress(key)}
                disabled={busy}
              >
                {key}
              </button>
            ))}
          </div>

          <button type="submit" className="md-filled-btn" disabled={busy}>
            {busy ? 'Шифруем и сохраняем...' : 'Сохранить трату'}
          </button>
        </div>
      </form>
    </section>
  );
}
