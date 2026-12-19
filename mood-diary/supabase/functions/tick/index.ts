// Раз в минуту (pg_cron): напоминания с повторами, ежедневная проверка сигналов,
// недельный анализ, а также автоматическая настройка вебхука и меню бота.
import { ANTHROPIC_API_KEY, BOT_TOKEN, db, json, sha256hex, SUPABASE_URL, WEBAPP_URL, webAppUrl, webhookSecret } from '../_shared/env.ts';
import { appButton, del, send, tg } from '../_shared/telegram.ts';
import { hmToMinutes, localNow, zonedToUtc } from '../_shared/time.ts';
import { pickText } from '../_shared/texts.ts';
import { evaluateAlerts, generateInsight, getEntry, getMedLog, getUser, loadMetrics, type User } from '../_shared/core.ts';
import { afterPrompt, medMetric, medPrompt } from '../_shared/medflow.ts';

const SETUP_VERSION = '4';

async function ensureBotSetup() {
  if (!BOT_TOKEN || !WEBAPP_URL) return;
  const sig = await sha256hex(`${SETUP_VERSION}|${BOT_TOKEN}|${WEBAPP_URL}|${SUPABASE_URL}`);
  const saved = (await db.from('app_config').select('value').eq('key', 'bot_setup').maybeSingle()).data?.value;
  if (saved === sig) return;

  const ok = await tg('setWebhook', {
    url: `${SUPABASE_URL}/functions/v1/bot`,
    secret_token: await webhookSecret(),
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  });
  if (!ok) return;
  await tg('setMyCommands', {
    commands: [
      { command: 'app', description: 'Открыть дневник' },
      { command: 'meds', description: 'Отметить таблетку' },
      { command: 'pause', description: 'Без напоминаний до конца дня' },
      { command: 'resume', description: 'Вернуть напоминания' },
      { command: 'export', description: 'Весь дневник таблицей' },
      { command: 'help', description: 'Как пользоваться' },
    ],
  });
  await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Дневник', web_app: { url: webAppUrl() } } });
  await tg('setMyShortDescription', { short_description: 'Мягкий дневник настроения, сна и таблеток 🐈' });
  await tg('setMyDescription', {
    description: 'Личный дневник настроения: ежедневные записи, таблетки с замером самочувствия до и после, статистика и бережные напоминания. 🐈',
  });
  await db.from('app_config').upsert({ key: 'bot_setup', value: sig });
}

/** Выполнено ли то, о чём напоминаем */
async function isCompleted(user: User, kind: string, day: string) {
  if (kind === 'meds') return !!(await getMedLog(user.id, day))?.taken_at;
  if (kind === 'after_med') return Object.keys((await getMedLog(user.id, day))?.after_vals ?? {}).length > 0;
  if (kind === 'diary') return Object.keys((await getEntry(user.id, day))?.vals ?? {}).length > 0;
  return true;
}

/** Отметка «сделано сегодня» — true, если мы первые (защита от двойного запуска) */
async function onceToday(user: User, kind: string, day: string) {
  const { data } = await db.from('nudges')
    .upsert({ user_id: user.id, kind, day, done: true }, { onConflict: 'user_id,kind,day', ignoreDuplicates: true })
    .select();
  return (data?.length ?? 0) > 0;
}

async function processUser(user: User) {
  const s = user.settings;
  const now = new Date();
  const L = localNow(user.tz, now);
  const paused = !!user.paused_until && L.day <= user.paused_until;

  // 1. завести напоминания на сегодня, когда наступило их время
  if (!paused) {
    for (const kind of ['meds', 'diary'] as const) {
      const cfg = s[kind];
      if (!cfg.enabled) continue;
      const t = hmToMinutes(cfg.time);
      if (L.minutes >= t && L.minutes < t + 240) {
        await db.from('nudges').upsert({
          user_id: user.id, kind, day: L.day, next_at: zonedToUtc(L.day, cfg.time, user.tz).toISOString(),
        }, { onConflict: 'user_id,kind,day', ignoreDuplicates: true });
      }
    }
  }

  // 2. отправить те, что пора
  const { data: due } = await db.from('nudges').select('*')
    .eq('user_id', user.id).eq('done', false).in('kind', ['meds', 'after_med', 'diary'])
    .lte('next_at', now.toISOString()).gte('created_at', new Date(now.getTime() - 20 * 3600_000).toISOString());

  let metrics: any[] | null = null;
  for (const n of due ?? []) {
    const finish = async () => {
      await db.from('nudges').update({ done: true }).eq('user_id', user.id).eq('kind', n.kind).eq('day', n.day);
    };
    if ((paused && n.kind !== 'after_med') || await isCompleted(user, n.kind, n.day)) {
      await finish();
      if (user.chat_id) await del(user.chat_id, n.last_message_id);
      continue;
    }
    const max = n.kind === 'meds' ? s.meds.max_nudges : n.kind === 'after_med' ? s.meds.after_max : s.diary.max_nudges;
    if (n.sent_count >= max) {
      await finish();
      continue;
    }
    const every = n.kind === 'meds' ? s.meds.repeat_min : n.kind === 'after_med' ? s.meds.after_repeat_min : s.diary.repeat_min;
    const { data: claimed } = await db.from('nudges')
      .update({ sent_count: n.sent_count + 1, next_at: new Date(now.getTime() + Math.max(5, every) * 60_000).toISOString() })
      .eq('user_id', user.id).eq('kind', n.kind).eq('day', n.day).eq('sent_count', n.sent_count).select();
    if (!claimed?.length || !user.chat_id) continue;

    const { text, variant } = pickText(n.kind, n.sent_count, n.last_variant);
    let msg: { text: string; buttons: any[][] };
    if (n.kind === 'diary') {
      msg = {
        text,
        buttons: [[appButton('📖 Заполнить дневник', 'today')],
          [{ text: '⏰ Через 30 мин', callback_data: `sz:diary:${n.day}:30` }]],
      };
    } else {
      metrics ??= await loadMetrics(user.id);
      const log = await getMedLog(user.id, n.day);
      msg = n.kind === 'meds'
        ? medPrompt(user, n.day, log, medMetric(metrics), text)
        : afterPrompt(user, n.day, log, medMetric(metrics), text);
    }
    await del(user.chat_id, n.last_message_id);
    const sent = await send(user.chat_id, msg.text, msg.buttons);
    await db.from('nudges').update({ last_message_id: sent?.message_id ?? null, last_variant: variant })
      .eq('user_id', user.id).eq('kind', n.kind).eq('day', n.day);
  }

  // 3. раз в день (в полдень) — проверка тревожных признаков, в т.ч. пропусков
  if (L.minutes >= 12 * 60 && await onceToday(user, 'daily_check', L.day)) {
    await evaluateAlerts(user, { trigger: 'daily' }).catch((e) => console.error('alerts', e));
  }

  // 4. недельный разбор
  if (s.ai.enabled && ANTHROPIC_API_KEY && L.weekday === s.ai.weekday && L.minutes >= hmToMinutes(s.ai.time) &&
    await onceToday(user, 'ai_weekly', L.day)) {
    await generateInsight(user).catch((e) => console.error('insight', e));
  }
}

Deno.serve(async (req) => {
  const secret = (await db.from('app_config').select('value').eq('key', 'cron_secret').maybeSingle()).data?.value;
  if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ error: 'forbidden' }, 403);

  await ensureBotSetup().catch((e) => console.error('setup', e));

  const { data: owners } = await db.from('users').select('id').eq('role', 'owner').not('chat_id', 'is', null);
  const results = await Promise.allSettled((owners ?? []).map(async (o: any) => {
    const user = await getUser(o.id);
    if (user) await processUser(user);
  }));
  for (const r of results) if (r.status === 'rejected') console.error('tick user failed', r.reason);
  return json({ ok: true, users: owners?.length ?? 0 });
});
