# Резервное копирование базы D1 на Google Диск

Workflow [backup-drive.yml](.github/workflows/backup-drive.yml) ежедневно в `03:00 UTC` (и по ручному запуску `workflow_dispatch`) выгружает удаленную базу Cloudflare D1 `family-budget-db`, сжимает дамп в `.sql.gz` (с опциональным шифрованием `age`), загружает архив на Google Диск через `rclone` и удаляет копии старше 30 дней.

## 1. Настройка `rclone` для Google Диска

Установите `rclone` локально и создайте remote с именем `gdrive`:

```bash
rclone config
```

1. Выберите `n` (New remote), введите имя `gdrive`.
2. Выберите тип `drive` (Google Drive) и пройдите OAuth-авторизацию в браузере.
3. Проверьте доступ к диску:

```bash
rclone mkdir gdrive:family-budget-backups
rclone lsd gdrive:
```

## 2. Загрузка секретов в GitHub Actions

Создайте API-токен Cloudflare с правами **D1:Edit** (Account -> Cloudflare D1 -> Edit) и узнайте `Account ID` (`npx wrangler whoami`).

Загрузите обязательные секреты в репозиторий через `gh secret set`:

```bash
gh secret set CLOUDFLARE_API_TOKEN
gh secret set CLOUDFLARE_ACCOUNT_ID
gh secret set RCLONE_CONF < ~/.config/rclone/rclone.conf
```

При желании дополнительно шифровать архивы утилитой `age` на стороне GitHub Actions сгенерируйте ключ и добавьте публичный получатель:

```bash
age-keygen -o family-budget-age-key.txt
grep '^# public key:' family-budget-age-key.txt | awk '{print $4}' | gh secret set BACKUP_AGE_RECIPIENT
```

## 3. Восстановление базы D1 из архива

1. Скачайте нужный архив с Google Диска:

```bash
rclone copy gdrive:family-budget-backups/family-budget-YYYY-MM-DD.sql.gz ./
```

2. Если включено шифрование `age`, расшифруйте архив локальным приватным ключом:

```bash
age -d -i family-budget-age-key.txt -o family-budget-YYYY-MM-DD.sql.gz family-budget-YYYY-MM-DD.sql.gz.age
```

3. Распакуйте SQL-дамп и выполните его в удаленной базе D1:

```bash
gunzip -c family-budget-YYYY-MM-DD.sql.gz > restore.sql
cd worker && npx wrangler d1 execute family-budget-db --remote --file=../restore.sql
rm -f ../restore.sql
```
