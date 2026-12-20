// Общая бизнес-логика для api / bot / tick.
import { ALLOWED_IDS, AI_MODEL, ANTHROPIC_API_KEY, db } from './env.ts';
import { DEFAULT_METRICS, DEFAULT_TAGS, mergeSettings, type Settings } from './defaults.ts';
import { addDays, diaryDay, fmtTime, localNow } from './time.ts';
import { del, esc, send, sendDocument, type TgUser } from './telegram.ts';
import { computeSignals } from './signals.js';

export type User = {
  id: number; chat_id: number | null; first_name: string | null; username: string | null;
  role: 'owner' | 'trusted'; tz: string; settings: Settings; health_token: string;
  trusted_user_id: number | null; trust_invite_code: string | null; paused_until: string | null;
};

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function must<T>(res: { data: T; error: any }): T {
  if (res.error) throw new HttpError(500, res.error.message ?? String(res.error));
  return res.data;
}

export function isAllowed(id: number) {
  return ALLOWED_IDS.includes(Number(id));
}

export async function getUser(id: number): Promise<User | null> {
  const row = must(await db.from('users').select('*').eq('id', id).maybeSingle());
  if (!row) return null;
  return { ...row, settings: mergeSettings(row.settings) } as User;
}

/** Создаёт (или обновляет) владельца дневника; при первом входе — пункты и теги по умолчанию */
export async function ensureOwner(tgUser: TgUser, chatId?: number): Promise<User> {
  let user = await getUser(tgUser.id);
  if (!user) {
    must(await db.from('users').insert({
      id: tgUser.id, chat_id: chatId ?? null, first_name: tgUser.first_name ?? null,
      username: tgUser.username ?? null, role: 'owner',
    }));
    must(await db.from('metrics').insert(DEFAULT_METRICS.map((m, i) => ({ ...m, user_id: tgUser.id, sort: i }))));
    must(await db.from('tags').insert(DEFAULT_TAGS.map((t, i) => ({ ...t, user_id: tgUser.id, sort: i }))));
    user = (await getUser(tgUser.id))!;
  } else {
    const patch: Record<string, unknown> = {};
    if (chatId && user.chat_id !== chatId) patch.chat_id = chatId;
    if (tgUser.first_name && user.first_name !== tgUser.first_name) patch.first_name = tgUser.first_name;
    if (user.role !== 'owner') patch.role = 'owner';
    if (Object.keys(patch).length) {
      must(await db.from('users').update(patch).eq('id', user.id));
      user = { ...user, ...patch } as User;
    }
  }
  return user;
}

export async function loadMetrics(userId: number, withDeleted = false) {
  let q = db.from('metrics').select('*').eq('user_id', userId).order('sort').order('created_at');
  if (!withDeleted) q = q.is('deleted_at', null);
  return must(await q) as any[];
}

export async function loadTags(userId: number) {
  return must(await db.from('tags').select('*').eq('user_id', userId).is('deleted_at', null)
    .order('sort').order('created_at')) as any[];
}

// ───────────────────────── дневник ─────────────────────────

function cleanVals(vals: Record<string, unknown>, metrics: any[]) {
  const out: Record<string, number> = {};
  const byId = new Map(metrics.map((m) => [m.id, m]));
  for (const [id, raw] of Object.entries(vals || {})) {
    const m = byId.get(id);
    if (!m || raw === null || raw === '' || raw === undefined) continue;
    let v = Number(raw);
    if (!Number.isFinite(v)) continue;
    if (m.kind === 'bool') v = v ? 1 : 0;
    v = Math.min(Number(m.max_value), Math.max(Number(m.min_value), v));
    out[id] = Math.round(v * 100) / 100;
  }
  return out;
}

export async function getEntry(userId: number, day: string) {
  return must(await db.from('entries').select('*').eq('user_id', userId).eq('day', day)
    .is('deleted_at', null).maybeSingle());
}

export async function saveEntry(user: User, input: { day: string; vals?: any; tag_ids?: string[]; note?: string }) {
  const metrics = await loadMetrics(user.id);
  const tags = await loadTags(user.id);
  const tagIds = new Set(tags.map((t) => t.id));
  const row = {
    vals: cleanVals(input.vals ?? {}, metrics),
    tag_ids: (input.tag_ids ?? []).filter((id) => tagIds.has(id)),
    note: String(input.note ?? '').slice(0, 20000),
  };
  const existing = await getEntry(user.id, input.day);
  let saved;
  if (existing) {
    saved = must(await db.from('entries').update(row).eq('id', existing.id).select().single());
  } else {
    saved = must(await db.from('entries').insert({ ...row, user_id: user.id, day: input.day }).select().single());
  }
  if (Object.keys(row.vals).length) await completeNudge(user, 'diary', input.day);
  // сигналы считаем в фоне, чтобы не задерживать ответ
  queue(evaluateAlerts(user, { trigger: 'entry' }));
  return saved;
}

/** Быстрая заметка из чата: дописывает текст к записи текущего дня */
export async function appendNote(user: User, text: string) {
  const day = diaryDay(user.tz);
  const stamp = localNow(user.tz).hm;
  const existing = await getEntry(user.id, day);
  const line = `[${stamp}] ${text.trim()}`;
  if (existing) {
    const note = existing.note ? `${existing.note}\n${line}` : line;
    must(await db.from('entries').update({ note }).eq('id', existing.id));
  } else {
    must(await db.from('entries').insert({ user_id: user.id, day, note: line }));
  }
  return day;
}

// ───────────────────────── таблетки ─────────────────────────

export async function getMedLog(userId: number, day: string) {
  return must(await db.from('med_logs').select('*').eq('user_id', userId).eq('day', day)
    .is('deleted_at', null).maybeSingle());
}

async function upsertMed(user: User, day: string, patch: Record<string, unknown>) {
  const existing = await getMedLog(user.id, day);
  if (existing) return must(await db.from('med_logs').update(patch).eq('id', existing.id).select().single());
  return must(await db.from('med_logs').insert({ ...patch, user_id: user.id, day }).select().single());
}

export async function medBefore(user: User, day: string, vals: any, note?: string) {
  const metrics = (await loadMetrics(user.id)).filter((m) => m.context === 'med');
  const existing = await getMedLog(user.id, day);
  const merged = { ...(existing?.before_vals ?? {}), ...cleanVals(vals, metrics) };
  const patch: Record<string, unknown> = { before_vals: merged, before_at: existing?.before_at ?? new Date().toISOString() };
  if (note !== undefined) patch.before_note = String(note).slice(0, 5000);
  return await upsertMed(user, day, patch);
}

export async function medTake(user: User, day: string, at?: string) {
  const takenAt = at ? new Date(at) : new Date();
  if (Number.isNaN(takenAt.getTime())) throw new HttpError(400, 'Неверное время');
  const log = await upsertMed(user, day, { taken_at: takenAt.toISOString() });
  await completeNudge(user, 'meds', day);
  // через час спросить, как самочувствие (если ещё не отмечено)
  if (!log.after_at) {
    const next = new Date(takenAt.getTime() + user.settings.meds.after_min * 60_000);
    must(await db.from('nudges').upsert({
      user_id: user.id, kind: 'after_med', day, next_at: next.toISOString(), done: false, sent_count: 0,
    }, { onConflict: 'user_id,kind,day' }));
  }
  return log;
}

export async function medUntake(user: User, day: string) {
  must(await db.from('nudges').delete().eq('user_id', user.id).eq('kind', 'after_med').eq('day', day));
  return await upsertMed(user, day, { taken_at: null });
}

export async function medAfter(user: User, day: string, vals: any, note?: string) {
  const metrics = (await loadMetrics(user.id)).filter((m) => m.context === 'med');
  const existing = await getMedLog(user.id, day);
  const merged = { ...(existing?.after_vals ?? {}), ...cleanVals(vals, metrics) };
  const patch: Record<string, unknown> = { after_vals: merged, after_at: existing?.after_at ?? new Date().toISOString() };
  if (note !== undefined) patch.after_note = String(note).slice(0, 5000);
  const log = await upsertMed(user, day, patch);
  if (Object.keys(merged).length) await completeNudge(user, 'after_med', day);
  return log;
}

// ───────────────────────── напоминания ─────────────────────────

export async function completeNudge(user: User, kind: string, day: string) {
  const rows = must(await db.from('nudges').update({ done: true })
    .eq('user_id', user.id).eq('kind', kind).eq('day', day).eq('done', false)
    .select('last_message_id')) as any[];
  if (user.chat_id) for (const r of rows ?? []) await del(user.chat_id, r.last_message_id);
}

// ───────────────────────── фоновые задачи ─────────────────────────

const pending: Promise<unknown>[] = [];
export function queue(p: Promise<unknown>) {
  const safe = p.catch((e) => console.error('background task failed', e));
  pending.push(safe);
  // @ts-ignore EdgeRuntime есть в Supabase Edge Functions
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(safe);
}

// ───────────────────────── сигналы и сообщения близкому ─────────────────────────

export async function loadRange(userId: number, from: string, to: string) {
  const [entries, meds, health] = await Promise.all([
    db.from('entries').select('*').eq('user_id', userId).is('deleted_at', null).gte('day', from).lte('day', to).order('day'),
    db.from('med_logs').select('*').eq('user_id', userId).is('deleted_at', null).gte('day', from).lte('day', to).order('day'),
    db.from('health_daily').select('*').eq('user_id', userId).gte('day', from).lte('day', to).order('day'),
  ]);
  return { entries: must(entries) as any[], meds: must(meds) as any[], health: must(health) as any[] };
}

export async function currentSignals(user: User) {
  const today = diaryDay(user.tz);
  const [metrics, tags] = await Promise.all([loadMetrics(user.id), loadTags(user.id)]);
  const data = await loadRange(user.id, addDays(today, -35), today);
  return computeSignals({ metrics, tags, ...data, today, settings: user.settings });
}

const ALERT_INTRO: Record<string, string> = {
  depression: 'похоже, начинается спад',
  mania: 'похоже, начинается подъём (много энергии и мало сна)',
  mixed: 'похоже на смешанное состояние',
  missed: 'несколько дней не заполняется дневник',
  crisis: 'отмечены очень тяжёлые мысли',
};

export async function evaluateAlerts(user: User, { trigger }: { trigger: 'entry' | 'daily' }) {
  const a = user.settings.alerts;
  const signals = (await currentSignals(user)).filter((s) => s.level === 'alert');
  if (!signals.length) return [];
  const sent = [];
  for (const s of signals) {
    if (trigger === 'entry' && s.kind === 'missed') continue;
    if ((a as any)[s.kind] === false) continue;
    const since = new Date(Date.now() - a.cooldown_hours * 3600_000).toISOString();
    const recent = must(await db.from('alerts').select('id').eq('user_id', user.id).eq('kind', s.kind)
      .gte('created_at', since).limit(1)) as any[];
    if (recent.length) continue;

    let trusted: any = null;
    if (a.enabled && user.trusted_user_id) trusted = await getUser(user.trusted_user_id);
    const name = esc(user.first_name || 'твоя жена');
    if (trusted?.chat_id) {
      const care = s.kind === 'crisis'
        ? 'Пожалуйста, свяжись с ней прямо сейчас. Если есть угроза жизни — звони 112.'
        : 'Мягко спроси, как она, предложи побыть рядом или помочь с делами. Без допроса — просто поддержка 🤍';
      await send(trusted.chat_id,
        `💛 <b>Дневник ${name}</b>: ${ALERT_INTRO[s.kind] ?? esc(s.title)}.\n\n${esc(s.text)}\n\n${care}`);
    }
    if (user.chat_id && a.notify_self) {
      const told = trusted?.chat_id ? '\n\n<i>Я также написала твоему близкому человеку — так вы договорились в настройках.</i>' : '';
      await send(user.chat_id, `🐈 <b>${esc(s.title)}</b>\n${esc(s.text)}${told}`);
    }
    must(await db.from('alerts').insert({
      user_id: user.id, kind: s.kind, message: s.text, details: s.details, sent_to: trusted?.chat_id ?? null,
    }));
    sent.push(s);
  }
  return sent;
}

// ───────────────────────── экспорт CSV ─────────────────────────

function csvCell(v: unknown) {
  const s = v == null ? '' : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function buildCsv(user: User) {
  const metrics = await loadMetrics(user.id, true);
  const tags = await loadTags(user.id);
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const { entries, meds, health } = await loadRange(user.id, '2000-01-01', '2999-12-31');
  const daily = metrics.filter((m) => m.context === 'daily');
  const med = metrics.filter((m) => m.context === 'med');
  const days = [...new Set([...entries.map((e) => e.day), ...meds.map((m) => m.day), ...health.map((h) => h.day)])].sort();
  const eBy = new Map(entries.map((e) => [e.day, e]));
  const mBy = new Map(meds.map((m) => [m.day, m]));
  const hBy = new Map(health.map((h) => [h.day, h]));
  const kindOf = new Map(tags.map((t) => [t.id, t.kind ?? 'event']));
  const tagList = (ids: string[] | undefined, kind: string) =>
    (ids ?? []).filter((id) => kindOf.get(id) === kind).map((id) => tagName.get(id)).filter(Boolean).join(', ');
  const header = ['Дата', ...daily.map((m) => m.name + (m.unit ? `, ${m.unit}` : '')), 'События', 'Признаки спада', 'Признаки подъёма', 'Заметка',
    ...med.map((m) => `${m.name} до таблетки`), 'Время приёма', ...med.map((m) => `${m.name} после`),
    'Заметка до', 'Заметка после', 'Шаги (Health)', 'Сон (Health), ч'];
  const lines = [header.map(csvCell).join(';')];
  for (const d of days) {
    const e = eBy.get(d), m = mBy.get(d), h = hBy.get(d);
    lines.push([
      d, ...daily.map((x) => e?.vals?.[x.id] ?? ''),
      tagList(e?.tag_ids, 'event'), tagList(e?.tag_ids, 'down'), tagList(e?.tag_ids, 'up'),
      e?.note ?? '',
      ...med.map((x) => m?.before_vals?.[x.id] ?? ''),
      m?.taken_at ? fmtTime(m.taken_at, user.tz) : '',
      ...med.map((x) => m?.after_vals?.[x.id] ?? ''),
      m?.before_note ?? '', m?.after_note ?? '', h?.steps ?? '', h?.sleep_hours ?? '',
    ].map(csvCell).join(';'));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export async function sendExport(user: User) {
  if (!user.chat_id) throw new HttpError(400, 'Сначала напиши боту /start');
  const csv = await buildCsv(user);
  const today = localNow(user.tz).day;
  await sendDocument(user.chat_id, `dnevnik-${today}.csv`, csv,
    'Весь дневник в таблице 📎 Открывается в Excel, Numbers и Google Таблицах.');
}

// ───────────────────────── недельный анализ нейросетью ─────────────────────────

function fmtVal(m: any, v: unknown) {
  if (v == null) return '—';
  if (m.kind === 'bool') return Number(v) ? 'да' : 'нет';
  return `${v}${m.unit ? ' ' + m.unit : m.kind === 'scale' ? `/${Number(m.max_value)}` : ''}`;
}

function tagImpact(entries: any[], tags: any[], moodId?: string) {
  if (!moodId) return [];
  const withMood = entries.filter((e) => e.vals?.[moodId] != null);
  const out = [];
  for (const t of tags) {
    const yes = withMood.filter((e) => (e.tag_ids ?? []).includes(t.id)).map((e) => Number(e.vals[moodId]));
    const no = withMood.filter((e) => !(e.tag_ids ?? []).includes(t.id)).map((e) => Number(e.vals[moodId]));
    if (yes.length >= 2 && no.length >= 2) {
      const a = yes.reduce((x, y) => x + y, 0) / yes.length;
      const b = no.reduce((x, y) => x + y, 0) / no.length;
      out.push({ tag: t.name, days: yes.length, with: +a.toFixed(1), without: +b.toFixed(1) });
    }
  }
  return out.sort((x, y) => Math.abs(y.with - y.without) - Math.abs(x.with - x.without));
}

const SYSTEM_PROMPT = `Ты — бережный помощник, который раз в неделю разбирает дневник настроения женщины с биполярным расстройством. Дневник она ведёт для себя и своего врача.

Твоя задача — найти закономерности в данных и рассказать о них тепло, конкретно и коротко.

Правила:
- Пиши по-русски, на «ты», тепло и без сюсюканья. Не ставь диагнозов и не называй фазу уверенно: говори «похоже», «может быть связано».
- Опирайся только на данные. Называй конкретные дни и цифры. Если данных мало — так и скажи и не выдумывай связей.
- Корреляция — не причина: формулируй как наблюдение («в дни с прогулкой настроение в среднем выше на 1,4»).
- Отдельно посмотри на таблетку: как меняется сонливость через час после приёма и зависит ли это от времени приёма. Если сонливость после приёма заметно растёт, можно предложить обсудить с врачом перенос приёма на более позднее время. Никогда не советуй менять дозу или отменять лекарство самостоятельно.
- Если видишь признаки спада, подъёма (меньше сна + больше энергии) или смешанного состояния — мягко предложи связаться с врачом и близкими.
- Признаки спада и подъёма — это то, что она сама отметила за день (плаксивость, апатия, «не хочется спать» и т. п.). Смотри, как меняется их число по неделям и какие повторяются, и говори об этом бережно.
- Советы — 2–4 штуки, маленькие и выполнимые на следующей неделе.
- Объём — до 300 слов.

Формат ответа — простой текст. Разделы начинаются строкой «## Заголовок». Пункты — строки, начинающиеся с «- ». Без таблиц, без markdown-выделения жирным, без эмодзи в начале каждой строки (одно-два на весь текст — можно).
Разделы: «## Неделя в двух словах», «## Что помогало», «## Что выбивало», «## Сон и таблетка», «## Что изменилось», «## Маленькие шаги на неделю».`;

export async function generateInsight(user: User, opts: { end?: string; force?: boolean } = {}) {
  if (!ANTHROPIC_API_KEY) throw new HttpError(400, 'Не задан ключ ANTHROPIC_API_KEY');
  const end = opts.end ?? diaryDay(user.tz);
  const start = addDays(end, -6);

  const claimed = must(await db.from('insights').insert({
    user_id: user.id, period_start: start, period_end: end, status: 'pending', model: AI_MODEL,
  }).select().single());

  try {
    const metrics = await loadMetrics(user.id);
    const tags = await loadTags(user.id);
    const tagName = new Map(tags.map((t) => [t.id, t.name]));
    const tagKind = new Map(tags.map((t) => [t.id, t.kind ?? 'event']));
    const { entries, meds, health } = await loadRange(user.id, addDays(end, -27), end);
    const daily = metrics.filter((m) => m.context === 'daily' && !m.archived);
    const medMetrics = metrics.filter((m) => m.context === 'med');
    const mood = metrics.find((m) => m.role === 'mood');

    const dayLines = [];
    for (let d = addDays(end, -27); d <= end; d = addDays(d, 1)) {
      const e = entries.find((x) => x.day === d);
      const m = meds.find((x) => x.day === d);
      const h = health.find((x) => x.day === d);
      if (!e && !m && !h) continue;
      const parts = [`${d}${d >= start ? ' (эта неделя)' : ''}:`];
      if (e) {
        parts.push(daily.filter((x) => e.vals?.[x.id] != null).map((x) => `${x.name} ${fmtVal(x, e.vals[x.id])}`).join(', '));
        const ofKind = (k: string) => (e.tag_ids ?? []).filter((id: string) => tagKind.get(id) === k)
          .map((id: string) => tagName.get(id)).filter(Boolean);
        const tg = ofKind('event'), dn = ofKind('down'), up = ofKind('up');
        if (tg.length) parts.push(`события: ${tg.join(', ')}`);
        if (dn.length) parts.push(`признаки спада (${dn.length}): ${dn.join(', ')}`);
        if (up.length) parts.push(`признаки подъёма (${up.length}): ${up.join(', ')}`);
        if (e.note) parts.push(`заметка: «${String(e.note).slice(0, 400).replace(/\s+/g, ' ')}»`);
      }
      if (m) {
        const b = medMetrics.map((x) => m.before_vals?.[x.id] != null ? `${x.name} до ${fmtVal(x, m.before_vals[x.id])}` : '').filter(Boolean);
        const a = medMetrics.map((x) => m.after_vals?.[x.id] != null ? `после ${fmtVal(x, m.after_vals[x.id])}` : '').filter(Boolean);
        parts.push(`таблетка: ${m.taken_at ? 'выпита в ' + fmtTime(m.taken_at, user.tz) : 'не отмечена'}${b.length ? '; ' + b.join(', ') : ''}${a.length ? '; ' + a.join(', ') : ''}`);
        if (m.after_note) parts.push(`после таблетки: «${String(m.after_note).slice(0, 200)}»`);
      }
      if (h) {
        const hp = [];
        if (h.steps != null) hp.push(`шаги ${h.steps}`);
        if (h.sleep_hours != null) hp.push(`сон по Health ${h.sleep_hours} ч`);
        if (hp.length) parts.push(hp.join(', '));
      }
      dayLines.push(parts.join(' '));
    }
    if (!dayLines.length) throw new HttpError(400, 'Пока нет записей для анализа');

    const impact = tagImpact(entries, tags.filter((t) => (t.kind ?? 'event') === 'event'), mood?.id);
    const signals = computeSignals({ metrics, tags, entries, meds, health, today: end, settings: user.settings });
    const prev = must(await db.from('insights').select('content, period_end').eq('user_id', user.id)
      .eq('status', 'done').is('deleted_at', null).lt('period_end', start)
      .order('period_end', { ascending: false }).limit(1)) as any[];

    const userText = [
      `Анализируем неделю ${start} — ${end}. Для сравнения ниже есть и три предыдущие недели.`,
      `Шкалы: ${daily.map((x) => `${x.name} (${x.kind === 'scale' ? `${Number(x.min_value)}–${Number(x.max_value)}${x.min_label ? `, ${Number(x.min_value)} = ${x.min_label}` : ''}${x.max_label ? `, ${Number(x.max_value)} = ${x.max_label}` : ''}` : x.kind === 'bool' ? 'да/нет' : x.unit})`).join('; ')}.`,
      medMetrics.length ? `Перед таблеткой и через час после неё отмечается: ${medMetrics.map((x) => `${x.name} (${Number(x.min_value)} = ${x.min_label}, ${Number(x.max_value)} = ${x.max_label})`).join('; ')}.` : '',
      '',
      'Дни:',
      ...dayLines,
      '',
      impact.length ? 'Настроение в дни с событием и без (за 4 недели):\n' + impact.map((i) => `- ${i.tag}: с ним ${i.with}, без него ${i.without} (дней с событием: ${i.days})`).join('\n') : '',
      signals.length ? '\nАвтоматические сигналы: ' + signals.map((s) => `${s.title} — ${s.text}`).join(' | ') : '',
      prev[0] ? `\nПрошлый разбор (неделя до ${prev[0].period_end}):\n${String(prev[0].content).slice(0, 2500)}` : '',
    ].filter((x) => x !== '').join('\n');

    const { default: Anthropic } = await import('npm:@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    const stream = (client.beta.messages as any).stream({
      model: AI_MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high' },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userText }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Модель отказалась отвечать');
    const content = msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
    if (!content) throw new Error('Пустой ответ модели');

    const saved = must(await db.from('insights').update({ status: 'done', content, model: msg.model ?? AI_MODEL })
      .eq('id', claimed.id).select().single());
    if (user.chat_id) {
      const { appButton } = await import('./telegram.ts');
      await send(user.chat_id, `🐈 <b>Разбор недели ${start.slice(8)}.${start.slice(5, 7)} — ${end.slice(8)}.${end.slice(5, 7)}</b>\n\n${insightToHtml(content)}`,
        [[appButton('Открыть статистику', 'stats')]]);
    }
    return saved;
  } catch (e) {
    await db.from('insights').update({ status: 'error', content: String((e as Error).message ?? e) }).eq('id', claimed.id);
    throw e;
  }
}

export function insightToHtml(text: string) {
  return text.split('\n').map((line) => {
    const l = line.trim();
    if (l.startsWith('## ')) return `\n<b>${esc(l.slice(3))}</b>`;
    if (l.startsWith('- ')) return `• ${esc(l.slice(2))}`;
    return esc(l);
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
}
