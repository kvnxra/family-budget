import { useState, type FormEvent } from 'react';
import type { SetupOptions } from '../hooks/useBudget';
import { parseAmountToKopecks } from '../lib/budget-math';
import { triggerHapticImpact, triggerHapticNotification } from '../lib/telegram';
import type { ResolvedTheme } from '../lib/theme';
import { ExpressiveQrCode } from './ExpressiveQrCode';

interface VaultScreenProps {
  mode: 'setup' | 'unlock';
  busy: boolean;
  errorMessage: string | null;
  resolvedTheme?: ResolvedTheme;
  onSetup: (
    passphrase: string,
    monthlyLimitKopecks: number,
    options?: SetupOptions,
  ) => Promise<boolean>;
  onCompleteSetup: () => void;
  onUnlock: (passphrase: string) => Promise<void>;
}

function QrBadgeIcon() {
  return (
    <div className="vault-badge-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor">
        <path d="M3 3h8v8H3V3zm2 2v4h4V5H5zm8-2h8v8h-8V3zm2 2v4h4V5h-4zM3 13h8v8H3v-8zm2 2v4h4v-4H5zm10 0h2v2h-2v-2zm4-2h2v4h-2v-4zm-4 6h2v2h-2v-2zm4 0h2v2h-2v-2zm-2-2h2v2h-2v-2z" />
      </svg>
    </div>
  );
}

/** Экран настройки, QR-обмена и разблокировки семейного хранилища в стиле Android 17. */
export function VaultScreen({
  mode,
  busy,
  errorMessage,
  resolvedTheme = 'dark',
  onSetup,
  onCompleteSetup,
  onUnlock,
}: VaultScreenProps) {
  const [passphrase, setPassphrase] = useState('');
  const [limitInput, setLimitInput] = useState('100000');
  const [showPhrase, setShowPhrase] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [shareStage, setShareStage] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError(null);
    triggerHapticImpact('light');

    if (passphrase.trim().length === 0) {
      setValidationError('Введите семейную фразу-пароль');
      triggerHapticNotification('error');
      return;
    }

    if (mode === 'setup') {
      const limitKopecks = parseAmountToKopecks(limitInput);
      if (limitKopecks === null || limitKopecks <= 0) {
        setValidationError('Укажите корректный месячный лимит больше нуля');
        triggerHapticNotification('error');
        return;
      }

      const created = await onSetup(passphrase, limitKopecks, { holdScreen: true });
      if (created) {
        setShareStage(true);
      }
      return;
    }

    await onUnlock(passphrase);
  }

  function handleFinishShare() {
    triggerHapticImpact('light');
    setPassphrase('');
    setShareStage(false);
    onCompleteSetup();
  }

  const displayedError = validationError ?? errorMessage;

  if (mode === 'setup' && shareStage) {
    return (
      <section className="screen vault-screen">
        <div className="vault-hero-header">
          <QrBadgeIcon />
          <h1 className="headline-title">Поделитесь семейным ключом</h1>
          <p className="body-muted">
            Покажите QR-код или передайте фразу партнеру для входа в общий бюджет.
          </p>
        </div>

        <ExpressiveQrCode value={passphrase} resolvedTheme={resolvedTheme} />

        <button type="button" className="md-filled-btn" onClick={handleFinishShare}>
          Готово, открыть бюджет
        </button>
      </section>
    );
  }

  return (
    <section className="screen vault-screen">
      <div className="md-expressive-card vault-card">
        <div className="vault-hero-header">
          <QrBadgeIcon />
          <h1 className="headline-title">
            {mode === 'setup' ? 'Семейное хранилище' : 'Разблокировка'}
          </h1>
          <p className="body-muted">
            {mode === 'setup'
              ? 'Общая фраза шифрует траты на устройстве. Сервер хранит только закрытый шифр.'
              : 'Введите общую фразу-пароль для расшифровки семейного бюджета на этом устройстве.'}
          </p>
        </div>

        <form className="stack" onSubmit={handleSubmit}>
          <label className="md-field">
            <span className="md-field-label">Семейная фраза-пароль</span>
            <div className="row">
              <input
                className="md-input"
                type={showPhrase ? 'text' : 'password'}
                value={passphrase}
                onChange={(event) => setPassphrase(event.target.value)}
                placeholder="теплый-дом-осень-2026"
                autoComplete="off"
                disabled={busy}
              />
              <button
                type="button"
                className="md-tonal-btn"
                onClick={() => {
                  triggerHapticImpact('light');
                  setShowPhrase((prev) => !prev);
                }}
                disabled={busy}
              >
                {showPhrase ? 'Скрыть' : 'Показать'}
              </button>
            </div>
          </label>

          {mode === 'setup' && (
            <label className="md-field">
              <span className="md-field-label">Месячный лимит (₽)</span>
              <input
                className="md-input tabular-nums"
                type="text"
                inputMode="decimal"
                value={limitInput}
                onChange={(event) => setLimitInput(event.target.value)}
                placeholder="100000"
                disabled={busy}
              />
            </label>
          )}

          {displayedError && (
            <p className="md-error-banner" role="alert">
              {displayedError}
            </p>
          )}

          <button type="submit" className="md-filled-btn" disabled={busy}>
            {busy
              ? 'Вычисляем ключ...'
              : mode === 'setup'
                ? 'Создать хранилище'
                : 'Разблокировать'}
          </button>
        </form>
      </div>
    </section>
  );
}
