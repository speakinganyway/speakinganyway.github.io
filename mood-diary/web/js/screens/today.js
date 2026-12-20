// Экран «Дневник»: оценка дня, события, заметка.
import { h, icon, toast, openSheet, autosize, addDays, daysBetween, fmtDayLong, relDay, fmtTime, confirmBox, clear } from '../ui.js';
import { metricField, chip, emojiPicker } from '../controls.js';
import { call, demo } from '../api.js';
import { haptic } from '../tg.js';
import { catEl } from '../cats.js';
import { markDirty, reloadBase } from '../app.js';

const DRAFT = (day) => `mood-draft-${day}`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const snapshot = (e) => ({ vals: { ...(e?.vals ?? {}) }, tag_ids: [...(e?.tag_ids ?? [])].sort(), note: e?.note ?? '' });

function greeting(name) {
  const hr = new Date().getHours();
  const part = hr < 5 ? 'Доброй ночи' : hr < 12 ? 'Доброе утро' : hr < 18 ? 'Привет' : 'Добрый вечер';
  return name ? `${part}, ${name}!` : `${part}!`;
}

export async function render({ params, S, go, primary }) {
  const day = params.day || S.today;
  const isToday = day === S.today;
  let entry = isToday ? S.entry : (await call('entry.get', { day })).entry;
  let saved = snapshot(entry);
  let draft = structuredClone(saved);
  let restored = false;
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT(day)) || 'null');
    if (d && !same({ ...d, ts: undefined }, { ...saved, ts: undefined }) && (!entry || d.ts > Date.parse(entry.updated_at))) {
      draft = { vals: d.vals ?? {}, tag_ids: d.tag_ids ?? [], note: d.note ?? '' };
      restored = true;
    }
  } catch { /* ignore */ }

  const daily = S.metrics.filter((m) => m.context === 'daily' && !m.archived);
  const isDirty = () => !same({ ...draft, tag_ids: [...draft.tag_ids].sort() }, saved);

  const status = h('div');
  const updateStatus = () => {
    clear(status);
    const dirty = isDirty();
    markDirty(dirty);
    if (dirty) status.append(h('p', { class: 'dirty-note' }, restored ? 'Восстановлен несохранённый черновик' : 'Есть несохранённые изменения'));
    else if (entry) status.append(h('p', { class: 'saved-note' }, icon('check'), `Сохранено${entry.updated_at ? ' в ' + fmtTime(entry.updated_at) : ''}`));
    saveBar.setText(entry ? 'Сохранить изменения' : 'Сохранить запись');
  };
  const changed = () => {
    try { localStorage.setItem(DRAFT(day), JSON.stringify({ ...draft, ts: Date.now() })); } catch { /* ignore */ }
    updateStatus();
  };

  async function save() {
    const vals = Object.fromEntries(Object.entries(draft.vals).filter(([, v]) => v != null));
    if (!Object.keys(vals).length && !draft.note.trim() && !draft.tag_ids.length) {
      toast('Отметь хотя бы один пункт 🐾', { error: true });
      return;
    }
    const res = await call('entry.save', { day, vals, tag_ids: draft.tag_ids, note: draft.note });
    entry = res.entry;
    saved = snapshot(entry);
    draft = structuredClone(saved);
    restored = false;
    try { localStorage.removeItem(DRAFT(day)); } catch { /* ignore */ }
    if (isToday) S.entry = entry;
    haptic('success');
    toast(['Записала 🐾', 'Мур, сохранила 🐈', 'Готово ✨', 'Спасибо, что записываешь 🤍'][Math.floor(Math.random() * 4)]);
    updateStatus();
    reloadBase().then(() => renderSignals()).catch(() => {});
  }

  const saveBar = primary(entry ? 'Сохранить изменения' : 'Сохранить запись', save);

  // ── шапка ──
  const name = S.user?.first_name && S.user.first_name !== 'Демо' ? S.user.first_name : '';
  const hello = h('div', { class: 'hello' }, catEl('peek'),
    h('div', { class: 'grow' },
      h('p', null, greeting(name)),
      h('p', { class: 'muted' }, isToday ? (entry ? 'Запись за сегодня уже есть — можно дополнить.' : 'Как прошёл день?') : 'Запись за прошлый день')));

  const dateInput = h('input', { type: 'date', max: S.today, value: day, 'aria-label': 'Выбрать дату' });
  dateInput.addEventListener('change', () => { if (dateInput.value) go('today', { day: dateInput.value }); });
  const daynav = h('div', { class: 'daynav' },
    h('button', { class: 'icon-btn', 'aria-label': 'Предыдущий день', onclick: () => go('today', { day: addDays(day, -1) }) }, icon('left')),
    h('div', { class: 'label' }, relDay(day, S.today), h('small', null, fmtDayLong(day)), dateInput),
    h('button', { class: 'icon-btn', 'aria-label': 'Следующий день', disabled: day >= S.today, onclick: () => go('today', { day: addDays(day, 1) }) }, icon('right')),
  );

  // ── сигналы ──
  const signalsBox = h('div');
  function renderSignals() {
    clear(signalsBox);
    if (!isToday) return;
    const top = [...(S.signals ?? [])].sort((a, b) => (a.level === 'alert' ? -1 : 1) - (b.level === 'alert' ? -1 : 1))[0];
    if (!top) return;
    signalsBox.append(h('button', {
      type: 'button', class: `signal ${top.level}`, style: { width: '100%', border: '0', textAlign: 'left' },
      onclick: () => go('stats'),
    }, icon(top.level === 'alert' ? 'warn' : 'info', { class: 'ico' }), h('div', null, h('b', null, top.title), h('p', null, top.text))));
  }
  renderSignals();

  // ── пункты ──
  const metricsCard = h('section', { class: 'card', 'aria-label': 'Оценки дня' });
  if (!daily.length) {
    metricsCard.append(h('p', { class: 'muted' }, 'Пунктов пока нет. Добавь их в «Ещё» → «Пункты дневника».'));
  }
  for (const m of daily) {
    metricsCard.append(metricField(m, draft.vals[m.id] ?? null, (v) => {
      if (v == null) delete draft.vals[m.id]; else draft.vals[m.id] = v;
      changed();
    }));
  }

  // ── события и «тревожные звоночки» ──
  // kind: 'event' — «Что было сегодня», 'down' / 'up' — признаки спада / подъёма
  const kindOf = (t) => t.kind ?? 'event';
  function chipGroup(kind, newTitle, placeholder) {
    const wrap = h('div', { class: 'chips' });
    const render = () => {
      clear(wrap);
      for (const t of S.tags.filter((x) => kindOf(x) === kind)) {
        wrap.append(chip([t.emoji, t.name].filter(Boolean).join(' '), draft.tag_ids.includes(t.id), (on) => {
          draft.tag_ids = on ? [...draft.tag_ids, t.id] : draft.tag_ids.filter((x) => x !== t.id);
          changed();
        }));
      }
      wrap.append(h('button', { type: 'button', class: 'chip add', onclick: add }, icon('plus', { width: 16, height: 16 }), 'Своё'));
    };
    function add() {
      let emoji = '';
      openSheet((close) => {
        const input = h('input', { class: 'input', placeholder, maxlength: '40', enterkeyhint: 'done' });
        const submit = async () => {
          const name = input.value.trim();
          if (!name) return toast('Напиши название', { error: true });
          try {
            const { tag } = await call('tag.save', { tag: { name, emoji, kind } });
            S.tags.push(tag);
            draft.tag_ids.push(tag.id);
            render();
            changed();
            close();
          } catch (e) { toast(e.message, { error: true }); }
        };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
        return h('div', { class: 'stack' }, h('h2', null, newTitle),
          h('label', { class: 'field' }, h('span', null, 'Название'), input),
          h('div', { class: 'field' }, h('span', null, 'Значок'), emojiPicker('', (e) => { emoji = e; })),
          h('button', { class: 'btn block', onclick: submit }, 'Добавить'));
      });
    }
    render();
    return wrap;
  }
  const chipsWrap = chipGroup('event', 'Новое событие', 'Например: Терапия');
  const downWrap = chipGroup('down', 'Новый признак спада', 'Например: Всё раздражает');
  const upWrap = chipGroup('up', 'Новый признак подъёма', 'Например: Не могу усидеть');
  const signsCard = h('section', { class: 'card', 'aria-label': 'Тревожные звоночки' },
    h('div', { class: 'card-head' }, h('h2', null, 'Тревожные звоночки')),
    h('p', { class: 'small muted', style: { marginBottom: '10px' } }, 'Отметь, что заметила в себе. Если признаков спада много несколько дней подряд, я подскажу.'),
    h('p', { class: 'bold', style: { margin: '4px 0 8px' } }, 'Спад'), downWrap,
    h('p', { class: 'bold', style: { margin: '14px 0 8px' } }, 'Подъём'), upWrap);

  // ── заметка ──
  const note = h('textarea', {
    class: 'input', rows: '3', placeholder: 'Что сегодня было? Что порадовало, что расстроило, что заметила в себе…',
    'aria-label': 'Заметка дня', enterkeyhint: 'enter',
  });
  note.value = draft.note;
  autosize(note);
  note.addEventListener('input', () => { draft.note = note.value; changed(); });

  // ── таблетка за сегодня ──
  let medCard = null;
  if (isToday && S.user.settings?.meds?.enabled !== false) {
    const sl = S.metrics.find((m) => m.context === 'med' && !m.archived);
    const med = S.med;
    const b = sl && med?.before_vals?.[sl.id], a = sl && med?.after_vals?.[sl.id];
    const text = med?.taken_at
      ? `Выпита в ${fmtTime(med.taken_at)}${b != null ? ` · ${sl.name.toLowerCase()} ${b}${a != null ? ' → ' + a : ''}` : ''}`
      : `Ещё не отмечена · напоминание в ${S.user.settings.meds.time}`;
    medCard = h('button', { type: 'button', class: 'list', style: { border: 0, padding: 0, width: '100%' }, onclick: () => go('meds') },
      h('div', { class: 'list-item' }, h('span', { class: 'li-ico' }, icon('pill')),
        h('span', { class: 'li-text' }, h('b', null, 'Таблетка'), h('small', null, text)), icon('chev', { class: 'chev' })));
  }

  const del = entry ? h('button', {
    type: 'button', class: 'btn ghost', onclick: async () => {
      if (!(await confirmBox('Удалить запись за этот день? Она полежит в корзине 30 дней.'))) return;
      await call('entry.delete', { id: entry.id });
      try { localStorage.removeItem(DRAFT(day)); } catch { /* ignore */ }
      if (isToday) S.entry = null;
      toast('Запись в корзине');
      go('today', { day }, { replace: true });
    },
  }, icon('trash'), 'Удалить запись') : null;

  const el = h('div', { class: 'screen' },
    demo ? h('span', { class: 'demo-pill' }, 'Демо-режим · данные тестовые') : null,
    hello,
    daynav,
    signalsBox,
    metricsCard,
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Что было сегодня')), chipsWrap),
    signsCard,
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Заметки')), note),
    status,
    saveBar,
    medCard,
    !isToday && daysBetween(day, S.today) > 0 ? h('button', { class: 'btn secondary', onclick: () => go('today') }, 'К сегодняшнему дню') : null,
    del ? h('div', { class: 'center' }, del) : null,
  );
  updateStatus();

  return { el, primaryEl: saveBar, isDirty, save, destroy: () => markDirty(false) };
}
