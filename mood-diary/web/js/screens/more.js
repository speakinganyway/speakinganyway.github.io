// «Ещё»: напоминания, пункты, события, близкий человек, Apple Health, нейросеть, корзина, экспорт.
import { h, icon, toast, clear, openSheet, closeSheet, fmtDayShort, confirmBox, plural } from '../ui.js';
import { switchInput, emojiPicker, segmented } from '../controls.js';
import { call, demo, healthUrl } from '../api.js';
import { copyText, openTgLink, haptic } from '../tg.js';
import { catEl } from '../cats.js';
import { reloadBase } from '../app.js';

const item = ({ ico, emoji, title, sub, onclick, right, cls }) => h(onclick ? 'button' : 'div', { type: onclick ? 'button' : null, class: `list-item ${cls ?? ''}`, onclick },
  h('span', { class: 'li-ico', 'aria-hidden': 'true' }, emoji ?? icon(ico)),
  h('span', { class: 'li-text' }, h('b', null, title), sub ? h('small', null, sub) : null),
  right ?? (onclick ? icon('chev', { class: 'chev' }) : null));

const page = (title, sub, ...content) => h('div', { class: 'screen' },
  h('h1', { class: 'page-title' }, title), sub ? h('p', { class: 'page-sub' }, sub) : null, ...content);

async function saveSettings(S, patch, extra = {}) {
  const res = await call('settings.save', { settings: patch, ...extra });
  S.user.settings = res.settings;
  if (res.tz) S.user.tz = res.tz;
  if ('paused_until' in res) S.user.paused_until = res.paused_until;
  return res;
}

export async function render(ctx) {
  const sub = ctx.name.split('/')[1] || '';
  const fn = { '': home, reminders, metrics, metric: metricEdit, tags, signs, trusted, health, ai, trash, about }[sub] ?? home;
  return await fn(ctx);
}

// ───────────── главное меню ─────────────
function home({ S, go }) {
  const s = S.user.settings;
  const open = (n) => () => go('more/' + n, {}, { sub: true });
  const paused = S.user.paused_until && S.user.paused_until >= (S.now?.day ?? S.today);
  return {
    el: page('Ещё', null,
      demo ? h('span', { class: 'demo-pill' }, 'Демо-режим · данные тестовые') : null,
      h('div', { class: 'list' },
        item({ ico: 'bell', title: 'Напоминания', sub: paused ? 'На паузе до конца дня' : `Таблетка ${s.meds.enabled ? s.meds.time : 'выкл'} · дневник ${s.diary.enabled ? s.diary.time : 'выкл'}`, onclick: open('reminders') }),
        item({ ico: 'list', title: 'Пункты дневника', sub: 'Шкалы, числа, да/нет — добавить и настроить', onclick: open('metrics') }),
        item({ ico: 'tag', title: 'События', sub: 'Прогулка, ссора, кофе… — для поиска закономерностей', onclick: open('tags') }),
        item({ ico: 'tag', title: 'Тревожные звоночки', sub: 'Признаки спада и подъёма — отмечать и замечать вовремя', onclick: open('signs') }),
      ),
      h('div', { class: 'list' },
        item({ ico: 'heart', title: 'Близкий человек', sub: S.user.trusted ? `${S.user.trusted.first_name ?? 'Подключён'} · сигналы ${s.alerts.enabled ? 'включены' : 'выключены'}` : 'Сообщить, если всё совсем непросто', onclick: open('trusted') }),
        item({ ico: 'steps', title: 'Apple Health', sub: S.health_last ? `Последние данные: ${fmtDayShort(S.health_last.day)}` : 'Шаги и сон с iPhone', onclick: open('health') }),
        item({ ico: 'spark', title: 'Разбор нейросетью', sub: s.ai.enabled ? 'Раз в неделю' : 'Выключен', onclick: open('ai') }),
      ),
      h('div', { class: 'list' },
        item({ ico: 'download', title: 'Выгрузить в таблицу', sub: 'CSV-файл придёт в чат с ботом — можно показать врачу', onclick: async () => {
          try { await call('export'); toast(demo ? 'В демо-режиме файл не отправляется' : 'Отправила файл в чат 📎'); } catch (e) { toast(e.message, { error: true }); }
        } }),
        item({ ico: 'trash', title: 'Корзина', sub: 'Удалённое хранится 30 дней', onclick: open('trash') }),
        item({ ico: 'info', title: 'Как это устроено', sub: 'Данные, приватность, советы', onclick: open('about') }),
      ),
      h('p', { class: 'tiny muted center', style: { marginTop: '6px' } }, `Часовой пояс: ${S.user.tz}`),
    ),
  };
}

// ───────────── напоминания ─────────────
function reminders({ S, primary, back }) {
  const s = structuredClone(S.user.settings);
  const timeField = (label, obj, key) => {
    const inp = h('input', { type: 'time', class: 'input', value: obj[key], 'aria-label': label });
    inp.addEventListener('change', () => { obj[key] = inp.value; });
    return h('label', { class: 'field' }, h('span', null, label), inp);
  };
  const numSelect = (label, obj, key, options, unit) => {
    const sel = h('select', { class: 'input', 'aria-label': label }, options.map((o) => h('option', { value: String(o), selected: obj[key] === o }, `${o} ${unit}`)));
    sel.addEventListener('change', () => { obj[key] = Number(sel.value); });
    return h('label', { class: 'field' }, h('span', null, label), sel);
  };
  const nameInput = h('input', { class: 'input', value: s.meds.name, placeholder: 'например, Ламотриджин', maxlength: '60' });
  nameInput.addEventListener('input', () => { s.meds.name = nameInput.value; });

  const today = S.now?.day ?? S.today;
  const paused = S.user.paused_until && S.user.paused_until >= today;
  const bar = primary('Сохранить', async () => {
    await saveSettings(S, s);
    haptic('success');
    toast('Сохранено ✨');
    back();
  });

  return {
    el: page('Напоминания', 'Если не отметишь сразу — бот будет мягко напоминать с выбранным интервалом.',
      h('section', { class: 'card stack' },
        h('div', { class: 'row' }, h('span', { class: 'metric-emoji' }, '💊'), h('h2', { class: 'grow' }, 'Таблетка'), switchInput(s.meds.enabled, (v) => { s.meds.enabled = v; }, 'Напоминать о таблетке')),
        h('div', { class: 'field-row' }, timeField('Время', s.meds, 'time'), numSelect('Повторять каждые', s.meds, 'repeat_min', [5, 10, 15, 20, 30], 'мин')),
        h('div', { class: 'field-row' },
          numSelect('Спросить «как ты» через', s.meds, 'after_min', [30, 45, 60, 90, 120], 'мин'),
          numSelect('Максимум повторов', s.meds, 'max_nudges', [3, 6, 9, 12, 18], 'раз')),
        h('label', { class: 'field' }, h('span', null, 'Название (необязательно)'), nameInput)),
      h('section', { class: 'card stack' },
        h('div', { class: 'row' }, h('span', { class: 'metric-emoji' }, '📖'), h('h2', { class: 'grow' }, 'Дневник'), switchInput(s.diary.enabled, (v) => { s.diary.enabled = v; }, 'Напоминать о дневнике')),
        h('div', { class: 'field-row' }, timeField('Время', s.diary, 'time'), numSelect('Повторять каждые', s.diary, 'repeat_min', [10, 15, 20, 30, 45, 60], 'мин')),
        numSelect('Максимум повторов', s.diary, 'max_nudges', [1, 3, 4, 6, 8], 'раз')),
      h('section', { class: 'card stack' },
        h('h2', null, 'Пауза'),
        h('p', { class: 'small muted' }, paused ? 'Сегодня напоминаний не будет. Завтра всё вернётся.' : 'Плохой день или отпуск? Можно выключить напоминания до конца дня. В чате — команда /pause.'),
        h('button', {
          class: 'btn secondary', type: 'button', onclick: async () => {
            await saveSettings(S, {}, { paused_until: paused ? null : today });
            toast(paused ? 'Напоминания включены' : 'Пауза до конца дня ⏸');
            back();
          },
        }, paused ? 'Снять паузу' : 'Пауза до конца дня')),
      bar),
    primaryEl: bar,
  };
}

// ───────────── пункты дневника ─────────────
function metrics({ S, go, refresh }) {
  const list = (ctx) => S.metrics.filter((m) => m.context === ctx);
  const move = async (ctx, i, dir) => {
    const arr = list(ctx);
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    const others = S.metrics.filter((m) => m.context !== ctx);
    S.metrics = ctx === 'daily' ? [...arr, ...others] : [...others, ...arr];
    S.metrics.forEach((m, k) => { m.sort = k; });
    haptic('select');
    refresh();
    try { await call('metric.reorder', { ids: S.metrics.map((m) => m.id) }); } catch (e) { toast(e.message, { error: true }); }
  };
  const section = (ctx, title, hint) => {
    const arr = list(ctx);
    const box = h('div', { class: 'list' });
    arr.forEach((m, i) => {
      const kind = m.kind === 'scale' ? `шкала ${m.min_value}–${m.max_value}` : m.kind === 'number' ? `число${m.unit ? ', ' + m.unit : ''}` : 'да / нет';
      box.append(h('div', { class: `list-item${m.archived ? ' archived' : ''}` },
        h('span', { class: 'li-ico', 'aria-hidden': 'true' }, m.emoji || '•'),
        h('button', { type: 'button', class: 'li-text', style: { border: 0, background: 'none', textAlign: 'left', padding: 0 }, onclick: () => go('more/metric', { id: m.id }, { sub: true }) },
          h('b', null, m.name), h('small', null, m.archived ? `скрыт · ${kind}` : kind)),
        h('div', { class: 'mini-actions' },
          h('button', { type: 'button', 'aria-label': 'Выше', disabled: i === 0, onclick: () => move(ctx, i, -1) }, icon('up')),
          h('button', { type: 'button', 'aria-label': 'Ниже', disabled: i === arr.length - 1, onclick: () => move(ctx, i, 1) }, icon('down')))));
    });
    box.append(item({ ico: 'plus', title: 'Добавить пункт', onclick: () => go('more/metric', { context: ctx }, { sub: true }) }));
    return [h('p', { class: 'section-label' }, title), hint ? h('p', { class: 'small muted', style: { padding: '0 4px' } }, hint) : null, box];
  };
  return {
    el: page('Пункты дневника', 'Нажми на пункт, чтобы изменить его, скрыть или удалить.',
      section('daily', 'Каждый вечер'),
      section('med', 'До и после таблетки', 'Первый пункт-шкала можно отмечать прямо кнопками в чате.')),
  };
}

const ROLE_OPTIONS = [
  ['', 'Другое'], ['mood', 'Настроение'], ['energy', 'Энергия'], ['anxiety', 'Тревожность'], ['irritability', 'Раздражительность'],
  ['thoughts', 'Скорость мыслей'], ['sleep_hours', 'Сон, часов'], ['sleep_quality', 'Качество сна'], ['sleepiness', 'Сонливость'], ['crisis', 'Тяжёлые мысли'],
];

function metricEdit({ params, S, back, primary }) {
  const existing = params.id ? S.metrics.find((m) => m.id === params.id) : null;
  const m = existing ? structuredClone(existing) : {
    name: '', emoji: '', kind: 'scale', min_value: 1, max_value: 10, step: 1, min_label: '', max_label: '', unit: '',
    polarity: 'high', role: '', context: params.context || 'daily', archived: false,
  };
  const kindBox = h('div', { class: 'stack' });
  const input = (label, key, attrs = {}) => {
    const inp = h('input', { class: 'input', value: m[key] ?? '', ...attrs });
    inp.addEventListener('input', () => { m[key] = attrs.inputmode ? Number(inp.value.replace(',', '.')) : inp.value; });
    return h('label', { class: 'field' }, h('span', null, label), inp);
  };
  const paintKind = () => {
    clear(kindBox);
    if (m.kind === 'scale') {
      kindBox.append(
        h('div', { class: 'field-row' }, input('От', 'min_value', { inputmode: 'numeric' }), input('До', 'max_value', { inputmode: 'numeric' })),
        h('div', { class: 'field-row' }, input('Подпись слева', 'min_label', { placeholder: 'очень плохо', maxlength: '40' }), input('Подпись справа', 'max_label', { placeholder: 'отлично', maxlength: '40' })));
    } else if (m.kind === 'number') {
      kindBox.append(
        h('div', { class: 'field-row' }, input('Минимум', 'min_value', { inputmode: 'decimal' }), input('Максимум', 'max_value', { inputmode: 'decimal' })),
        h('div', { class: 'field-row' }, input('Шаг кнопок ±', 'step', { inputmode: 'decimal' }), input('Единица', 'unit', { placeholder: 'ч, стаканов…', maxlength: '12' })));
    }
  };
  paintKind();
  const kindSeg = segmented([['scale', 'Шкала'], ['number', 'Число'], ['bool', 'Да / нет']], m.kind, (k) => {
    m.kind = k;
    if (k === 'scale') Object.assign(m, { min_value: 1, max_value: 10, step: 1 });
    if (k === 'number') Object.assign(m, { min_value: 0, max_value: 24, step: 0.5 });
    paintKind();
  }, 'Тип');
  const polSel = h('select', { class: 'input' }, [['high', 'Чем больше, тем лучше'], ['low', 'Чем меньше, тем лучше'], ['mid', 'Лучше всего — середина'], ['none', 'Не оцениваю']]
    .map(([v, t]) => h('option', { value: v, selected: m.polarity === v }, t)));
  polSel.addEventListener('change', () => { m.polarity = polSel.value; });
  const roleSel = h('select', { class: 'input' }, ROLE_OPTIONS.map(([v, t]) => h('option', { value: v, selected: m.role === v }, t)));
  roleSel.addEventListener('change', () => { m.role = roleSel.value; });

  const bar = primary(existing ? 'Сохранить' : 'Добавить пункт', async () => {
    if (!String(m.name).trim()) return toast('Напиши название', { error: true });
    try {
      await call('metric.save', { metric: m });
      await reloadBase();
      haptic('success');
      toast('Сохранено ✨');
      back();
    } catch (e) { toast(e.message, { error: true }); }
  });

  return {
    el: page(existing ? 'Пункт дневника' : 'Новый пункт', null,
      h('section', { class: 'card stack' },
        input('Название', 'name', { placeholder: 'например, Аппетит', maxlength: '60' }),
        h('div', { class: 'field' }, h('span', null, 'Значок'), emojiPicker(m.emoji, (e) => { m.emoji = e; })),
        h('div', { class: 'field' }, h('span', null, 'Как отмечать'), kindSeg),
        kindBox),
      h('section', { class: 'card stack' },
        h('label', { class: 'field' }, h('span', null, 'Что считается хорошим'), polSel),
        h('label', { class: 'field' }, h('span', null, 'Смысл для анализа фаз'), roleSel),
        h('p', { class: 'tiny muted' }, 'По «смыслу» бот понимает, какие пункты смотреть, чтобы заметить спад или подъём. Если сомневаешься — «Другое».'),
        h('div', { class: 'row' }, h('span', { class: 'grow bold' }, 'Скрыть из дневника'), switchInput(m.archived, (v) => { m.archived = v; }, 'Скрыть')),
        h('p', { class: 'tiny muted' }, 'Скрытый пункт не показывается при заполнении, но вся его история остаётся.')),
      bar,
      existing ? h('button', {
        class: 'btn danger block', type: 'button', onclick: async () => {
          if (!(await confirmBox(`Удалить «${m.name}»? Он полежит в корзине 30 дней, записи не пропадут.`))) return;
          await call('metric.delete', { id: m.id });
          await reloadBase();
          toast('Пункт в корзине');
          back();
        },
      }, icon('trash'), 'Удалить пункт') : null),
    primaryEl: bar,
  };
}

// ───────────── события и тревожные звоночки (теги) ─────────────
const KIND_TEXT = {
  event: { one: 'Событие', add: 'Добавить событие', fresh: 'Новое событие', trash: 'Событие в корзине' },
  down: { one: 'Признак спада', add: 'Добавить признак спада', fresh: 'Новый признак спада', trash: 'Признак в корзине' },
  up: { one: 'Признак подъёма', add: 'Добавить признак подъёма', fresh: 'Новый признак подъёма', trash: 'Признак в корзине' },
};

function tagList(S, refresh, kind) {
  const txt = KIND_TEXT[kind];
  const edit = (t) => {
    let emoji = t?.emoji ?? '';
    openSheet((close) => {
      const inp = h('input', { class: 'input', value: t?.name ?? '', placeholder: 'Название', maxlength: '40', enterkeyhint: 'done' });
      const submit = async () => {
        if (!inp.value.trim()) return toast('Напиши название', { error: true });
        try {
          await call('tag.save', { tag: { id: t?.id, name: inp.value.trim(), emoji, kind } });
          await reloadBase();
          close();
          refresh();
        } catch (e) { toast(e.message, { error: true }); }
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      return h('div', { class: 'stack' }, h('h2', null, t ? txt.one : txt.fresh),
        t?.role === 'crisis' ? h('p', { class: 'small muted' }, 'Это кризисный признак: если его отметить, бот сразу бережно напишет тебе и близкому (если он подключён).') : null,
        h('label', { class: 'field' }, h('span', null, 'Название'), inp),
        h('div', { class: 'field' }, h('span', null, 'Значок'), emojiPicker(emoji, (e) => { emoji = e; })),
        h('button', { class: 'btn block', onclick: submit }, 'Сохранить'),
        t ? h('button', {
          class: 'btn danger block', onclick: async () => {
            await call('tag.delete', { id: t.id });
            await reloadBase();
            close();
            toast(txt.trash);
            refresh();
          },
        }, 'Удалить') : null);
    });
  };
  const box = h('div', { class: 'list' });
  for (const t of S.tags.filter((x) => (x.kind ?? 'event') === kind)) {
    box.append(item({ emoji: t.emoji || '•', title: t.name, sub: t.role === 'crisis' ? 'кризисный признак' : undefined, onclick: () => edit(t) }));
  }
  box.append(item({ ico: 'plus', title: txt.add, onclick: () => edit(null) }));
  return box;
}

function tags({ S, refresh }) {
  return { el: page('События', 'Отмечай их в дневнике — со временем станет видно, что поднимает настроение, а что выбивает.', tagList(S, refresh, 'event')) };
}

function signs({ S, refresh }) {
  return {
    el: page('Тревожные звоночки', 'Признаки, которые ты замечаешь в себе. Если признаков спада 5 и больше три дня подряд, бот напишет тебе и близкому (если он подключён).',
      h('p', { class: 'bold', style: { margin: '6px 0 8px' } }, 'Спад'), tagList(S, refresh, 'down'),
      h('p', { class: 'bold', style: { margin: '16px 0 8px' } }, 'Подъём'), tagList(S, refresh, 'up')),
  };
}

// ───────────── близкий человек ─────────────
function trusted({ S, refresh }) {
  const a = structuredClone(S.user.settings.alerts);
  const t = S.user.trusted;
  const persist = async () => { await saveSettings(S, { alerts: a }); toast('Сохранено ✨'); };
  const tog = (label, key, hint) => h('div', { class: 'row', style: { padding: '6px 0' } },
    h('div', { class: 'grow' }, h('p', { class: 'bold' }, label), hint ? h('p', { class: 'tiny muted' }, hint) : null),
    switchInput(a[key], (v) => { a[key] = v; persist(); }, label));

  const invite = async () => {
    try {
      const { link } = await call('trust.invite');
      if (!link) return toast('Не получилось создать ссылку', { error: true });
      openSheet(() => h('div', { class: 'stack' }, h('h2', null, 'Ссылка-приглашение'),
        h('p', { class: 'small' }, 'Отправь её мужу (или другому близкому). Он откроет бота — и будет подключён. Ссылка одноразовая.'),
        h('div', { class: 'code-box' }, link),
        h('button', { class: 'btn block', onclick: () => openTgLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('Подключись к моему дневнику настроения 🤍')}`) }, 'Отправить в Telegram'),
        h('button', { class: 'btn secondary block', onclick: async () => { await copyText(link); toast('Скопировано'); } }, icon('copy'), 'Скопировать')));
    } catch (e) { toast(e.message, { error: true }); }
  };

  return {
    el: page('Близкий человек', 'Если в дневнике появятся тревожные признаки, бот мягко напишет ему. Сами записи и заметки он не видит.',
      h('section', { class: 'card stack' },
        t ? h('div', { class: 'row' }, h('span', { class: 'li-ico' }, '🤍'), h('div', { class: 'grow' }, h('b', null, t.first_name ?? 'Подключён'), t.username ? h('p', { class: 'tiny muted' }, '@' + t.username) : null),
          h('button', {
            class: 'btn ghost small', onclick: async () => {
              if (!(await confirmBox('Отключить близкого человека? Он перестанет получать сигналы.'))) return;
              await call('trust.remove'); await reloadBase(); refresh();
            },
          }, 'Отключить'))
          : h('div', { class: 'stack' }, h('p', { class: 'small' }, 'Пока никто не подключён.'), h('button', { class: 'btn block', onclick: invite }, 'Пригласить')),
        t ? h('button', { class: 'link small', type: 'button', onclick: invite }, 'Пригласить другого человека') : null),
      h('section', { class: 'card' },
        tog('Сообщать близкому', 'enabled', 'Главный выключатель. Без него — сигналы видишь только ты.'),
        tog('Писать и мне', 'notify_self', 'Бот расскажет тебе, что заметил.'),
        h('div', { style: { borderTop: '1px solid var(--line)', margin: '8px 0' } }),
        tog('Признаки спада', 'depression', 'Несколько дней очень низкое настроение.'),
        tog('Признаки подъёма', 'mania', 'Много энергии и быстрые мысли при меньшем сне.'),
        tog('Смешанное состояние', 'mixed', 'Низкое настроение вместе с ускорением или взвинченностью.'),
        tog('Дневник молчит', 'missed', '3 дня подряд без записей.'),
        tog('Тяжёлые мысли', 'crisis', 'Если включён пункт «Мысли навредить себе» и отмечено «да».')),
      h('p', { class: 'tiny muted', style: { padding: '0 4px' } }, 'Одинаковые сигналы — не чаще раза в 3 дня. Это не диагноз, а «датчик дыма»: повод спросить, как ты, и поддержать.')),
  };
}

// ───────────── Apple Health ─────────────
function health({ S, refresh }) {
  const url = healthUrl();
  const token = S.user.health_token;
  const full = `${url}?token=${token}`;
  return {
    el: page('Apple Health', 'Приложение не может напрямую читать Здоровье, но это умеют «Быстрые команды» на iPhone: раз в день они отправят шаги и сон.',
      S.health_last ? h('div', { class: 'calm' }, catEl('happy'), h('span', null, `Данные приходят. Последние — за ${fmtDayShort(S.health_last.day)}.`)) : null,
      h('section', { class: 'card stack' },
        h('h2', null, 'Твой личный адрес'),
        h('div', { class: 'code-box' }, full),
        h('div', { class: 'row' },
          h('button', { class: 'btn secondary small grow', onclick: async () => { await copyText(full); toast('Скопировано'); } }, icon('copy'), 'Скопировать'),
          h('button', {
            class: 'btn ghost small', onclick: async () => {
              if (!(await confirmBox('Сделать новый адрес? Старый перестанет работать, команду придётся обновить.'))) return;
              const r = await call('health.rotate'); S.user.health_token = r.health_token; refresh();
            },
          }, 'Новый адрес')),
        h('p', { class: 'tiny muted' }, 'Никому не показывай этот адрес — по нему можно записать данные в твой дневник.')),
      h('section', { class: 'card stack' },
        h('h2', null, 'Как настроить (5 минут)'),
        h('ol', { class: 'howto small' },
          h('li', null, 'Открой «Быстрые команды» → «Автоматизация» → «+» → «Время суток». Поставь 21:30, «Ежедневно», «Запускать сразу».'),
          h('li', null, 'Добавь действие «Найти образцы здоровья»: тип «Шаги», дата «Сегодня». Затем «Статистика образцов здоровья» → «Сумма».'),
          h('li', null, 'Добавь ещё «Найти образцы здоровья»: тип «Анализ сна», дата «Последний 1 день», затем «Статистика» → «Сумма» и переведи в часы (действие «Вычислить» ÷ 3600, если команда вернула секунды).'),
          h('li', null, 'Добавь «Получить содержимое URL»: адрес — скопированный выше, метод POST, тело запроса JSON: steps = сумма шагов, sleep_hours = часы сна.'),
          h('li', null, 'Нажми ▶︎ один раз для проверки — здесь появится «Данные приходят».')),
        h('p', { class: 'tiny muted' }, 'Числа можно присылать в любом виде: «8 532», «7,5», в минутах или секундах сна — сервер разберётся. Здоровье недоступно, пока iPhone заблокирован, поэтому выбирай время, когда телефон обычно в руках.')),
    ),
  };
}

// ───────────── нейросеть ─────────────
function ai({ S }) {
  const s = structuredClone(S.user.settings.ai);
  const persist = async () => { await saveSettings(S, { ai: s }); toast('Сохранено ✨'); };
  const wd = h('select', { class: 'input' }, [[1, 'понедельник'], [2, 'вторник'], [3, 'среда'], [4, 'четверг'], [5, 'пятница'], [6, 'суббота'], [0, 'воскресенье']]
    .map(([v, t]) => h('option', { value: String(v), selected: s.weekday === v }, t)));
  wd.addEventListener('change', () => { s.weekday = Number(wd.value); persist(); });
  const tm = h('input', { type: 'time', class: 'input', value: s.time });
  tm.addEventListener('change', () => { s.time = tm.value; persist(); });
  return {
    el: page('Разбор нейросетью', 'Раз в неделю Claude смотрит на записи за 4 недели и рассказывает, что помогает, что выбивает, как действует таблетка и что поменялось.',
      h('section', { class: 'card stack' },
        h('div', { class: 'row' }, h('span', { class: 'grow bold' }, 'Еженедельный разбор'), switchInput(s.enabled, (v) => { s.enabled = v; persist(); }, 'Еженедельный разбор')),
        h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', null, 'День'), wd), h('label', { class: 'field' }, h('span', null, 'Время'), tm)),
        h('button', {
          class: 'btn secondary block', onclick: async (ev) => {
            ev.currentTarget.disabled = true;
            try { const r = await call('insight.generate'); toast(r.message ?? 'Готовлю разбор'); } catch (e) { toast(e.message, { error: true }); }
          },
        }, icon('spark'), 'Сделать разбор сейчас')),
      h('section', { class: 'card stack' },
        h('h2', null, 'Что важно знать'),
        h('p', { class: 'small' }, 'Разбор — это наблюдения, а не медицинские советы. Нейросеть не ставит диагнозов и никогда не предложит менять лекарства самостоятельно.'),
        h('p', { class: 'small' }, 'Для разбора записи отправляются в Anthropic API. По умолчанию Anthropic не обучает модели на данных из API. Если не хочется — просто выключи разбор.')),
    ),
  };
}

// ───────────── корзина ─────────────
async function trash({ refresh }) {
  const data = await call('trash.list');
  const groups = [
    ['entry', 'Записи дневника', data.entries, (x) => `Запись за ${fmtDayShort(x.day)}`, (x) => x.note ? x.note.slice(0, 60) : `${Object.keys(x.vals ?? {}).length} ${plural(Object.keys(x.vals ?? {}).length, 'пункт', 'пункта', 'пунктов')}`],
    ['med', 'Таблетки', data.meds, (x) => `Таблетка за ${fmtDayShort(x.day)}`, () => ''],
    ['metric', 'Пункты', data.metrics, (x) => `${x.emoji} ${x.name}`.trim(), () => ''],
    ['tag', 'События и признаки', data.tags, (x) => `${x.emoji} ${x.name}`.trim(), () => ''],
    ['insight', 'Разборы', data.insights, (x) => `Разбор ${fmtDayShort(x.period_start)} — ${fmtDayShort(x.period_end)}`, () => ''],
    ['wishcat', 'Категории вкусняшек', data.wishcats, (x) => `${x.emoji} ${x.name}`.trim(), () => 'вернётся вместе с хотелками'],
    ['wish', 'Хотелки', data.wishes, (x) => x.title, (x) => (x.price != null ? `~${Number(x.price).toLocaleString('ru-RU')} €` : '')],
  ];
  const left = (iso) => Math.max(0, 30 - Math.floor((Date.now() - Date.parse(iso)) / 86400000));
  const content = [];
  for (const [type, title, rows, name, sub] of groups) {
    if (!rows?.length) continue;
    const box = h('div', { class: 'list' });
    for (const r of rows) {
      box.append(h('div', { class: 'list-item' },
        h('span', { class: 'li-text' }, h('b', null, name(r)), h('small', null, [sub(r), `удалится через ${left(r.deleted_at)} ${plural(left(r.deleted_at), 'день', 'дня', 'дней')}`].filter(Boolean).join(' · '))),
        h('div', { class: 'mini-actions' },
          h('button', {
            type: 'button', 'aria-label': 'Восстановить', onclick: async () => {
              try { await call('trash.restore', { type, id: r.id }); await reloadBase(); toast('Восстановлено ✨'); refresh(); } catch (e) { toast(e.message, { error: true }); }
            },
          }, icon('restore')),
          h('button', {
            type: 'button', 'aria-label': 'Удалить навсегда', onclick: async () => {
              if (!(await confirmBox('Удалить навсегда? Вернуть будет нельзя.'))) return;
              await call('trash.purge', { type, id: r.id }); refresh();
            },
          }, icon('x')))));
    }
    content.push(h('p', { class: 'section-label' }, title), box);
  }
  if (!content.length) content.push(h('div', { class: 'card' }, h('div', { class: 'empty' }, catEl('sleep'), 'Корзина пуста')));
  return { el: page('Корзина', 'Всё удалённое хранится 30 дней, потом исчезает навсегда.', ...content) };
}

// ───────────── о приложении ─────────────
function about() {
  const p = (t) => h('p', { class: 'small' }, t);
  return {
    el: page('Как это устроено', null,
      h('section', { class: 'card stack' }, h('h2', null, 'Зачем столько пунктов'),
        p('При биполярном расстройстве важно смотреть не только на настроение. Ранние признаки подъёма — меньше сна, больше энергии, мысли скачут, раздражительность. Ранние признаки спада — нет сил, сон дольше, тяжело вставать.'),
        p('Самый ценный пункт — сон: его изменение часто появляется раньше всего остального.')),
      h('section', { class: 'card stack' }, h('h2', null, 'Таблетка: зачем «до» и «после»'),
        p('Отмечая сонливость до приёма и через час, ты увидишь, как именно действует таблетка и зависит ли это от времени. Такие данные удобно показать врачу — и вместе решить, стоит ли менять время приёма.')),
      h('section', { class: 'card stack' }, h('h2', null, 'Где хранятся данные'),
        p('В защищённой базе Supabase. Доступ — только через этого бота и только с твоего аккаунта Telegram. Удалённое лежит в корзине 30 дней.'),
        p('Всё можно выгрузить в таблицу и показать врачу: «Ещё» → «Выгрузить в таблицу».')),
      h('section', { class: 'card stack' }, h('h2', null, 'Если очень плохо'),
        p('Дневник — не замена врачу. Если появились мысли навредить себе — позвони близкому или врачу. Экстренная помощь: 112.')),
      h('div', { class: 'empty' }, catEl('happy'), 'Береги себя 🤍'),
    ),
  };
}

void closeSheet;
