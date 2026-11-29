import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from '../hooks/useBudget';
import { LIGHT_QR_PALETTE } from '../lib/qr-geometry';
import type { BudgetSettingsPayload, DecryptedTransaction } from '../types/budget';
import { CategoryIcon } from './CategoryIcon';
import { DashboardScreen } from './DashboardScreen';
import { ExpressiveBackdrop } from './ExpressiveBackdrop';
import { ExpressiveLoader } from './ExpressiveLoader';
import { ExpressiveQrCode } from './ExpressiveQrCode';
import { QuickAddScreen } from './QuickAddScreen';
import { SettingsScreen } from './SettingsScreen';

const sampleSettings: BudgetSettingsPayload = {
  monthlyLimit: 10_000_000,
  categories: DEFAULT_CATEGORIES,
  memberNames: {
    '1001': 'Мама',
    '1002': 'Папа',
  },
};

const sampleTransactions: DecryptedTransaction[] = [
  {
    id: 'tx-1',
    amount: 45050,
    category: 'groceries',
    merchant: '',
    spentAt: new Date().toISOString(),
    author_tg_id: 1001,
    created_at: new Date().toISOString(),
  },
];

describe('CategoryIcon', () => {
  it('renders monochrome Material Symbols Rounded SVG icons for all categories', () => {
    for (const category of DEFAULT_CATEGORIES) {
      const html = renderToStaticMarkup(<CategoryIcon categoryId={category.id} />);
      expect(html).toContain('<svg');
      expect(html).toContain('stroke="currentColor"');
      expect(html).toContain(`data-category-icon="${category.id}"`);
    }
  });
});

describe('ExpressiveBackdrop', () => {
  it('renders card and screen decorative M3 Expressive vector shapes', () => {
    const cardHtml = renderToStaticMarkup(<ExpressiveBackdrop variant="card" />);
    expect(cardHtml).toContain('expressive-backdrop-card');
    expect(cardHtml).toContain('<svg');

    const screenHtml = renderToStaticMarkup(<ExpressiveBackdrop variant="screen" />);
    expect(screenHtml).toContain('expressive-backdrop-screen');
    expect(screenHtml).toContain('shape-top');
    expect(screenHtml).toContain('shape-bottom');
  });
});

describe('ExpressiveLoader', () => {
  it('renders contained circular container and SVG cookie path for sm, md, lg sizes', () => {
    const lgHtml = renderToStaticMarkup(<ExpressiveLoader size="lg" />);
    expect(lgHtml).toContain('md-expressive-loader size-lg is-contained');
    expect(lgHtml).toContain('width:64px;height:64px');
    expect(lgHtml).toContain('role="status"');
    expect(lgHtml).toContain('<svg');
    expect(lgHtml).toContain('<path');
    expect(lgHtml).toContain('fill="currentColor"');

    const smHtml = renderToStaticMarkup(<ExpressiveLoader size="sm" label="Синхронизация" />);
    expect(smHtml).toContain('md-expressive-loader size-sm is-contained');
    expect(smHtml).toContain('width:20px;height:20px');
    expect(smHtml).toContain('aria-label="Синхронизация"');
  });
});

describe('DashboardScreen', () => {
  it('renders clean empty state without daily badge, with gear icon, sync loader, and backdrop', () => {
    const html = renderToStaticMarkup(
      <DashboardScreen
        transactions={[]}
        settings={sampleSettings}
        busy={false}
        isSyncing
        errorMessage={null}
        onAddClick={() => undefined}
        onSettingsClick={() => undefined}
        onRefresh={async () => undefined}
        onDeleteTransaction={async () => undefined}
      />,
    );

    expect(html).not.toContain('Семейный бюджет');
    expect(html).not.toContain('/день');
    expect(html).toContain('Потрачено');
    expect(html).toContain('Лимит:');
    expect(html).toContain('Остаток:');
    expect(html).toContain('Пока нет трат');
    expect(html).toContain('aria-label="Синхронизация"');
    expect(html).toContain('md-expressive-loader size-sm is-contained');
    expect(html).toContain('expressive-backdrop-card');
    expect(html).toContain('expressive-backdrop-screen');
    expect(html).toContain('aria-label="Обновить данные"');
    expect(html).toContain('aria-label="Настройки"');
    expect(html).toContain('data-icon="settings"');
  });

  it('uses category label as title when transaction merchant is empty and renders icon delete button', () => {
    const html = renderToStaticMarkup(
      <DashboardScreen
        transactions={sampleTransactions}
        settings={sampleSettings}
        busy={false}
        errorMessage={null}
        onAddClick={() => undefined}
        onSettingsClick={() => undefined}
        onRefresh={async () => undefined}
        onDeleteTransaction={async () => undefined}
      />,
    );

    expect(html).toContain('<span>Продукты</span>');
    expect(html).toContain('Мама');
    expect(html).toContain('aria-label="Удалить трату"');
  });
});

describe('QuickAddScreen', () => {
  it('renders clean placeholders, enterKeyHint done, and unified save button', () => {
    const html = renderToStaticMarkup(
      <QuickAddScreen
        categories={DEFAULT_CATEGORIES}
        transactions={sampleTransactions}
        busy={false}
        onSubmit={async () => undefined}
        onBack={() => undefined}
      />,
    );

    expect(html).toContain('placeholder="Магазин"');
    expect(html).toContain('placeholder="Заметка"');
    expect(html).toContain('enterKeyHint="done"');
    expect(html).toContain('>Сохранить<');
    expect(html).toContain('data-category-icon="groceries"');
  });
});

describe('SettingsScreen', () => {
  it('renders theme segmented control, backup section, member delete buttons, and key reset', () => {
    const html = renderToStaticMarkup(
      <SettingsScreen
        settings={sampleSettings}
        transactions={sampleTransactions}
        busy={false}
        themePreference="auto"
        onChangeTheme={() => undefined}
        onSave={async () => undefined}
        onResetKey={async () => undefined}
        onBack={() => undefined}
      />,
    );

    expect(html).toContain('Оформление');
    expect(html).toContain('Авто');
    expect(html).toContain('Светлая');
    expect(html).toContain('Темная');
    expect(html).toContain('placeholder="Имя"');
    expect(html).toContain('aria-label="Удалить участника 1001"');
    expect(html).toContain('aria-label="Удалить участника 1002"');
    expect(html).toContain('Резервная копия');
    expect(html).toContain('Скачать копию');
    expect(html).toContain('Ключ на устройстве');
  });
});

describe('ExpressiveQrCode with app theme', () => {
  it('defaults to light surface when resolvedTheme is light', () => {
    const html = renderToStaticMarkup(
      <ExpressiveQrCode value="тест-тема" resolvedTheme="light" />,
    );

    expect(html).toContain('data-qr-theme="light"');
    expect(html).toContain(`fill="${LIGHT_QR_PALETTE.container}"`);
  });
});
