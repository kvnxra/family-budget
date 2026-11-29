import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { parseAmountToKopecks, suggestMerchants } from '../lib/budget-math';
import { triggerHapticImpact, triggerHapticNotification } from '../lib/telegram';
import type {
  BudgetCategory,
  DecryptedTransaction,
  TransactionPayload,
} from '../types/budget';
import { CategoryIcon } from './CategoryIcon';
import { ArrowBackIcon } from './UiIcons';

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
  const [isTextFocused, setIsTextFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const merchantInputRef = useRef<HTMLInputElement | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);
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

  function handleTextKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    }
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
      <header className="inner-top-bar">
        <button
          type="button"
          className="md-icon-btn"
          aria-label="Назад"
          onClick={() => {
            triggerHapticImpact('light');
            onBack();
          }}
          disabled={busy}
        >
          <ArrowBackIcon size={20} />
        </button>
        <h1 className="inner-top-title">Новая трата</h1>
        <span aria-hidden="true" className="inner-top-spacer" />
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
                  <CategoryIcon categoryId={cat.id} size={18} />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>

          <input
            ref={merchantInputRef}
            className="md-input"
            type="text"
            enterKeyHint="done"
            value={merchant}
            onFocus={() => setIsTextFocused(true)}
            onBlur={() => setIsTextFocused(false)}
            onKeyDown={handleTextKeyDown}
            onChange={(event) => setMerchant(event.target.value)}
            placeholder="Магазин"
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
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    triggerHapticImpact('light');
                    setMerchant(item);
                    merchantInputRef.current?.blur();
                    setIsTextFocused(false);
                  }}
                  disabled={busy}
                >
                  {item}
                </button>
              ))}
            </div>
          )}

          <input
            ref={noteInputRef}
            className="md-input"
            type="text"
            enterKeyHint="done"
            value={note}
            onFocus={() => setIsTextFocused(true)}
            onBlur={() => setIsTextFocused(false)}
            onKeyDown={handleTextKeyDown}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Заметка"
            aria-label="Заметка"
            disabled={busy}
          />
        </div>

        <div className="quick-bottom-dock">
          <div className="quick-status-slot" aria-live="polite">
            {error && (
              <span className="quick-inline-error" role="alert">
                {error}
              </span>
            )}
          </div>

          {!isTextFocused && (
            <div className="keypad-grid" role="group" aria-label="Цифровая клавиатура">
              {KEYPAD_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className="md-keypad-btn tabular-nums"
                  onClick={() => handleKeypadPress(key)}
                  disabled={busy}
                >
                  {key}
                </button>
              ))}
            </div>
          )}

          <button type="submit" className="md-filled-btn" disabled={busy}>
            {busy ? 'Сохраняем...' : 'Сохранить'}
          </button>
        </div>
      </form>
    </section>
  );
}
