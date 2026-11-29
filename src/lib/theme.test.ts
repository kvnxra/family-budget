import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  applyTheme,
  getStoredThemePreference,
  resolveTheme,
  saveThemePreference,
  subscribeAutoThemeChanges,
} from './theme';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('theme module', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stores and loads theme preference with auto as default', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);

    expect(getStoredThemePreference()).toBe('auto');

    saveThemePreference('light');
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(getStoredThemePreference()).toBe('light');

    storage.setItem(THEME_STORAGE_KEY, 'invalid-mode');
    expect(getStoredThemePreference()).toBe('auto');
  });

  it('resolves auto theme from Telegram colorScheme and applies Telegram shell colors', () => {
    const setHeaderColor = vi.fn();
    const setBackgroundColor = vi.fn();
    const setBottomBarColor = vi.fn();
    const rootDataset: Record<string, string | undefined> = {};

    vi.stubGlobal('document', {
      documentElement: { dataset: rootDataset },
    });
    vi.stubGlobal('window', {
      Telegram: {
        WebApp: {
          initData: '',
          initDataUnsafe: {},
          colorScheme: 'light',
          ready: vi.fn(),
          expand: vi.fn(),
          setHeaderColor,
          setBackgroundColor,
          setBottomBarColor,
        },
      },
    });

    expect(resolveTheme('auto')).toBe('light');
    expect(applyTheme('auto')).toBe('light');
    expect(rootDataset.theme).toBe('light');
    expect(setHeaderColor).toHaveBeenCalledWith('#F7F6FB');
    expect(setBackgroundColor).toHaveBeenCalledWith('#F7F6FB');
    expect(setBottomBarColor).toHaveBeenCalledWith('#F7F6FB');

    expect(applyTheme('dark')).toBe('dark');
    expect(rootDataset.theme).toBe('dark');
    expect(setHeaderColor).toHaveBeenLastCalledWith('#000000');
    expect(setBackgroundColor).toHaveBeenLastCalledWith('#000000');
    expect(setBottomBarColor).toHaveBeenLastCalledWith('#000000');
  });

  it('subscribes and unsubscribes to Telegram themeChanged events', () => {
    let registeredHandler: (() => void) | undefined;
    const onEvent = vi.fn((_event: 'themeChanged', handler: () => void) => {
      registeredHandler = handler;
    });
    const offEvent = vi.fn();

    vi.stubGlobal('window', {
      Telegram: {
        WebApp: {
          initData: '',
          initDataUnsafe: {},
          colorScheme: 'dark',
          ready: vi.fn(),
          expand: vi.fn(),
          onEvent,
          offEvent,
        },
      },
    });

    const listener = vi.fn();
    const unsubscribe = subscribeAutoThemeChanges(listener);
    expect(onEvent).toHaveBeenCalledWith('themeChanged', expect.any(Function));

    registeredHandler?.();
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    expect(offEvent).toHaveBeenCalledWith('themeChanged', expect.any(Function));
  });
});
