import { BOT_TOKEN, WEBAPP_URL } from './env.ts';

const API = () => `https://api.telegram.org/bot${BOT_TOKEN}`;

export async function tg<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T | null> {
  if (!BOT_TOKEN) return null;
  try {
    const res = await fetch(`${API()}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!data.ok) {
      console.warn(`telegram ${method} failed:`, data.description);
      return null;
    }
    return data.result as T;
  } catch (e) {
    console.warn(`telegram ${method} error:`, e);
    return null;
  }
}

export type Button = { text: string; callback_data?: string; web_app?: { url: string }; url?: string };

export function appButton(text: string, screen = ''): Button {
  const url = WEBAPP_URL + (screen ? `/?screen=${encodeURIComponent(screen)}` : '/');
  return { text, web_app: { url } };
}

export async function send(chatId: number, text: string, buttons?: Button[][]) {
  return await tg<{ message_id: number }>('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: buttons ? { inline_keyboard: buttons } : undefined,
  });
}

export async function edit(chatId: number, messageId: number, text: string, buttons?: Button[][]) {
  return await tg('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: buttons ?? [] },
  });
}

export async function del(chatId: number, messageId?: number | null) {
  if (!messageId) return;
  await tg('deleteMessage', { chat_id: chatId, message_id: messageId });
}

export async function sendDocument(chatId: number, filename: string, content: string, caption = '') {
  if (!BOT_TOKEN) return null;
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', caption);
  form.append('document', new Blob([content], { type: 'text/csv' }), filename);
  const res = await fetch(`${API()}/sendDocument`, { method: 'POST', body: form });
  return (await res.json()).ok;
}

export const esc = (s: string) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Кнопки 1..N в два ряда */
export function scaleKeyboard(prefix: string, min = 1, max = 10): Button[][] {
  const nums = [];
  for (let i = min; i <= max; i++) nums.push(i);
  const half = Math.ceil(nums.length / 2);
  return [nums.slice(0, half), nums.slice(half)].map((row) =>
    row.map((n) => ({ text: String(n), callback_data: `${prefix}:${n}` }))
  );
}

// ───────────── проверка подписи Mini App (initData) ─────────────

async function hmac(key: BufferSource, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data));
}

export interface TgUser { id: number; first_name?: string; username?: string; language_code?: string }

/** Возвращает пользователя Telegram, если initData подписана нашим ботом и не старше maxAgeSec */
export async function verifyInitData(initData: string, maxAgeSec = 60 * 60 * 24 * 7): Promise<TgUser | null> {
  if (!initData || !BOT_TOKEN) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dataCheck = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = await hmac(new TextEncoder().encode("WebAppData") as BufferSource, BOT_TOKEN);
  const sig = await hmac(secret, dataCheck);
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hex.length !== hash.length) return null;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ hash.charCodeAt(i);
  if (diff !== 0) return null;
  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
  try {
    return JSON.parse(params.get('user') || 'null');
  } catch {
    return null;
  }
}
