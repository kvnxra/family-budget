import { useState } from 'react';
import { DashboardScreen } from './components/DashboardScreen';
import { QuickAddScreen } from './components/QuickAddScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { VaultScreen } from './components/VaultScreen';
import { useBudget } from './hooks/useBudget';
import { triggerHapticImpact } from './lib/telegram';
import type { TransactionPayload } from './types/budget';

type ActiveTab = 'dashboard' | 'add' | 'settings';

export default function App() {
  const budget = useBudget();
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  async function handleAddTransaction(payload: TransactionPayload) {
    await budget.addTransaction(payload);
    setActiveTab('dashboard');
  }

  return (
    <main className="app-shell">
      {budget.status === 'loading' && (
        <section className="screen status-screen">
          <div className="md-expressive-card stack-sm">
            <h1 className="headline-title">Семейный бюджет</h1>
            <p className="body-muted">Подключаемся к зашифрованному хранилищу...</p>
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
            <button
              type="button"
              className="md-filled-btn"
              onClick={() => {
                triggerHapticImpact('light');
                budget.retryBootstrap();
              }}
            >
              Повторить
            </button>
          </div>
        </section>
      )}

      {(budget.status === 'setup' || budget.status === 'unlock') && (
        <VaultScreen
          mode={budget.status}
          busy={budget.busy}
          errorMessage={budget.errorMessage}
          onSetup={budget.setup}
          onCompleteSetup={budget.completeSetup}
          onUnlock={budget.unlock}
        />
      )}

      {budget.status === 'ready' && activeTab === 'dashboard' && (
        <DashboardScreen
          transactions={budget.transactions}
          settings={budget.settings}
          busy={budget.busy}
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
          onSave={budget.saveSettings}
          onLockVault={async () => {
            await budget.lockVault();
            setActiveTab('dashboard');
          }}
          onBack={() => setActiveTab('dashboard')}
        />
      )}
    </main>
  );
}
