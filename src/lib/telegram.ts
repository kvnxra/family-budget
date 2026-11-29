/** Данные пользователя Telegram из `initDataUnsafe`. */
export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

/** Непроверенные данные запуска Telegram Mini App. */
export interface TelegramInitDataUnsafe {
  user?: TelegramWebAppUser;
  auth_date?: number;
  query_id?: string;
}

/** API тактильной отдачи Telegram WebApp. */
export interface TelegramHapticFeedback {
  impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
  notificationOccurred(type: 'error' | 'success' | 'warning'): void;
  selectionChanged(): void;
}

/** Глобальный объект Telegram WebApp. */
export interface TelegramWebApp {
  initData: string;
  initDataUnsafe: TelegramInitDataUnsafe;
  colorScheme?: 'light' | 'dark';
  ready(): void;
  expand(): void;
  onEvent?(eventType: 'themeChanged', handler: () => void): void;
  offEvent?(eventType: 'themeChanged', handler: () => void): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  HapticFeedback?: TelegramHapticFeedback;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

function getWebApp(): TelegramWebApp | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.Telegram?.WebApp ?? null;
}

/** Возвращает подписанную строку `initData` из Telegram WebApp или dev-переменной окружения. */
export function getTelegramInitData(): string {
  const webAppInitData = getWebApp()?.initData;
  if (typeof webAppInitData === 'string' && webAppInitData.length > 0) {
    return webAppInitData;
  }

  const devInitData = import.meta.env.VITE_DEV_INIT_DATA;
  return typeof devInitData === 'string' ? devInitData : '';
}

/** Возвращает текущую цветовую схему Telegram WebApp или `null`, если она недоступна. */
export function getTelegramColorScheme(): 'light' | 'dark' | null {
  const scheme = getWebApp()?.colorScheme;
  return scheme === 'light' || scheme === 'dark' ? scheme : null;
}

/** Синхронизирует цвета шапки, фона и нижней панели Telegram с текущей темой. */
export function applyTelegramThemeColors(theme: 'light' | 'dark'): void {
  const webApp = getWebApp();
  if (!webApp) {
    return;
  }

  const hex = theme === 'light' ? '#F7F6FB' : '#000000';
  try {
    webApp.setHeaderColor?.(hex);
    webApp.setBackgroundColor?.(hex);
    webApp.setBottomBarColor?.(hex);
  } catch {
    // Старые клиенты Telegram могут не поддерживать часть цветовых методов.
  }
}

/** Подписывается на событие `themeChanged` Telegram WebApp и возвращает функцию отписки. */
export function subscribeTelegramThemeChange(handler: () => void): () => void {
  const webApp = getWebApp();
  if (!webApp?.onEvent) {
    return () => undefined;
  }

  webApp.onEvent('themeChanged', handler);
  return () => {
    webApp.offEvent?.('themeChanged', handler);
  };
}

/** Сообщает клиенту Telegram о готовности приложения и раскрывает WebApp на всю высоту. */
export function initTelegramWebApp(): TelegramWebApp | null {
  const webApp = getWebApp();
  if (!webApp) {
    return null;
  }

  webApp.ready();
  webApp.expand();
  const scheme = getTelegramColorScheme();
  if (scheme) {
    applyTelegramThemeColors(scheme);
  }
  return webApp;
}

/** Запускает короткий тактильный отклик при нажатии элементов интерфейса. */
export function triggerHapticImpact(
  style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft' = 'light',
): void {
  try {
    getWebApp()?.HapticFeedback?.impactOccurred(style);
  } catch {
    // Игнорируем отсутствие поддержки тактильной отдачи на клиенте.
  }
}

/** Запускает тактильное уведомление об успехе, предупреждении или ошибке. */
export function triggerHapticNotification(type: 'error' | 'success' | 'warning'): void {
  try {
    getWebApp()?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // Игнорируем отсутствие поддержки тактильной отдачи на клиенте.
  }
}
