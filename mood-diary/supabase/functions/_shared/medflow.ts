// Сообщения «таблеточного» сценария прямо в чате: оценить → выпить → через час оценить снова.
import { appButton, type Button, esc, scaleKeyboard } from './telegram.ts';
import { fmtTime } from './time.ts';
import type { User } from './core.ts';

export function medMetric(metrics: any[]) {
  return metrics.find((m) => m.context === 'med' && !m.archived && m.kind === 'scale') ?? null;
}

const snooze = (kind: string, day: string): Button => ({ text: '⏰ Через 30 мин', callback_data: `sz:${kind}:${day}:30` });

export function medPrompt(user: User, day: string, log: any, metric: any, headline = '') {
  const name = user.settings.meds.name ? ` (${esc(user.settings.meds.name)})` : '';
  const head = headline ? `${headline}\n\n` : '';
  const before = metric && log?.before_vals?.[metric.id];

  if (log?.taken_at) {
    return {
      text: `${head}✅ Таблетка${name} выпита в ${fmtTime(log.taken_at, user.tz)}` +
        (before != null ? `\n${esc(metric.name)} до: <b>${before}</b>` : '') +
        `\n\nЧерез ${user.settings.meds.after_min} мин спрошу, как ты 🐾`,
      buttons: [] as Button[][],
    };
  }
  if (metric && before == null) {
    return {
      text: `${head}<b>${esc(metric.name)} сейчас?</b>\n${Number(metric.min_value)} — ${esc(metric.min_label || 'минимум')}, ${Number(metric.max_value)} — ${esc(metric.max_label || 'максимум')}`,
      buttons: [
        ...scaleKeyboard(`mb:${day}`, Number(metric.min_value), Number(metric.max_value)),
        [appButton('📝 С заметкой', 'meds'), snooze('meds', day)],
      ],
    };
  }
  return {
    text: `${head}${metric ? `${esc(metric.name)} до: <b>${before}</b> ✓\n\n` : ''}Теперь выпей таблетку${name} и нажми кнопку 👇`,
    buttons: [
      [{ text: '✅ Выпила таблетку', callback_data: `mt:${day}` }],
      [appButton('📝 Добавить заметку', 'meds'), snooze('meds', day)],
    ],
  };
}

export function afterPrompt(user: User, day: string, log: any, metric: any, headline = '') {
  const head = headline ? `${headline}\n\n` : '';
  if (!metric) return { text: `${head}Как ты сейчас?`, buttons: [[appButton('Открыть', 'meds')]] };
  const before = log?.before_vals?.[metric.id];
  const after = log?.after_vals?.[metric.id];
  if (after != null) {
    const diff = before != null ? Number(after) - Number(before) : null;
    const word = diff == null ? '' : diff > 0 ? ` (+${diff})` : diff < 0 ? ` (${diff})` : ' (без изменений)';
    return {
      text: `${head}Записала: ${esc(metric.name.toLowerCase())} до <b>${before ?? '—'}</b> → после <b>${after}</b>${word}. Спасибо! 🐈`,
      buttons: [[appButton('📝 Добавить заметку', 'meds')]],
    };
  }
  return {
    text: `${head}<b>${esc(metric.name)} сейчас?</b>` + (before != null ? ` (до таблетки было ${before})` : ''),
    buttons: [
      ...scaleKeyboard(`ma:${day}`, Number(metric.min_value), Number(metric.max_value)),
      [appButton('📝 С заметкой', 'meds'), snooze('after_med', day)],
    ],
  };
}
