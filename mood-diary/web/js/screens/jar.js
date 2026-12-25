// «Банка вкусняшек»: хотелки по категориям — примерная цена и приоритет цветом, без дедлайнов.
import { h, icon, toast, openSheet, confirmBox, plural } from '../ui.js';
import { emojiPicker, segmented } from '../controls.js';
import { call, demo } from '../api.js';
import { haptic } from '../tg.js';
import { catEl } from '../cats.js';

// 1 — очень хочу (красный), 2 — хочу (жёлтый), 3 — когда-нибудь (зелёный)
const PRIORITIES = [[1, '🔴 Очень хочу'], [2, '🟡 Хочу'], [3, '🟢 Когда-нибудь']];
const PRIO_NAME = { 1: 'Очень хочу', 2: 'Хочу', 3: 'Когда-нибудь' };
const euro = (n) => `~${Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} €`;
const expanded = new Set(); // категории, где раскрыт список «Исполнено» (живёт, пока открыто приложение)

export async function render({ refresh }) {
  const { categories, wishes: allWishes } = await call('wish.list');
  const catIds = new Set(categories.map((c) => c.id));
  // хотелки из удалённой категории не показываем: они вернутся вместе с ней из корзины
  const wishes = allWishes.filter((w) => catIds.has(w.category_id));

  const run = async (fn, okText) => {
    try {
      await fn();
      if (okText) toast(okText);
      refresh();
    } catch (e) { toast(e.message, { error: true }); }
  };

  const setDone = (w, done) => run(async () => {
    await call('wish.done', { id: w.id, done });
    haptic(done ? 'success' : 'select');
  }, done ? 'Ура, исполнено! 🎉' : 'Вернула в хотелки');

  function editWish(w, categoryId) {
    let priority = w?.priority ?? 2;
    openSheet((close) => {
      const title = h('input', { class: 'input', value: w?.title ?? '', placeholder: 'Например: пуфик под ноги для кресла', maxlength: '120', enterkeyhint: 'next' });
      const cat = h('select', { class: 'input', 'aria-label': 'Категория' },
        categories.map((c) => h('option', { value: c.id, selected: c.id === (w?.category_id ?? categoryId) ? '' : null }, `${c.emoji} ${c.name}`.trim())));
      const price = h('input', {
        class: 'input', type: 'number', inputmode: 'decimal', min: '0', step: 'any', placeholder: 'Например: 45',
        value: w?.price != null ? String(Number(w.price)) : '',
      });
      const note = h('textarea', { class: 'input', rows: '2', maxlength: '1000', placeholder: 'Ссылка, цвет, размер…' }, w?.note ?? '');
      const submit = () => run(async () => {
        await call('wish.save', {
          wish: { id: w?.id, title: title.value, category_id: cat.value, price: price.value, note: note.value, priority },
        });
        close();
      }, w ? 'Сохранено' : 'Положила в банку 🍪');
      return h('div', { class: 'stack' },
        h('h2', null, w ? 'Хотелка' : 'Новая хотелка'),
        h('label', { class: 'field' }, h('span', null, 'Что хочется'), title),
        h('label', { class: 'field' }, h('span', null, 'Категория'), cat),
        h('div', { class: 'field' }, h('span', null, 'Насколько хочется'),
          segmented(PRIORITIES, priority, (v) => { priority = v; }, 'Приоритет')),
        h('label', { class: 'field' }, h('span', null, 'Примерная цена, €'), price),
        h('label', { class: 'field' }, h('span', null, 'Заметка'), note),
        h('button', { class: 'btn block', onclick: submit }, 'Сохранить'),
        w ? h('button', {
          class: 'btn danger block', onclick: () => run(async () => {
            await call('wish.delete', { id: w.id });
            close();
          }, 'Хотелка в корзине'),
        }, 'Удалить') : null);
    });
  }

  function editCat(c) {
    let emoji = c?.emoji ?? '';
    openSheet((close) => {
      const name = h('input', { class: 'input', value: c?.name ?? '', placeholder: 'Например: Путешествия', maxlength: '40', enterkeyhint: 'done' });
      const submit = () => run(async () => {
        await call('wishcat.save', { cat: { id: c?.id, name: name.value, emoji } });
        close();
      }, c ? 'Сохранено' : 'Новая категория готова');
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      const inside = c ? wishes.filter((w) => w.category_id === c.id).length : 0;
      return h('div', { class: 'stack' },
        h('h2', null, c ? 'Категория' : 'Новая категория'),
        h('label', { class: 'field' }, h('span', null, 'Название'), name),
        h('div', { class: 'field' }, h('span', null, 'Значок'), emojiPicker(emoji, (e) => { emoji = e; })),
        h('button', { class: 'btn block', onclick: submit }, 'Сохранить'),
        c ? h('button', {
          class: 'btn danger block', onclick: async () => {
            const msg = inside
              ? `Удалить категорию «${c.name}»? Хотелки в ней (${inside}) уйдут в корзину вместе с ней.`
              : `Удалить категорию «${c.name}»?`;
            if (!(await confirmBox(msg))) return;
            await run(async () => {
              await call('wishcat.delete', { id: c.id });
              close();
            }, 'Категория в корзине');
          },
        }, 'Удалить категорию') : null);
    });
  }

  const wishRow = (w) => h('div', { class: `list-item wish p${w.priority}${w.done_at ? ' done' : ''}` },
    h('span', { class: 'wish-dot', 'aria-hidden': 'true' }),
    h('button', { type: 'button', class: 'li-text wish-open', onclick: () => editWish(w) },
      h('b', null, w.title),
      h('small', null, [w.done_at ? null : PRIO_NAME[w.priority], w.price != null ? euro(w.price) : null, w.note || null].filter(Boolean).join(' · '))),
    h('div', { class: 'mini-actions' },
      w.done_at
        ? h('button', { type: 'button', 'aria-label': `Вернуть в хотелки: ${w.title}`, onclick: () => setDone(w, false) }, icon('restore'))
        : h('button', { type: 'button', 'aria-label': `Исполнено: ${w.title}`, onclick: () => setDone(w, true) }, icon('check'))));

  function catCard(c) {
    const all = wishes.filter((w) => w.category_id === c.id);
    const open = all.filter((w) => !w.done_at)
      .sort((a, b) => a.priority - b.priority || a.created_at.localeCompare(b.created_at));
    const done = all.filter((w) => w.done_at).sort((a, b) => b.done_at.localeCompare(a.done_at));
    const total = open.reduce((s, w) => s + (w.price != null ? Number(w.price) : 0), 0);
    const summary = open.length
      ? [`${open.length} ${plural(open.length, 'хотелка', 'хотелки', 'хотелок')}`, total ? euro(total) : null].filter(Boolean).join(' · ')
      : 'Пока пусто — положи первую хотелку';
    const isOpen = expanded.has(c.id);
    return h('section', { class: 'card wish-cat', 'aria-label': c.name },
      h('div', { class: 'card-head' },
        h('h2', null, `${c.emoji} ${c.name}`.trim()),
        h('button', { type: 'button', class: 'icon-btn ghost', 'aria-label': `Изменить категорию ${c.name}`, onclick: () => editCat(c) }, icon('edit'))),
      h('p', { class: 'small muted wish-sum' }, summary),
      open.length ? h('div', { class: 'wish-list' }, open.map(wishRow)) : null,
      h('button', { type: 'button', class: 'btn secondary small block', onclick: () => editWish(null, c.id) }, icon('plus'), 'Добавить хотелку'),
      done.length ? h('button', {
        type: 'button', class: 'wish-done-toggle', 'aria-expanded': String(isOpen),
        onclick: () => { if (isOpen) expanded.delete(c.id); else expanded.add(c.id); refresh(); },
      }, `✨ Исполнено · ${done.length}`, icon(isOpen ? 'up' : 'down')) : null,
      done.length && isOpen ? h('div', { class: 'wish-list' }, done.map(wishRow)) : null);
  }

  return {
    el: h('div', { class: 'screen' },
      h('h1', { class: 'page-title' }, 'Банка вкусняшек'),
      h('p', { class: 'page-sub' }, 'Складывай сюда хотелки. Цвет показывает, насколько хочется.'),
      demo ? h('span', { class: 'demo-pill' }, 'Демо-режим · данные тестовые') : null,
      h('div', { class: 'wish-legend', 'aria-hidden': 'true' },
        h('span', { class: 'p1' }, h('i', { class: 'wish-dot' }), 'очень хочу'),
        h('span', { class: 'p2' }, h('i', { class: 'wish-dot' }), 'хочу'),
        h('span', { class: 'p3' }, h('i', { class: 'wish-dot' }), 'когда-нибудь')),
      categories.length
        ? categories.map(catCard)
        : h('div', { class: 'card' }, h('div', { class: 'empty' }, catEl('happy'), 'Банка пока пустая — создай первую категорию')),
      h('button', { type: 'button', class: 'btn ghost block', onclick: () => editCat(null) }, icon('plus'), 'Новая категория')),
  };
}
