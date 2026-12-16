// Клиент API: в Telegram ходит на сервер (Supabase Edge Function), вне Telegram — демо-режим.
import { WA, inTelegram } from './tg.js';

const API_URL = (window.MOOD_CONFIG?.apiUrl || '').replace(/\/+$/, '');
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
