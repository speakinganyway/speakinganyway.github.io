// Клиент API: в Telegram ходит на сервер (Supabase Edge Function), вне Telegram — демо-режим.
import { WA, inTelegram } from './tg.js';

// Адрес API: из config.js, иначе из ссылки бота (?api=...). Принимаем только функции Supabase,
// чтобы чужая ссылка не могла увести данные Telegram на посторонний сервер.
const API_RE = /^https:\/\/[a-z0-9]{10,40}\.supabase\.co\/functions\/v1\/api$/;
function resolveApi() {
  const fromConfig = (window.MOOD_CONFIG?.apiUrl || '').replace(/\/+$/, '');
  if (fromConfig) return fromConfig;
  let fromLink = '';
  try { fromLink = new URLSearchParams(location.search).get('api') || ''; } catch { /* ignore */ }
  if (API_RE.test(fromLink)) {
    try { localStorage.setItem('mood-api', fromLink); } catch { /* ignore */ }
    return fromLink;
  }
  try { const saved = localStorage.getItem('mood-api') || ''; if (API_RE.test(saved)) return saved; } catch { /* ignore */ }
  return '';
}
const API_URL = resolveApi();
export const demo = !inTelegram || !API_URL;

let mock = null;

export async function call(action, params = {}) {
  if (demo) {
    mock ??= await import('./mock.js');
    return await mock.handle(action, params);
  }
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': WA.initData },
      body: JSON.stringify({ action, params }),
    });
  } catch {
    throw new Error('Нет связи. Проверь интернет и попробуй ещё раз');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}

export const healthUrl = () => (API_URL ? API_URL + '/health' : 'https://<project>.supabase.co/functions/v1/api/health');
