// Экран «Таблетки»: самочувствие до → приём → самочувствие через час.
import { h, icon, toast, autosize, addDays, fmtDayShort, relDay, fmtTime, fmtNum, clear, confirmBox } from '../ui.js';
import { metricField } from '../controls.js';
import { call, demo } from '../api.js';
import { haptic } from '../tg.js';
import { catEl } from '../cats.js';
import { markDirty } from '../app.js';

export async function render({ params, S, go, primary, refresh }) {
  const today = S.now?.day ?? S.today;
  const day = params.day || today;
  const cfg = S.user.settings.meds;
  let med = day === today && S.med?.day === day ? S.med : (await call('med.get', { day })).med;
  const medMetrics = S.metrics.filter((m) => m.context === 'med' && !m.archived);

  const before = { vals: { ...(med?.before_vals ?? {}) }, note: med?.before_note ?? '' };
  const after = { vals: { ...(med?.after_vals ?? {}) }, note: med?.after_note ?? '' };
  let earlyAfter = false;
  let dirtyBefore = false, dirtyAfter = false;
  const setMed = (m) => { med = m; if (day === today) S.med = m; };

  const hasVals = (o) => Object.values(o).some((v) => v != null);
  const takenAt = () => (med?.taken_at ? new Date(med.taken_at) : null);
  const afterDue = () => takenAt() && Date.now() >= takenAt().getTime() + cfg.after_min * 60000;
  const afterDone = () => hasVals(med?.after_vals ?? {});

  async function saveBefore() {
    if (!dirtyBefore) return;
    setMed((await call('med.before', { day, vals: before.vals, note: before.note })).med);
    dirtyBefore = false;
  }
  async function take() {
    await saveBefore();
    setMed((await call('med.take', { day })).med);
    haptic('success');
    toast(`Отмечено! Через ${cfg.after_min} мин спрошу, как ты 🐾`);
    paint();
  }
  async function saveAfter() {
    if (!hasVals(after.vals) && !after.note.trim()) return toast('Отметь самочувствие 🐾', { error: true });
    setMed((await call('med.after', { day, vals: after.vals, note: after.note })).med);
    dirtyAfter = false;
    haptic('success');
    toast('Записала 🐾 Спасибо!');
    paint();
  }
  async function saveAll() {
    if (!med?.taken_at) return await take();
    if (dirtyBefore) { await saveBefore(); toast('Сохранено ✨'); }
    if (afterDue() || earlyAfter || afterDone()) await saveAfter();
    else paint();
  }

  const bar = primary('Я выпила таблетку', saveAll);
  const body = h('div', { class: 'stack' });
  let timer = null;

  function fields(store, metrics, onDirty) {
    const box = h('div', { class: 'stack' });
    for (const m of metrics) {
      box.append(metricField(m, store.vals[m.id] ?? null, (v) => {
        if (v == null) delete store.vals[m.id]; else store.vals[m.id] = v;
        onDirty();
      }));
    }
    const ta = h('textarea', { class: 'input', rows: '2', placeholder: 'Заметка: как себя чувствуешь, что делала…', 'aria-label': 'Заметка' });
    ta.value = store.note;
    autosize(ta);
    ta.addEventListener('input', () => { store.note = ta.value; onDirty(); });
    box.append(ta);
    return box;
  }

  function stepEl(num, state, title, sub, content) {
    return h('div', { class: `step ${state}` },
      h('div', { class: 'step-num', 'aria-hidden': 'true' }, state === 'done' ? icon('check', { width: 18, height: 18 }) : String(num)),
      h('div', { class: 'step-body' }, h('p', { class: 'step-title' }, title, sub ? h('small', null, sub) : null), content));
  }

  function paint() {
    clearInterval(timer);
    clear(body);
    const t = takenAt();
    const beforeSaved = hasVals(med?.before_vals ?? {});
    markDirty(dirtyBefore || dirtyAfter);

    // шаг 1
    const s1 = stepEl(1, t ? 'done' : 'active', 'Как ты до таблетки?',
      t && beforeSaved ? medMetrics.map((m) => `${m.name}: ${med.before_vals[m.id] ?? '—'}`).join(' · ') : 'Отметь, прежде чем выпить',
      t && !dirtyBefore ? h('button', { class: 'link', type: 'button', onclick: () => { dirtyBefore = true; paint(); } }, 'Изменить')
        : fields(before, medMetrics, () => { const first = !dirtyBefore; dirtyBefore = true; markDirty(true); if (first && !t) { bar.hidden = false; bar.activate(); } }));

    // шаг 2
    let s2content;
    if (!t) {
      s2content = h('button', { type: 'button', class: 'big-pill', onclick: () => run(take) }, icon('pill'), 'Я выпила таблетку');
    } else {
      const timeInput = h('input', { type: 'time', class: 'input', value: fmtTime(med.taken_at), 'aria-label': 'Время приёма', style: { maxWidth: '140px' } });
      timeInput.addEventListener('change', () => run(async () => {
        if (!timeInput.value) return;
        const [hh, mm] = timeInput.value.split(':').map(Number);
        const d = new Date(med.taken_at);
        d.setHours(hh, mm, 0, 0);
        setMed((await call('med.take', { day, at: d.toISOString() })).med);
        toast('Время исправлено');
        paint();
      }));
      s2content = h('div', { class: 'row' }, h('span', { class: 'small muted bold' }, 'Время:'), timeInput,
        h('button', {
          class: 'link', type: 'button', onclick: () => run(async () => {
            if (!(await confirmBox('Отменить отметку о приёме?'))) return;
            setMed((await call('med.untake', { day })).med);
            paint();
          }),
        }, 'Отменить'));
    }
    const s2 = stepEl(2, t ? 'done' : (beforeSaved || dirtyBefore ? 'active' : ''), t ? `Выпита в ${fmtTime(med.taken_at)}` : 'Выпей таблетку' + (cfg.name ? ` (${cfg.name})` : ''),
      t ? '' : 'Нажми, как только выпьешь', s2content);

    // шаг 3
    let s3content = null, s3sub = '';
    if (!t) s3sub = `Через ${cfg.after_min} мин после приёма`;
    else if (afterDone() && !dirtyAfter) {
      s3sub = medMetrics.map((m) => `${m.name}: ${med.after_vals[m.id] ?? '—'}`).join(' · ');
      s3content = h('button', { class: 'link', type: 'button', onclick: () => { dirtyAfter = true; paint(); } }, 'Изменить');
    } else if (afterDue() || earlyAfter || dirtyAfter) {
      s3sub = 'Отметь, как ты сейчас';
      s3content = fields(after, medMetrics, () => { dirtyAfter = true; markDirty(true); });
    } else {
      const left = h('span', { class: 'countdown' });
      const tick = () => {
        const ms = t.getTime() + cfg.after_min * 60000 - Date.now();
        if (ms <= 0) { paint(); return; }
        left.textContent = `${Math.ceil(ms / 60000)} мин`;
      };
      tick();
      timer = setInterval(tick, 15000);
      s3sub = '';
      s3content = h('div', { class: 'stack' },
        h('p', { class: 'small muted bold' }, 'Спрошу через ', left, ' — придёт сообщение в чат.'),
        h('button', { class: 'btn secondary small', type: 'button', onclick: () => { earlyAfter = true; paint(); } }, 'Заполнить сейчас'));
    }
    const s3 = stepEl(3, afterDone() && !dirtyAfter ? 'done' : (t && (afterDue() || earlyAfter || dirtyAfter) ? 'active' : ''), 'Как ты через час?', s3sub, s3content);

    const done = t && afterDone() && !dirtyAfter && !dirtyBefore;
    body.append(h('section', { class: 'card' }, h('div', { class: 'steps' }, s1, s2, s3)));
    if (done) {
      const b = medMetrics[0] && med.before_vals?.[medMetrics[0].id], a = medMetrics[0] && med.after_vals?.[medMetrics[0].id];
      body.append(h('div', { class: 'hello' }, catEl('pill'), h('div', { class: 'grow' },
        h('p', null, 'На сегодня всё 🤍'),
        b != null && a != null ? h('p', { class: 'muted' }, `${medMetrics[0].name}: ${b} → ${a}`) : null)));
    }

    // главная кнопка
    if (!t) bar.setText('Я выпила таблетку');
    else if (dirtyBefore || dirtyAfter || afterDue() || earlyAfter) bar.setText(afterDone() || afterDue() || earlyAfter ? 'Сохранить самочувствие' : 'Сохранить');
    else bar.setText('Сохранить');
    const hideBar = !!done || (!t && !dirtyBefore);
    bar.hidden = hideBar;
    if (hideBar) import('../tg.js').then(({ mainButton }) => mainButton({ visible: false }));
    else bar.activate();
  }

  async function run(fn) {
    try { await fn(); } catch (e) { toast(e.message, { error: true }); }
  }

  // ── история ──
  const history = h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Последние две недели')));
  const histBody = h('div', null, h('p', { class: 'muted small' }, 'Загружаю…'));
  history.append(histBody);
  call('range', { from: addDays(today, -14), to: today }).then(({ meds }) => {
    clear(histBody);
    const m0 = medMetrics[0];
    const rows = meds.filter((x) => x.day !== today || x.taken_at).reverse();
    if (!rows.length) { histBody.append(h('p', { class: 'muted small' }, 'Пока пусто — первые записи появятся здесь.')); return; }
    const diffs = [];
    for (const r of rows) {
      const b = m0 ? r.before_vals?.[m0.id] : null, a = m0 ? r.after_vals?.[m0.id] : null;
      if (b != null && a != null) diffs.push(a - b);
      histBody.append(h('div', { class: 'history-row' },
        h('span', { class: 'date' }, relDay(r.day, today).length <= 9 && r.day >= addDays(today, -1) ? relDay(r.day, today) : fmtDayShort(r.day)),
        h('span', { class: 'time' }, r.taken_at ? fmtTime(r.taken_at) : '—'),
        h('span', { class: 'grow' }, dumbbell(b, a, m0)),
        h('span', { class: 'small bold', style: { width: '62px', textAlign: 'right' } }, b != null || a != null ? `${b ?? '—'} → ${a ?? '—'}` : (r.taken_at ? '' : 'пропуск'))));
    }
    if (diffs.length >= 3 && m0) {
      const avg = diffs.reduce((x, y) => x + y, 0) / diffs.length;
      history.insertBefore(h('p', { class: 'small bold', style: { marginBottom: '8px' } },
        `${m0.name} через час после таблетки в среднем ${avg > 0 ? 'растёт на' : avg < 0 ? 'снижается на' : 'не меняется'} ${avg ? fmtNum(Math.abs(avg)) : ''}`.trim()), histBody);
    }
  }).catch(() => { clear(histBody).append(h('p', { class: 'muted small' }, 'Не загрузилось')); });

  paint();

  const el = h('div', { class: 'screen' },
    demo ? h('span', { class: 'demo-pill' }, 'Демо-режим · данные тестовые') : null,
    h('h1', { class: 'page-title' }, 'Таблетки'),
    h('p', { class: 'page-sub' }, day === today ? `Сегодня, напоминание в ${cfg.time}` : relDay(day, today)),
    body,
    bar,
    history,
  );
  return {
    el, primaryEl: bar,
    isDirty: () => dirtyBefore || dirtyAfter,
    save: async () => { await saveBefore(); if (dirtyAfter) await saveAfter(); },
    destroy: () => { clearInterval(timer); markDirty(false); },
  };
  void go; void refresh;
}

/** Мини-график «до → после» по шкале */
function dumbbell(b, a, m) {
  if (!m || (b == null && a == null)) return h('span');
  const min = Number(m.min_value), max = Number(m.max_value);
  const x = (v) => ((v - min) / (max - min)) * 100;
  const svg = h('svg', { svg: true, viewBox: '0 0 100 16', preserveAspectRatio: 'none', height: '16', width: '100%', 'aria-hidden': 'true', style: { display: 'block', overflow: 'visible' } });
  svg.innerHTML = `<line x1="0" x2="100" y1="8" y2="8" stroke="var(--grid)" stroke-width="2" vector-effect="non-scaling-stroke"/>` +
    (b != null && a != null ? `<line x1="${x(b)}" x2="${x(a)}" y1="8" y2="8" stroke="var(--s2)" stroke-width="3" stroke-linecap="round" vector-effect="non-scaling-stroke"/>` : '');
  const wrap = h('span', { style: { position: 'relative', display: 'block', height: '16px' } }, svg);
  const dot = (v, color) => h('i', { style: { position: 'absolute', top: '3px', left: `calc(${x(v)}% - 5px)`, width: '10px', height: '10px', borderRadius: '50%', background: color, boxShadow: '0 0 0 2px var(--surface)' } });
  if (b != null) wrap.append(dot(b, 'var(--s3)'));
  if (a != null) wrap.append(dot(a, 'var(--s2)'));
  return wrap;
}
