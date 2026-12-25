// Демо-режим: тот же API, но данные живут в localStorage браузера.
// Нужен, чтобы посмотреть и потрогать приложение без Telegram и сервера.
import { computeSignals } from './signals.js';

const KEY = 'mood-diary-demo-v3';
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now());
const nowIso = () => new Date().toISOString();
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Moscow';

function localDay(date = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return p;
}
function diaryDay() {
  const d = new Date();
  return d.getHours() < 5 ? addDays(localDay(), -1) : localDay();
}
function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const DEFAULT_SETTINGS = {
  diary: { enabled: true, time: '22:00', repeat_min: 15, max_nudges: 6 },
  meds: { enabled: true, time: '17:00', repeat_min: 10, max_nudges: 12, name: '', after_min: 60, after_repeat_min: 10, after_max: 6 },
  alerts: { enabled: false, notify_self: true, depression: true, mania: true, mixed: true, missed: true, crisis: true, missed_days: 3, cooldown_hours: 72 },
  ai: { enabled: true, weekday: 0, time: '20:00' },
};

const METRICS = [
  ['Настроение', '🌤', 'scale', 1, 10, 'очень плохо', 'отлично', 'high', 'mood'],
  ['Энергия', '⚡', 'scale', 1, 10, 'нет сил', 'через край', 'mid', 'energy'],
  ['Тревожность', '🫧', 'scale', 1, 10, 'спокойно', 'очень тревожно', 'low', 'anxiety'],
  ['Раздражительность', '🌶', 'scale', 1, 10, 'мягкая', 'всё бесит', 'low', 'irritability'],
  ['Скорость мыслей', '🌀', 'scale', 1, 10, 'вязкие', 'скачут', 'mid', 'thoughts'],
  ['Сон', '🌙', 'number', 0, 16, '', '', 'mid', 'sleep_hours'],
  ['Качество сна', '🛏', 'scale', 1, 10, 'ужасно', 'выспалась', 'high', 'sleep_quality'],
  ['Мысли навредить себе', '🫶', 'bool', 0, 1, '', '', 'low', 'crisis'],
  ['Сонливость', '😴', 'scale', 1, 10, 'бодрая', 'засыпаю', 'low', 'sleepiness'],
];
const TAGS = [['Прогулка', '🚶‍♀️'], ['Спорт', '🧘‍♀️'], ['Друзья', '👯‍♀️'], ['Работа', '💻'], ['Ссора', '⛈'], ['Обнимашки', '🤍'],
  ['Солнце', '☀️'], ['Кофе', '☕'], ['Алкоголь', '🍷'], ['Месячные', '🩸'], ['Болею', '🤒'], ['Поздно легла', '🦉']];
// «Тревожные звоночки»: [название, значок, kind, role]
const SIGNS = [['Плаксивость', '😢', 'down'], ['Ничего не радует', '🫥', 'down'], ['Апатия', '😶', 'down'],
  ['Нет сил встать', '🛌', 'down'], ['Не хочу никого видеть', '🚪', 'down'], ['Чувство вины', '🌧', 'down'],
  ['Нет аппетита', '🍽', 'down'], ['Заедаю', '🍫', 'down'], ['Не хочется существовать', '🕳', 'down', 'crisis'],
  ['Не хочется спать', '🌙', 'up'], ['Много трачу', '💸', 'up'], ['Куча планов', '🚀', 'up'],
  ['Говорю без остановки', '🗣', 'up'], ['Рискую', '🎢', 'up']];

const NOTES = [
  'Гуляли у моря, было очень спокойно.', 'Тяжело вставать, весь день как в вате.', 'Встретилась с Олей, болтали три часа!',
  'Поругались из-за ерунды, потом помирились.', 'Много дел на работе, голова гудит.', 'Пекла пирог, получилось вкусно.',
  'Не хотелось ни с кем говорить.', 'Читала, пила какао, кот спал рядом.', 'Слишком много кофе, сердце стучит.',
  'Йога утром — день пошёл легче.', 'Было солнечно, настроение лучше.',
];

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function seed() {
  const r = rng(20261216);
  const metrics = METRICS.map(([name, emoji, kind, min, max, minL, maxL, polarity, role], i) => ({
    id: uuid(), name, emoji, kind, min_value: min, max_value: max, step: kind === 'number' ? 0.5 : 1,
    min_label: minL, max_label: maxL, unit: kind === 'number' ? 'ч' : '', polarity, role,
    context: role === 'sleepiness' ? 'med' : 'daily', sort: i, archived: role === 'crisis', deleted_at: null,
  }));
  const tags = [
    ...TAGS.map(([name, emoji], i) => ({ id: uuid(), name, emoji, kind: 'event', role: '', sort: i, deleted_at: null })),
    ...SIGNS.map(([name, emoji, kind, role = ''], i) => ({ id: uuid(), name, emoji, kind, role, sort: i, deleted_at: null })),
  ];
  const downSigns = tags.filter((t) => t.kind === 'down' && !t.role).map((t) => t.id);
  const upSigns = tags.filter((t) => t.kind === 'up').map((t) => t.id);
  const M = Object.fromEntries(metrics.map((m) => [m.role, m.id]));
  const T = Object.fromEntries(tags.map((t) => [t.name, t.id]));
  const today = diaryDay();
  const entries = [], meds = [], health = [];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, Math.round(x)));

  for (let i = 75; i >= 1; i--) {
    const day = addDays(today, -i);
    if (r() < 0.08) continue; // иногда пропуски
    // фон: спад 4–5 недель назад, потом выравнивание, на последней неделе — лёгкий подъём энергии
    let base = 6.2 + Math.sin(i / 11) * 0.8;
    if (i > 26 && i < 40) base -= 2.4;
    const lift = i < 6 ? 1.3 : 0;
    const dayTags = [];
    if (r() < 0.45) dayTags.push(T['Прогулка']);
    if (r() < 0.2) dayTags.push(T['Спорт']);
    if (r() < 0.2) dayTags.push(T['Друзья']);
    if (r() < 0.55 && ![0, 6].includes(new Date(day).getDay())) dayTags.push(T['Работа']);
    if (r() < 0.12) dayTags.push(T['Ссора']);
    if (r() < 0.35) dayTags.push(T['Обнимашки']);
    if (r() < 0.3) dayTags.push(T['Солнце']);
    if (r() < 0.25) dayTags.push(T['Кофе']);
    if (r() < 0.06) dayTags.push(T['Алкоголь']);
    if (i % 28 < 5) dayTags.push(T['Месячные']);
    if (r() < 0.15) dayTags.push(T['Поздно легла']);
    const nDown = i > 26 && i < 40 ? 3 + Math.floor(r() * 4) : r() < 0.3 ? 1 : 0;
    for (const id of [...downSigns].sort(() => r() - 0.5).slice(0, nDown)) dayTags.push(id);
    if (i < 6 && r() < 0.6) dayTags.push(upSigns[Math.floor(r() * upSigns.length)]);
    let mood = base + (r() - 0.5) * 1.8;
    if (dayTags.includes(T['Прогулка'])) mood += 0.9;
    if (dayTags.includes(T['Друзья'])) mood += 0.7;
    if (dayTags.includes(T['Ссора'])) mood -= 1.8;
    if (dayTags.includes(T['Месячные'])) mood -= 0.6;
    const energy = mood - 0.5 + lift + (r() - 0.5) * 1.5;
    const sleep = Math.round((7.6 - lift * 1.2 + (base < 5 ? 1.4 : 0) + (dayTags.includes(T['Поздно легла']) ? -1.5 : 0) + (r() - 0.5) * 1.4) * 2) / 2;
    const vals = {
      [M.mood]: clamp(mood, 1, 10),
      [M.energy]: clamp(energy, 1, 10),
      [M.anxiety]: clamp(9 - mood + (dayTags.includes(T['Кофе']) ? 1.2 : 0) + (r() - 0.5) * 2, 1, 10),
      [M.irritability]: clamp(7.5 - mood + (dayTags.includes(T['Ссора']) ? 2 : 0) + (r() - 0.5) * 2, 1, 10),
      [M.thoughts]: clamp(4.5 + lift * 1.4 + (r() - 0.5) * 1.6, 1, 10),
      [M.sleep_hours]: Math.max(3, Math.min(12, sleep)),
      [M.sleep_quality]: clamp(5 + (sleep - 7) * 1.2 + (r() - 0.5) * 2, 1, 10),
    };
    entries.push({
      id: uuid(), day, vals, tag_ids: [...new Set(dayTags)], note: r() < 0.35 ? NOTES[Math.floor(r() * NOTES.length)] : '',
      created_at: day + 'T19:30:00Z', updated_at: day + 'T19:30:00Z', deleted_at: null,
    });
    if (r() < 0.9) {
      const late = r() < 0.3;
      const taken = new Date(day + `T${late ? '15:40' : '14:05'}:00Z`);
      const before = clamp(3 + (r() - 0.5) * 2 + (base < 5 ? 1.5 : 0), 1, 10);
      meds.push({
        id: uuid(), day, before_vals: { [M.sleepiness]: before }, before_note: '', before_at: taken.toISOString(),
        taken_at: taken.toISOString(), after_vals: r() < 0.85 ? { [M.sleepiness]: clamp(before + 2.6 + (r() - 0.3) * 2, 1, 10) } : {},
        after_note: r() < 0.15 ? 'Сильно клонит в сон, тяжело работать' : '', after_at: new Date(taken.getTime() + 3600_000).toISOString(),
        deleted_at: null,
      });
    }
    if (i < 40) health.push({ day, steps: Math.round(3500 + r() * 6000 + (dayTags.includes(T['Прогулка']) ? 4000 : 0)), sleep_hours: null });
  }
  const insights = [{
    id: uuid(), period_start: addDays(today, -7), period_end: addDays(today, -1), status: 'done', model: 'демо',
    created_at: nowIso(), deleted_at: null,
    content: `## Неделя в двух словах
Ровная и довольно светлая неделя: настроение в среднем 6,8 из 10, выше, чем месяц назад (тогда было около 4).

## Что помогало
- В дни с прогулкой настроение в среднем на 1,2 выше, чем без неё.
- Встречи с друзьями — ещё плюс 0,8.

## Что выбивало
- После ссоры в четверг настроение упало до 4, а раздражительность выросла до 8.

## Сон и таблетка
- Через час после таблетки сонливость в среднем растёт с 3 до 6.
- Когда таблетка выпита ближе к 19:00, вечер проходит без «провала» в работе — это можно обсудить с врачом.

## Что изменилось
- Последние три дня энергии больше обычного, а сна чуть меньше (6,5 ч вместо 7,5). Пока это просто наблюдение — стоит последить.

## Маленькие шаги на неделю
- Хотя бы 20 минут прогулки в день.
- Ложиться до полуночи, даже если энергии много.
- Обсудить с врачом время приёма таблетки.

(Это пример — в демо-режиме разбор не настоящий.)`,
  }];
  return {
    user: { id: 1, first_name: 'Демо', tz, paused_until: null, health_token: 'demo-token-' + uuid().slice(0, 8), trusted: null, settings: DEFAULT_SETTINGS },
    metrics, tags, entries, meds, health, insights, alerts: [], ...seedWishes(),
  };
}

// «Банка вкусняшек» в демо-режиме
function seedWishes() {
  const ts = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString();
  const cat = (name, emoji, sort) => ({ id: uuid(), name, emoji, sort, created_at: ts(30), deleted_at: null });
  const wishcats = [cat('Домик', '🏠', 0), cat('Хотелки Ани', '🐱', 1), cat('Хотелки Гоши', '🐾', 2)];
  const [home, anya, gosha] = wishcats.map((c) => c.id);
  const w = (category_id, title, price, priority, note = '', done = null, ago = 5) =>
    ({ id: uuid(), category_id, title, price, priority, note, done_at: done, created_at: ts(ago), deleted_at: null });
  const wishes = [
    w(home, 'Пуфик под ноги для кресла', 45, 1, 'Бежевый, под цвет кресла'),
    w(home, 'Ночник-котик', 25, 3),
    w(home, 'Плед потеплее', 60, 2, '', null, 8),
    w(home, 'Кашпо для монстеры', 30, 2, '', ts(3), 20),
    w(anya, 'Солнечные очки', 120, 1, 'Примерить в My Mall'),
    w(anya, 'Курс по керамике', null, 3),
    w(gosha, 'Наушники для бега', 90, 2),
  ];
  return { wishcats, wishes };
}

let state = null;
function load() {
  if (state) return state;
  try { state = JSON.parse(localStorage.getItem(KEY)); } catch { state = null; }
  if (!state || !state.metrics) { state = seed(); save(); }
  return state;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* приватный режим */ }
}

const active = (xs) => xs.filter((x) => !x.deleted_at);
const sortBy = (xs) => [...xs].sort((a, b) => a.sort - b.sort);
const delay = (ms = 120) => new Promise((r) => setTimeout(r, ms));

function signals() {
  const s = load();
  return computeSignals({
    metrics: active(s.metrics), tags: active(s.tags), entries: active(s.entries), meds: active(s.meds), health: s.health,
    today: diaryDay(), settings: s.user.settings,
  });
}

function cleanVals(vals, ctx) {
  const ms = active(load().metrics).filter((m) => m.context === ctx);
  const out = {};
  for (const [id, raw] of Object.entries(vals || {})) {
    const m = ms.find((x) => x.id === id);
    if (!m || raw == null || raw === '') continue;
    out[id] = Math.min(m.max_value, Math.max(m.min_value, Number(raw)));
  }
  return out;
}

function medFor(day, create = false) {
  const s = load();
  let m = s.meds.find((x) => x.day === day && !x.deleted_at);
  if (!m && create) {
    m = { id: uuid(), day, before_vals: {}, before_note: '', before_at: null, taken_at: null, after_vals: {}, after_note: '', after_at: null, deleted_at: null };
    s.meds.push(m);
  }
  return m ?? null;
}

export async function handle(action, p) {
  await delay();
  const s = load();
  const today = diaryDay();
  const err = (msg) => { throw new Error(msg); };

  switch (action) {
    case 'bootstrap':
      return {
        user: s.user, today, now: { day: localDay(), hm: new Date().toTimeString().slice(0, 5) },
        metrics: sortBy(active(s.metrics)), tags: sortBy(active(s.tags)),
        entry: s.entries.find((e) => e.day === today && !e.deleted_at) ?? null,
        med: medFor(localDay()), signals: signals(), health_last: s.health.at(-1) ?? null, defaults: DEFAULT_SETTINGS,
      };
    case 'entry.get':
      return { entry: s.entries.find((e) => e.day === p.day && !e.deleted_at) ?? null };
    case 'entry.save': {
      let e = s.entries.find((x) => x.day === p.day && !x.deleted_at);
      if (!e) { e = { id: uuid(), day: p.day, created_at: nowIso(), deleted_at: null }; s.entries.push(e); }
      Object.assign(e, { vals: cleanVals(p.vals, 'daily'), tag_ids: p.tag_ids ?? [], note: p.note ?? '', updated_at: nowIso() });
      save();
      return { entry: e };
    }
    case 'entry.delete': {
      const e = s.entries.find((x) => x.id === p.id);
      if (e) e.deleted_at = nowIso();
      save();
      return { ok: true };
    }
    case 'med.get':
      return { med: medFor(p.day) };
    case 'med.before': {
      const m = medFor(p.day, true);
      m.before_vals = { ...m.before_vals, ...cleanVals(p.vals, 'med') };
      m.before_at ??= nowIso();
      if (p.note !== undefined) m.before_note = p.note;
      save();
      return { med: m };
    }
    case 'med.take': {
      const m = medFor(p.day, true);
      m.taken_at = p.at || nowIso();
      save();
      return { med: m };
    }
    case 'med.untake': {
      const m = medFor(p.day, true);
      m.taken_at = null;
      save();
      return { med: m };
    }
    case 'med.after': {
      const m = medFor(p.day, true);
      m.after_vals = { ...m.after_vals, ...cleanVals(p.vals, 'med') };
      m.after_at ??= nowIso();
      if (p.note !== undefined) m.after_note = p.note;
      save();
      return { med: m };
    }
    case 'med.delete': {
      const m = s.meds.find((x) => x.id === p.id);
      if (m) m.deleted_at = nowIso();
      save();
      return { ok: true };
    }
    case 'range': {
      const inRange = (x) => x.day >= p.from && x.day <= p.to;
      return {
        entries: active(s.entries).filter(inRange).sort((a, b) => a.day.localeCompare(b.day)),
        meds: active(s.meds).filter(inRange).sort((a, b) => a.day.localeCompare(b.day)),
        health: s.health.filter(inRange),
        insights: active(s.insights).slice().reverse(), alerts: s.alerts, signals: signals(),
      };
    }
    case 'metric.save': {
      const m = p.metric;
      if (!m.name?.trim()) err('Нужно название');
      if (m.kind === 'scale' && (m.max_value - m.min_value < 1 || m.max_value - m.min_value > 10)) err('Шкала — от 2 до 11 делений');
      if (m.kind === 'bool') Object.assign(m, { min_value: 0, max_value: 1 });
      if (m.id) {
        const ex = s.metrics.find((x) => x.id === m.id);
        Object.assign(ex, m);
        save();
        return { metric: ex };
      }
      const nm = { ...m, id: uuid(), sort: Math.max(0, ...s.metrics.map((x) => x.sort)) + 1, deleted_at: null, archived: !!m.archived };
      s.metrics.push(nm);
      save();
      return { metric: nm };
    }
    case 'metric.delete': {
      const m = s.metrics.find((x) => x.id === p.id);
      if (m) m.deleted_at = nowIso();
      save();
      return { ok: true };
    }
    case 'metric.reorder':
      p.ids.forEach((id, i) => { const m = s.metrics.find((x) => x.id === id); if (m) m.sort = i; });
      save();
      return { ok: true };
    case 'tag.save': {
      if (!p.tag.name?.trim()) err('Нужно название');
      if (p.tag.id) {
        const t = s.tags.find((x) => x.id === p.tag.id);
        Object.assign(t, { name: p.tag.name, emoji: p.tag.emoji }, ['event', 'down', 'up'].includes(p.tag.kind) ? { kind: p.tag.kind } : {});
        save();
        return { tag: t };
      }
      const kind = ['event', 'down', 'up'].includes(p.tag.kind) ? p.tag.kind : 'event';
      const t = { id: uuid(), name: p.tag.name, emoji: p.tag.emoji || '', kind, role: '', sort: Math.max(0, ...s.tags.map((x) => x.sort)) + 1, deleted_at: null };
      s.tags.push(t);
      save();
      return { tag: t };
    }
    case 'tag.delete': {
      const t = s.tags.find((x) => x.id === p.id);
      if (t) t.deleted_at = nowIso();
      save();
      return { ok: true };
    }
    case 'wish.list': {
      const cats = sortBy(active(s.wishcats));
      return { categories: cats, wishes: active(s.wishes).sort((a, b) => a.created_at.localeCompare(b.created_at)) };
    }
    case 'wish.save': {
      const x = p.wish ?? {};
      const title = String(x.title ?? '').trim().slice(0, 120);
      if (!title) err('Напиши, что хочется');
      if (!s.wishcats.some((c) => c.id === x.category_id && !c.deleted_at)) err('Выбери категорию');
      const row = {
        title, category_id: x.category_id, note: String(x.note ?? '').trim().slice(0, 1000),
        priority: [1, 2, 3].includes(Number(x.priority)) ? Number(x.priority) : 2,
        price: x.price === '' || x.price == null || !Number.isFinite(Number(x.price)) ? null : Math.max(0, Math.round(Number(x.price) * 100) / 100),
      };
      let wsh = x.id && s.wishes.find((y) => y.id === x.id);
      if (wsh) Object.assign(wsh, row);
      else { wsh = { id: uuid(), ...row, done_at: null, created_at: nowIso(), deleted_at: null }; s.wishes.push(wsh); }
      save();
      return { wish: wsh };
    }
    case 'wish.done':
    case 'wish.delete': {
      const wsh = s.wishes.find((y) => y.id === p.id);
      if (wsh && action === 'wish.done') wsh.done_at = p.done ? nowIso() : null;
      if (wsh && action === 'wish.delete') wsh.deleted_at = nowIso();
      save();
      return action === 'wish.done' ? { wish: wsh } : { ok: true };
    }
    case 'wishcat.save': {
      const name = String(p.cat?.name ?? '').trim().slice(0, 40);
      if (!name) err('Нужно название');
      let c = p.cat?.id && s.wishcats.find((y) => y.id === p.cat.id);
      if (c) Object.assign(c, { name, emoji: p.cat.emoji || '' });
      else {
        c = { id: uuid(), name, emoji: p.cat?.emoji || '', sort: Math.max(0, ...s.wishcats.map((y) => y.sort)) + 1, created_at: nowIso(), deleted_at: null };
        s.wishcats.push(c);
      }
      save();
      return { cat: c };
    }
    case 'wishcat.delete': {
      const c = s.wishcats.find((y) => y.id === p.id);
      if (c) c.deleted_at = nowIso();
      save();
      return { ok: true };
    }
    case 'trash.list': {
      const del = (xs) => xs.filter((x) => x.deleted_at).sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
      return {
        entries: del(s.entries), meds: del(s.meds), metrics: del(s.metrics), tags: del(s.tags), insights: del(s.insights),
        wishes: del(s.wishes), wishcats: del(s.wishcats),
      };
    }
    case 'trash.restore':
    case 'trash.purge': {
      const coll = { entry: 'entries', med: 'meds', metric: 'metrics', tag: 'tags', insight: 'insights', wish: 'wishes', wishcat: 'wishcats' }[p.type];
      const x = s[coll].find((y) => y.id === p.id);
      if (!x) return { ok: true };
      if (action === 'trash.purge') {
        s[coll] = s[coll].filter((y) => y.id !== p.id);
        if (coll === 'wishcats') s.wishes = s.wishes.filter((y) => y.category_id !== p.id);
      }
      else {
        if ((coll === 'entries' || coll === 'meds') && s[coll].some((y) => y.day === x.day && !y.deleted_at)) {
          err('На этот день уже есть другая запись. Удали её, чтобы восстановить эту.');
        }
        x.deleted_at = null;
      }
      save();
      return { ok: true };
    }
    case 'settings.save': {
      const merged = structuredClone(s.user.settings);
      for (const [k, v] of Object.entries(p.settings ?? {})) merged[k] = { ...merged[k], ...v };
      s.user.settings = merged;
      if (p.tz) s.user.tz = p.tz;
      if ('paused_until' in p) s.user.paused_until = p.paused_until;
      save();
      return { settings: merged, tz: s.user.tz, paused_until: s.user.paused_until };
    }
    case 'tz.sync':
      return { ok: true };
    case 'trust.invite':
      return { code: 'demo', link: 'https://t.me/your_mood_bot?start=trust_demo' };
    case 'trust.remove':
      s.user.trusted = null;
      save();
      return { ok: true };
    case 'health.rotate':
      s.user.health_token = 'demo-token-' + uuid().slice(0, 8);
      save();
      return { health_token: s.user.health_token };
    case 'insight.generate':
      return { ok: true, message: 'В демо-режиме нейросеть не подключена — здесь лежит пример разбора 🐈' };
    case 'insight.delete': {
      const i = s.insights.find((x) => x.id === p.id);
      if (i) i.deleted_at = nowIso();
      save();
      return { ok: true };
    }
    case 'export':
      return { ok: true };
    default:
      err('Неизвестное действие ' + action);
  }
}

export function resetDemo() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  state = null;
}
