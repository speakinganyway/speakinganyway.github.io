// Настройки и пункты дневника по умолчанию.
// Набор пунктов собран по мотивам eMoods / Life Chart Method: у биполярного
// расстройства важно смотреть не только на настроение, но и на энергию,
// скорость мыслей, раздражительность и особенно на сон.

export const DEFAULT_SETTINGS = {
  diary: { enabled: true, time: '22:00', repeat_min: 15, max_nudges: 6 },
  meds: {
    enabled: true, time: '17:00', repeat_min: 10, max_nudges: 12, name: '',
    after_min: 60, after_repeat_min: 10, after_max: 6,
  },
  alerts: {
    enabled: false,      // слать ли близкому человеку
    notify_self: true,   // показывать ли сигнал самой себе в боте
    depression: true, mania: true, mixed: true, missed: true, crisis: true,
    missed_days: 3,
    cooldown_hours: 72,
  },
  ai: { enabled: true, weekday: 0, time: '20:00' },
};

export type Settings = typeof DEFAULT_SETTINGS;

function isObj(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

export function mergeSettings(saved: unknown): Settings {
  const out: any = structuredClone(DEFAULT_SETTINGS);
  if (!isObj(saved)) return out;
  for (const [section, vals] of Object.entries(saved)) {
    if (isObj(vals) && isObj(out[section])) {
      for (const [k, v] of Object.entries(vals)) {
        if (k in out[section] && typeof v === typeof out[section][k]) out[section][k] = v;
      }
    }
  }
  return out;
}

export const DEFAULT_METRICS = [
  { name: 'Настроение', emoji: '🌤', kind: 'scale', min_value: 1, max_value: 10, min_label: 'очень плохо', max_label: 'отлично', polarity: 'high', role: 'mood' },
  { name: 'Энергия', emoji: '⚡', kind: 'scale', min_value: 1, max_value: 10, min_label: 'нет сил', max_label: 'через край', polarity: 'mid', role: 'energy' },
  { name: 'Тревожность', emoji: '🫧', kind: 'scale', min_value: 1, max_value: 10, min_label: 'спокойно', max_label: 'очень тревожно', polarity: 'low', role: 'anxiety' },
  { name: 'Раздражительность', emoji: '🌶', kind: 'scale', min_value: 1, max_value: 10, min_label: 'мягкая', max_label: 'всё бесит', polarity: 'low', role: 'irritability' },
  { name: 'Скорость мыслей', emoji: '🌀', kind: 'scale', min_value: 1, max_value: 10, min_label: 'вязкие', max_label: 'скачут', polarity: 'mid', role: 'thoughts' },
  { name: 'Сон', emoji: '🌙', kind: 'number', min_value: 0, max_value: 16, step: 0.5, unit: 'ч', polarity: 'mid', role: 'sleep_hours' },
  { name: 'Качество сна', emoji: '🛏', kind: 'scale', min_value: 1, max_value: 10, min_label: 'ужасно', max_label: 'выспалась', polarity: 'high', role: 'sleep_quality' },
  { name: 'Мысли навредить себе', emoji: '🫶', kind: 'bool', min_value: 0, max_value: 1, polarity: 'low', role: 'crisis', archived: true },
  { name: 'Сонливость', emoji: '😴', kind: 'scale', min_value: 1, max_value: 10, min_label: 'бодрая', max_label: 'засыпаю', polarity: 'low', role: 'sleepiness', context: 'med' },
];

export const DEFAULT_TAGS = [
  { name: 'Прогулка', emoji: '🚶‍♀️', kind: 'event', role: '' },
  { name: 'Спорт', emoji: '🧘‍♀️', kind: 'event', role: '' },
  { name: 'Друзья', emoji: '👯‍♀️', kind: 'event', role: '' },
  { name: 'Работа', emoji: '💻', kind: 'event', role: '' },
  { name: 'Ссора', emoji: '⛈', kind: 'event', role: '' },
  { name: 'Обнимашки', emoji: '🤍', kind: 'event', role: '' },
  { name: 'Солнце', emoji: '☀️', kind: 'event', role: '' },
  { name: 'Кофе', emoji: '☕', kind: 'event', role: '' },
  { name: 'Алкоголь', emoji: '🍷', kind: 'event', role: '' },
  { name: 'Месячные', emoji: '🩸', kind: 'event', role: '' },
  { name: 'Болею', emoji: '🤒', kind: 'event', role: '' },
  { name: 'Поздно легла', emoji: '🦉', kind: 'event', role: '' },
  // «Тревожные звоночки»: признаки спада и подъёма
  { name: 'Плаксивость', emoji: '😢', kind: 'down', role: '' },
  { name: 'Ничего не радует', emoji: '🫥', kind: 'down', role: '' },
  { name: 'Апатия', emoji: '😶', kind: 'down', role: '' },
  { name: 'Нет сил встать', emoji: '🛌', kind: 'down', role: '' },
  { name: 'Не хочу никого видеть', emoji: '🚪', kind: 'down', role: '' },
  { name: 'Чувство вины', emoji: '🌧', kind: 'down', role: '' },
  { name: 'Нет аппетита', emoji: '🍽', kind: 'down', role: '' },
  { name: 'Заедаю', emoji: '🍫', kind: 'down', role: '' },
  { name: 'Не хочется существовать', emoji: '🕳', kind: 'down', role: 'crisis' },
  { name: 'Не хочется спать', emoji: '🌙', kind: 'up', role: '' },
  { name: 'Много трачу', emoji: '💸', kind: 'up', role: '' },
  { name: 'Куча планов', emoji: '🚀', kind: 'up', role: '' },
  { name: 'Говорю без остановки', emoji: '🗣', kind: 'up', role: '' },
  { name: 'Рискую', emoji: '🎢', kind: 'up', role: '' },
];
