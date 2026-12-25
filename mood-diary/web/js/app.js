// Точка входа: загрузка, навигация, нижнее меню, клавиатура, главная кнопка.
import { h, clear, icon, toast, closeSheet, isSheetOpen } from './ui.js';
import { initTelegram, inTelegram, mainButton, backButton, closingConfirmation, startParam, tgConfirm } from './tg.js';
import { call, demo } from './api.js';
import { catEl } from './cats.js';

initTelegram();

export const S = {
  user: null, today: null, metrics: [], tags: [], entry: null, med: null, signals: [], defaults: null, health_last: null,
};

const TABS = [
  ['today', 'Дневник', 'diary'],
  ['meds', 'Таблетки', 'pill'],
  ['stats', 'Статистика', 'stats'],
  ['jar', 'Вкусняшки', 'jar'],
  ['more', 'Ещё', 'more'],
];

const root = document.getElementById('app');
const tabbar = document.getElementById('tabbar');
let current = null;   // { name, params, view }
const stack = [];     // для кнопки «назад» во вложенных экранах

// ───────────── клавиатура: прячем нижнее меню и докручиваем поле ─────────────
let kbTimer;
const isTextField = (el) => el && (el.tagName === 'TEXTAREA' ||
  (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'date', 'time'].includes(el.type)));
document.addEventListener('focusin', (e) => {
  if (!isTextField(e.target)) return;
  clearTimeout(kbTimer);
  document.body.classList.add('kb-open');
  const el = e.target;
  setTimeout(() => {
    const vv = window.visualViewport;
    const r = el.getBoundingClientRect();
    const visibleH = vv ? vv.height : window.innerHeight;
    if (r.bottom > visibleH - 16 || r.top < 0) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 320);
});
document.addEventListener('focusout', () => {
  clearTimeout(kbTimer);
  kbTimer = setTimeout(() => {
    if (!isTextField(document.activeElement)) document.body.classList.remove('kb-open');
  }, 120);
});
// тап по пустому месту закрывает клавиатуру
document.addEventListener('pointerdown', (e) => {
  const a = document.activeElement;
  if (isTextField(a) && !isTextField(e.target) && !e.target.closest('.stepper, button, label')) a.blur();
});

// ───────────── главная кнопка (Telegram MainButton или кнопка на странице) ─────────────
export function primary(text, onClick, { enabled = true } = {}) {
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    mainButton({ text, onClick: run, progress: true });
    try { await onClick(); } finally {
      busy = false;
      btn.disabled = false;
      if (current?.view?.primaryEl === wrap) mainButton({ text, onClick: run, enabled });
    }
  };
  const btn = h('button', { type: 'button', class: 'btn block', onclick: run, disabled: !enabled }, text);
  const wrap = h('div', { class: 'save-bar' }, btn);
  wrap.activate = () => mainButton({ text, onClick: run, enabled });
  wrap.setText = (t) => { text = t; btn.textContent = t; if (current?.view?.primaryEl === wrap) wrap.activate(); };
  return wrap;
}

// ───────────── навигация ─────────────
const loaders = {
  today: () => import('./screens/today.js'),
  meds: () => import('./screens/meds.js'),
  stats: () => import('./screens/stats.js'),
  more: () => import('./screens/more.js'),
  jar: () => import('./screens/jar.js'),
};

function renderTabs(active) {
  clear(tabbar);
  const inner = h('div', { class: 'tabbar-inner' });
  for (const [name, label, ico] of TABS) {
    inner.append(h('button', {
      type: 'button', class: 'tab', 'aria-current': name === active ? 'page' : null,
      onclick: () => go(name),
    }, h('span', { class: 'tab-ico' }, icon(ico)), label));
  }
  tabbar.append(inner);
}

async function leaveAllowed() {
  const v = current?.view;
  if (!v?.isDirty?.()) return true;
  const save = await tgConfirm('Есть несохранённые изменения. Сохранить их?');
  if (save) {
    try { await v.save?.(); } catch (e) { toast(e.message, { error: true }); return false; }
  }
  return true;
}

/** Переход на экран. sub=true — вложенный экран с кнопкой «назад» */
export async function go(name, params = {}, { sub = false, replace = false } = {}) {
  if (isSheetOpen()) closeSheet();
  if (current && !(await leaveAllowed())) return;
  if (sub && current && !replace) stack.push({ name: current.name, params: current.params });
  if (!sub) stack.length = 0;
  const [tab] = name.split('/');
  const mod = await loaders[tab]();
  current?.view?.destroy?.();
  const view = await mod.render({ name, params, S, go, back, primary, refresh: () => go(name, params, { sub, replace: true }) });
  current = { name, params, view };
  clear(root).append(view.el);
  renderTabs(tab);
  document.body.classList.toggle('no-tabs', !!view.noTabs);
  // главная кнопка
  if (view.primaryEl) view.primaryEl.activate(); else mainButton({ visible: false });
  // назад
  if (stack.length) backButton(back); else backButton(null);
  closingConfirmation(false);
  window.scrollTo({ top: 0 });
}

export function back() {
  const prev = stack.pop();
  if (prev) go(prev.name, prev.params, { sub: stack.length > 0, replace: true });
}

export function markDirty(on) {
  closingConfirmation(on);
}

export async function reloadBase() {
  const b = await call('bootstrap');
  Object.assign(S, b);
  return b;
}

// ───────────── запуск ─────────────
async function boot() {
  const bootEl = root.querySelector('.boot-cat');
  if (bootEl) bootEl.replaceWith(catEl('peek'));
  try {
    await reloadBase();
  } catch (e) {
    clear(root).append(h('div', { class: 'screen' },
      h('div', { class: 'empty' }, catEl('sleep'), h('p', null, 'Не получилось открыть дневник'), h('p', { class: 'small' }, e.message),
        h('button', { class: 'btn', onclick: () => location.reload() }, 'Попробовать ещё раз'))));
    return;
  }
  // часовой пояс телефона → сервер (для правильного времени напоминаний)
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && S.user?.tz !== tz) call('tz.sync', { tz }).then(() => { S.user.tz = tz; }).catch(() => {});

  const sp = startParam();
  const first = ['today', 'meds', 'stats', 'more'].includes(sp) ? sp : (sp === 'diary' ? 'today' : 'today');
  await go(first);
  if (demo && !inTelegram) document.title = 'Дневник настроения · демо';
}

boot();
