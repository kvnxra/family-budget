import { useCallback, useEffect, useState } from 'react';
import { DashboardScreen } from './components/DashboardScreen';
import { ExpressiveLoader } from './components/ExpressiveLoader';
import { QuickAddScreen } from './components/QuickAddScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { useBudget } from './hooks/useBudget';
import { clearVaultKey } from './lib/keystore';
import { triggerHapticImpact } from './lib/telegram';
import {
  applyTheme,
  getStoredThemePreference,
  saveThemePreference,
  subscribeAutoThemeChanges,
  type ThemePreference,
} from './lib/theme';
import type { TransactionPayload } from './types/budget';

type ActiveTab = 'dashboard' | 'add' | 'settings';

const LOADING_RETRY_DELAY_MS = 5000;

export default function App() {
  const budget = useBudget();
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [themePreference, setThemePreference] = useState<ThemePreference>(() =>
    getStoredThemePreference(),
  );
  const [showLoadingRetry, setShowLoadingRetry] = useState(false);

  const handleChangeTheme = useCallback((nextPreference: ThemePreference) => {
    saveThemePreference(nextPreference);
    setThemePreference(nextPreference);
    applyTheme(nextPreference);
  }, []);

  useEffect(() => {
    applyTheme(themePreference);
    if (themePreference !== 'auto') {
      return;
    }

    return subscribeAutoThemeChanges(() => {
      applyTheme('auto');
    });
  }, [themePreference]);

  useEffect(() => {
    if (budget.status !== 'loading') {
      return;
    }

    const timer = window.setTimeout(() => {
      setShowLoadingRetry(true);
    }, LOADING_RETRY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [budget.status]);

  async function handleAddTransaction(payload: TransactionPayload) {
    await budget.addTransaction(payload);
    setActiveTab('dashboard');
  }

  async function handleClearCacheAndRetry() {
    triggerHapticImpact('light');
    setShowLoadingRetry(false);
    await clearVaultKey();
    budget.retryBootstrap();
  }

  return (
    <main className="app-shell">
      {budget.status === 'loading' && (
        <section className="screen status-screen">
          <div className="md-expressive-card loading-card">
            <ExpressiveLoader size="lg" />
            <h1 className="headline-title">Семейный бюджет</h1>
            <p className="body-muted">Подключаемся к зашифрованному хранилищу...</p>
            {showLoadingRetry && (
              <button
                type="button"
                className="md-tonal-btn"
                onClick={() => {
                  triggerHapticImpact('light');
                  setShowLoadingRetry(false);
                  budget.retryBootstrap();
                }}
              >
                Повторить
              </button>
            )}
          </div>
        </section>
      )}

      {budget.status === 'forbidden' && (
        <section className="screen status-screen">
          <div className="md-expressive-card stack-sm">
            <h1 className="headline-title">Доступ закрыт</h1>
            <p className="md-error-banner">
              Ваш Telegram-аккаунт отсутствует в белом списке семейного бюджета.
            </p>
          </div>
        </section>
      )}

      {budget.status === 'error' && (
        <section className="screen status-screen">
          <div className="md-expressive-card stack">
            <h1 className="headline-title">Ошибка подключения</h1>
            <p className="md-error-banner">
              {budget.errorMessage ?? 'Не удалось связаться с сервером'}
            </p>
            <div className="stack-sm">
              <button
                type="button"
                className="md-filled-btn"
                onClick={() => {
                  triggerHapticImpact('light');
                  setShowLoadingRetry(false);
                  budget.retryBootstrap();
                }}
              >
                Повторить
              </button>
              <button
                type="button"
                className="md-outlined-btn"
                onClick={() => void handleClearCacheAndRetry()}
              >
                Очистить кеш устройства
              </button>
            </div>
          </div>
        </section>
      )}

      {budget.status === 'ready' && activeTab === 'dashboard' && (
        <DashboardScreen
          transactions={budget.transactions}
          settings={budget.settings}
          busy={budget.busy}
          isSyncing={budget.isSyncing}
          errorMessage={budget.errorMessage}
          onAddClick={() => setActiveTab('add')}
          onSettingsClick={() => setActiveTab('settings')}
          onRefresh={budget.refresh}
          onDeleteTransaction={budget.removeTransaction}
        />
      )}

      {budget.status === 'ready' && activeTab === 'add' && (
        <QuickAddScreen
          categories={budget.settings.categories}
          transactions={budget.transactions}
          busy={budget.busy}
          onSubmit={handleAddTransaction}
          onBack={() => setActiveTab('dashboard')}
        />
      )}

      {budget.status === 'ready' && activeTab === 'settings' && (
        <SettingsScreen
          settings={budget.settings}
          transactions={budget.transactions}
          busy={budget.busy}
          themePreference={themePreference}
          onChangeTheme={handleChangeTheme}
          onSave={budget.saveSettings}
          onResetKey={async () => {
            await budget.resetLocalKey();
            setActiveTab('dashboard');
          }}
          onBack={() => setActiveTab('dashboard')}
        />
      )}
    </main>
  );
}
