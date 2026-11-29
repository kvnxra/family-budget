import {
  applyTelegramThemeColors,
  getTelegramColorScheme,
  subscribeTelegramThemeChange,
} from './telegram';

export type ThemePreference = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'family_budget_theme';

/** Считывает сохраненный режим оформления из localStorage (`auto` по умолчанию). */
export function getStoredThemePreference(): ThemePreference {
  try {
    const raw = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);
    if (raw === 'auto' || raw === 'light' || raw === 'dark') {
      return raw;
    }
  } catch {
    // В приватном режиме или без DOM localStorage может быть недоступен.
  }
  return 'auto';
}

/** Сохраняет выбранный режим оформления в localStorage. */
export function saveThemePreference(preference: ThemePreference): void {
  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Игнорируем ошибку записи, чтобы интерфейс работал в приватном режиме.
  }
}

/** Вычисляет активную палитру (`light` или `dark`) из режима и Telegram WebApp. */
export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') {
    return preference;
  }

  const tgScheme = getTelegramColorScheme();
  if (tgScheme) {
    return tgScheme;
  }

  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches
  ) {
    return 'light';
  }

  return 'dark';
}

/** Применяет тему к корневому элементу документа и цветам оболочки Telegram. */
export function applyTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
  }
  applyTelegramThemeColors(resolved);
  return resolved;
}

/** Подписывается на изменения темы Telegram (и системной схемы при работе в браузере). */
export function subscribeAutoThemeChanges(onChange: () => void): () => void {
  const unsubscribeTelegram = subscribeTelegramThemeChange(onChange);

  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return unsubscribeTelegram;
  }

  const media = window.matchMedia('(prefers-color-scheme: light)');
  if (typeof media.addEventListener !== 'function') {
    return unsubscribeTelegram;
  }

  media.addEventListener('change', onChange);
  return () => {
    unsubscribeTelegram();
    media.removeEventListener('change', onChange);
  };
}
