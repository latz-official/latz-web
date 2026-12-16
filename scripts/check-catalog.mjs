// 261217 /products.json(api/_lib/catalog.js), 상품 JSON-LD, Merchant 피드, shop.js, DB products 의 가격/sku 가 모두 같은지 확인 (읽기 전용)
//   node scripts/check-catalog.mjs            → shop.js 와 생성 파일끼리 + 개발 DB(latz-dev) + 운영 DB(latz)
//   node scripts/check-catalog.mjs --no-db    → DB 없이 파일끼리만
// DB 는 공개 키(publishable, assets/js/config.js 에 있는 값)로 products 표를 읽기만 한다 (RLS: 판매 중 상품만 보임)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { CATALOG } from '../api/_lib/catalog.js';

const root = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
let bad = 0;
const fail = (msg) => { bad++; console.log('  다름: ' + msg); };

// 1) shop.js LATZ_PACKS
const js = read('assets/js/shop.js');
const block = js.match(/var LATZ_PACKS = \[(.*?)\n\];/s)[1];
const packs = [...block.matchAll(/\{([^{}]*)\}/g)].map((m) => {
  const num = (k) => { const r = m[1].match(new RegExp(`\\b${k}:\\s*(\\d+)`)); return r ? +r[1] : 0; };
  return { sku: `latz-${num('n')}`, cans: num('n'), price: num('price'), ship: num('ship'), limit: num('limit') || null };
});
const bySku = new Map(packs.map((p) => [p.sku, p]));
console.log(`shop.js: ${packs.map((p) => `${p.sku}=${p.price}`).join(', ')}`);

// 2) products.json 고정 부분
console.log('products.json (api/_lib/catalog.js)');
if (CATALOG.offers.length !== packs.length) fail(`구성 수 ${CATALOG.offers.length} ≠ shop.js ${packs.length}`);
for (const o of CATALOG.offers) {
  const p = bySku.get(o.sku);
  if (!p) { fail(`${o.sku} 가 shop.js 에 없음`); continue; }
  if (o.price !== p.price) fail(`${o.sku} 가격 ${o.price} ≠ ${p.price}`);
  if (o.cans !== p.cans) fail(`${o.sku} 캔 수 ${o.cans} ≠ ${p.cans}`);
  if (o.shippingFee !== p.ship) fail(`${o.sku} 배송비 ${o.shippingFee} ≠ ${p.ship}`);
  if ((o.monthlyLimit || null) !== p.limit) fail(`${o.sku} 월 한정 ${o.monthlyLimit} ≠ ${p.limit}`);
  if (!o.cartUrl.includes(`items=${o.sku}:1`)) fail(`${o.sku} 장바구니 주소 ${o.cartUrl}`);
}

// 3) 모든 공개 페이지의 JSON-LD (상품 @id 하나, Offer 가격/배송비/sku, 옛 가격이 남지 않았는지)
const PRODUCT_ID = 'https://latz.co.kr/shop/latz/#product';
const ORG_ID = 'https://latz.co.kr/#organization';
const htmlFiles = [];
(function walk(dir) {
  for (const n of readdirSync(new URL(dir, root))) {
    if (n.startsWith('.') || ['node_modules', 'supabase', 'tests', 'scripts', 'api', 'docs'].includes(n)) continue;
    const rel = dir + n;
    if (statSync(new URL(rel, root)).isDirectory()) walk(rel + '/');
    else if (n.endsWith('.html')) htmlFiles.push(rel);
  }
})('');
const nodes = (v, out = []) => {
  if (Array.isArray(v)) v.forEach((x) => nodes(x, out));
  else if (v && typeof v === 'object') { out.push(v); Object.values(v).forEach((x) => nodes(x, out)); }
  return out;
};
const OLD = ['38400', '64800', '109000', '38,400', '64,800', '109,000'];
let offerPages = 0;
console.log(`JSON-LD (${htmlFiles.length}개 html)`);
for (const f of htmlFiles) {
  const page = read(f);
  const head = page.slice(0, page.indexOf('</head>'));
  for (const o of OLD) if (head.includes(o)) fail(`${f} 머리에 옛 가격 ${o}`);
  for (const m of head.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)) {
    let ld;
    try { ld = JSON.parse(m[1]); } catch (e) { fail(`${f} JSON-LD 읽기 실패 ${e.message}`); continue; }
    const all = nodes(ld);
    for (const n of all) {
      if (n['@type'] === 'AggregateOffer') fail(`${f} AggregateOffer (Offer 목록으로)`);
      if (n['@type'] === 'Product' && n['@id'] !== PRODUCT_ID) fail(`${f} 상품 @id ${n['@id']}`);
      if (n['@type'] === 'Organization' && n.name === '주식회사 프로그레스' && n['@id'] !== ORG_ID) fail(`${f} 회사 @id ${n['@id']}`);
      for (const k of ['author', 'publisher', 'seller']) {
        if (n[k] && n[k]['@id'] !== ORG_ID && n[k].name === '주식회사 프로그레스') fail(`${f} ${k} 가 회사 @id 를 가리키지 않음`);
      }
    }
    const offers = all.filter((n) => n['@type'] === 'Offer');
    if (offers.length) {
      offerPages++;
      if (offers.length !== packs.length) fail(`${f} JSON-LD 구성 수 ${offers.length}`);
    }
    for (const o of offers) {
      const p = bySku.get(o.sku);
      if (!p) { fail(`${f} JSON-LD ${o.sku} 가 shop.js 에 없음`); continue; }
      if (+o.price !== p.price) fail(`${f} JSON-LD ${o.sku} 가격 ${o.price} ≠ ${p.price}`);
      if (+o.shippingDetails?.shippingRate?.value !== p.ship) fail(`${f} JSON-LD ${o.sku} 배송비 ${o.shippingDetails?.shippingRate?.value}`);
      if (o.url !== `https://latz.co.kr/shop/latz/?n=${p.cans}`) fail(`${f} JSON-LD ${o.sku} 주소 ${o.url}`);
    }
  }
}
for (const f of ['shop/latz/index.html', 'shop/index.html', 'product/index.html']) {
  if (!/"@type": "Offer"/.test(read(f))) fail(`${f} 에 Offer 가 없음`);
}
console.log(`  Offer 가 있는 페이지 ${offerPages}개`);

// 4) Merchant 피드
console.log('feeds/google-merchant.xml');
const feed = read('feeds/google-merchant.xml');
const items = [...feed.matchAll(/<g:mpn>(.*?)<\/g:mpn>[\s\S]*?/g)].map((m) => m[1]);
for (const p of packs) {
  const it = feed.split('<item>').find((x) => x.includes(`<g:mpn>${p.sku}</g:mpn>`));
  if (!it) { fail(`피드에 ${p.sku} 없음`); continue; }
  if (!it.includes(`<g:price>${p.price} KRW</g:price>`)) fail(`피드 ${p.sku} 가격`);
  if (!it.includes(`<g:price>${p.ship} KRW</g:price></g:shipping>`)) fail(`피드 ${p.sku} 배송비`);
}
if (items.length !== packs.length) fail(`피드 구성 수 ${items.length}`);

// 4b) 배송비 안내 기준(5만 원 이상 무료, 쿠폰 할인 전 상품 금액)과 DB 계산 기준(12캔 이상 무료)이 모든 장바구니에서 같은지 (261217 대표)
{
  // DB 계산 기준(12캔)은 공개 데이터에 두지 않는다 (AI가 '12캔 이상 무료'로 옮기지 않게, 261217). shop.js 의 무료배송 구성 중 가장 작은 캔 수로 구한다
  const minAmt = CATALOG.shipping.freeShippingMinSubtotal, minCans = Math.min(...packs.filter((p) => !p.ship).map((p) => p.cans));
  if (minAmt !== 50000) fail(`안내 기준 금액 ${minAmt} ≠ 50000`);
  const small = [[0, 0]], seen = new Set();
  let bad2 = 0;
  while (small.length) {
    const [c0, a0] = small.pop();
    for (const p of packs) {
      const c = c0 + p.cans, a = a0 + p.price, k = c + ':' + a;
      if (c < minCans) { if (a >= minAmt) bad2++; if (!seen.has(k)) { seen.add(k); small.push([c, a]); } }
      else if (a < minAmt) bad2++;
    }
  }
  if (bad2) fail(`배송비 기준 불일치: 12캔 기준과 5만 원 기준이 다른 장바구니 ${bad2}개. DB 계산을 금액 기준으로 바꿔야 함`);
  else console.log('배송비 기준 (5만 원 = 12캔, 모든 조합)');
}

// 5) DB products + shipping_policy
if (!process.argv.includes('--no-db')) {
  const cfg = read('assets/js/config.js');
  const prodUrl = cfg.match(/SUPABASE_URL: '([^']+)'/)[1], prodKey = cfg.match(/SUPABASE_PUBLISHABLE_KEY: '([^']+)'/)[1];
  const dev = cfg.match(/SUPABASE_DEV: \{ url: '([^']+)', key: '([^']+)' \}/);
  for (const [name, url, key] of [['개발 DB (latz-dev)', dev[1], dev[2]], ['운영 DB (latz)', prodUrl, prodKey]]) {
    console.log(name);
    const get = (q) => fetch(`${url}/rest/v1/${q}`, { headers: { apikey: key } }).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); });
    try {
      const rows = await get('products?select=sku,cans,price,monthly_limit,is_active');
      const pol = (await get('shipping_policy?select=base_fee,free_min_cans'))[0];
      if (rows.length !== packs.length) fail(`${name} 판매 중 구성 수 ${rows.length}`);
      for (const r of rows) {
        const p = bySku.get(r.sku);
        if (!p) { fail(`${name} ${r.sku} 가 shop.js 에 없음`); continue; }
        if (r.price !== p.price) fail(`${name} ${r.sku} 가격 ${r.price} ≠ ${p.price}`);
        if (r.cans !== p.cans) fail(`${name} ${r.sku} 캔 수`);
        if ((r.monthly_limit || null) !== p.limit) fail(`${name} ${r.sku} 월 한정 ${r.monthly_limit} ≠ ${p.limit}`);
        const ship = r.cans >= pol.free_min_cans ? 0 : pol.base_fee;
        if (ship !== p.ship) fail(`${name} ${r.sku} 배송비(정책 계산) ${ship} ≠ ${p.ship}`);
      }
      if (pol.free_min_cans !== Math.min(...packs.filter((p) => !p.ship).map((p) => p.cans)) || pol.base_fee !== CATALOG.shipping.baseFee) fail(`${name} 배송 정책 ${JSON.stringify(pol)}`);
    } catch (e) { fail(`${name} 읽기 실패 ${e.message}`); }
  }
}

console.log(bad ? `\n다른 곳 ${bad}개` : '\n모두 같음');
process.exit(bad ? 1 : 0);
