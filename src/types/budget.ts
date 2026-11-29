/** Данные одной траты до шифрования. */
export interface TransactionPayload {
  /** Сумма в копейках для точных вычислений без погрешности float. */
  amount: number;
  category: string;
  merchant: string;
  note?: string;
  /** Дата и время расхода в формате ISO 8601. */
  spentAt: string;
}

/** Зашифрованная полезная нагрузка для передачи и хранения на сервере. */
export interface EncryptedEnvelope {
  /** Вектор инициализации (12 байт) в кодировке Base64. */
  iv: string;
  /** Шифротекст с тегом аутентификации AES-GCM в кодировке Base64. */
  ciphertext: string;
  /** Версия формата шифрования (текущее значение: 1). */
  version: number;
}

/** Описание категории расходов в настройках семейного бюджета. */
export interface BudgetCategory {
  id: string;
  label: string;
  icon: string;
}

/** Настройки семейного бюджета до шифрования. */
export interface BudgetSettingsPayload {
  /** Месячный лимит расходов в копейках. */
  monthlyLimit: number;
  categories: BudgetCategory[];
  /** Локальные имена участников по строковому Telegram ID. */
  memberNames?: Record<string, string>;
}

/** Запись траты, возвращаемая API воркера. */
export interface ApiTransactionRecord {
  id: string;
  author_tg_id: number;
  created_at: string;
  iv: string;
  ciphertext: string;
  version: number;
}

/** Расшифрованная трата с серверными метаданными. */
export interface DecryptedTransaction extends TransactionPayload {
  id: string;
  author_tg_id: number;
  created_at: string;
}
