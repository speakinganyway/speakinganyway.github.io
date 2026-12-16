// Лёгкие SVG-графики: линии, столбцы, «до → после», календарь. С подсказкой по касанию.
import { h, fmtDayShort, fmtNum } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  return el;
};

export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function hexToRgb(hex) {
  const m = hex.replace('#', '');
  const n = parseInt(m.length === 3 ? m.split('').map((c) => c + c).join('') : m, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));

/** Расходящаяся шкала для настроения: низко — сиреневый, середина — серый, высоко — коралловый */
export function divergingColor(norm) {
  const lo = hexToRgb(cssVar('--div-low')), mid = hexToRgb(cssVar('--div-mid')), hi = hexToRgb(cssVar('--div-high'));
  const t = Math.max(0, Math.min(1, norm));
  const c = t < 0.5 ? mix(lo, mid, t / 0.5) : mix(mid, hi, (t - 0.5) / 0.5);
  return `rgb(${c.join(',')})`;
}

/** Обёртка, которая перерисовывает график при изменении ширины */
function responsive(draw, height) {
  const wrap = h('div', { class: 'chart', style: { height: height + 'px' } });
  let lastW = 0;
  const redraw = () => {
    const w = Math.round(wrap.clientWidth);
    if (!w || w === lastW) return;
    lastW = w;
    wrap.replaceChildren();
    draw(wrap, w);
  };
  const ro = new ResizeObserver(redraw);
  ro.observe(wrap);
  requestAnimationFrame(redraw);
  return wrap;
}

function tooltip(wrap) {
  const tip = h('div', { class: 'chart-tip', hidden: true });
  wrap.append(tip);
  return {
    show(x, y, content) {
      tip.replaceChildren(...content);
      tip.hidden = false;
      const w = wrap.clientWidth;
      tip.style.left = Math.max(70, Math.min(w - 70, x)) + 'px';
      tip.style.top = Math.max(30, y) + 'px';
    },
    hide() { tip.hidden = true; },
  };
}

function pointerIndex(svg, xs, onIndex, onLeave) {
  const handler = (e) => {
    const r = svg.getBoundingClientRect();
    const x = e.clientX - r.left;
    let best = 0, bd = Infinity;
    xs.forEach((px, i) => { const d = Math.abs(px - x); if (d < bd) { bd = d; best = i; } });
    onIndex(best);
  };
  svg.addEventListener('pointerdown', handler);
  svg.addEventListener('pointermove', handler);
  svg.addEventListener('pointerleave', onLeave);
  svg.addEventListener('pointercancel', onLeave);
}

function xTicks(days, n = 4) {
  if (days.length <= n) return days.map((_, i) => i);
  const out = [];
  for (let k = 0; k < n; k++) out.push(Math.round((k * (days.length - 1)) / (n - 1)));
  return [...new Set(out)];
}

/**
 * Линии на одной шкале.
 * series: [{ name, color, values: {day: number} }]
 */
export function lineChart({ days, series, yMin, yMax, height = 200, zones = null, fmtX = fmtDayShort, yTicks = null, step = 1 }) {
  return responsive((wrap, W) => {
    const pad = { l: 26, r: 10, t: 12, b: 24 };
    const iw = W - pad.l - pad.r, ih = height - pad.t - pad.b;
    const X = (i) => pad.l + (days.length === 1 ? iw / 2 : (i / (days.length - 1)) * iw);
    const Y = (v) => pad.t + ih - ((v - yMin) / (yMax - yMin)) * ih;
    const svg = s('svg', { viewBox: `0 0 ${W} ${height}`, width: W, height, role: 'img', 'aria-label': 'График: ' + series.map((x) => x.name).join(', ') });

    if (zones) {
      if (zones.low) {
        svg.append(s('rect', { class: 'zone-low', x: pad.l, width: iw, y: Y(zones.low[1]), height: Y(zones.low[0]) - Y(zones.low[1]) }));
        const t = s('text', { class: 'zone-label', x: W - pad.r - 4, y: Y(zones.low[0]) - 6, 'text-anchor': 'end' });
        t.textContent = zones.lowLabel ?? '';
        svg.append(t);
      }
      if (zones.high) {
        svg.append(s('rect', { class: 'zone-high', x: pad.l, width: iw, y: Y(zones.high[1]), height: Y(zones.high[0]) - Y(zones.high[1]) }));
        const t = s('text', { class: 'zone-label', x: W - pad.r - 4, y: Y(zones.high[1]) + 13, 'text-anchor': 'end' });
        t.textContent = zones.highLabel ?? '';
        svg.append(t);
      }
    }
    const ticks = yTicks ?? [yMin, (yMin + yMax) / 2, yMax];
    for (const v of ticks) {
      svg.append(s('line', { class: 'gridline', x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v) }));
      const t = s('text', { class: 'axis', x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end' });
      t.textContent = fmtNum(v, 1);
      svg.append(t);
    }
    for (const i of xTicks(days)) {
      const t = s('text', { class: 'axis', x: X(i), y: height - 6, 'text-anchor': i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle' });
      t.textContent = fmtX(days[i]);
      svg.append(t);
    }

    const dense = days.length > 45;
    for (const ser of series) {
      // линия с разрывами там, где пропущено больше одного дня
      let d = '', prev = null;
      days.forEach((day, i) => {
        const v = ser.values[day];
        if (v == null) return;
        const gap = prev == null || i - prev > (dense ? 7 : 2);
        d += `${gap ? 'M' : 'L'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
        prev = i;
      });
      svg.append(s('path', { d, fill: 'none', stroke: ser.color, 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      if (!dense) {
        days.forEach((day, i) => {
          const v = ser.values[day];
          if (v == null) return;
          svg.append(s('circle', { cx: X(i), cy: Y(v), r: days.length > 14 ? 3 : 4, fill: ser.color, stroke: 'var(--surface)', 'stroke-width': 2 }));
        });
      }
    }

    const cross = s('line', { class: 'crosshair', y1: pad.t, y2: pad.t + ih, visibility: 'hidden' });
    svg.append(cross);
    const marks = series.map((ser) => {
      const c = s('circle', { r: 5.5, fill: ser.color, stroke: 'var(--surface)', 'stroke-width': 2.5, visibility: 'hidden' });
      svg.append(c);
      return c;
    });
    wrap.append(svg);
    const tip = tooltip(wrap);
    const xs = days.map((_, i) => X(i));
    pointerIndex(svg, xs, (i) => {
      const day = days[i];
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
      const lines = [h('div', null, h('b', null, fmtX(day)))];
      let topY = pad.t + ih;
      series.forEach((ser, k) => {
        const v = ser.values[day];
        if (v == null) { marks[k].setAttribute('visibility', 'hidden'); return; }
        marks[k].setAttribute('cx', X(i)); marks[k].setAttribute('cy', Y(v)); marks[k].setAttribute('visibility', 'visible');
        topY = Math.min(topY, Y(v));
        lines.push(h('div', null, h('i', { class: 'sw', style: { background: ser.color } }), `${ser.name}: `, h('b', null, fmtNum(v, step < 1 ? 1 : 1))));
      });
      if (lines.length === 1) lines.push(h('div', null, 'нет записи'));
      tip.show(X(i), topY, lines);
    }, () => {
      cross.setAttribute('visibility', 'hidden');
      marks.forEach((m) => m.setAttribute('visibility', 'hidden'));
      tip.hide();
    });
  }, height);
}

function niceMax(x) {
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  for (const m of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) if (m * p >= x) return m * p;
  return 10 * p;
}

/** Столбцы (сон, шаги) с опорной линией */
export function barChart({ days, values, color, height = 170, ref = null, refLabel = '', unit = '', fmtX = fmtDayShort, digits = 1 }) {
  return responsive((wrap, W) => {
    const pad = { l: 34, r: 8, t: 12, b: 24 };
    const iw = W - pad.l - pad.r, ih = height - pad.t - pad.b;
    const vals = days.map((d) => values[d]).filter((v) => v != null);
    const yMax = niceMax(Math.max(ref ?? 0, ...vals, 1) * 1.05);
    const Y = (v) => pad.t + ih - (v / yMax) * ih;
    const slot = iw / days.length;
    const bw = Math.max(2, Math.min(26, slot - 2));
    const X = (i) => pad.l + slot * i + slot / 2;
    const svg = s('svg', { viewBox: `0 0 ${W} ${height}`, width: W, height, role: 'img', 'aria-label': 'Столбчатая диаграмма' });
    for (const v of [0, yMax / 2, yMax]) {
      svg.append(s('line', { class: 'gridline', x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v) }));
      const t = s('text', { class: 'axis', x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end' });
      t.textContent = v >= 1000 ? fmtNum(v / 1000, 1) + 'k' : fmtNum(v, 1);
      svg.append(t);
    }
    days.forEach((day, i) => {
      const v = values[day];
      if (v == null) return;
      const y = Y(v), hgt = Math.max(2, pad.t + ih - y), r = Math.min(4, bw / 2);
      const x0 = X(i) - bw / 2;
      // скругление только сверху
      svg.append(s('path', {
        d: `M${x0},${pad.t + ih} V${y + r} Q${x0},${y} ${x0 + r},${y} H${x0 + bw - r} Q${x0 + bw},${y} ${x0 + bw},${y + r} V${pad.t + ih} Z`,
        fill: color, opacity: hgt > 0 ? 0.9 : 0,
      }));
    });
    if (ref != null) {
      svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(ref), y2: Y(ref), stroke: 'var(--ink)', 'stroke-width': 1.2, 'stroke-dasharray': '4 4', opacity: 0.55 }));
      const t = s('text', { class: 'axis', x: pad.l + 2, y: Y(ref) - 5, 'text-anchor': 'start', 'paint-order': 'stroke', stroke: 'var(--surface)', 'stroke-width': 3 });
      t.textContent = refLabel;
      svg.append(t);
    }
    for (const i of xTicks(days)) {
      const t = s('text', { class: 'axis', x: X(i), y: height - 6, 'text-anchor': i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle' });
      t.textContent = fmtX(days[i]);
      svg.append(t);
    }
    const hi = s('rect', { fill: 'var(--ink)', opacity: 0.06, y: pad.t, height: ih, width: slot, visibility: 'hidden', rx: 4 });
    svg.prepend(hi);
    wrap.append(svg);
    const tip = tooltip(wrap);
    pointerIndex(svg, days.map((_, i) => X(i)), (i) => {
      const v = values[days[i]];
      hi.setAttribute('x', X(i) - slot / 2); hi.setAttribute('visibility', 'visible');
      tip.show(X(i), v == null ? pad.t + ih / 2 : Y(v), [h('div', null, h('b', null, fmtX(days[i]))), h('div', null, v == null ? 'нет данных' : `${fmtNum(v, digits)} ${unit}`)]);
    }, () => { hi.setAttribute('visibility', 'hidden'); tip.hide(); });
  }, height);
}

/** «До → через час» по дням */
export function dumbbellChart({ days, before, after, min, max, height = 180, label = '' }) {
  return responsive((wrap, W) => {
    const pad = { l: 26, r: 10, t: 12, b: 24 };
    const iw = W - pad.l - pad.r, ih = height - pad.t - pad.b;
    const slot = iw / days.length;
    const X = (i) => pad.l + slot * i + slot / 2;
    const Y = (v) => pad.t + ih - ((v - min) / (max - min)) * ih;
    const svg = s('svg', { viewBox: `0 0 ${W} ${height}`, width: W, height, role: 'img', 'aria-label': label });
    for (const v of [min, (min + max) / 2, max]) {
      svg.append(s('line', { class: 'gridline', x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v) }));
      const t = s('text', { class: 'axis', x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end' });
      t.textContent = fmtNum(v, 1);
      svg.append(t);
    }
    const r = days.length > 40 ? 2.5 : 4;
    days.forEach((d, i) => {
      const b = before[d], a = after[d];
      if (b != null && a != null) svg.append(s('line', { x1: X(i), x2: X(i), y1: Y(b), y2: Y(a), stroke: 'var(--s2)', 'stroke-width': Math.min(4, Math.max(1.5, slot / 4)), 'stroke-linecap': 'round', opacity: 0.45 }));
      if (b != null) svg.append(s('circle', { cx: X(i), cy: Y(b), r, fill: 'var(--s3)', stroke: 'var(--surface)', 'stroke-width': 1.5 }));
      if (a != null) svg.append(s('circle', { cx: X(i), cy: Y(a), r, fill: 'var(--s2)', stroke: 'var(--surface)', 'stroke-width': 1.5 }));
    });
    for (const i of xTicks(days)) {
      const t = s('text', { class: 'axis', x: X(i), y: height - 6, 'text-anchor': i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle' });
      t.textContent = fmtDayShort(days[i]);
      svg.append(t);
    }
    const hi = s('rect', { fill: 'var(--ink)', opacity: 0.06, y: pad.t, height: ih, width: slot, visibility: 'hidden', rx: 4 });
    svg.prepend(hi);
    wrap.append(svg);
    const tip = tooltip(wrap);
    pointerIndex(svg, days.map((_, i) => X(i)), (i) => {
      const d = days[i];
      hi.setAttribute('x', X(i) - slot / 2); hi.setAttribute('visibility', 'visible');
      const b = before[d], a = after[d];
      tip.show(X(i), Y(Math.max(b ?? min, a ?? min)), [
        h('div', null, h('b', null, fmtDayShort(d))),
        h('div', null, h('i', { class: 'sw', style: { background: 'var(--s3)' } }), 'до: ', h('b', null, b ?? '—')),
        h('div', null, h('i', { class: 'sw', style: { background: 'var(--s2)' } }), 'через час: ', h('b', null, a ?? '—')),
      ]);
    }, () => { hi.setAttribute('visibility', 'hidden'); tip.hide(); });
  }, height);
}
