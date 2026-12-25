// API для Mini App + приём данных из Apple Health (через Быстрые команды iOS).
import { CORS, db, json, WEBAPP_URL } from '../_shared/env.ts';
import { verifyInitData } from '../_shared/telegram.ts';
import { DEFAULT_SETTINGS, mergeSettings } from '../_shared/defaults.ts';
import { diaryDay, isDay, isValidTz, localNow } from '../_shared/time.ts';
import {
  currentSignals, ensureOwner, generateInsight, getEntry, getMedLog, HttpError, isAllowed, loadMetrics,
  loadRange, loadTags, medAfter, medBefore, medTake, medUntake, queue, saveEntry, sendExport, type User,
} from '../_shared/core.ts';
import { tg } from '../_shared/telegram.ts';

function must<T>(res: { data: T; error: any }): T {
  if (res.error) throw new HttpError(500, res.error.message);
  return res.data;
}

const str = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);

// ───────────────────────── Apple Health ─────────────────────────

/** Числа из Быстрых команд приходят в виде «8 532», «7,5», «8,532» или списков */
function parseNum(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (Array.isArray(v)) {
    const xs = v.map(parseNum).filter((x): x is number => x != null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) : null;
  }
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).replace(/[\s\u00a0\u202f]/g, '');
  const multi = s.split(/[\n,;]/);
  if (s.includes('\n')) return parseNum(multi);
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (s.includes(',')) s = /,\d{3}$/.test(s) && !/^0,/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  const n = parseFloat(s.replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

async function handleHealth(req: Request, url: URL) {
  const token = req.headers.get('x-health-token') || url.searchParams.get('token') || '';
  if (!token || token.length < 20) return json({ ok: false, error: 'Нет токена' }, 401);
  const user = must(await db.from('users').select('id, tz').eq('health_token', token).maybeSingle()) as any;
  if (!user) return json({ ok: false, error: 'Неверный токен' }, 401);

  let body: Record<string, unknown> = {};
  if (req.method === 'POST') {
    const text = await req.text();
    try {
      body = JSON.parse(text || '{}');
    } catch {
      body = Object.fromEntries(new URLSearchParams(text));
    }
  }
  for (const [k, v] of url.searchParams) if (!(k in body) && k !== 'token') body[k] = v;

  const day = isDay(body.date) ? body.date as string : localNow(user.tz).day;
  let sleep = parseNum(body.sleep_hours ?? body.sleep);
  if (sleep != null && sleep > 1440) sleep = sleep / 3600;  // секунды
  else if (sleep != null && sleep > 24) sleep = sleep / 60;  // минуты
  const row: Record<string, unknown> = { user_id: user.id, day };
  const steps = parseNum(body.steps);
  if (steps != null) row.steps = Math.round(steps);
  if (sleep != null) row.sleep_hours = Math.round(sleep * 100) / 100;
  const kcal = parseNum(body.active_kcal ?? body.kcal);
  if (kcal != null) row.active_kcal = Math.round(kcal);
  const hr = parseNum(body.resting_hr ?? body.hr);
  if (hr != null) row.resting_hr = Math.round(hr);
  const hrv = parseNum(body.hrv);
  if (hrv != null) row.hrv = Math.round(hrv * 10) / 10;
  const mindful = parseNum(body.mindful_min ?? body.mindful);
  if (mindful != null) row.mindful_min = Math.round(mindful);
  if (Object.keys(row).length <= 2) return json({ ok: false, error: 'Нет данных (steps, sleep_hours…)' }, 400);
  row.updated_at = new Date().toISOString();
  must(await db.from('health_daily').upsert(row, { onConflict: 'user_id,day' }));
  return json({ ok: true, day, saved: row });
}

// ───────────────────────── действия Mini App ─────────────────────────

async function bootstrap(user: User) {
  const day = diaryDay(user.tz);
  const [metrics, tags, entry, med, trusted] = await Promise.all([
    loadMetrics(user.id), loadTags(user.id), getEntry(user.id, day), getMedLog(user.id, day),
    user.trusted_user_id
      ? db.from('users').select('id, first_name, username').eq('id', user.trusted_user_id).maybeSingle().then((r) => r.data)
      : null,
  ]);
  const signals = await currentSignals(user).catch(() => []);
  const healthLast = must(await db.from('health_daily').select('day, updated_at').eq('user_id', user.id)
    .order('day', { ascending: false }).limit(1)) as any[];
  return {
    user: {
      id: user.id, first_name: user.first_name, tz: user.tz, paused_until: user.paused_until,
      health_token: user.health_token, trusted, settings: user.settings,
    },
    today: day, now: localNow(user.tz), metrics, tags, entry, med, signals,
    health_last: healthLast[0] ?? null, defaults: DEFAULT_SETTINGS,
  };
}

// ───────────────────────── банка вкусняшек ─────────────────────────

const DEFAULT_WISH_CATEGORIES = [
  { name: 'Домик', emoji: '🏠' },
  { name: 'Хотелки Ани', emoji: '🐱' },
  { name: 'Хотелки Гоши', emoji: '🐾' },
];

/** Категории и хотелки. При самом первом открытии создаёт категории по умолчанию. */
async function wishList(uid: number) {
  const any = must(await db.from('wish_categories').select('id').eq('user_id', uid).limit(1)) as any[];
  if (!any.length) {
    must(await db.from('wish_categories').insert(DEFAULT_WISH_CATEGORIES.map((c, i) => ({ ...c, sort: i, user_id: uid }))));
  }
  const [cats, wishes] = await Promise.all([
    db.from('wish_categories').select('*').eq('user_id', uid).is('deleted_at', null).order('sort').order('created_at'),
    db.from('wishes').select('*').eq('user_id', uid).is('deleted_at', null).order('created_at'),
  ]);
  return { categories: must(cats), wishes: must(wishes) };
}

const METRIC_FIELDS = ['name', 'emoji', 'kind', 'min_value', 'max_value', 'step', 'min_label', 'max_label', 'unit', 'polarity', 'role', 'context', 'archived'];

function cleanMetric(m: any) {
  const out: Record<string, unknown> = {};
  for (const k of METRIC_FIELDS) if (k in m) out[k] = m[k];
  if ('name' in out) {
    out.name = str(out.name, 60);
    if (!out.name) throw new HttpError(400, 'Нужно название');
  }
  if ('emoji' in out) out.emoji = str(out.emoji, 8);
  if ('min_label' in out) out.min_label = str(out.min_label, 40);
  if ('max_label' in out) out.max_label = str(out.max_label, 40);
  if ('unit' in out) out.unit = str(out.unit, 12);
  if ('kind' in out && !['scale', 'number', 'bool'].includes(out.kind as string)) out.kind = 'scale';
  if ('polarity' in out && !['high', 'low', 'mid', 'none'].includes(out.polarity as string)) out.polarity = 'high';
  if ('context' in out && !['daily', 'med'].includes(out.context as string)) out.context = 'daily';
  if ('role' in out) out.role = str(out.role, 30);
  if (out.kind === 'bool') Object.assign(out, { min_value: 0, max_value: 1, step: 1 });
  if (out.kind === 'scale') {
    out.min_value = Math.round(num(out.min_value, 1));
    out.max_value = Math.round(num(out.max_value, 10));
    out.step = 1;
    if ((out.max_value as number) - (out.min_value as number) < 1 || (out.max_value as number) - (out.min_value as number) > 10) {
      throw new HttpError(400, 'Шкала — от 2 до 11 делений (например, 1–10 или 0–10)');
    }
  }
  if (out.kind === 'number') {
    out.min_value = num(out.min_value, 0);
    out.max_value = num(out.max_value, 100);
    out.step = Math.max(0.01, num(out.step, 1));
    if ((out.max_value as number) <= (out.min_value as number)) throw new HttpError(400, 'Максимум должен быть больше минимума');
  }
  return out;
}

async function act(user: User, action: string, p: any): Promise<unknown> {
  const uid = user.id;
  const day = (v: unknown) => {
    if (!isDay(v)) throw new HttpError(400, 'Неверная дата');
    return v as string;
  };

  switch (action) {
    case 'bootstrap':
      return await bootstrap(user);

    // ── дневник ──
    case 'entry.get':
      return { entry: await getEntry(uid, day(p.day)) };
    case 'entry.save':
      return { entry: await saveEntry(user, { day: day(p.day), vals: p.vals, tag_ids: p.tag_ids, note: p.note }) };
    case 'entry.delete': {
      must(await db.from('entries').update({ deleted_at: new Date().toISOString() }).eq('user_id', uid).eq('id', str(p.id, 40)));
      return { ok: true };
    }

    // ── таблетки ──
    case 'med.get':
      return { med: await getMedLog(uid, day(p.day)) };
    case 'med.before':
      return { med: await medBefore(user, day(p.day), p.vals ?? {}, p.note) };
    case 'med.take':
      return { med: await medTake(user, day(p.day), p.at) };
    case 'med.untake':
      return { med: await medUntake(user, day(p.day)) };
    case 'med.after':
      return { med: await medAfter(user, day(p.day), p.vals ?? {}, p.note) };
    case 'med.delete': {
      must(await db.from('med_logs').update({ deleted_at: new Date().toISOString() }).eq('user_id', uid).eq('id', str(p.id, 40)));
      return { ok: true };
    }

    // ── данные за период (статистика, история) ──
    case 'range': {
      const from = day(p.from), to = day(p.to);
      const data = await loadRange(uid, from, to);
      const insights = must(await db.from('insights').select('*').eq('user_id', uid).is('deleted_at', null)
        .order('created_at', { ascending: false }).limit(20));
      const alerts = must(await db.from('alerts').select('kind, message, created_at, sent_to').eq('user_id', uid)
        .order('created_at', { ascending: false }).limit(20));
      return { ...data, insights, alerts, signals: await currentSignals(user) };
    }

    // ── пункты дневника ──
    case 'metric.save': {
      const m = cleanMetric(p.metric ?? {});
      if (p.metric?.id) {
        return { metric: must(await db.from('metrics').update(m).eq('user_id', uid).eq('id', p.metric.id).select().single()) };
      }
      const max = must(await db.from('metrics').select('sort').eq('user_id', uid).order('sort', { ascending: false }).limit(1)) as any[];
      return { metric: must(await db.from('metrics').insert({ ...m, user_id: uid, sort: (max[0]?.sort ?? 0) + 1 }).select().single()) };
    }
    case 'metric.delete':
      must(await db.from('metrics').update({ deleted_at: new Date().toISOString() }).eq('user_id', uid).eq('id', str(p.id, 40)));
      return { ok: true };
    case 'metric.reorder': {
      const ids: string[] = Array.isArray(p.ids) ? p.ids.slice(0, 200) : [];
      await Promise.all(ids.map((id, i) => db.from('metrics').update({ sort: i }).eq('user_id', uid).eq('id', id)));
      return { ok: true };
    }

    // ── теги ──
    case 'tag.save': {
      const t: Record<string, unknown> = { name: str(p.tag?.name, 40), emoji: str(p.tag?.emoji, 8) };
      if (!t.name) throw new HttpError(400, 'Нужно название');
      // тип тега: событие или признак спада/подъёма; role (кризисный признак) из приложения не меняется
      if (['event', 'down', 'up'].includes(p.tag?.kind)) t.kind = p.tag.kind;
      if (p.tag?.id) return { tag: must(await db.from('tags').update(t).eq('user_id', uid).eq('id', p.tag.id).select().single()) };
      const max = must(await db.from('tags').select('sort').eq('user_id', uid).order('sort', { ascending: false }).limit(1)) as any[];
      return { tag: must(await db.from('tags').insert({ ...t, user_id: uid, sort: (max[0]?.sort ?? 0) + 1 }).select().single()) };
    }
    case 'tag.delete':
      must(await db.from('tags').update({ deleted_at: new Date().toISOString() }).eq('user_id', uid).eq('id', str(p.id, 40)));
      return { ok: true };

    // ── банка вкусняшек (хотелки) ──
    case 'wish.list':
      return await wishList(uid);
    case 'wish.save': {
      const w = p.wish ?? {};
      const row: Record<string, unknown> = {
        title: str(w.title, 120),
        note: str(w.note, 1000),
        priority: [1, 2, 3].includes(Number(w.priority)) ? Number(w.priority) : 2,
        price: w.price === '' || w.price == null || !Number.isFinite(Number(w.price)) ? null
          : Math.min(99_999_999, Math.max(0, Math.round(Number(w.price) * 100) / 100)),
      };
      if (!row.title) throw new HttpError(400, 'Напиши, что хочется');
      const cat = must(await db.from('wish_categories').select('id').eq('user_id', uid).eq('id', str(w.category_id, 40))
        .is('deleted_at', null).maybeSingle());
      if (!cat) throw new HttpError(400, 'Выбери категорию');
      row.category_id = (cat as any).id;
      if (w.id) return { wish: must(await db.from('wishes').update(row).eq('user_id', uid).eq('id', str(w.id, 40)).select().single()) };
      return { wish: must(await db.from('wishes').insert({ ...row, user_id: uid }).select().single()) };
    }
    case 'wish.done':
      return {
        wish: must(await db.from('wishes').update({ done_at: p.done ? new Date().toISOString() : null })
          .eq('user_id', uid).eq('id', str(p.id, 40)).select().single()),
      };
    case 'wish.delete':
      must(await db.from('wishes').update({ deleted_at: new Date().toISOString() }).eq('user_id', uid).eq('id', str(p.id, 40)));
      return { ok: true };
    case 'wishcat.save': {
      const c = { name: str(p.cat?.name, 40), emoji: str(p.cat?.emoji, 8) };
      if (!c.name) throw new HttpError(400, 'Нужно название');
      if (p.cat?.id) return { cat: must(await db.from('wish_categories').update(c).eq('user_id', uid).eq('id', str(p.cat.id, 40)).select().single()) };
      const max = must(await db.from('wish_categories').select('sort').eq('user_id', uid).order('sort', { ascending: false }).limit(1)) as any[];
      return { cat: must(await db.from('wish_categories').insert({ ...c, user_id: uid, sort: (max[0]?.sort ?? 0) + 1 }).select().single()) };
    }
    case 'wishcat.delete':
      // хотелки внутри остаются привязаны к категории и вернутся вместе с ней из корзины
      must(await db.from('wish_categories').update({ deleted_at: new Date().toISOString() }).eq('user_id', uid).eq('id', str(p.id, 40)));
      return { ok: true };

    // ── корзина ──
    case 'trash.list': {
      const since = new Date(Date.now() - 30 * 86400_000).toISOString();
      const q = (t: string, cols: string) => db.from(t).select(cols).eq('user_id', uid).not('deleted_at', 'is', null)
        .gte('deleted_at', since).order('deleted_at', { ascending: false });
      const [entries, meds, metrics, tags, insights, wishes, wishcats] = await Promise.all([
        q('entries', 'id, day, note, vals, deleted_at'), q('med_logs', 'id, day, taken_at, deleted_at'),
        q('metrics', 'id, name, emoji, deleted_at'), q('tags', 'id, name, emoji, deleted_at'),
        q('insights', 'id, period_start, period_end, deleted_at'),
        q('wishes', 'id, title, price, deleted_at'), q('wish_categories', 'id, name, emoji, deleted_at'),
      ]);
      return {
        entries: must(entries), meds: must(meds), metrics: must(metrics), tags: must(tags), insights: must(insights),
        wishes: must(wishes), wishcats: must(wishcats),
      };
    }
    case 'trash.restore':
    case 'trash.purge': {
      const table = ({
        entry: 'entries', med: 'med_logs', metric: 'metrics', tag: 'tags', insight: 'insights', wish: 'wishes', wishcat: 'wish_categories',
      } as Record<string, string>)[p.type];
      if (!table) throw new HttpError(400, 'Неизвестный тип');
      const id = str(p.id, 40);
      if (action === 'trash.purge') {
        must(await db.from(table).delete().eq('user_id', uid).eq('id', id).not('deleted_at', 'is', null));
        return { ok: true };
      }
      if (table === 'entries' || table === 'med_logs') {
        const row = must(await db.from(table).select('day').eq('user_id', uid).eq('id', id).single()) as any;
        const clash = must(await db.from(table).select('id').eq('user_id', uid).eq('day', row.day).is('deleted_at', null)) as any[];
        if (clash.length) throw new HttpError(409, 'На этот день уже есть другая запись. Удали её, чтобы восстановить эту.');
      }
      must(await db.from(table).update({ deleted_at: null }).eq('user_id', uid).eq('id', id));
      return { ok: true };
    }

    // ── настройки ──
    case 'settings.save': {
      const settings = mergeSettings({ ...user.settings, ...(p.settings ?? {}) });
      const patch: Record<string, unknown> = { settings };
      if (p.tz && isValidTz(p.tz)) patch.tz = p.tz;
      if ('paused_until' in p) patch.paused_until = p.paused_until && isDay(p.paused_until) ? p.paused_until : null;
      must(await db.from('users').update(patch).eq('id', uid));
      return { settings, tz: patch.tz ?? user.tz, paused_until: patch.paused_until ?? user.paused_until };
    }
    case 'tz.sync': {
      if (p.tz && isValidTz(p.tz) && p.tz !== user.tz) must(await db.from('users').update({ tz: p.tz }).eq('id', uid));
      return { ok: true };
    }

    // ── близкий человек ──
    case 'trust.invite': {
      const code = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
      must(await db.from('users').update({ trust_invite_code: code }).eq('id', uid));
      const me = await tg<{ username: string }>('getMe');
      return { code, link: me ? `https://t.me/${me.username}?start=trust_${code}` : null };
    }
    case 'trust.remove':
      must(await db.from('users').update({ trusted_user_id: null, trust_invite_code: null }).eq('id', uid));
      return { ok: true };

    // ── Apple Health ──
    case 'health.rotate': {
      const token = [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, '0')).join('');
      must(await db.from('users').update({ health_token: token }).eq('id', uid));
      return { health_token: token };
    }

    // ── анализ нейросетью ──
    case 'insight.generate': {
      const recent = must(await db.from('insights').select('id').eq('user_id', uid).eq('status', 'pending')
        .gte('created_at', new Date(Date.now() - 5 * 60_000).toISOString())) as any[];
      if (recent.length) throw new HttpError(429, 'Анализ уже готовится, подожди пару минут');
      queue(generateInsight(user));
      return { ok: true, message: 'Готовлю разбор — пришлю в чат через минуту-две 🐈' };
    }
    case 'insight.delete':
      must(await db.from('insights').update({ deleted_at: new Date().toISOString() }).eq('user_id', uid).eq('id', str(p.id, 40)));
      return { ok: true };

    // ── экспорт ──
    case 'export':
      await sendExport(user);
      return { ok: true };

    default:
      throw new HttpError(404, 'Неизвестное действие');
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  try {
    if (url.pathname.endsWith('/health')) return await handleHealth(req, url);
    if (url.pathname.endsWith('/ping')) return json({ ok: true, webapp: !!WEBAPP_URL });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

    const tgUser = await verifyInitData(req.headers.get('x-telegram-init-data') ?? '');
    if (!tgUser) return json({ error: 'Открой приложение из Telegram-бота' }, 401);
    if (!isAllowed(tgUser.id)) return json({ error: `Нет доступа. Твой Telegram ID: ${tgUser.id}` }, 403);
    const user = await ensureOwner(tgUser);

    const body = await req.json().catch(() => ({}));
    const result = await act(user, String(body.action ?? ''), body.params ?? {});
    return json(result);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    console.error(e);
    return json({ error: (e as Error).message ?? 'Ошибка' }, status);
  }
});

