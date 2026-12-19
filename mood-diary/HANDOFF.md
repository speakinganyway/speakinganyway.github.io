# Передача проекта: как продолжить с другого аккаунта Claude

Этот файл для Claude, который продолжит работу в другом аккаунте (у жены),
и для человека, который будет нажимать кнопки.

## Что уже готово

Весь код лежит в публичном репозитории
`https://github.com/speakinganyway/speakinganyway.github.io`, ветка
`claude/magical-clarke-30z6qc`, папка `mood-diary/`. Описание и устройство —
в `mood-diary/README.md`.

- `web/` — мини-приложение (без сборки). Проверено в браузере в размере телефона,
  светлая и тёмная тема, без ошибок в консоли. Вне Telegram работает в демо-режиме.
- `supabase/migrations/` — схема базы (`0001_init.sql`) и планировщик (`0002_cron.sql`).
- `supabase/functions/` — функции `api`, `bot`, `tick` и общий код `_shared/`.
  Проходят `deno check`. На настоящих Telegram и Supabase ещё не запускались.

Страница мини-приложения одна на всех и не содержит адреса сервера: бот сам добавляет
его в ссылку (`?api=https://<ref>.supabase.co/functions/v1/api`), а страница принимает
только адреса функций `*.supabase.co`. Поэтому для запуска нужно настроить только
Supabase и бота.

Адрес страницы по умолчанию: `https://speakinganyway.github.io/mood-diary/web`
(GitHub Pages репозитория). Он заработает, когда папку `mood-diary` смёржат в `main`;
до этого можно задать свой адрес секретом `WEBAPP_URL` (например, на Vercel).

## Что сделать человеку (с телефона жены)

1. **Бот.** В её Telegram: @BotFather → `/newbot` → имя и username. Токен никому
   не пересылать, его попросит защищённая форма Supabase.
2. **Supabase.** Зарегистрироваться на supabase.com (можно через её почту или GitHub).
3. **Claude.** В её Claude: Настройки → Коннекторы → подключить **Supabase**
   (при входе разрешить доступ к её организации).
4. Открыть **Claude Code** (claude.ai/code или раздел Code в приложении), начать
   новую сессию и вставить текст из раздела ниже.

## Текст для нового Claude

> Продолжи проект «Дневник настроения» — Telegram-бот и мини-приложение для меня
> (у меня биполярное расстройство). Код готов: публичный репозиторий
> speakinganyway/speakinganyway.github.io, ветка claude/magical-clarke-30z6qc,
> папка mood-diary. Сначала прочитай mood-diary/HANDOFF.md и mood-diary/README.md,
> потом разверни всё в моём Supabase по шагам из HANDOFF.md. Проект — на бесплатном
> тарифе, регион Франкфурт. Токены и ключи в чат не проси, используй защищённые формы.

## Шаги для Claude

1. Скачать код: репозиторий публичный, `git clone -b claude/magical-clarke-30z6qc
   https://github.com/speakinganyway/speakinganyway.github.io` (или `add_repo` с доступом
   на чтение). Писать в этот репозиторий не нужно.
2. Найти организацию пользователя (`list_organizations`) и создать проект
   `mood-diary` в `eu-central-1` на бесплатном тарифе (`create_project`; спросить,
   в какой организации, и подтвердить стоимость $0). Дождаться `ACTIVE_HEALTHY`.
3. Применить миграции по очереди через `apply_migration`: `0001_init.sql`,
   затем `0002_cron.sql`. Потом:
   ```sql
   insert into public.app_config(key, value)
   values ('functions_url', 'https://<ref>.supabase.co/functions/v1')
   on conflict (key) do update set value = excluded.value;
   ```
4. Задеплоить три функции через `deploy_edge_function` с `verify_jwt: false`
   (каждая сама проверяет запросы: подпись Telegram, секрет вебхука, секрет крона).
   В `files` передать `index.ts` функции и все файлы `_shared/` (`env.ts`, `time.ts`,
   `telegram.ts`, `defaults.ts`, `texts.ts`, `core.ts`, `medflow.ts`, `signals.js`).
   Импорты в коде вида `../_shared/x.ts`. Если инструмент не принимает такие пути,
   положить общие файлы как `_shared/x.ts` рядом с `index.ts` и заменить в копии
   `../_shared/` на `./_shared/` (в репозитории ничего не менять).
5. Секреты функций через `create_edge_function_secret` (значение пользователь вводит
   сам в форме Supabase):
   - `TELEGRAM_BOT_TOKEN` — токен от BotFather;
   - `ALLOWED_TELEGRAM_IDS` — её Telegram-ID (узнать: после шага 6 написать боту, он
     ответит ID; или @userinfobot). Можно добавить ID мужа через запятую.
     Не секрет, но удобнее хранить тут же;
   - `ANTHROPIC_API_KEY` — по желанию, для недельного разбора (console.anthropic.com);
   - `WEBAPP_URL` — только если страница не на GitHub Pages по умолчанию.
6. Подождать 1–2 минуты: `tick` сам поставит вебхук, команды и кнопку «Дневник».
   Проверить: `https://<ref>.supabase.co/functions/v1/api/ping`, логи функций
   (`get_logs` / `query_logs`), затем пользователь пишет боту `/start`.
7. Проверить, что крон работает: `select * from cron.job_run_details order by start_time desc limit 5;`
8. Рассказать пользователю: как пригласить мужа доверенным человеком
   («Ещё → Доверенный человек»), как настроить Apple Health («Ещё → Apple Health»).

## Безопасность

- Ключи и токены никогда не просить в чате и не писать в код.
- База закрыта: RLS включён без политик, ходят к ней только функции с service-ключом.
- Бот отвечает только Telegram-ID из `ALLOWED_TELEGRAM_IDS`.
