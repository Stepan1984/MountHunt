# Бэклог

Остаточные задачи по карточным бейджам (card-tags), новостным часам и данным.
Формат: что происходит, где, статус / решение. Таксономия и TTL — см. также
`AGENTS.md` (раздел «Инварианты card-tags»).

Согласовано 2026-12-03 (продуктовые решения по пунктам ниже).

---

## Данные и CI

### 1. Часовой коммит без изменений — оставить как есть

- **Где:** `scripts/scrape-important.mjs`, `.github/workflows/important-refresh.yml`.
- **Что:** `meta.json` всегда получает новый `importantScrapedAt`, поэтому
  `git diff --staged` не пустой и workflow коммитит каждый час, даже когда
  «Важное», часы и бейджи не изменились.
- **Решение:** сознательно **не чинить**. Смысл «последнего scrape» и hourly
  commit оставляем; варианты A/B/C из аудита не внедряем.

### 2. Устаревшие ожидания тестов vs committed data — другой PR

- **Где:** `scripts/scrape/test/news-hours.test.mjs`,
  `scripts/scrape/test/brush-status-badge.test.mjs`,
  `scripts/scrape/test/scrape-quality.test.mjs`.
- **Что:** падающие тесты на снимке `public/data` (например `okhta-park` /
  `newsPeriods`, `drop-park.brushesOpen`, `tuutari-park` prices.groups).
- **Решение:** обновить данные через `npm run scrape` (+ commit JSON скриптами),
  не править `public/data` вручную. Делает **другой агент** (отдельный PR).

### 3. `npm audit`: high в `playwright@1.49.1` — закрыто в этом PR

- **Что:** GHSA-7mvr-c777-76hp в прямом `playwright` / `playwright-core` 1.49.1.
- **Решение:** bump `playwright` согласованно с nested-версией `@playwright/cli`
  (`1.66.0-alpha-2026-11-18`). Логику product/scrape не меняли.

---

## Card-tags: парсер дат

### 4. Событие без явной даты / относительные даты — другой PR

- **Где:** `scripts/scrape/lib/card-tags.mjs` (`parseEventYmd` / `buildResortTags`).
- **Что:** нет разбираемой календарной даты (`завтра`, «в эти выходные») →
  сейчас expiry опирается на день публикации.
- **Решение:** парсить относительные даты (`завтра` / `послезавтра` / дни
  недели) от `publishedAt` (МСК) + офлайн-тесты. Делает **другой агент**
  (отдельный PR). Без расширения каталога тегов.

### 5. `openedAt` без `publishedAt` — skip (другой PR)

- **Где:** `scripts/scrape/lib/card-tags.mjs` (supersede по opening).
- **Что:** пост об открытии без `publishedAt` не участвует в supersede;
  снимаются только более ранние `closure.until_season` и undated
  `restriction.partial` (brushes независимы).
- **Решение:** **skip** — не fallback на `updatedAt`. Закрепить тестом на
  текущее поведение. Делает **другой агент** (отдельный PR).

### 6. Неполное покрытие дат вида «4-е», «4 ое» — другой PR

- **Где:** `parseEventYmd` в `scripts/scrape/lib/card-tags.mjs`; зеркало
  monthDay в `scripts/scrape/lib/news-hours.mjs`.
- **Что:** суффиксы порядковых (`4-е`, `4-ое`, `4 ое`, `4ое`) покрыты неполно.
- **Решение:** расширить суффиксы + офлайн-фикстуры. Делает **другой агент**
  (отдельный PR).

### 7. `firstDateLabel` принимает одиночное `12.12` за дату — другой PR

- **Где:** `scripts/scrape/lib/news-hours.mjs` (`firstDateLabel`), не
  `src/lib/data.ts`.
- **Что:** одиночный токен `дд.мм` без диапазона считается датой; может быть
  нестандартное время `12.12` (=12:12).
- **Решение:** эвристика не принимать bare `H.MM` как дату при контексте часов;
  только тесты на фикстурах. Делает **другой агент** (отдельный PR).

### 8. `endOfMskDay` не валидирует календарь — отложено

- **Где:** `scripts/scrape/lib/card-tags.mjs` (`endOfMskDay`).
- **Что:** формат `YYYY-MM-DD` принимается как есть; невозможные дни уже
  отсекаются выше (`ymd` / `resolveYmd`).
- **Решение:** **сознательно отложить** / не трогать, пока нет прямого вызова
  с сырой строкой.

---

## Инварианты, которые нельзя ломать при закрытии пунктов

- Таксономия закрытая: только id из `CARD_TAG_CATALOG` в
  `scripts/scrape/lib/card-tags.mjs`; свободных подписей нет.
- Бейджи только про новости и щётки: `closure.until_season`,
  `restriction.partial` (kinds `closure`, `warning`), `brushes.open` /
  `brushes.closed` (kind `status`). Сезонного бейджа («Начало сезона» /
  «Сезон открыт») нет; `season.*` в card-tags не добавлять.
- TTL: `restriction.partial` с датой события из текста — конец дня события по
  МСК, иначе конец дня `publishedAt` по МСК; `closure.until_season` и
  `brushes.*` — конец дня `publishedAt`. Новости без `publishedAt` дают только
  `restriction.partial` с явной датой события; undated warnings пропускаются.
- Recurring-графики из новостей (`ежедневно`, `пн–пт`) живут не дольше
  `NEWS_HOURS_MAX_AGE_DAYS` (14 дней) с `publishedAt`.
- Клиент перерисовывает бейджи на ближайшем `expiresAt` (`useCardTagClock`),
  поэтому истёкший бейдж исчезает и в открытой вкладке.
- Правила и таксономия — только на сервере (`card-tags.mjs`); клиент
  (`src/lib/card-tags.ts`) лишь скрывает истёкшее.
- Любое изменение правил/сроков — с офлайн-тестом в
  `scripts/scrape/test/card-tags.test.mjs` (или профильном тесте).
- `public/data/*.json` не редактируются вручную — только скриптами.
- Fail-soft: нечитаемый `important.json` не должен затирать прошлый
  `card-tags.json`.

## Проверка

```bash
npm run lint
npm run test:scrape
npm run build
```

Для docs + bump Playwright достаточно `npm run lint`, `npm audit` (high по
playwright отсутствует) и smoke `@playwright/cli` / `playwright` на совместимых
версиях. Полный `test:scrape` / `build` — по затрагиваемой области; известные
красные data-тесты (п.2) закрывает отдельный scrape-PR.
