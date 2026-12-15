<?php

/**
 * Разбор сербского фискального чека: журнал, шапка, числа.
 *
 * Лежит отдельно от api-proxy.php по одной причине: прокси с первой же
 * строки отвечает на запрос, и подключить его ради проверки разбора нельзя.
 * Здесь только чистые функции — их прогоняет tools/check-fiscal.php на
 * сохранённых страницах настоящих чеков.
 *
 * Тот же разбор на JavaScript — в tools/fiscal-journal.mjs, им сверяют
 * старые записи в базе.
 */

/**
 * Журнал сербского фискального чека: печатный вид ленты со всеми товарами.
 *
 * На странице он лежит в <pre> под свёрнутой кнопкой «Журнал». Формат
 * машинный: название товара (длинное переносится на вторую строку), затем
 * строка «цена количество сумма». Ширина ленты — сорок знаков, и по тому,
 * занята ли строка целиком, видно, разорвано слово переносом или нет:
 * «WELLNESS 21» + «0G» склеивается в «WELLNESS 210G», а «... (KOM)» + «(Е)»
 * остаётся с пробелом.
 *
 * Тот же разбор на JavaScript лежит в tools/fiscal-journal.mjs — им сверяют
 * старые записи; здесь он работает в бою.
 */
function journalLines(string $html): ?array
{
    if (!preg_match('#<pre[^>]*>([\s\S]*?)</pre>#i', $html, $block)) {
        return null;
    }

    $text = html_entity_decode($block[1], ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $raw = array_map(static fn (string $line): string => rtrim($line), explode("\n", $text));

    return ['raw' => $raw, 'lines' => array_map('trim', $raw)];
}

/**
 * Шапка и подвал того же журнала: где, когда и на сколько.
 *
 * Дату, время и итог берём отсюда, а не у модели: напечатаны они
 * однозначно — «ПФР време: 04.10.2026. 19:29:42», — и переставить день с
 * месяцем тут не выйдет. Именно на этом модель и ошибалась.
 *
 * Название магазина кодом не выводим. У одних сетей в строке точки стоит
 * вывеска («1293282-236 Maxi»), у других служебное «Prodavnica br. 0174», а
 * строкой выше юрлицо вроде DELHAIZE SERBIA DOO — какое из двух знакомо
 * покупателю, решает модель. Ей эти шесть строк и уходят вместо всей
 * страницы: запрос дешевеет примерно в двадцать раз.
 *
 * Тот же разбор на JavaScript — в tools/fiscal-journal.mjs, им проверено
 * двенадцать чеков разных сетей.
 */
function parseFiscalHeader(string $html): array
{
    $got = journalLines($html);
    if (!$got) {
        return [];
    }
    $lines = $got['lines'];

    // Шапка кончается там, где начинаются служебные строки кассы.
    // Без \b: кириллица в регулярках не считается словесным знаком, и
    // граница после «Касир» не находится.
    $stop = 0;
    foreach ($lines as $i => $line) {
        if (preg_match('/^(Касир|ИД купца|ЕСИР број)\s*:/ui', $line)) {
            $stop = $i;
            break;
        }
    }
    $head = $stop > 0 ? array_values(array_filter(array_slice($lines, 0, $stop))) : [];

    $when = [];
    $total = 0.0;
    foreach ($lines as $line) {
        if (!$when && preg_match('/^ПФР време/ui', $line)) {
            preg_match('/(\d{1,2})\.(\d{1,2})\.(\d{4})\.?\s+(\d{1,2}):(\d{2})/u', $line, $when);
        }
        // «Укупан износ пореза» — другая строка, двоеточие сразу после слова.
        if (!$total && preg_match('/^Укупан износ\s*:/ui', $line)
            && preg_match('/([\d.]+,\d{2})\s*$/u', $line, $sum)) {
            $total = serbianNumber($sum[1]);
        }
    }
    if (!$when || !$total) {
        return [];
    }

    $pad = static fn (string $v): string => str_pad($v, 2, '0', STR_PAD_LEFT);

    return [
        'head'     => $head,
        'date'     => $when[3] . '-' . $pad($when[2]) . '-' . $pad($when[1]),
        'date_raw' => $pad($when[1]) . '.' . $pad($when[2]) . '.' . $when[3],
        'time'     => $pad($when[4]) . ':' . $when[5],
        'total'    => $total,
        'currency' => 'RSD',
    ];
}

function parseFiscalJournal(string $html): array
{
    $got = journalLines($html);
    if (!$got) {
        return [];
    }
    $raw = $got['raw'];
    $lines = $got['lines'];

    $start = -1;
    foreach ($lines as $i => $line) {
        if (preg_match('/^Артикли$/ui', $line)) {
            $start = $i;
            break;
        }
    }
    if ($start === -1) {
        return [];
    }

    $width = 40;
    $items = [];
    $name = '';
    $prevFull = false;

    for ($i = $start + 1, $n = count($lines); $i < $n; $i++) {
        $line = $lines[$i];

        // Черта под списком его закрывает, черта над ним — ещё нет.
        if (preg_match('/^[=-]{5,}$/', $line)) {
            if ($items) {
                break;
            }
            continue;
        }
        if ($line === '' || preg_match('/^Назив/ui', $line)) {
            continue;
        }
        if (preg_match('/^(Укупан износ|Ознака|Име|Порез|Укупно)/ui', $line)) {
            break;
        }

        if (preg_match('/^([\d.]+,\d{2})\s+([\d.]+(?:,\d+)?)\s+([\d.]+,\d{2})$/u', $line, $m)) {
            $items[] = [
                'name'  => trim((string)preg_replace('/\s+/u', ' ', $name)),
                'price' => serbianNumber($m[1]),
                'qty'   => serbianNumber($m[2]),
                'total' => serbianNumber($m[3]),
            ];
            $name = '';
            $prevFull = false;
            continue;
        }

        $full = mb_strlen($raw[$i]) >= $width;
        if ($name === '') {
            $name = $line;
        } else {
            $name .= $prevFull ? $line : ' ' . $line;
        }
        $prevFull = $full;
    }

    return array_values(array_filter(
        $items,
        static fn (array $it): bool => $it['name'] !== '' && $it['total'] > 0,
    ));
}

/** Сербское число: «1.299,00» → 1299.0 */
function serbianNumber(string $value): float
{
    return (float)str_replace(',', '.', str_replace('.', '', $value));
}
