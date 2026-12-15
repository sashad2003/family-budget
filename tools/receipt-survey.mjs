/**
 * Обзор уже отсканированных чеков: какие домены ссылок встречаются и как
 * выглядит шапка журнала (всё, что выше слова «Артикли»).
 *
 *   node tools/receipt-survey.mjs
 *
 * Ничего не пишет в базу. Шапки сохраняет в receipt-headers.json, чтобы по
 * ним написать разбор merchant/address/date/time/total без модели.
 */
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const keyFile = readdirSync(ROOT).find((n) => n.includes('firebase-adminsdk') && n.endsWith('.json'));
initializeApp({ credential: cert(JSON.parse(readFileSync(ROOT + keyFile, 'utf8'))) });
const db = getFirestore();

const snap = await db.collection('families/family_drutz/transactions').get();
const withUrl = snap.docs.filter((d) => String(d.data().receiptUrl || '').startsWith('https://'));

const byHost = new Map();
for (const doc of withUrl) {
  const host = new URL(doc.data().receiptUrl).host;
  byHost.set(host, (byHost.get(host) || 0) + 1);
}
console.log(`записей со ссылкой: ${withUrl.length} из ${snap.size}\n`);
for (const [host, count] of [...byHost].sort((a, b) => b[1] - a[1])) {
  console.log(`${String(count).padStart(5)}  ${host}`);
}

// Шапки журнала: по десять примеров с каждого домена
const headers = {};
for (const doc of withUrl) {
  const tx = doc.data();
  const host = new URL(tx.receiptUrl).host;
  headers[host] ??= [];
  if (headers[host].length >= 10) continue;
  try {
    const html = await (await fetch(tx.receiptUrl, { headers: { 'User-Agent': 'family-budget/2.0' } })).text();
    const pre = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
    if (!pre) { headers[host].push({ merchant: tx.merchant, journal: false }); continue; }
    const lines = pre[1].split('\n');
    const at = lines.findIndex((l) => /^Артикли$/i.test(l.trim()));
    const tail = lines.findIndex((l, i) => i > at && /^Укупан износ/i.test(l.trim()));
    headers[host].push({
      merchant: tx.merchant, date: tx.date, amount: tx.amount,
      head: lines.slice(0, at).join('\n'),
      foot: lines.slice(tail, tail + 12).join('\n'),
    });
  } catch (e) { headers[host].push({ merchant: tx.merchant, error: e.message }); }
}
writeFileSync(ROOT + 'receipt-headers.json', JSON.stringify(headers, null, 2));
console.log('\nшапки сохранены в receipt-headers.json');
