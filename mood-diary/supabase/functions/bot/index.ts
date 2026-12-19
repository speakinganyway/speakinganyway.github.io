// Вебхук Telegram-бота.
import { db, json, webhookSecret } from '../_shared/env.ts';
import { appButton, edit, esc, send, tg } from '../_shared/telegram.ts';
import { diaryDay, isDay, localNow } from '../_shared/time.ts';
import { pick } from '../_shared/texts.ts';
import {
  appendNote, ensureOwner, getMedLog, getUser, isAllowed, loadMetrics, medAfter, medBefore, medTake,
  sendExport, type User,
} from '../_shared/core.ts';
import { afterPrompt, medMetric, medPrompt } from '../_shared/medflow.ts';

const HELP = `<b>Как со мной жить</b> 🐈

📖 Дневник — кнопка «Дневник» слева от поля ввода или /app.
💊 /meds — отметить таблетку прямо сейчас.
✍️ Просто напиши мне сообщение — я добавлю его в заметки сегодняшнего дня.
⏸ /pause — без напоминаний до конца дня, /resume — вернуть.
📎 /export — весь дневник таблицей.

Напоминания: таблетка в 17:00, дневник в 22:00. Если не отметишь — буду аккуратно напоминать. Время меняется в приложении → «Ещё» → «Напоминания».`;

async function linkTrusted(from: any, chatId: number, code: string) {
  const owner = (await db.from('users').select('*').eq('trust_invite_code', code).maybeSingle()).data as any;
  if (!owner) {
    await send(chatId, 'Ссылка-приглашение устарела. Попроси прислать новую 🙏');
    return;
  }
  if (owner.id === from.id) {
    await send(chatId, 'Эту ссылку нужно отправить близкому человеку, а не открывать самой 🙂');
    return;
  }
  await db.from('users').upsert({
    id: from.id, chat_id: chatId, first_name: from.first_name ?? null, username: from.username ?? null, role: 'trusted',
  }, { onConflict: 'id' });
  await db.from('users').update({ trusted_user_id: from.id, trust_invite_code: null }).eq('id', owner.id);
  await send(chatId,
    `🤍 Готово! Теперь ты — близкий человек для ${esc(owner.first_name ?? 'владелицы дневника')}.\n\n` +
    'Я напишу тебе, только если в дневнике появятся тревожные признаки (и только если она это включила). ' +
    'Сами записи и заметки я не показываю — это её личное пространство.');
  if (owner.chat_id) {
    await send(owner.chat_id, `🤍 ${esc(from.first_name ?? 'Близкий человек')} подключился. ` +
      'Сигналы ему включаются в «Ещё» → «Близкий человек».');
  }
}

async function onMessage(msg: any) {
  const from = msg.from;
  const chatId = msg.chat?.id;
  if (!from || !chatId || msg.chat.type !== 'private') return;
  const text: string = msg.text ?? '';
  const [cmdRaw, ...rest] = text.trim().split(/\s+/);
  const cmd = cmdRaw?.startsWith('/') ? cmdRaw.split('@')[0].toLowerCase() : '';
  const arg = rest.join(' ');

  if (cmd === '/start' && arg.startsWith('trust_')) return await linkTrusted(from, chatId, arg.slice(6));

  if (!isAllowed(from.id)) {
    const known = await getUser(from.id);
    if (known?.role === 'trusted') {
      await send(chatId, 'Я на связи 🤍 Напишу, если в дневнике появятся тревожные признаки.');
    } else {
      await send(chatId, `Привет! Это личный дневник, доступ только по приглашению.\n\nТвой Telegram ID: <code>${from.id}</code>`);
    }
    return;
  }

  const user = await ensureOwner(from, chatId);

  switch (cmd) {
    case '/start':
      await send(chatId,
        `Привет, ${esc(from.first_name ?? '')}! 🐈\n\nЯ твой дневник настроения. Каждый день в ${user.settings.diary.time} ` +
        `напомню записать, как прошёл день, а в ${user.settings.meds.time} — про таблетку и самочувствие до и после неё.\n\n` +
        'Открывай дневник кнопкой ниже или «Дневник» рядом с полем ввода.',
        [[appButton('🌷 Открыть дневник')]]);
      await send(chatId, HELP);
      return;
    case '/app':
      await send(chatId, 'Твой дневник 👇', [[appButton('📖 Открыть дневник')]]);
      return;
    case '/help':
      await send(chatId, HELP);
      return;
    case '/meds': {
      const day = localNow(user.tz).day;
      const metric = medMetric(await loadMetrics(user.id));
      const log = await getMedLog(user.id, day);
      const p = log?.taken_at && !Object.keys(log.after_vals ?? {}).length
        ? afterPrompt(user, day, log, metric, '💊 Таблетка уже отмечена сегодня.')
        : medPrompt(user, day, log, metric, '💊 Отмечаем таблетку.');
      await send(chatId, p.text, p.buttons);
      return;
    }
    case '/export':
      await send(chatId, 'Собираю таблицу… 📎');
      await sendExport(user);
      return;
    case '/pause': {
      const day = localNow(user.tz).day;
      await db.from('users').update({ paused_until: day }).eq('id', user.id);
      await send(chatId, '⏸ Сегодня больше не напоминаю. Завтра всё вернётся само. Отдыхай 🤍');
      return;
    }
    case '/resume':
      await db.from('users').update({ paused_until: null }).eq('id', user.id);
      await send(chatId, '▶️ Напоминания снова включены.');
      return;
  }

  if (cmd) {
    await send(chatId, 'Не знаю такой команды 🙈\n\n' + HELP);
    return;
  }
  if (text.trim()) {
    const day = await appendNote(user, text);
    const today = diaryDay(user.tz);
    await tg('setMessageReaction', { chat_id: chatId, message_id: msg.message_id, reaction: [{ type: 'emoji', emoji: '✍' }] });
    await send(chatId, `Добавила в заметки ${day === today ? 'сегодняшнего дня' : day} ✍️`);
  }
}

async function onCallback(q: any) {
  const answer = (text = '') => tg('answerCallbackQuery', { callback_query_id: q.id, text });
  const from = q.from;
  const chatId = q.message?.chat?.id;
  const messageId = q.message?.message_id;
  if (!isAllowed(from.id) || !chatId) return await answer('Нет доступа');
  const user = (await getUser(from.id)) as User;
  if (!user) return await answer();

  const [op, a, b, c] = String(q.data ?? '').split(':');
  if (!isDay(a)) return await answer();
  const metrics = await loadMetrics(user.id);
  const metric = medMetric(metrics);

  if (op === 'mb' && metric) {
    const log = await medBefore(user, a, { [metric.id]: Number(b) });
    const p = medPrompt(user, a, log, metric);
    await edit(chatId, messageId, p.text, p.buttons);
    return await answer(`${metric.name}: ${b}`);
  }
  if (op === 'mt') {
    const log = await medTake(user, a);
    const p = medPrompt(user, a, log, metric);
    await edit(chatId, messageId, p.text, p.buttons);
    return await answer(pick(['Умница 🐈', 'Мур! 🐾', 'Отмечено ✨']));
  }
  if (op === 'ma' && metric) {
    const log = await medAfter(user, a, { [metric.id]: Number(b) });
    const p = afterPrompt(user, a, log, metric);
    await edit(chatId, messageId, p.text, p.buttons);
    return await answer('Спасибо 🤍');
  }
  if (op === 'sz') {
    const kind = b, minutes = Math.min(180, Math.max(5, Number(c) || 30));
    await db.from('nudges').update({ next_at: new Date(Date.now() + minutes * 60_000).toISOString() })
      .eq('user_id', user.id).eq('kind', kind).eq('day', a).eq('done', false);
    await edit(chatId, messageId, `⏰ Хорошо, напомню через ${minutes} мин.`);
    return await answer('Отложено');
  }
  return await answer();
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });
  if (req.headers.get('x-telegram-bot-api-secret-token') !== await webhookSecret()) {
    return json({ error: 'forbidden' }, 403);
  }
  const update = await req.json().catch(() => null);
  try {
    if (update?.message) await onMessage(update.message);
    else if (update?.callback_query) await onCallback(update.callback_query);
  } catch (e) {
    console.error('update failed', e);
    const chatId = update?.message?.chat?.id ?? update?.callback_query?.message?.chat?.id;
    if (chatId) await send(chatId, '😿 Что-то пошло не так. Попробуй ещё раз чуть позже.');
  }
  return json({ ok: true });
});

