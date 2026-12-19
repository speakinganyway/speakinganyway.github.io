// Поля ввода: шкала-точки, числовой степпер, да/нет, чипы, редактор пункта.
import { h, icon, fmtNum } from './ui.js';
import { haptic } from './tg.js';

/**
 * Шкала с точками. Значение меняется тапом или горизонтальным движением пальца.
 * Вертикальная прокрутка страницы, начатая на шкале, значение НЕ меняет.
 */
export function scaleInput(metric, value, onChange) {
  const min = Number(metric.min_value), max = Number(metric.max_value);
  const n = max - min;
  let current = value == null ? null : Number(value);

  const fill = h('div', { class: 'scale-fill' });
  const thumb = h('div', { class: 'scale-thumb' });
  const dots = h('div', { class: 'scale-dots' });
  for (let i = 0; i <= n; i++) dots.append(h('i', { class: 'scale-dot', style: { left: (i / n) * 100 + '%' } }));
  const el = h('div', {
    class: 'scale', role: 'slider', tabindex: '0', 'aria-label': metric.name,
    'aria-valuemin': String(min), 'aria-valuemax': String(max),
  },
  h('div', { class: 'scale-track' }, fill), dots, thumb,
  h('div', { class: 'scale-tap-hint' }, h('span', null, 'коснись, чтобы оценить')));

  function paint() {
    el.classList.toggle('unset', current == null);
    if (current == null) {
      el.removeAttribute('aria-valuenow');
      el.setAttribute('aria-valuetext', 'не отмечено');
      return;
    }
    const pct = ((current - min) / n) * 100;
    fill.style.width = pct + '%';
    thumb.style.left = `calc(16px + (100% - 32px) * ${pct / 100})`;
    thumb.textContent = String(current);
    el.setAttribute('aria-valuenow', String(current));
    el.setAttribute('aria-valuetext', String(current));
  }
  function set(v, fromUser = true) {
    const nv = v == null ? null : Math.max(min, Math.min(max, Math.round(v)));
    if (nv === current) return;
    current = nv;
    paint();
    if (fromUser) {
      haptic('select');
      onChange(current);
    }
  }
  function valueAt(clientX) {
    const r = el.getBoundingClientRect();
    const x = (clientX - r.left - 16) / (r.width - 32);
    return min + Math.round(Math.max(0, Math.min(1, x)) * n);
  }

  let start = null, dragging = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dragging = false;
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = Math.abs(e.clientX - start.x), dy = Math.abs(e.clientY - start.y);
    if (!dragging && dx > 6 && dx > dy) {
      dragging = true;
      el.classList.add('dragging');
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    if (dragging) {
      e.preventDefault();
      set(valueAt(e.clientX));
    }
  });
  const end = (e, commit) => {
    if (!start || e.pointerId !== start.id) return;
    if (commit && !dragging) set(valueAt(e.clientX)); // тап
    start = null;
    dragging = false;
    el.classList.remove('dragging');
  };
  el.addEventListener('pointerup', (e) => end(e, true));
  el.addEventListener('pointercancel', (e) => end(e, false)); // началась прокрутка
  el.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (step) {
      e.preventDefault();
      set((current ?? Math.round((min + max) / 2) - step) + step);
    } else if (e.key === 'Home') set(min);
    else if (e.key === 'End') set(max);
  });

  paint();
  el.setValue = (v) => { current = v == null ? null : Number(v); paint(); };
  return el;
}

export function numberInput(metric, value, onChange) {
  const step = Number(metric.step) || 1;
  const min = Number(metric.min_value), max = Number(metric.max_value);
  const fallback = metric.role === 'sleep_hours' ? 7.5 : Math.round((min + max) / 2);
  const input = h('input', {
    type: 'text', inputmode: 'decimal', enterkeyhint: 'done', 'aria-label': metric.name,
    placeholder: '—', value: value == null ? '' : String(value).replace('.', ','),
  });
  const read = () => {
    const raw = input.value.trim().replace(',', '.');
    if (!raw) return null;
    const v = Number(raw);
    return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : null;
  };
  const write = (v) => {
    input.value = v == null ? '' : fmtNum(v, 2);
    onChange(v);
    haptic('select');
  };
  const bump = (d) => {
    const cur = read();
    write(Math.max(min, Math.min(max, Math.round(((cur ?? fallback - d) + d) / step) * step)));
  };
  input.addEventListener('input', () => onChange(read()));
  input.addEventListener('blur', () => { const v = read(); input.value = v == null ? '' : fmtNum(v, 2); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  return h('div', { class: 'stepper' },
    h('button', { type: 'button', 'aria-label': 'Меньше', onclick: () => bump(-step) }, '−'),
    input,
    h('button', { type: 'button', 'aria-label': 'Больше', onclick: () => bump(step) }, '+'),
  );
}

export function boolInput(metric, value, onChange) {
  let cur = value == null ? null : Number(value);
  const mk = (label, v) => h('button', {
    type: 'button', 'aria-pressed': String(cur === v),
    onclick: (e) => {
      cur = cur === v ? null : v;
      for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', 'false');
      if (cur === v) e.currentTarget.setAttribute('aria-pressed', 'true');
      haptic('select');
      onChange(cur);
    },
  }, label);
  return h('div', { class: 'seg', role: 'group', 'aria-label': metric.name }, mk('Нет', 0), mk('Да', 1));
}

/** Карточка-пункт: заголовок, значение, поле ввода, подписи краёв */
export function metricField(metric, value, onChange) {
  const valueEl = h('span', { class: 'metric-value' });
  const clearBtn = h('button', { type: 'button', class: 'metric-clear', 'aria-label': `Сбросить «${metric.name}»` }, icon('x'));
  let control;

  const show = (v) => {
    valueEl.classList.toggle('unset', v == null);
    valueEl.textContent = v == null ? '—'
      : metric.kind === 'bool' ? (Number(v) ? 'да' : 'нет')
        : fmtNum(v, 2) + (metric.unit ? ' ' + metric.unit : '');
    clearBtn.hidden = v == null || metric.kind !== 'scale';
  };
  const change = (v) => { show(v); onChange(v); };

  if (metric.kind === 'scale') control = scaleInput(metric, value, change);
  else if (metric.kind === 'number') control = numberInput(metric, value, change);
  else control = boolInput(metric, value, change);

  clearBtn.addEventListener('click', () => { control.setValue?.(null); change(null); });
  show(value);

  return h('div', { class: 'metric' },
    h('div', { class: 'metric-head' },
      metric.emoji ? h('span', { class: 'metric-emoji', 'aria-hidden': 'true' }, metric.emoji) : null,
      h('span', { class: 'metric-name' }, metric.name),
      metric.kind === 'bool' ? null : valueEl,
      clearBtn),
    control,
    metric.kind === 'scale' && (metric.min_label || metric.max_label)
      ? h('div', { class: 'scale-ends' }, h('span', null, metric.min_label), h('span', null, metric.max_label))
      : null,
  );
}

export function chip(label, pressed, onToggle, extra = {}) {
  return h('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(!!pressed),
    onclick: (e) => {
      const now = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      e.currentTarget.setAttribute('aria-pressed', String(now));
      haptic('select');
      onToggle(now);
    },
    ...extra,
  }, label);
}

export function switchInput(checked, onChange, label) {
  const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label });
  input.checked = !!checked;
  input.addEventListener('change', () => { haptic('select'); onChange(input.checked); });
  return h('label', { class: 'switch' }, input, h('span'));
}

export function segmented(options, value, onChange, label) {
  const wrap = h('div', { class: 'segmented', role: 'group', 'aria-label': label });
  for (const [v, text] of options) {
    wrap.append(h('button', {
      type: 'button', 'aria-pressed': String(v === value),
      onclick: (e) => {
        for (const b of wrap.children) b.setAttribute('aria-pressed', 'false');
        e.currentTarget.setAttribute('aria-pressed', 'true');
        haptic('select');
        onChange(v);
      },
    }, text));
  }
  return wrap;
}

export const EMOJIS = ['🌤', '⚡', '🫧', '🌶', '🌀', '🌙', '🛏', '😴', '💗', '🧠', '🍽', '💧', '🏃‍♀️', '🧘‍♀️', '🚶‍♀️', '☀️',
  '🌧', '☕', '🍷', '🚬', '📱', '💻', '📚', '🎨', '🎵', '👯‍♀️', '🤍', '⛈', '🩸', '🤒', '💊', '🦉',
  '🐈', '🌷', '🍀', '🔥', '❄️', '🌊', '🎯', '💸', '🛍', '🍫', '🥗', '🧹', '👶', '🐾', '✨', '🫶'];

export function emojiPicker(value, onChange) {
  let cur = value;
  const grid = h('div', { class: 'emoji-grid', role: 'group', 'aria-label': 'Значок' });
  for (const e of EMOJIS) {
    grid.append(h('button', {
      type: 'button', 'aria-pressed': String(e === cur), 'aria-label': e,
      onclick: (ev) => {
        cur = cur === e ? '' : e;
        for (const b of grid.children) b.setAttribute('aria-pressed', 'false');
        if (cur) ev.currentTarget.setAttribute('aria-pressed', 'true');
        haptic('select');
        onChange(cur);
      },
    }, e));
  }
  return grid;
}
