/**
 * Разбор журнала сербского фискального чека.
 *
 * Страница по ссылке из QR прячет под кнопкой «Журнал» печатный вид чека —
 * тот же текст, что на бумажной ленте. В нём есть все строки товаров, и
 * читаются они однозначно: название (иногда перенесённое на вторую строку),
 * затем строка «цена количество сумма».
 *
 * Разбираем сами, а не просим модель: формат машинный, ответ должен быть
 * одинаковым каждый раз, и платить за это незачем. В api-proxy.php лежит
 * тот же разбор на PHP — он работает в бою, а этот нужен проверкам и
 * разовым сверкам старых записей.
 */

/** Сербские числа: 1.299,00 → 1299. */
const num = (value) => Number(String(value).replace(/\./g, '').replace(',', '.'));

/** Ширина печатной ленты: по ней видно, разорвано ли слово переносом. */
const WIDTH = 40;

/** Строки журнала: как напечатаны (raw) и обрезанные по краям (lines). */
export function journalLines(html) {
  const pre = String(html).match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
  if (!pre) return null;

  const text = pre[1]
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');

  const raw = text.split('\n').map((line) => line.replace(/\s+$/, ''));
  return { raw, lines: raw.map((line) => line.trim()) };
}

export function parseJournal(html) {
  const got = journalLines(html);
  if (!got) return [];
  const { raw, lines } = got;

  const start = lines.findIndex((line) => /^Артикли$/i.test(line));
  if (start === -1) return [];

  const items = [];
  let name = '';
  let prevFull = false;

  const addPart = (part, full) => {
    if (!name) { name = part; prevFull = full; return; }
    // Предыдущая часть занимала всю ширину — значит слово разорвано
    // переносом и склеивать надо вплотную: «WELLNESS 21» + «0G» → «210G».
    name += prevFull ? part : ` ${part}`;
    prevFull = full;
  };

  const NUMS = /^([\d.]+,\d{2})\s+([\d.]+(?:,\d+)?)\s+([\d.]+,\d{2})$/;

  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[=-]{5,}$/.test(line)) {
      // Черта под списком закрывает его, черта над ним — ещё нет.
      if (items.length) break;
      continue;
    }
    if (!line || /^Назив/i.test(line)) continue;
    if (/^(Укупан износ|Ознака|Име|Порез|Укупно)/i.test(line)) break;

    const match = line.match(NUMS);
    if (match) {
      items.push({
        name: name.replace(/\s+/g, ' ').trim(),
        price: num(match[1]),
        qty: num(match[2]),
        total: num(match[3]),
      });
      name = '';
      prevFull = false;
    } else {
      addPart(line, raw[i].length >= WIDTH);
    }
  }

  return items.filter((item) => item.name && item.total > 0);
}

/**
 * Шапка и подвал того же журнала: кто, где, когда и на сколько.
 *
 * Берём отсюда дату, время и итог — всё напечатано однозначно, и гадать,
 * день это или месяц, не приходится: «ПФР време: 04.10.2026. 19:29:42».
 * Раньше дату читала модель и иногда переставляла день с месяцем местами.
 *
 * Название магазина отсюда не выводим. В строке точки у одних сетей стоит
 * вывеска («1293282-236 Maxi»), у других служебное «Prodavnica br. 0174», а
 * выше — юрлицо вроде DELHAIZE SERBIA DOO: какое из двух знакомо покупателю,
 * кодом не решить. Эти восемь строк и отдаём модели — вместо всей страницы.
 */
export function parseHeader(html) {
  const got = journalLines(html);
  if (!got) return null;
  const { lines } = got;

  // Без \b: в регулярках кириллица не считается словесным знаком, и граница
  // после «Касир» не находится.
  const stop = lines.findIndex((l) => /^(Касир|ИД купца|ЕСИР број)\s*:/i.test(l));
  const head = stop > 0 ? lines.slice(0, stop).filter(Boolean) : [];

  const when = lines.find((l) => /^ПФР време/i.test(l))?.match(
    /(\d{1,2})\.(\d{1,2})\.(\d{4})\.?\s+(\d{1,2}):(\d{2})/,
  );
  const sum = lines.find((l) => /^Укупан износ\s*:/i.test(l))?.match(/([\d.]+,\d{2})\s*$/);

  const pad = (v) => String(v).padStart(2, '0');

  return {
    head,
    // Строка точки — вторая после ПИБ и юрлица; дальше адрес и город.
    date: when ? `${when[3]}-${pad(when[2])}-${pad(when[1])}` : '',
    dateRaw: when ? `${pad(when[1])}.${pad(when[2])}.${when[3]}` : '',
    time: when ? `${pad(when[4])}:${when[5]}` : '',
    total: sum ? num(sum[1]) : 0,
  };
}
