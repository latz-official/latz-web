// 261217 /products.json(api/_lib/catalog.js), 상품 JSON-LD, Merchant 피드, shop.js, DB products 의 가격/sku 가 모두 같은지 확인 (읽기 전용)
//   node scripts/check-catalog.mjs            → shop.js 와 생성 파일끼리 + 개발 DB(latz-dev) + 운영 DB(latz)
//   node scripts/check-catalog.mjs --no-db    → DB 없이 파일끼리만
// DB 는 공개 키(publishable, assets/js/config.js 에 있는 값)로 products 표를 읽기만 한다 (RLS: 판매 중 상품만 보임)
import { readFileSync } from 'node:fs';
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

// 3) 상품 페이지 JSON-LD
console.log('shop/latz/index.html JSON-LD');
const html = read('shop/latz/index.html');
const ld = JSON.parse(html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/)[1]);
const offers = ld.offers.offers || ld.offers;
if (offers.length !== packs.length) fail(`JSON-LD 구성 수 ${offers.length}`);
for (const o of offers) {
  const p = bySku.get(o.sku);
  if (!p) { fail(`JSON-LD ${o.sku} 가 shop.js 에 없음`); continue; }
  if (+o.price !== p.price) fail(`JSON-LD ${o.sku} 가격 ${o.price} ≠ ${p.price}`);
  if (+o.shippingDetails.shippingRate.value !== p.ship) fail(`JSON-LD ${o.sku} 배송비 ${o.shippingDetails.shippingRate.value}`);
}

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
      if (pol.free_min_cans !== CATALOG.shipping.freeShippingMinCans || pol.base_fee !== CATALOG.shipping.baseFee) fail(`${name} 배송 정책 ${JSON.stringify(pol)}`);
    } catch (e) { fail(`${name} 읽기 실패 ${e.message}`); }
  }
}

console.log(bad ? `\n다른 곳 ${bad}개` : '\n모두 같음');
process.exit(bad ? 1 : 0);
