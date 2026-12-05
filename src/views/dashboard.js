/** Обзор: баланс месяца, доходы/расходы, разбивка по категориям, последние операции. */

import { el, render } from '../core/dom.js?v=142';
import { state } from '../core/store.js?v=142';
import { formatAmount } from '../core/money.js?v=142';
import { monthTransactions, totals, byCategory, unpaidBills } from '../core/selectors.js?v=142';
import { set } from '../core/store.js?v=142';
import { txRow, tileStyle, tileColor, openCategoryList } from './list.js?v=142';
import { openTxForm } from './txForm.js?v=142';
import { openScanSheet } from './scan.js?v=142';
import { section } from '../ui/section.js?v=142';
import { t } from '../core/i18n.js?v=142';
import { isRose, roseBalance } from './roseGlasses.js?v=142';

export function renderDashboard() {
  const list = monthTransactions(state);
  const { income, expense, balance } = totals(list, state);

  if (!list.length) {
    return [
      balanceBlock(balance, income, expense),
      billsReminder(),
      el('div', { class: 'empty' }, [
        el('span', { class: 'empty__ico' }, '🧾'),
        el('div', {}, t('dash.empty')),
        el('div', { class: 'hint' }, t('dash.emptyHint')),
        el('button', {
          class: 'btn btn--ghost',
          style: 'margin-top:18px',
          onclick: () => openScanSheet((draft) => openTxForm({ draft })),
        }, t('dash.scan')),
      ]),
    ];
  }

  const spent = byCategory(list.filter((tx) => tx.type === 'expense'), state);
  const earned = byCategory(list.filter((tx) => tx.type === 'income'), state);
  const recent = list.slice(0, 6);

  // Две колонки на широком экране, одна на телефоне — раскладку задаёт CSS.
  return el('div', { class: 'dash' }, [
    el('div', { class: 'dash__main' }, [
      balanceBlock(balance, income, expense),
      billsReminder(),
      spent.length ? categoriesCard(t('dash.where'), spent, 'expense') : null,
      // Доходы раскрываем так же, как расходы: одной суммой не видно,
      // что именно кончилось, если в следующем месяце её не станет.
      earned.length ? categoriesCard(t('dash.from'), earned, 'income') : null,
    ]),

    el('div', { class: 'dash__side' }, [
      section(t('dash.recent'),
        recent.map((tx) => txRow(tx, () => openTxForm({ tx }))),
        el('button', {
          class: 'chip',
          onclick: () => window.dispatchEvent(new CustomEvent('goto-list')),
        }, t('common.all'))),
    ]),
  ]);
}

/** Красное напоминание о неоплаченных счетах месяца. */
function billsReminder() {
  // В розовых очках долгов не бывает — иначе шутка ломается на первом же счёте.
  if (isRose()) return null;

  const unpaid = unpaidBills(state);
  if (!unpaid.length) return null;

  return el('button', {
    class: 'card card--alert card--action',
    onclick: () => set({ route: 'bills' }),
  }, [
    el('div', { class: 'card__label', style: 'color:var(--expense-ink)' },
      `Не оплачено · ${unpaid.length}`),
    el('div', { style: 'font-size:16px;line-height:1.4' },
      unpaid.map((row) => row.bill.name).join(', ')),
    el('div', { class: 'hint', style: 'margin-top:6px' }, t('dash.tapToPay')),
  ]);
}

/**
 * Ширма над балансом.
 *
 * Пока месяц не прошёл, баланс почти всегда в минусе: счета платятся в начале,
 * а зарплата приходит позже. Смотреть на этот минус каждый день незачем, но и
 * прятать его насовсем нельзя — поэтому один переключатель, который помнит
 * своё положение между заходами (localStorage, не настройки бюджета: это
 * решение одного человека на одном устройстве, а не общее для семьи).
 *
 * Закрытая ширма убирает блок целиком — и баланс, и доходы с расходами, —
 * а не замазывает цифру: место сверху экрана дороже, чем намёк на то, что
 * там что-то было. Остаётся одна строка с кнопкой возврата: без неё человек
 * не нашёл бы, как вернуть сводку.
 */
/*
 * Глаз и зачёркнутый глаз — рисованные линиями, а не emoji. Emoji у каждой
 * системы свой: на айфоне это цветная картинка, на части Android — почти
 * неразличимая мелочь, а размер им не задать. Цвет берётся currentColor,
 * поэтому иконка следует за темой сама.
 */
const EYE_OPEN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M1.8 12s3.9-7 10.2-7 10.2 7 10.2 7-3.9 7-10.2 7S1.8 12 1.8 12z"/>
  <circle cx="12" cy="12" r="3.2"/>
</svg>`;

const EYE_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M10.6 5.1A8.9 8.9 0 0 1 12 5c6.3 0 10.2 7 10.2 7a18 18 0 0 1-2.4 3.2"/>
  <path d="M6.2 6.7A17.8 17.8 0 0 0 1.8 12s3.9 7 10.2 7a9.8 9.8 0 0 0 4-.8"/>
  <path d="M9.8 9.9a3.2 3.2 0 0 0 4.4 4.4"/>
  <path d="M3.2 3.2l17.6 17.6"/>
</svg>`;

const HIDE_KEY = 'balanceHidden';

function balanceHidden() {
  return localStorage.getItem(HIDE_KEY) === '1';
}

function setBalanceHidden(on) {
  if (on) localStorage.setItem(HIDE_KEY, '1');
  else localStorage.removeItem(HIDE_KEY);
  set({}); // перерисовка обзора: ширма видна только здесь
}

/**
 * Цвет баланса: минус красным, плюс зелёным, ровный ноль обычным.
 *
 * Плюс раньше был белым, как любая другая цифра, и хорошая новость ничем не
 * отличалась от плохой.
 */
function balanceInk(balance) {
  if (balance < 0) return 'var(--expense)';
  if (balance > 0) return 'var(--income)';
  return 'var(--fg-0)';
}

function balanceBlock(balance, income, expense) {
  if (isRose()) return roseBalance();

  // Свёрнуто — вместо блока одна строка-заголовок со шевроном. Класс
  // balance-block не ставим: его отступ до следующей карточки здесь не нужен.
  if (balanceHidden()) {
    return el('button', {
      class: 'balance-fold',
      type: 'button',
      'aria-expanded': 'false',
      onclick: () => setBalanceHidden(false),
    }, [
      el('span', { class: 'balance-fold__eye', html: EYE_OFF }),
      el('span', { class: 'balance-fold__label' }, t('dash.balanceShow')),
    ]);
  }

  // Баланс и пара «доходы/расходы» — один блок: класс нужен стилям, чтобы
  // следующая карточка отбилась от него отступом.
  return el('div', { class: 'balance-block' }, [
    el('div', { class: 'card balance' }, [
      el('div', { class: 'balance__top' }, [
        el('div', { class: 'balance__label' }, t('dash.balance')),
        el('button', {
          class: 'balance__eye',
          type: 'button',
          title: t('dash.balanceHide'),
          'aria-label': t('dash.balanceHide'),
          'aria-expanded': 'true',
          onclick: () => setBalanceHidden(true),
        }, el('span', { class: 'balance__eye-ico', html: EYE_OPEN })),
      ]),
      el('div', {
        class: 'balance__value num',
        style: `color:${balanceInk(balance)}`,
      }, formatAmount(balance, state.base, { sign: true })),
      el('div', { class: 'balance__sub' },
        `сводка в ${state.base} · курс зафиксирован на каждой операции`),
    ]),

    el('div', { class: 'stat-row' }, [
      el('div', { class: 'stat stat--in' }, [
        el('div', { class: 'stat__label' }, [el('span', { class: 'stat__dot' }), t('charts.income')]),
        el('div', { class: 'stat__value num' }, formatAmount(income, state.base)),
      ]),
      el('div', { class: 'stat stat--out' }, [
        el('div', { class: 'stat__label' }, [el('span', { class: 'stat__dot' }), t('charts.expense')]),
        el('div', { class: 'stat__value num' }, formatAmount(expense, state.base)),
      ]),
    ]),
  ]);
}

/**
 * Пирог долей — на чём уходит больше, видно раньше, чем прочитаны числа.
 *
 * Нарисован conic-gradient, без графической библиотеки. Chart.js на обзоре
 * означал бы полмегабайта с чужого сервера на самом частом экране ради одной
 * картинки без подсказок и анимации — здесь достаточно одного свойства CSS.
 *
 * Доли считаем от точных сумм, а не от округлённых процентов из byCategory:
 * их сумма даёт то 99, то 101, и на стыке появлялась щель или нахлёст.
 */
function pie(rows) {
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  if (total <= 0) return null;

  const stops = [];
  let from = 0;

  rows.forEach((row, index) => {
    // Последний сегмент дотягиваем до конца сами: иначе остаток дробей
    // оставлял тонкую полоску фона.
    const to = index === rows.length - 1 ? 100 : from + (row.total / total) * 100;
    stops.push(`${safeColor(row.color)} ${from.toFixed(3)}% ${to.toFixed(3)}%`);
    from = to;
  });

  return el('div', {
    class: 'pie',
    'aria-hidden': 'true',
    style: `background: conic-gradient(${stops.join(',')})`,
  });
}

/**
 * Цвет приходит из базы, а её наполняет вся семья. В style он попадает
 * через setAttribute, так что разметку подменить нельзя, но испортить
 * страницу кривым значением можно — пропускаем только настоящие цвета.
 */
function safeColor(value) {
  return /^#[0-9a-f]{3,8}$/i.test(String(value || '')) ? value : '#8a8a94';
}

/** Сколько категорий видно, пока список не раскрыт. */
const CAT_LIMIT = 7;

/**
 * Разбивка по категориям.
 *
 * Свёрнутый список показывает семь строк: дальше карточка перестаёт читаться
 * с одного взгляда, а пирог уезжает с экрана. Но у кого категорий больше,
 * тот про остальные так и не узнавал — они не были ни видны, ни упомянуты.
 * Поэтому рядом с заголовком стоит «все», и она же сворачивает обратно.
 *
 * Карточка перерисовывает себя сама: раскрытие — дело этого экрана, а не
 * состояния приложения, и через set() оно дёргало бы все остальные.
 */
function categoriesCard(title, categories, type) {
  let full = false;

  const toggle = categories.length > CAT_LIMIT
    ? el('button', { class: 'chip' }, '')
    : null;

  if (toggle) {
    toggle.addEventListener('click', () => { full = !full; draw(); });
  }

  // Перерисовываем начинку раздела, а не сам раздел: отступы между разделами
  // задаёт CSS по соседству узлов, и лишняя обёртка их бы сбила.
  const node = section(title, [], toggle);
  const body = node.querySelector('.section__body');

  function draw() {
    if (toggle) {
      toggle.textContent = full
        ? t('common.collapse')
        : `${t('common.all')} · ${categories.length}`;
    }

    const rows = full ? categories : categories.slice(0, CAT_LIMIT);

    render(body, el('div', { class: 'card cat-card' }, [
      // Пирог из одного куска ничего не показывает — только занимает место.
      categories.length > 1 ? pie(categories) : null,

      el('div', { class: 'bar-legend' }, rows.map((row) => categoryRow(row, type))),
    ]));
  }

  draw();
  return node;
}

/**
 * Строка категории. Нажатие открывает операции этого месяца по ней одной —
 * иначе от суммы до её причин путь лежал через список и фильтры вручную.
 *
 * У операции без категории id пустой, фильтровать не по чему: такая строка
 * остаётся просто подписью.
 */
function categoryRow(row, type) {
  const body = [
    el('div', { class: 'legend-row' }, [
      el('span', {
        class: 'tx__ico',
        style: `flex:0 0 26px;height:26px;font-size:20px;${tileStyle(row.color)}`,
      }, row.icon),
      el('span', { class: 'legend-name' }, row.name),
      el('span', { class: 'legend-val' }, formatAmount(row.total, state.base)),
      el('span', {
        style: 'width:42px;text-align:right;color:var(--fg-2);font-size:12.5px',
      }, `${row.share}%`),
    ]),
    el('div', { class: 'legend-bar' }, el('i', {
      // Полоска доли остаётся сплошным цветом: она сама по себе и есть цвет.
      style: `width:${Math.max(row.share, 2)}%;background:${tileColor(row.color)}`,
    })),
  ];

  if (!row.id) return el('div', {}, body);

  return el('button', {
    class: 'cat-row',
    onclick: () => openCategoryList(row.id, type),
  }, body);
}
