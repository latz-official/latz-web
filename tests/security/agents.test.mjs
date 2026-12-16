// 261217 에이전트 커머스: AI 에이전트 구분과 /products.json 재고 붙이기 (DB 없이 돎)
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentOf } from '../../api/_lib/agents.js';
import { withStock } from '../../api/catalog.js';
import { CATALOG } from '../../api/_lib/catalog.js';

const req = (headers) => new Request('https://latz.co.kr/products.json', { headers });

test('에이전트 구분: 알려진 AI 는 이름, 일반 브라우저와 검색 로봇은 null', () => {
  assert.equal(agentOf(req({ 'user-agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot' })), 'chatgpt-user');
  assert.equal(agentOf(req({ 'user-agent': 'Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)' })), 'oai-searchbot');
  assert.equal(agentOf(req({ 'user-agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)' })), 'claude-user');
  assert.equal(agentOf(req({ 'user-agent': 'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)' })), 'perplexitybot');
  assert.equal(agentOf(req({ 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' })), null);
  assert.equal(agentOf(req({ 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' })), null);
  assert.equal(agentOf(req({ 'user-agent': 'Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)' })), null);
  assert.equal(agentOf(req({})), null);
});

test('에이전트 구분: 서명 헤더(Signature-Agent)가 있으면 그 호스트로', () => {
  assert.equal(agentOf(req({ 'user-agent': 'Mozilla/5.0 Chrome/131.0', 'signature-agent': '"https://chatgpt.com"' })), 'chatgpt-agent');
  assert.equal(agentOf(req({ 'signature-agent': '"https://unknown.example"' })), 'signed-agent');
});

test('에이전트 이름은 DB check 형식(소문자/숫자/하이픈 40자)에 맞다', () => {
  const uas = ['ChatGPT-User', 'ChatGPT Agent', 'OAI-SearchBot', 'GPTBot', 'Claude-User', 'Claude-SearchBot', 'Claude-Agent', 'OAI-AdsBot', 'ClaudeBot', 'Perplexity-User',
    'PerplexityBot', 'Google-Agent', 'Gemini-Deep-Research', 'meta-externalagent', 'Copilot', 'NaverBot-AI', 'MistralAI-User', 'DuckAssistBot', 'Amazonbot', 'Bytespider'];
  for (const ua of uas) {
    const a = agentOf(req({ 'user-agent': `Mozilla/5.0 (compatible; ${ua}/1.0)` }));
    assert.match(a, /^[a-z0-9-]{1,40}$/, ua);
  }
});

test('products.json: 재고를 붙여도 가격/sku/장바구니 주소는 그대로', () => {
  const out = withStock(CATALOG, [
    { sku: 'latz-48', available: 3, sold_out: false },
    { sku: 'latz-6', available: null, sold_out: true },
    { sku: 'latz-12', available: null, sold_out: false },
  ]);
  const by = Object.fromEntries(out.offers.map((o) => [o.sku, o]));
  assert.equal(by['latz-48'].availability, 'LimitedAvailability');
  assert.equal(by['latz-48'].remaining, 3);
  assert.equal(by['latz-6'].availability, 'OutOfStock');
  assert.equal(by['latz-12'].availability, 'InStock');
  for (const o of out.offers) {
    const base = CATALOG.offers.find((x) => x.sku === o.sku);
    assert.equal(o.price, base.price);
    assert.equal(o.cartUrl, base.cartUrl);
  }
  assert.ok(out.stockCheckedAt);
  // DB 를 못 읽으면 고정 값 그대로
  const none = withStock(CATALOG, null);
  assert.equal(none.stockCheckedAt, null);
  assert.deepEqual(none.offers, CATALOG.offers);
});

test('products.json: 정가(list)는 기계용 데이터에 넣지 않는다', () => {
  for (const o of CATALOG.offers) assert.equal('listPrice' in o, false);
});
