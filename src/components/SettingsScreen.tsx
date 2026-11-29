import { useEffect, useState, type FormEvent } from 'react';
import { parseAmountToKopecks, removeMemberEntry } from '../lib/budget-math';
import { triggerHapticImpact, triggerHapticNotification } from '../lib/telegram';
import type { ThemePreference } from '../lib/theme';
import type { BudgetSettingsPayload, DecryptedTransaction } from '../types/budget';
import { ArrowBackIcon, CloseIcon } from './UiIcons';

interface SettingsScreenProps {
  settings: BudgetSettingsPayload;
  transactions: DecryptedTransaction[];
  busy: boolean;
  themePreference?: ThemePreference;
  onChangeTheme?: (preference: ThemePreference) => void;
  onSave: (nextSettings: BudgetSettingsPayload) => Promise<void>;
  onLockVault: () => Promise<void>;
  onBack: () => void;
}

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'auto', label: 'Авто' },
  { value: 'light', label: 'Светлая' },
  { value: 'dark', label: 'Темная' },
];

function kopecksToInputValue(kopecks: number): string {
  const rubles = Math.floor(kopecks / 100);
  const frac = kopecks % 100;
  if (frac === 0) {
    return String(rubles);
  }
  return `${rubles},${String(frac).padStart(2, '0')}`;
}

function collectInitialMembers(
  settings: BudgetSettingsPayload,
  transactions: DecryptedTransaction[],
): Record<string, string> {
  const result: Record<string, string> = { ...(settings.memberNames ?? {}) };
  for (const tx of transactions) {
    const key = String(tx.author_tg_id);
    if (!(key in result)) {
      result[key] = '';
    }
  }
  if (typeof window !== 'undefined') {
    const currentTgId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    if (currentTgId !== undefined && !(String(currentTgId) in result)) {
      result[String(currentTgId)] = '';
    }
  }
  return result;
}

/** Экран настроек лимита, темы, имен участников и сброса ключа в Material 3 Expressive. */
export function SettingsScreen({
  settings,
  transactions,
  busy,
  themePreference = 'auto',
  onChangeTheme,
  onSave,
  onLockVault,
  onBack,
}: SettingsScreenProps) {
  const [limitInput, setLimitInput] = useState(() =>
    kopecksToInputValue(settings.monthlyLimit),
  );
  const [memberNames, setMemberNames] = useState<Record<string, string>>(() =>
    collectInitialMembers(settings, transactions),
  );
  const [newTgId, setNewTgId] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!savedNotice) {
      return;
    }
    const timer = window.setTimeout(() => setSavedNotice(false), 2000);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  function handleAddMember() {
    triggerHapticImpact('light');
    const trimmedId = newTgId.trim();
    if (!/^\d+$/.test(trimmedId)) {
      setError('Telegram ID должен состоять из цифр');
      triggerHapticNotification('error');
      return;
    }
    setError(null);
    setMemberNames((prev) => ({
      ...prev,
      [trimmedId]: newMemberName.trim(),
    }));
    setNewTgId('');
    setNewMemberName('');
  }

  function handleDeleteMember(tgId: string) {
    triggerHapticImpact('light');
    setMemberNames((prev) => removeMemberEntry(prev, tgId));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSavedNotice(false);
    triggerHapticImpact('light');

    const monthlyLimit = parseAmountToKopecks(limitInput);
    if (monthlyLimit === null || monthlyLimit <= 0) {
      setError('Укажите корректный месячный лимит больше нуля');
      triggerHapticNotification('error');
      return;
    }

    const cleanedNames: Record<string, string> = {};
    for (const [tgId, name] of Object.entries(memberNames)) {
      const trimmed = name.trim();
      if (trimmed.length > 0) {
        cleanedNames[tgId] = trimmed;
      }
    }

    try {
      await onSave({
        ...settings,
        monthlyLimit,
        memberNames: cleanedNames,
      });
      setSavedNotice(true);
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : 'Не удалось сохранить настройки',
      );
    }
  }

  const memberIds = Object.keys(memberNames);

  return (
    <section className="screen settings-screen">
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
        <h1 className="inner-top-title">Настройки</h1>
        <span aria-hidden="true" className="inner-top-spacer" />
      </header>

      <div className="md-expressive-card stack-sm">
        <h2 className="section-title">Оформление</h2>
        <div className="md-segmented" role="radiogroup" aria-label="Выбор темы">
          {THEME_OPTIONS.map((option) => {
            const active = themePreference === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={active ? 'md-segment-btn is-selected' : 'md-segment-btn'}
                onClick={() => {
                  triggerHapticImpact('light');
                  onChangeTheme?.(option.value);
                }}
                disabled={busy}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <form className="stack" onSubmit={handleSubmit}>
        <div className="md-expressive-card stack-sm">
          <h2 className="section-title">Месячный лимит</h2>
          <label className="md-field">
            <span className="md-field-label">Бюджет на календарный месяц (₽)</span>
            <input
              className="md-input tabular-nums"
              type="text"
              inputMode="decimal"
              value={limitInput}
              onChange={(event) => setLimitInput(event.target.value)}
              disabled={busy}
            />
          </label>
        </div>

        <div className="md-expressive-card stack-sm">
          <h2 className="section-title">Имена участников</h2>
          {memberIds.length === 0 ? (
            <p className="body-muted">
              Добавьте Telegram ID, чтобы отображать имена вместо числовых ID.
            </p>
          ) : (
            <div className="stack-sm">
              {memberIds.map((tgId) => (
                <div key={tgId} className="member-row">
                  <label className="md-field member-input-field">
                    <span className="md-field-label">ID {tgId}</span>
                    <input
                      className="md-input"
                      type="text"
                      value={memberNames[tgId] ?? ''}
                      onChange={(event) =>
                        setMemberNames((prev) => ({
                          ...prev,
                          [tgId]: event.target.value,
                        }))
                      }
                      placeholder="Имя"
                      disabled={busy}
                    />
                  </label>
                  <button
                    type="button"
                    className="md-icon-btn member-delete-btn"
                    aria-label={`Удалить участника ${tgId}`}
                    onClick={() => handleDeleteMember(tgId)}
                    disabled={busy}
                  >
                    <CloseIcon size={18} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="add-member-form">
            <div className="add-member-inputs">
              <input
                className="md-input"
                type="text"
                inputMode="numeric"
                value={newTgId}
                onChange={(event) => setNewTgId(event.target.value)}
                placeholder="Telegram ID"
                aria-label="Telegram ID"
                disabled={busy}
              />
              <input
                className="md-input"
                type="text"
                value={newMemberName}
                onChange={(event) => setNewMemberName(event.target.value)}
                placeholder="Имя"
                aria-label="Имя участника"
                disabled={busy}
              />
            </div>
            <button
              type="button"
              className="md-tonal-btn add-member-submit"
              onClick={handleAddMember}
              disabled={busy}
            >
              Добавить
            </button>
          </div>
        </div>

        {error && (
          <p className="md-error-banner" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          className={savedNotice ? 'md-filled-btn is-saved' : 'md-filled-btn'}
          disabled={busy}
        >
          {busy ? 'Сохраняем...' : savedNotice ? 'Сохранено' : 'Сохранить'}
        </button>
      </form>

      <div className="md-expressive-card stack-sm">
        <h2 className="section-title">Ключ на устройстве</h2>
        <p className="body-muted">
          Сбросит ключ на этом устройстве. Данные семьи сохранятся.
        </p>

        {confirmReset ? (
          <div className="row">
            <button
              type="button"
              className="md-danger-btn"
              onClick={() => {
                triggerHapticImpact('medium');
                setConfirmReset(false);
                void onLockVault();
              }}
              disabled={busy}
            >
              Подтвердить сброс
            </button>
            <button
              type="button"
              className="md-tonal-btn"
              onClick={() => {
                triggerHapticImpact('light');
                setConfirmReset(false);
              }}
              disabled={busy}
            >
              Отмена
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="md-danger-btn"
            onClick={() => {
              triggerHapticImpact('light');
              setConfirmReset(true);
            }}
            disabled={busy}
          >
            Сбросить ключ на этом устройстве
          </button>
        )}
      </div>
    </section>
  );
}
