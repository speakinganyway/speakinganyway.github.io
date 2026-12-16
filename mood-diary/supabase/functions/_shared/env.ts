import { createClient } from 'npm:@supabase/supabase-js@2';

export const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
export const WEBAPP_URL = (Deno.env.get('WEBAPP_URL') ?? '').replace(/\/+$/, '');
export const ALLOWED_IDS: number[] = (Deno.env.get('ALLOWED_TELEGRAM_IDS') ?? '')
  .split(/[\s,;]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n));
export const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
export const AI_MODEL = Deno.env.get('AI_MODEL') ?? 'claude-opus-5-5';
export const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

export const db = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-telegram-init-data, x-health-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

export async function sha256hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Секрет, который Telegram присылает в заголовке вебхука. Выводится из токена — отдельный секрет не нужен. */
export async function webhookSecret(): Promise<string> {
  return (await sha256hex('webhook:' + BOT_TOKEN)).slice(0, 48);
}
