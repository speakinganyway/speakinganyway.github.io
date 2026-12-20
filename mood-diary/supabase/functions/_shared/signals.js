// Ранние признаки смены фазы. Чистый модуль без DOM: работает и в браузере,
// и в edge-функциях (копия лежит в supabase/functions/_shared/signals.js —
// после правки этого файла запустите scripts/sync-shared.sh).
//
// Это не диагноз, а «датчик дыма»: правила взяты из того, как устроены
// mood-chart методики (NIMH Life Chart, eMoods) — смотрим на сочетание
// настроения, энергии, скорости мыслей, раздражительности и сна за 3 дня
// и на отклонение от собственной нормы за последние недели.

export const ROLES = {
  mood: 'Настроение',
  energy: 'Энергия',
  anxiety: 'Тревожность',
  irritability: 'Раздражительность',
  thoughts: 'Скорость мыслей',
  sleep_hours: 'Сон, часов',
  sleep_quality: 'Качество сна',
  sleepiness: 'Сонливость',
  crisis: 'Мысли навредить себе',
};

export function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function avg(xs) {
  const v = xs.filter((x) => x != null && !Number.isNaN(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

const round1 = (x) => Math.round(x * 10) / 10;

/** Нормализует значение шкалы в 0..1 */
export function norm(metric, value) {
  if (value == null) return null;
  const span = Number(metric.max_value) - Number(metric.min_value);
  if (!span) return null;
  return (Number(value) - Number(metric.min_value)) / span;
}

export const SIGNS_DOWN_PER_DAY = 5;   // столько признаков спада за день считается тяжёлым днём
export const SIGNS_DOWN_STREAK = 3;    // столько таких дней подряд — предупреждение

/**
 * @param {object} p
 * @param {Array} p.metrics  пункты дневника (с role)
 * @param {Array} p.entries  записи {day, vals}
 * @param {Array} [p.meds]   приёмы таблеток {day, taken_at}
 * @param {Array} [p.health] {day, sleep_hours}
 * @param {Array} [p.tags]   теги {id, kind: 'event'|'down'|'up', role} — «тревожные звоночки»
 * @param {string} p.today   локальная дата YYYY-MM-DD
 * @param {object} [p.settings]
 * @returns {Array<{kind, level, title, text, details}>}
 */
export function computeSignals({ metrics, entries, meds = [], health = [], tags = [], today, settings = {} }) {
  const byRole = {};
  for (const m of metrics) {
    if (m.role && !m.deleted_at && !byRole[m.role]) byRole[m.role] = m;
  }
  const entryByDay = new Map(entries.filter((e) => !e.deleted_at).map((e) => [e.day, e]));
  const healthByDay = new Map(health.map((h) => [h.day, h]));

  const val = (role, day, normalized = true) => {
    const m = byRole[role];
    const e = entryByDay.get(day);
    if (m && e && e.vals && e.vals[m.id] != null) {
      return normalized && m.kind === 'scale' ? norm(m, e.vals[m.id]) : Number(e.vals[m.id]);
    }
    if (role === 'sleep_hours') {
      const h = healthByDay.get(day);
      if (h && h.sleep_hours != null) return Number(h.sleep_hours);
    }
    return null;
  };

  // последние 3 заполненных дня среди последних 4 календарных
  const recentDays = [];
  for (let i = 0; i < 4 && recentDays.length < 3; i++) {
    const d = addDays(today, -i);
    if (entryByDay.has(d) && Object.keys(entryByDay.get(d).vals || {}).length) recentDays.push(d);
  }

  const out = [];
  const push = (kind, level, title, text, details = {}) => out.push({ kind, level, title, text, details });
  const scaleOf = (role) => {
    const m = byRole[role];
    return m ? `${Number(m.min_value)}–${Number(m.max_value)}` : '';
  };
  const raw = (role, n) => {
    const m = byRole[role];
    if (!m || n == null) return null;
    return round1(Number(m.min_value) + n * (Number(m.max_value) - Number(m.min_value)));
  };

  // признаки («тревожные звоночки»), отмеченные в записи дня
  const liveTags = tags.filter((t) => !t.deleted_at);
  const downIds = new Set(liveTags.filter((t) => t.kind === 'down').map((t) => t.id));
  const crisisTagIds = new Set(liveTags.filter((t) => t.role === 'crisis').map((t) => t.id));
  const tagIdsOf = (day) => entryByDay.get(day)?.tag_ids ?? [];
  const downCount = (day) => tagIdsOf(day).filter((id) => downIds.has(id)).length;

  // ── кризис: самое важное, проверяем первым ──
  for (const d of [today, addDays(today, -1)]) {
    const v = byRole.crisis ? val('crisis', d, false) : null;
    if (v != null && Number(v) > 0) {
      push('crisis', 'alert', 'Тяжёлые мысли',
        'Ты отметила мысли навредить себе. Пожалуйста, не оставайся с этим одна: напиши или позвони близкому, врачу. Экстренная помощь — 112.',
        { day: d });
      break;
    }
    if (tagIdsOf(d).some((id) => crisisTagIds.has(id))) {
      push('crisis', 'alert', 'Тяжёлые мысли',
        'Ты отметила, что не хочется существовать. Пожалуйста, не оставайся с этим одна: напиши или позвони близкому, врачу. Экстренная помощь — 112.',
        { day: d, source: 'sign' });
      break;
    }
  }

  if (recentDays.length >= 2) {
    const moods = recentDays.map((d) => val('mood', d));
    const energies = recentDays.map((d) => val('energy', d));
    const thoughts = recentDays.map((d) => val('thoughts', d));
    const irrit = recentDays.map((d) => val('irritability', d));
    const anx = recentDays.map((d) => val('anxiety', d));
    const sleeps = recentDays.map((d) => val('sleep_hours', d, false));
    const moodAvg = avg(moods);
    const energyAvg = avg(energies);

    // ── депрессивные признаки ──
    if (moodAvg != null) {
      const details = { mood: raw('mood', moodAvg), scale: scaleOf('mood'), days: recentDays.length };
      if (moodAvg <= 0.28 || (moodAvg <= 0.39 && energyAvg != null && energyAvg <= 0.3)) {
        push('depression', 'alert', 'Похоже на спад',
          `Последние ${recentDays.length} дня настроение очень низкое (в среднем ${details.mood} по шкале ${details.scale})` +
          (energyAvg != null && energyAvg <= 0.3 ? ', и сил почти нет' : '') + '.', details);
      } else if (moodAvg <= 0.39) {
        push('depression', 'watch', 'Настроение проседает',
          `В среднем ${details.mood} за последние дни. Береги себя и отмечай, что помогает.`, details);
      }
    }

    // ── смешанное состояние: низкое настроение + ускорение/взвинченность ──
    const mixedDays = recentDays.filter((d, i) => {
      const mo = moods[i], en = energies[i], th = thoughts[i], ir = irrit[i], an = anx[i];
      return mo != null && mo <= 0.33 && ((en != null && en >= 0.67) || (th != null && th >= 0.67) ||
        (ir != null && ir >= 0.78 && an != null && an >= 0.78));
    }).length;
    if (mixedDays >= 2) {
      push('mixed', 'alert', 'Смешанное состояние',
        'Несколько дней подряд настроение низкое, но внутри — ускорение, взвинченность или раздражение. Это стоит обсудить с врачом.',
        { days: mixedDays });
    }

    // ── (гипо)маниакальные признаки ──
    const highDays = recentDays.filter((d, i) =>
      (energies[i] != null && energies[i] >= 0.78) ||
      (thoughts[i] != null && thoughts[i] >= 0.78) ||
      (moods[i] != null && moods[i] >= 0.89)).length;
    const baselineSleep = avg(Array.from({ length: 21 }, (_, i) => val('sleep_hours', addDays(today, -4 - i), false)));
    const recentSleep = avg(sleeps);
    const shortSleep = sleeps.some((s) => s != null && s <= 5) ||
      (baselineSleep != null && recentSleep != null && recentSleep <= baselineSleep - 1.5);
    const irritAvg = avg(irrit);
    if (highDays >= 2 && shortSleep && mixedDays < 2) {
      push('mania', 'alert', 'Похоже на подъём',
        'Несколько дней много энергии или быстрые мысли, а сна стало меньше' +
        (recentSleep != null ? ` (в среднем ${round1(recentSleep)} ч)` : '') + '. Так часто начинается гипомания.',
        { highDays, sleep: recentSleep != null ? round1(recentSleep) : null });
    } else if (highDays >= 2 || (shortSleep && irritAvg != null && irritAvg >= 0.67)) {
      push('mania', 'watch', 'Много энергии',
        'Энергии или мыслей больше обычного. Последи за сном и не бери на себя слишком много.',
        { highDays });
    }

    // ── сон резко изменился ──
    if (baselineSleep != null && recentSleep != null && Math.abs(recentSleep - baselineSleep) >= 2 &&
      !out.some((s) => s.kind === 'mania' && s.level === 'alert')) {
      const more = recentSleep > baselineSleep;
      push('sleep', 'watch', more ? 'Спишь заметно больше' : 'Спишь заметно меньше',
        `Последние ночи ~${round1(recentSleep)} ч, а обычно ~${round1(baselineSleep)} ч.`,
        { recent: round1(recentSleep), baseline: round1(baselineSleep) });
    }
  }

  // ── много признаков спада несколько дней подряд ──
  // серия может заканчиваться сегодня или вчера (если сегодня ещё не заполнено)
  if (downIds.size) {
    for (const end of [today, addDays(today, -1)]) {
      const streak = Array.from({ length: SIGNS_DOWN_STREAK }, (_, i) => addDays(end, -i));
      const counts = streak.map(downCount);
      if (counts.every((n) => n >= SIGNS_DOWN_PER_DAY)) {
        const i = out.findIndex((s) => s.kind === 'depression');
        if (i < 0 || out[i].level !== 'alert') {
          if (i >= 0) out.splice(i, 1);
          push('depression', 'alert', 'Похоже на спад',
            `${SIGNS_DOWN_STREAK} дня подряд отмечено много признаков спада (${counts.slice().reverse().join(', ')}). ` +
            'Береги себя и расскажи врачу и близким, как ты.',
            { source: 'signs', days: SIGNS_DOWN_STREAK, counts: counts.slice().reverse() });
        }
        break;
      }
    }
  }

  // ── настроение за неделю ниже собственной нормы ──
  if (byRole.mood) {
    const last7 = Array.from({ length: 7 }, (_, i) => val('mood', addDays(today, -i))).filter((x) => x != null);
    const prev21 = Array.from({ length: 21 }, (_, i) => val('mood', addDays(today, -7 - i))).filter((x) => x != null);
    if (last7.length >= 4 && prev21.length >= 7) {
      const drop = avg(prev21) - avg(last7);
      if (drop >= 0.25 && !out.some((s) => s.kind === 'depression')) {
        push('drop', 'watch', 'Неделя тяжелее обычного',
          `Настроение за неделю в среднем ${raw('mood', avg(last7))}, а раньше было ${raw('mood', avg(prev21))}.`,
          { last: raw('mood', avg(last7)), before: raw('mood', avg(prev21)) });
      }
    }
  }

  // ── пропуски дневника ──
  const missedLimit = Number(settings?.alerts?.missed_days ?? 3);
  const hadBefore = entries.some((e) => !e.deleted_at && e.day < addDays(today, -missedLimit));
  if (hadBefore) {
    let missed = 0;
    for (let i = 1; i <= missedLimit; i++) if (!entryByDay.has(addDays(today, -i))) missed++;
    if (missed >= missedLimit) {
      push('missed', 'alert', 'Дневник молчит',
        `${missedLimit} дня подряд нет записей. Иногда это знак, что стало тяжело.`, { days: missedLimit });
    }
  }

  // ── пропуски таблеток ──
  if (settings?.meds?.enabled !== false && meds.length) {
    const medByDay = new Map(meds.filter((m) => !m.deleted_at).map((m) => [m.day, m]));
    const firstDay = meds.map((m) => m.day).sort()[0];
    let missedMeds = 0, checked = 0;
    for (let i = 1; i <= 3; i++) {
      const d = addDays(today, -i);
      if (d < firstDay) continue;
      checked++;
      if (!medByDay.get(d)?.taken_at) missedMeds++;
    }
    if (checked >= 2 && missedMeds >= 2) {
      push('meds_missed', 'watch', 'Таблетки пропущены',
        `За последние ${checked} дня таблетка не отмечена ${missedMeds} раза.`, { missed: missedMeds });
    }
  }

  return out;
}
