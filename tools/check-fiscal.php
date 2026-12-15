<?php
/**
 * Проверка разбора фискального чека — тем же кодом, что работает в бою.
 *
 *   php tools/check-fiscal.php <папка с сохранёнными страницами>
 *
 * В папке ждём файлы <id>.html и meta.json со списком
 * {id, merchant, date, time, amount} — то, что записано в базе. Скрипт
 * сверяет с ними дату, время, итог и сумму строк.
 *
 * Разбор берётся из fiscal.php — того самого файла, который подключает
 * api-proxy.php. Проверяется ровно то, что работает в бою, а не копия.
 */

$dir = rtrim($argv[1] ?? '', '/');
if ($dir === '' || !is_dir($dir)) {
    fwrite(STDERR, "Укажите папку с сохранёнными страницами\n");
    exit(1);
}

require __DIR__ . '/../fiscal.php';

$meta = json_decode(file_get_contents($dir . '/meta.json'), true);
$bad = 0;

foreach ($meta as $row) {
    $file = $dir . '/' . $row['id'] . '.html';
    if (!is_file($file)) {
        continue;
    }
    $html = file_get_contents($file);

    $head  = parseFiscalHeader($html);
    $items = parseFiscalJournal($html);
    $sum   = array_sum(array_column($items, 'total'));

    $okDate  = ($head['date'] ?? '') === $row['date'];
    $okTime  = ($head['time'] ?? '') === ($row['time'] ?: ($head['time'] ?? ''));
    $okTotal = abs(($head['total'] ?? 0) - $row['amount']) < 0.011;
    // Сумма строк обязана сойтись с итогом: иначе часть ленты не прочитана.
    $okSum   = $items && abs($sum - ($head['total'] ?? 0)) < 0.011;

    $good = $okDate && $okTime && $okTotal && $okSum;
    $bad += $good ? 0 : 1;

    printf(
        "%s %-16s %s %s %10.2f | строк %2d на %10.2f | шапка: %s\n",
        $good ? ' ок ' : 'БЕДА',
        $row['merchant'],
        $head['date'] ?? '—',
        $head['time'] ?? '—',
        $head['total'] ?? 0,
        count($items),
        $sum,
        implode(' / ', array_slice($head['head'] ?? [], 1, 2)),
    );
}

echo $bad ? "расхождений: {$bad}\n" : "все сошлись\n";
exit($bad ? 1 : 0);
