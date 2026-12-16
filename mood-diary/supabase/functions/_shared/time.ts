// Работа с часовыми поясами без внешних библиотек.

export interface LocalNow {
  day: string;      // YYYY-MM-DD
  hm: string;       // HH:MM
  minutes: number;  // минут от полуночи
  weekday: number;  // 0 = воскресенье
}

const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function parts(tz: string, date: Date) {
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
    });
  } catch {
    return parts('UTC', date);
  }
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return {
    y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second,
    wd: WD[o.weekday] ?? 0,
  };
}

export function localNow(tz: string, date = new Date()): LocalNow {
  const p = parts(tz, date);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    day: `${p.y}-${pad(p.m)}-${pad(p.d)}`,
    hm: `${pad(p.h)}:${pad(p.mi)}`,
    minutes: p.h * 60 + p.mi,
    weekday: p.wd,
  };
}

function offsetMs(tz: string, date: Date): number {
  const p = parts(tz, date);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Локальные дата+время в поясе tz → момент UTC */
export function zonedToUtc(day: string, hm: string, tz: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off1 = offsetMs(tz, new Date(guess));
  let t = guess - off1;
  const off2 = offsetMs(tz, new Date(t));
  if (off2 !== off1) t = guess - off2;
  return new Date(t);
}

export function hmToMinutes(hm: string): number {
  const [h, m] = (hm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** «День дневника»: до 5 утра это ещё вчерашний день */
export function diaryDay(tz: string, date = new Date()): string {
  const l = localNow(tz, date);
  return l.minutes < 5 * 60 ? addDays(l.day, -1) : l.day;
}

export function fmtTime(date: Date | string, tz: string): string {
  return localNow(tz, new Date(date)).hm;
}

export function isValidTz(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
