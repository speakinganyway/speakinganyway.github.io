// Мини-библиотека интерфейса: создание элементов, иконки, тосты, нижние листы, даты.
import { tgConfirm, haptic } from './tg.js';

export function h(tag, props, ...children) {
  const el = tag === 'svg' || props?.svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false || k === 'svg') continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'value' && 'value' in el) el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// ───────────── иконки (линейные, 24×24) ─────────────
const ICONS = {
  diary: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H18a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 1 5 18.5z"/><path d="M5 17.5A1.5 1.5 0 0 1 6.5 16H19"/><path d="M9 7.5h6M9 10.5h4"/>',
  pill: '<g transform="rotate(-45 12 12)"><rect x="3" y="8" width="18" height="8" rx="4"/><path d="M12 8v8"/><path d="M7 8h5v8H7a4 4 0 0 1 0-8z" fill="currentColor" stroke="none" opacity=".35"/></g>',
  stats: '<path d="M4 19h16"/><path d="M7 15.5l3.5-4 3 2.5L18 8"/><circle cx="18" cy="8" r="1.2"/>',
  more: '<circle cx="12" cy="12" r="8.5"/><circle cx="8.5" cy="12" r=".9" fill="currentColor"/><circle cx="12" cy="12" r=".9" fill="currentColor"/><circle cx="15.5" cy="12" r=".9" fill="currentColor"/>',
  left: '<path d="M14.5 6l-6 6 6 6"/>',
  right: '<path d="M9.5 6l6 6-6 6"/>',
  chev: '<path d="M9.5 6l6 6-6 6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="M6 14.5l6-6 6 6"/>',
  down: '<path d="M6 9.5l6 6 6-6"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/>',
  bell: '<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  list: '<path d="M9 7h11M9 12h11M9 17h11"/><circle cx="5" cy="7" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="17" r="1"/>',
  tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3-8.7 8.7z"/><circle cx="8" cy="8" r="1.3"/>',
  heart: '<path d="M12 19.5s-7.5-4.3-7.5-9.7A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5c0 5.4-7.5 9.7-7.5 9.7z"/>',
  steps: '<path d="M8 3.5c1.7 0 2.5 2 2.3 4.4-.2 2.4-1.2 3.6-2.6 3.6S5.5 10 5.6 7.8C5.7 5.5 6.5 3.5 8 3.5z"/><path d="M6 14h4l-.4 2.6a1.8 1.8 0 0 1-3.5-.1z"/><path d="M16 7.5c1.7 0 2.5 2 2.3 4.4-.2 2.4-1.2 3.6-2.6 3.6s-2.2-1.5-2.1-3.7c.1-2.3.9-4.3 2.4-4.3z"/><path d="M14 18h4l-.4 2.6a1.8 1.8 0 0 1-3.5-.1z"/>',
  spark: '<path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z"/><path d="M18.5 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  restore: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 2.5 14.5 0 17M12 3.5c-2.5 2.5-2.5 14.5 0 17"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/>',
  warn: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  edit: '<path d="M4.5 19.5l1-4.5L15.8 4.7a1.6 1.6 0 0 1 2.3 0l1.2 1.2a1.6 1.6 0 0 1 0 2.3L9 18.5z"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  jar: '<path d="M7.5 4h9v3h-9z"/><path d="M7 7h10a2 2 0 0 1 1 1.7V18a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 18V8.7A2 2 0 0 1 7 7z"/><circle cx="12" cy="14" r="2.6"/><circle cx="11.2" cy="13.4" r=".4" fill="currentColor"/><circle cx="12.9" cy="14.6" r=".4" fill="currentColor"/>',
  table: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 10h17M3.5 14.5h17M10 5v14"/>',
};

export function icon(name, extra = {}) {
  const svg = h('svg', {
    svg: true, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', ...extra,
  });
  svg.innerHTML = ICONS[name] ?? '';
  return svg;
}

// ───────────── тост ─────────────
let toastTimer;
export function toast(text, { error = false, ms = 2200 } = {}) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.toggle('error', error);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  if (error) haptic('error');
}

// ───────────── нижний лист ─────────────
let sheetClose = null;
export function openSheet(build, { onClose } = {}) {
  const sheet = document.getElementById('sheet');
  const backdrop = document.getElementById('sheet-backdrop');
  clear(sheet);
  const close = () => {
    sheet.hidden = true;
    backdrop.hidden = true;
    clear(sheet);
    document.body.classList.remove('sheet-open');
    sheetClose = null;
    onClose?.();
  };
  sheet.append(h('div', { class: 'sheet-grip', 'aria-hidden': 'true' }), build(close));
  sheet.hidden = false;
  backdrop.hidden = false;
  backdrop.onclick = close;
  document.body.classList.add('sheet-open');
  sheetClose = close;
  const first = sheet.querySelector('input:not([type=hidden]), textarea');
  if (first && !('ontouchstart' in window)) setTimeout(() => first.focus(), 250);
  return close;
}
export function closeSheet() {
  sheetClose?.();
}
export const isSheetOpen = () => !!sheetClose;

export async function confirmBox(text) {
  return await tgConfirm(text);
}

// ───────────── даты ─────────────
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
export const WD_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000);
}
const parse = (day) => new Date(day + 'T12:00:00Z');
export const weekday = (day) => parse(day).getUTCDay();
export const fmtDayLong = (day) => `${parse(day).getUTCDate()} ${MONTHS[parse(day).getUTCMonth()]}`;
export const fmtDayShort = (day) => `${parse(day).getUTCDate()} ${MONTHS_SHORT[parse(day).getUTCMonth()]}`;
export const fmtWeekday = (day) => WEEKDAYS[weekday(day)];
export const monthName = (day) => MONTHS_NOM[parse(day).getUTCMonth()];
export function relDay(day, today) {
  const d = daysBetween(day, today);
  if (d === 0) return 'Сегодня';
  if (d === 1) return 'Вчера';
  if (d === 2) return 'Позавчера';
  const w = fmtWeekday(day);
  return w[0].toUpperCase() + w.slice(1);
}
export function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
export const fmtNum = (x, digits = 1) =>
  x == null || Number.isNaN(x) ? '—' : Number(x).toLocaleString('ru-RU', { maximumFractionDigits: digits });

export function autosize(textarea) {
  const fit = () => {
    textarea.style.height = 'auto';
    textarea.style.height = Math.max(96, textarea.scrollHeight + 4) + 'px';
  };
  textarea.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return fit;
}

/** Безопасный рендер ответа нейросети (## заголовки, - пункты) */
export function renderInsight(text) {
  const root = h('div', { class: 'insight' });
  let ul = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) { ul = null; continue; }
    if (line.startsWith('## ')) { ul = null; root.append(h('h3', null, line.slice(3))); continue; }
    if (/^[-•*] /.test(line)) {
      if (!ul) { ul = h('ul'); root.append(ul); }
      ul.append(h('li', null, line.slice(2)));
      continue;
    }
    ul = null;
    root.append(h('p', null, line.replace(/\*\*/g, '')));
  }
  return root;
}
