import type { ApiTransactionRecord } from '../types/budget';
import {
  type ApiSettingsResponse,
  getSettings,
  getVault,
  listTransactions,
} from './api';

/** Структура JSON-файла ручного зашифрованного бэкапа семейного бюджета. */
export interface FamilyBudgetBackup {
  version: 1;
  exportedAt: string;
  kdfSalt: string | null;
  settings: ApiSettingsResponse | null;
  transactions: ApiTransactionRecord[];
}

export function formatBackupFilename(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `family-budget-backup-${year}-${month}-${day}.json`;
}

export function buildBackupPayload(params: {
  kdfSalt: string | null;
  settings: ApiSettingsResponse | null;
  transactions: ApiTransactionRecord[];
  now?: Date;
}): FamilyBudgetBackup {
  return {
    version: 1,
    exportedAt: (params.now ?? new Date()).toISOString(),
    kdfSalt: params.kdfSalt,
    settings: params.settings,
    transactions: params.transactions,
  };
}

/** Выгружает сырые зашифрованные данные из API и отдает JSON через Share Sheet или Blob URL. */
export async function exportBackupFromApi(): Promise<string> {
  const [vault, settings, transactions] = await Promise.all([
    getVault(),
    getSettings(),
    listTransactions({ limit: 200 }),
  ]);

  const backup = buildBackupPayload({
    kdfSalt: vault.kdfSalt,
    settings,
    transactions,
  });

  const json = JSON.stringify(backup, null, 2);
  const filename = formatBackupFilename();

  if (typeof File !== 'undefined' && typeof navigator !== 'undefined' && navigator.share) {
    const file = new File([json], filename, { type: 'application/json' });
    const canShareFiles =
      typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
    if (canShareFiles) {
      try {
        await navigator.share({ files: [file], title: filename });
        return filename;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return filename;
        }
      }
    }
  }

  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
