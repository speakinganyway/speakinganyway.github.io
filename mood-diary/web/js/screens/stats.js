// Экран «Статистика»: день / неделя / месяц / 3 месяца / год.
import { h, icon, toast, clear, addDays, daysBetween, fmtDayShort, fmtDayLong, monthName, relDay, fmtTime, fmtNum, plural, renderInsight, WD_SHORT, confirmBox } from '../ui.js';
import { segmented, chip } from '../controls.js';
import { lineChart, barChart, dumbbellChart, divergingColor } from '../charts.js';
import { call, demo } from '../api.js';
import { catEl } from '../cats.js';
import { SIGNS_DOWN_PER_DAY } from '../signals.js';

const PERIODS = [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц'], ['quarter', '3 мес'], ['year', 'Год']];
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];
const PICK_KEY = 'mood-stats-pick';

function bounds(period, anchor) {
  const d = new Date(anchor + 'T12:00:00Z');
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  const iso = (dt) => dt.toISOString().slice(0, 10);
  switch (period) {
    case 'day': return [anchor, anchor];
    case 'week': { const wd = (d.getUTCDay() + 6) % 7; const from = addDays(anchor, -wd); return [from, addDays(from, 6)]; }
    case 'month': return [iso(new Date(Date.UTC(y, m, 1, 12))), iso(new Date(Date.UTC(y, m + 1, 0, 12)))];
    case 'quarter': return [iso(new Date(Date.UTC(y, m - 2, 1, 12))), iso(new Date(Date.UTC(y, m + 1, 0, 12)))];
    default: return [`${y}-01-01`, `${y}-12-31`];
  }
}
function shift(period, anchor, dir) {
  const d = new Date(anchor + 'T12:00:00Z');
  if (period === 'day') return addDays(anchor, dir);
  if (period === 'week') return addDays(anchor, 7 * dir);
  if (period === 'month') d.setUTCMonth(d.getUTCMonth() + dir, 1);
  if (period === 'quarter') d.setUTCMonth(d.getUTCMonth() + 3 * dir, 1);
  if (period === 'year') d.setUTCFullYear(d.getUTCFullYear() + dir, 0, 1);
  return d.toISOString().slice(0, 10);
}
function periodLabel(period, from, to, today) {
  if (period === 'day') return `${relDay(from, today)}, ${fmtDayLong(from)}`;
  if (period === 'week') return `${fmtDayShort(from)} — ${fmtDayShort(to)}`;
  if (period === 'month') return `${monthName(from)} ${from.slice(0, 4)}`;
  if (period === 'quarter') return `${monthName(from)} — ${monthName(to)}`.replace(/(.)/, (c) => c.toUpperCase());
  return from.slice(0, 4);
}
const prevWord = { day: 'вчера', week: 'прошлой неделе', month: 'прошлому месяцу', quarter: 'прошлым 3 мес', year: 'прошлому году' };

const avg = (xs) => { const v = xs.filter((x) => x != null && !Number.isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const daysList = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };

export async function render({ params, S, go }) {
  const today = S.today;
  const period = params.period || (() => { try { return localStorage.getItem('mood-stats-period'); } catch { return null; } })() || 'week';
  const anchor = params.anchor || today;
  const [from, to] = bounds(period, anchor);
  const lastDay = to > today ? today : to;
  const len = daysBetween(from, to) + 1;
  const prevFrom = shift(period, from, -1);

  const head = h('div', { class: 'stack' },
    demo ? h('span', { class: 'demo-pill' }, 'Демо-режим · данные тестовые') : null,
    h('h1', { class: 'page-title' }, 'Статистика'),
    segmented(PERIODS, period, (p) => { try { localStorage.setItem('mood-stats-period', p); } catch { /* ignore */ } go('stats', { period: p, anchor }); }, 'Период'),
    h('div', { class: 'daynav' },
      h('button', { class: 'icon-btn', 'aria-label': 'Раньше', onclick: () => go('stats', { period, anchor: shift(period, anchor, -1) }) }, icon('left')),
      h('div', { class: 'label' }, periodLabel(period, from, to, today)),
      h('button', { class: 'icon-btn', 'aria-label': 'Позже', disabled: to >= today, onclick: () => go('stats', { period, anchor: shift(period, anchor, 1) > today ? today : shift(period, anchor, 1) }) }, icon('right'))),
  );
  const body = h('div', { class: 'stack' }, h('div', { class: 'empty' }, catEl('sleep'), 'Считаю…'));
  const el = h('div', { class: 'screen' }, head, body);

  let data;
  try {
    data = await call('range', { from: prevFrom < from ? prevFrom : from, to: lastDay < from ? from : lastDay });
  } catch (e) {
    clear(body).append(h('div', { class: 'empty' }, catEl('sleep'), e.message));
    return { el };
  }

  const metrics = S.metrics;
  const daily = metrics.filter((m) => m.context === 'daily');
  const scaleMetrics = daily.filter((m) => m.kind === 'scale' && !m.archived);
  const byRole = (r) => metrics.find((m) => m.role === r);
  const mood = byRole('mood'), sleepM = byRole('sleep_hours');
  const medM = metrics.find((m) => m.context === 'med' && m.kind === 'scale');
  const entries = data.entries.filter((e) => e.day >= from && e.day <= to);
  const prevEntries = data.entries.filter((e) => e.day >= prevFrom && e.day < from);
  const meds = data.meds.filter((e) => e.day >= from && e.day <= to);
  const health = data.health.filter((e) => e.day >= from && e.day <= to);
  const eBy = new Map(entries.map((e) => [e.day, e]));
  const hBy = new Map(health.map((x) => [x.day, x]));
  const mBy = new Map(meds.map((x) => [x.day, x]));
  const days = lastDay >= from ? daysList(from, lastDay) : [];
  const val = (e, m) => (e && m && e.vals?.[m.id] != null ? Number(e.vals[m.id]) : null);
  const sleepOf = (d) => val(eBy.get(d), sleepM) ?? (hBy.get(d)?.sleep_hours != null ? Number(hBy.get(d).sleep_hours) : null);

  clear(body);

  // ── сигналы ──
  const sig = data.signals ?? [];
  if (sig.length) {
    const box = h('section', { class: 'stack', 'aria-label': 'Сигналы' });
    for (const x of sig.sort((a, b) => (a.level === 'alert' ? -1 : 1) - (b.level === 'alert' ? -1 : 1))) {
      box.append(h('div', { class: `signal ${x.level}` }, icon(x.level === 'alert' ? 'warn' : 'info', { class: 'ico' }), h('div', null, h('b', null, x.title), h('p', null, x.text))));
    }
    body.append(box);
  } else if (entries.length) {
    body.append(h('div', { class: 'calm' }, catEl('happy'), h('span', null, 'Тревожных признаков не вижу. Всё ровно 🤍')));
  }

  if (period === 'day') {
    body.append(dayView(from, eBy.get(from), mBy.get(from), hBy.get(from), S, go));
    return { el };
  }
  if (!entries.length && !meds.length) {
    body.append(h('div', { class: 'card' }, h('div', { class: 'empty' }, catEl('sleep'), 'За этот период записей нет')));
    return { el };
  }

  // ── плитки ──
  const moodAvg = avg(entries.map((e) => val(e, mood)));
  const moodPrev = avg(prevEntries.map((e) => val(e, mood)));
  const sleepAvg = avg(days.map(sleepOf));
  const takenCount = meds.filter((m) => m.taken_at).length;
  const tile = (label, value, sub) => h('div', { class: 'tile' }, h('div', { class: 't-label' }, label), h('div', { class: 't-value' }, value), sub ? h('div', { class: 't-sub' }, sub) : null);
  const delta = moodAvg != null && moodPrev != null ? moodAvg - moodPrev : null;
  body.append(h('div', { class: 'tiles' },
    tile('Настроение', mood ? [fmtNum(moodAvg), h('small', null, ` / ${Number(mood.max_value)}`)] : '—',
      delta != null ? `${delta > 0.05 ? '▲' : delta < -0.05 ? '▼' : '='} ${fmtNum(Math.abs(delta))} к ${prevWord[period]}` : 'в среднем'),
    tile('Сон', sleepAvg != null ? [fmtNum(sleepAvg), h('small', null, ' ч')] : '—', 'в среднем за ночь'),
    tile('Записи', [String(entries.length), h('small', null, ` из ${days.length}`)], plural(days.length, 'день', 'дня', 'дней') + ' в периоде'),
    S.user.settings.meds.enabled !== false ? tile('Таблетка', [String(takenCount), h('small', null, ` из ${days.length}`)], 'дней отмечена') : null,
  ));

  // ── линии ──
  const yearMode = period === 'year';
  const xDays = yearMode ? weekStarts(days) : days;
  const seriesValues = (m) => {
    const out = {};
    if (yearMode) {
      for (const w of xDays) {
        const a = avg(daysList(w, addDays(w, 6)).map((d) => val(eBy.get(d), m)));
        if (a != null) out[w] = Math.round(a * 10) / 10;
      }
    } else for (const d of days) { const v = val(eBy.get(d), m); if (v != null) out[d] = v; }
    return out;
  };
  let picked;
  try { picked = JSON.parse(localStorage.getItem(PICK_KEY) || 'null'); } catch { picked = null; }
  picked = (picked ?? [byRole('mood')?.id, byRole('energy')?.id]).filter((id) => scaleMetrics.some((m) => m.id === id));
  if (!picked.length && scaleMetrics[0]) picked = [scaleMetrics[0].id];
  const colorOf = (m) => COLORS[Math.max(0, scaleMetrics.indexOf(m)) % COLORS.length];

  const chartBox = h('div');
  const pickerBox = h('div', { class: 'chips metric-picker', role: 'group', 'aria-label': 'Что показать на графике' });
  const drawLines = () => {
    clear(chartBox);
    const sel = scaleMetrics.filter((m) => picked.includes(m.id));
    if (!sel.length) { chartBox.append(h('p', { class: 'muted small' }, 'Выбери, что показать')); return; }
    const yMin = Math.min(...sel.map((m) => Number(m.min_value))), yMax = Math.max(...sel.map((m) => Number(m.max_value)));
    const tenScale = yMin === 1 && yMax === 10;
    chartBox.append(lineChart({
      days: xDays, yMin, yMax, height: 210,
      series: sel.map((m) => ({ name: m.name, color: colorOf(m), values: seriesValues(m) })),
      zones: tenScale ? { low: [1, 3], high: [8, 10], lowLabel: 'низко', highLabel: 'высоко' } : null,
      fmtX: yearMode ? (d) => monthName(d).slice(0, 3).toLowerCase() : fmtDayShort,
    }));
  };
  for (const m of scaleMetrics) {
    pickerBox.append(chip([h('i', { style: { background: colorOf(m) } }), ` ${m.name}`], picked.includes(m.id), (on) => {
      picked = on ? [...picked, m.id] : picked.filter((x) => x !== m.id);
      if (picked.length > 3) {
        const dropped = picked.shift();
        const btn = [...pickerBox.children].find((b) => b.dataset.id === dropped);
        btn?.setAttribute('aria-pressed', 'false');
      }
      try { localStorage.setItem(PICK_KEY, JSON.stringify(picked)); } catch { /* ignore */ }
      drawLines();
    }, { 'data-id': m.id }));
  }
  drawLines();
  body.append(h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, yearMode ? 'Динамика по неделям' : 'Динамика')),
    pickerBox, h('div', { style: { height: '10px' } }), chartBox,
    h('p', { class: 'tiny muted', style: { marginTop: '6px' } }, 'Коснись графика, чтобы увидеть значения. Одновременно — до трёх линий.')));

  // ── сон ──
  const sleepVals = {};
  for (const d of days) { const v = sleepOf(d); if (v != null) sleepVals[d] = v; }
  if (Object.keys(sleepVals).length) {
    const baseline = avg(Object.values(sleepVals));
    body.append(h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, 'Сон'), h('span', { class: 'hint' }, `в среднем ${fmtNum(baseline)} ч`)),
      yearMode
        ? lineChart({ days: xDays, yMin: 0, yMax: 12, height: 170, series: [{ name: 'Сон, ч', color: 'var(--s6)', values: weekly(xDays, sleepVals) }], fmtX: (d) => monthName(d).slice(0, 3).toLowerCase(), yTicks: [0, 6, 12] })
        : barChart({ days, values: sleepVals, color: 'var(--s6)', ref: 7, refLabel: '7 ч', unit: 'ч' }),
      h('p', { class: 'tiny muted', style: { marginTop: '6px' } }, 'Резкое сокращение сна при большом количестве энергии — один из ранних признаков подъёма.')));
  }

  // ── таблетка ──
  if (medM && meds.length) {
    const before = {}, after = {};
    for (const m of meds) {
      if (m.before_vals?.[medM.id] != null) before[m.day] = Number(m.before_vals[medM.id]);
      if (m.after_vals?.[medM.id] != null) after[m.day] = Number(m.after_vals[medM.id]);
    }
    const pairs = meds.filter((m) => before[m.day] != null && after[m.day] != null);
    const diffAvg = avg(pairs.map((m) => after[m.day] - before[m.day]));
    const hourOf = (iso) => { const d = new Date(iso); return d.getHours() + d.getMinutes() / 60; };
    const withTime = pairs.filter((m) => m.taken_at);
    const hours = withTime.map((m) => hourOf(m.taken_at)).sort((a, b) => a - b);
    let timeNote = null;
    if (withTime.length >= 6) {
      const median = hours[Math.floor(hours.length / 2)];
      const early = withTime.filter((m) => hourOf(m.taken_at) < median), late = withTime.filter((m) => hourOf(m.taken_at) >= median);
      if (early.length >= 3 && late.length >= 3) {
        const hh = `${Math.floor(median)}:${String(Math.round((median % 1) * 60)).padStart(2, '0')}`;
        timeNote = `Когда таблетка до ${hh}, через час ${medM.name.toLowerCase()} в среднем ${fmtNum(avg(early.map((m) => after[m.day])))}; когда позже — ${fmtNum(avg(late.map((m) => after[m.day])))}.`;
      }
    }
    body.append(h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, `${medM.name}: до и через час`)),
      diffAvg != null ? h('p', { class: 'bold', style: { marginBottom: '8px' } },
        `В среднем ${fmtNum(avg(pairs.map((m) => before[m.day])))} → ${fmtNum(avg(pairs.map((m) => after[m.day])))}` +
        ` (${diffAvg > 0 ? '+' : ''}${fmtNum(diffAvg)}) за ${pairs.length} ${plural(pairs.length, 'день', 'дня', 'дней')}`) : null,
      dumbbellChart({ days, before, after, min: Number(medM.min_value), max: Number(medM.max_value), label: `${medM.name} до и после таблетки` }),
      h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: 'var(--s3)' } }), 'до таблетки'), h('span', null, h('i', { style: { background: 'var(--s2)' } }), 'через час')),
      timeNote ? h('p', { class: 'small', style: { marginTop: '10px' } }, timeNote) : null,
      h('p', { class: 'tiny muted', style: { marginTop: '6px' } }, 'Это наблюдение, а не рекомендация. Время приёма меняй только вместе с врачом.')));
  }

  // ── что влияет на настроение ──
  if (mood) {
    const withMood = entries.filter((e) => val(e, mood) != null);
    const rows = [];
    for (const t of S.tags.filter((x) => (x.kind ?? 'event') === 'event')) {
      const yes = withMood.filter((e) => e.tag_ids?.includes(t.id)).map((e) => val(e, mood));
      const no = withMood.filter((e) => !e.tag_ids?.includes(t.id)).map((e) => val(e, mood));
      if (yes.length >= 2 && no.length >= 2) rows.push({ t, diff: avg(yes) - avg(no), n: yes.length });
    }
    rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    if (rows.length) {
      const maxAbs = Math.max(1.5, ...rows.map((r) => Math.abs(r.diff)));
      const list = h('div');
      for (const r of rows.slice(0, 8)) {
        const w = (Math.abs(r.diff) / maxAbs) * 50;
        list.append(h('div', { class: 'impact-row' },
          h('span', { class: 'name' }, `${r.t.emoji} ${r.t.name}`.trim()),
          h('span', { class: 'bar-wrap', 'aria-hidden': 'true' }, h('span', { class: 'bar', style: {
            left: r.diff >= 0 ? '50%' : `${50 - w}%`, width: `${w}%`, background: r.diff >= 0 ? 'var(--div-high)' : 'var(--div-low)',
          } })),
          h('span', { class: 'num' }, `${r.diff > 0 ? '+' : r.diff < 0 ? '−' : ''}${fmtNum(Math.abs(r.diff))}`)));
      }
      body.append(h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', null, 'Что связано с настроением')),
        h('p', { class: 'small muted', style: { marginBottom: '8px' } }, 'Насколько настроение в дни с событием выше или ниже, чем без него.'),
        list,
        h('p', { class: 'tiny muted', style: { marginTop: '6px' } }, 'Связь — не всегда причина. Но если что-то повторяется, это повод присмотреться.')));
    }
  }

  // ── тревожные звоночки ──
  const signTags = S.tags.filter((t) => t.kind === 'down' || t.kind === 'up');
  if (signTags.length) {
    const kindById = new Map(signTags.map((t) => [t.id, t.kind]));
    const perDay = (kind) => {
      const out = {};
      for (const d of days) {
        const e = eBy.get(d);
        if (e) out[d] = (e.tag_ids ?? []).filter((id) => kindById.get(id) === kind).length;
      }
      return out;
    };
    const down = perDay('down'), up = perDay('up');
    const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    if (total(down) + total(up) > 0) {
      const chart = (vals, color, name, ref) => (yearMode
        ? lineChart({ days: xDays, yMin: 0, yMax: Math.max(ref ?? 0, 3, ...Object.values(weekly(xDays, vals))), height: 150,
          series: [{ name, color, values: weekly(xDays, vals) }], fmtX: (d) => monthName(d).slice(0, 3).toLowerCase() })
        : barChart({ days, values: vals, color, height: 150, ref, refLabel: ref ? `${ref} — тяжёлый день` : '', unit: 'призн.', digits: 0 }));
      const freq = new Map();
      for (const e of entries) for (const id of e.tag_ids ?? []) if (kindById.has(id)) freq.set(id, (freq.get(id) ?? 0) + 1);
      const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
        .map(([id, n]) => ({ t: signTags.find((x) => x.id === id), n })).filter((x) => x.t);
      const heavy = Object.values(down).filter((n) => n >= SIGNS_DOWN_PER_DAY).length;
      body.append(h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', null, 'Тревожные звоночки'), h('span', { class: 'hint' }, yearMode ? 'в среднем за день, по неделям' : 'сколько признаков за день')),
        total(down) ? h('p', { class: 'bold', style: { margin: '4px 0 6px' } }, 'Спад') : null,
        total(down) ? chart(down, 'var(--div-low)', 'Признаки спада', yearMode ? null : SIGNS_DOWN_PER_DAY) : null,
        total(up) ? h('p', { class: 'bold', style: { margin: '12px 0 6px' } }, 'Подъём') : null,
        total(up) ? chart(up, 'var(--s4)', 'Признаки подъёма', null) : null,
        heavy ? h('p', { class: 'small', style: { marginTop: '8px' } },
          `Дней, когда признаков спада было ${SIGNS_DOWN_PER_DAY} и больше: ${heavy}.`) : null,
        top.length ? h('p', { class: 'small muted', style: { margin: '10px 0 6px' } }, 'Чаще всего') : null,
        top.length ? h('div', { class: 'chips' }, top.map(({ t, n }) => h('span', { class: 'chip', 'aria-pressed': 'true' },
          `${t.emoji} ${t.name} · ${n}`.trim()))) : null));
    }
  }

  // ── шаги (Apple Health) ──
  const stepsVals = {};
  for (const x of health) if (x.steps != null) stepsVals[x.day] = x.steps;
  if (Object.keys(stepsVals).length) {
    let cmp = null;
    if (mood) {
      const hi = days.filter((d) => stepsVals[d] >= 8000 && val(eBy.get(d), mood) != null).map((d) => val(eBy.get(d), mood));
      const lo = days.filter((d) => stepsVals[d] != null && stepsVals[d] < 8000 && val(eBy.get(d), mood) != null).map((d) => val(eBy.get(d), mood));
      if (hi.length >= 3 && lo.length >= 3) cmp = `В дни с 8 000+ шагов настроение в среднем ${fmtNum(avg(hi))}, в остальные — ${fmtNum(avg(lo))}.`;
    }
    body.append(h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, 'Шаги'), h('span', { class: 'hint' }, 'из Apple Health')),
      yearMode
        ? lineChart({ days: xDays, yMin: 0, yMax: Math.max(10000, ...Object.values(stepsVals)), height: 170, series: [{ name: 'Шаги', color: 'var(--s4)', values: weekly(xDays, stepsVals) }], fmtX: (d) => monthName(d).slice(0, 3).toLowerCase() })
        : barChart({ days, values: stepsVals, color: 'var(--s4)', ref: 8000, refLabel: '8 000', unit: 'шагов', digits: 0 }),
      cmp ? h('p', { class: 'small', style: { marginTop: '8px' } }, cmp) : null));
  }

  // ── календарь настроения ──
  if (mood) body.append(moodCalendar(period, from, to, today, eBy, mood, (d) => go('stats', { period: 'day', anchor: d })));

  // ── заметки ──
  const notes = entries.filter((e) => e.note?.trim()).reverse();
  if (notes.length) {
    const list = h('div');
    const show = (n) => {
      clear(list);
      for (const e of notes.slice(0, n)) list.append(h('div', { class: 'note-item' }, h('div', { class: 'd' }, `${fmtDayShort(e.day)} · ${relDay(e.day, today).toLowerCase()}`), h('p', null, e.note)));
      if (notes.length > n) list.append(h('button', { class: 'link', type: 'button', onclick: () => show(notes.length) }, `Показать все (${notes.length})`));
    };
    show(4);
    body.append(h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Заметки')), list));
  }

  // ── разборы нейросетью ──
  body.append(insightsCard(data.insights ?? [], S));

  // ── таблица ──
  body.append(tableView(days, eBy, mBy, daily.filter((m) => !m.archived), medM));

  // ── история сигналов близкому ──
  if (data.alerts?.length) {
    const det = h('details', { class: 'card' }, h('summary', { class: 'bold' }, 'Сигналы, отправленные близкому'));
    for (const a of data.alerts) det.append(h('div', { class: 'note-item' }, h('div', { class: 'd' }, new Date(a.created_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })), h('p', null, a.message)));
    body.append(det);
  }

  return { el };
}

function weekStarts(days) {
  const out = [];
  for (const d of days) if (new Date(d + 'T12:00:00Z').getUTCDay() === 1 || d === days[0]) out.push(d);
  return out;
}
function weekly(weeks, values) {
  const out = {};
  for (const w of weeks) {
    const a = avg(daysList(w, addDays(w, 6)).map((d) => values[d]));
    if (a != null) out[w] = Math.round(a * 10) / 10;
  }
  return out;
}

function dayView(day, e, med, hl, S, go) {
  const card = h('section', { class: 'card stack' });
  const daily = S.metrics.filter((m) => m.context === 'daily');
  if (!e && !med) {
    card.append(h('div', { class: 'empty' }, catEl('sleep'), 'В этот день записи нет'),
      h('button', { class: 'btn block', onclick: () => go('today', { day }) }, 'Заполнить этот день'));
    return card;
  }
  if (e) {
    for (const m of daily) {
      const v = e.vals?.[m.id];
      if (v == null) continue;
      const norm = m.kind === 'scale' ? (v - m.min_value) / (m.max_value - m.min_value) : null;
      card.append(h('div', { class: 'row' },
        h('span', { class: 'metric-emoji', 'aria-hidden': 'true' }, m.emoji),
        h('span', { class: 'grow bold' }, m.name),
        norm != null ? h('span', { style: { width: '90px', height: '8px', borderRadius: '99px', background: 'var(--surface-3)', position: 'relative', overflow: 'hidden' }, 'aria-hidden': 'true' },
          h('span', { style: { position: 'absolute', inset: '0 auto 0 0', width: `${Math.max(6, norm * 100)}%`, background: 'var(--accent)', borderRadius: '99px' } })) : null,
        h('span', { class: 'metric-value' }, m.kind === 'bool' ? (v ? 'да' : 'нет') : `${fmtNum(v, 2)}${m.unit ? ' ' + m.unit : ''}`)));
    }
    const tags = (e.tag_ids ?? []).map((id) => S.tags.find((t) => t.id === id)).filter(Boolean);
    if (tags.length) card.append(h('div', { class: 'chips' }, tags.map((t) => h('span', { class: 'chip', 'aria-pressed': 'true' }, `${t.emoji} ${t.name}`))));
    if (e.note) card.append(h('p', { style: { whiteSpace: 'pre-wrap' } }, e.note));
  }
  if (med) {
    const mm = S.metrics.find((m) => m.context === 'med');
    card.append(h('div', { class: 'list-item', style: { padding: '8px 0' } }, h('span', { class: 'li-ico' }, icon('pill')),
      h('span', { class: 'li-text' }, h('b', null, med.taken_at ? `Таблетка в ${fmtTime(med.taken_at)}` : 'Таблетка не отмечена'),
        mm ? h('small', null, `${mm.name}: ${med.before_vals?.[mm.id] ?? '—'} → ${med.after_vals?.[mm.id] ?? '—'}`) : null)));
    if (med.before_note) card.append(h('p', { class: 'small' }, 'До: ' + med.before_note));
    if (med.after_note) card.append(h('p', { class: 'small' }, 'После: ' + med.after_note));
  }
  if (hl && (hl.steps != null || hl.sleep_hours != null)) {
    card.append(h('p', { class: 'small muted bold' }, [hl.steps != null ? `${fmtNum(hl.steps, 0)} шагов` : '', hl.sleep_hours != null ? `сон по Health ${fmtNum(hl.sleep_hours)} ч` : ''].filter(Boolean).join(' · ')));
  }
  card.append(h('button', { class: 'btn secondary block', onclick: () => go('today', { day }) }, icon('edit'), 'Редактировать'));
  return card;
}

function moodCalendar(period, from, to, today, eBy, mood, onDay) {
  const color = (v) => divergingColor((v - mood.min_value) / (mood.max_value - mood.min_value));
  const card = h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Календарь настроения')));
  if (period === 'week' || period === 'month') {
    const grid = h('div', { class: 'cal' });
    for (const w of WD_SHORT) grid.append(h('span', { class: 'wd' }, w));
    const lead = (new Date(from + 'T12:00:00Z').getUTCDay() + 6) % 7;
    for (let i = 0; i < lead; i++) grid.append(h('span', { class: 'c empty' }));
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const v = eBy.get(d)?.vals?.[mood.id];
      const day = Number(d.slice(8));
      grid.append(h('button', {
        type: 'button', class: `c${v != null ? ' has' : ''}${d === today ? ' today' : ''}`, disabled: d > today,
        style: v != null ? { background: color(v) } : null, 'aria-label': `${fmtDayLong(d)}: ${v ?? 'нет записи'}`,
        onclick: () => onDay(d),
      }, String(day)));
    }
    card.append(grid);
  } else {
    // «год в пикселях»: строка — месяц, клетка — день
    const wrap = h('div', { class: 'stack', style: { gap: '3px' } });
    let m = from.slice(0, 7);
    while (m <= to.slice(0, 7)) {
      const [y, mm] = m.split('-').map(Number);
      const dim = new Date(Date.UTC(y, mm, 0)).getUTCDate();
      const row = h('div', { style: { display: 'grid', gridTemplateColumns: '28px repeat(31, 1fr)', gap: '2px', alignItems: 'center' } },
        h('span', { class: 'tiny muted bold' }, monthName(`${m}-01`).slice(0, 3).toLowerCase()));
      for (let d = 1; d <= 31; d++) {
        const day = `${m}-${String(d).padStart(2, '0')}`;
        const v = d <= dim ? eBy.get(day)?.vals?.[mood.id] : null;
        row.append(h('span', { style: { aspectRatio: '1', borderRadius: '2px', background: d > dim ? 'transparent' : v != null ? color(v) : 'var(--surface-2)' }, title: d <= dim ? `${day}: ${v ?? '—'}` : null }));
      }
      wrap.append(row);
      const next = new Date(Date.UTC(y, mm, 1));
      m = next.toISOString().slice(0, 7);
    }
    card.append(wrap);
  }
  const grad = `linear-gradient(90deg, ${color(mood.min_value)}, ${color((mood.min_value + mood.max_value) / 2)}, ${color(mood.max_value)})`;
  card.append(h('div', { class: 'scale-legend' }, h('span', null, `${mood.min_value} ${mood.min_label || ''}`.trim()), h('span', { class: 'bar', style: { background: grad } }), h('span', null, `${mood.max_value} ${mood.max_label || ''}`.trim())));
  return card;
}

function insightsCard(insights, S) {
  const done = insights.filter((i) => i.status === 'done');
  const card = h('section', { class: 'card' },
    h('div', { class: 'card-head' }, icon('spark', { width: 22, height: 22 }), h('h2', null, 'Разбор недели'), h('span', { class: 'hint' }, 'нейросеть')));
  if (done[0]) {
    card.append(h('p', { class: 'tiny muted bold', style: { marginBottom: '8px' } }, `${fmtDayShort(done[0].period_start)} — ${fmtDayShort(done[0].period_end)}`), renderInsight(done[0].content));
  } else {
    card.append(h('p', { class: 'small muted' }, S.user.settings.ai?.enabled
      ? 'Раз в неделю нейросеть посмотрит на записи и расскажет, что помогает, что выбивает и что изменилось.'
      : 'Еженедельный разбор выключен. Включить можно в «Ещё» → «Разбор нейросетью».'));
  }
  card.append(h('div', { style: { height: '10px' } }),
    h('button', {
      class: 'btn secondary block', type: 'button', onclick: async (ev) => {
        ev.currentTarget.disabled = true;
        try { const r = await call('insight.generate'); toast(r.message ?? 'Готовлю разбор'); } catch (e) { toast(e.message, { error: true }); }
      },
    }, icon('spark'), 'Сделать разбор сейчас'));
  if (done.length > 1) {
    const det = h('details', { style: { marginTop: '10px' } }, h('summary', { class: 'bold small' }, `Прошлые разборы (${done.length - 1})`));
    for (const i of done.slice(1)) {
      det.append(h('div', { class: 'note-item' }, h('div', { class: 'd' }, `${fmtDayShort(i.period_start)} — ${fmtDayShort(i.period_end)}`), renderInsight(i.content),
        h('button', {
          class: 'link small', type: 'button', onclick: async (ev) => {
            if (!(await confirmBox('Убрать этот разбор в корзину?'))) return;
            await call('insight.delete', { id: i.id });
            ev.currentTarget.closest('.note-item').remove();
          },
        }, 'Удалить')));
    }
    card.append(det);
  }
  return card;
}

function tableView(days, eBy, mBy, metrics, medM) {
  const det = h('details', { class: 'card' }, h('summary', { class: 'bold' }, h('span', { style: { display: 'inline-flex', gap: '8px', alignItems: 'center' } }, icon('table', { width: 18, height: 18 }), 'Таблица значений')));
  det.addEventListener('toggle', () => {
    if (!det.open || det.querySelector('table')) return;
    const head = h('tr', null, h('th', null, 'Дата'), metrics.map((m) => h('th', null, m.name)), medM ? [h('th', null, 'до'), h('th', null, 'после')] : null);
    const tbody = h('tbody');
    for (const d of [...days].reverse()) {
      const e = eBy.get(d), md = mBy.get(d);
      if (!e && !md) continue;
      tbody.append(h('tr', null, h('td', null, fmtDayShort(d)),
        metrics.map((m) => h('td', null, e?.vals?.[m.id] == null ? '—' : m.kind === 'bool' ? (e.vals[m.id] ? 'да' : 'нет') : fmtNum(e.vals[m.id], 2))),
        medM ? [h('td', null, md?.before_vals?.[medM.id] ?? '—'), h('td', null, md?.after_vals?.[medM.id] ?? '—')] : null));
    }
    det.append(h('div', { class: 'table-wrap', style: { marginTop: '10px' } }, h('table', { class: 'data' }, h('thead', null, head), tbody)));
  });
  return det;
}
