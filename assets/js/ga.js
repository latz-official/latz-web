/* 261205 Google Analytics 4. 측정 ID 를 넣으면 켜지고, 비어 있으면 아무것도 하지 않는다.
   - 방문(page_view)은 자동
   - 구매하기 버튼 클릭: 'click_buy' 이벤트, from = 버튼 위치(hero, shop, sticky ...)
   - 스마트스토어 쪽 유입·구매는 NT 꼬리표로 스마트스토어 통계에서 본다 (go/buy/index.html) */
(function () {
  var ID = 'G-H1Y88S010K'; // GA4 속성 '라츠 LATZ 웹사이트' (261205)
  if (!ID) return;
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
  document.head.appendChild(s);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  gtag('js', new Date());
  var isDev = /^(dev\.latz\.co\.kr|localhost|127\.0\.0\.1)$/.test(location.hostname);
  gtag('config', ID, isDev ? { debug_mode: true } : undefined);
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href*="/go/buy"], a[href*="/cart/"][href*="add="], a[href*="/shop/"][href*="from="]');
    if (!a) return;
    var href = a.getAttribute('href') || '';
    var m = /[?&]from=([\w-]+)/.exec(href);
    // 261205: 서브 페이지 구매하기는 샵으로 감 → 'click_shop', 스마트스토어로 가는 건 'click_buy'
    gtag('event', href.indexOf('/go/buy') >= 0 || href.indexOf('add=') >= 0 ? 'click_buy' : 'click_shop', { from: m ? m[1] : 'etc', page: location.pathname, transport_type: 'beacon' });
  });
})();

/* 261218 Meta 픽셀 (데이터세트 '라츠 LATZ 웹사이트', ID 1090658640712461) + 270101 GA4 전자상거래 통합 래퍼.
   - window.latzTrack(이름, 값, eventID) 한 번 호출로 Meta 픽셀과 GA4 표준 이벤트를 동시에 전송한다:
       ViewContent <-> view_item / AddToCart <-> add_to_cart / InitiateCheckout <-> begin_checkout
       Purchase <-> purchase (items, transaction_id 포함) / CompleteRegistration <-> sign_up
   - 이름/이메일/전화번호 같은 개인정보는 보내지 않는다. ID 를 비우면 Meta 픽셀만 꺼진다 */
(function () {
  var SKU_MAP = {
    'latz-6': { name: '라츠 355ml 1박스 (6캔)', price: 35400 },
    'latz-12': { name: '라츠 355ml 2박스 (12캔)', price: 69800 },
    'latz-24': { name: '라츠 355ml 3+1박스 (24캔)', price: 106000 },
    'latz-48': { name: '라츠 355ml 6+2박스 (48캔)', price: 192800 },
    'latz': { name: '라츠 355ml', price: 35400 }
  };
  var GA_EVENT_MAP = {
    ViewContent: 'view_item',
    AddToCart: 'add_to_cart',
    InitiateCheckout: 'begin_checkout',
    Purchase: 'purchase',
    CompleteRegistration: 'sign_up'
  };
  function toGaItems(params) {
    if (!params) return [];
    if (Array.isArray(params.items) && params.items.length) return params.items;
    if (Array.isArray(params.contents) && params.contents.length) {
      return params.contents.map(function (c) {
        var id = c.id || c.sku || 'latz';
        var info = SKU_MAP[id] || { name: id, price: 0 };
        var price = typeof c.item_price === 'number' ? c.item_price : info.price;
        return { item_id: id, item_name: c.item_name || info.name, price: price, quantity: Math.max(1, c.quantity || c.qty || 1) };
      });
    }
    if (Array.isArray(params.content_ids) && params.content_ids.length) {
      return params.content_ids.map(function (id) {
        var info = SKU_MAP[id] || { name: params.content_name || id, price: 0 };
        return { item_id: id, item_name: info.name, price: typeof params.value === 'number' ? params.value : info.price, quantity: 1 };
      });
    }
    return [];
  }
  window.latzSkuInfo = function (sku) { return SKU_MAP[sku] || null; };

  var ID = '1090658640712461';
  var metaEnabled = !!(ID && !/^\/admin\//.test(location.pathname));
  if (metaEnabled) {
    /* eslint-disable */
    !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v;
      s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    /* eslint-enable */
    fbq('init', ID);
    fbq('track', 'PageView');
  }

  window.latzTrack = function (name, params, eventId) {
    var p = params || {};
    if (metaEnabled) {
      try {
        var metaParams = {};
        Object.keys(p).forEach(function (k) { if (k !== 'items') metaParams[k] = p[k]; });
        fbq('track', name, metaParams, eventId ? { eventID: String(eventId) } : undefined);
      } catch (e) { /* 무시 */ }
    }
    var gaName = GA_EVENT_MAP[name];
    if (gaName && window.gtag) {
      try {
        if (gaName === 'sign_up') {
          window.gtag('event', 'sign_up', { method: p.method || 'social' });
        } else {
          var items = toGaItems(p);
          var gaPayload = { currency: p.currency || 'KRW' };
          if (typeof p.value === 'number') gaPayload.value = p.value;
          else if (items.length) gaPayload.value = items.reduce(function (sum, it) { return sum + (Number(it.price) || 0) * (Number(it.quantity) || 1); }, 0);
          if (gaName === 'purchase' && eventId) gaPayload.transaction_id = String(eventId);
          if (items.length) gaPayload.items = items;
          window.gtag('event', gaName, gaPayload);
        }
      } catch (e) { /* 무시 */ }
    }
  };

  if (!/^\/admin\//.test(location.pathname) && /^\/shop\/latz(\/(alt|taste|cal))?\/?$/.test(location.pathname)) {
    window.latzTrack('ViewContent', {
      content_ids: ['latz'],
      content_type: 'product_group',
      content_name: '라츠 355ml',
      currency: 'KRW',
      value: 35400
    });
  }
})();

/* 261211 가입 경로 기록용: 이 브라우저의 "첫 방문" 값을 localStorage(latz_attr)에 30일 동안 적어 둔다.
   가입을 마칠 때 account.js 가 이 값을 서버로 보내 signup_attribution 에 남긴다. 이미 적어 둔 값은 덮어쓰지 않는다(첫 방문 기준).
   개인정보는 없다: 첫 페이지 경로, 들어온 사이트 주소(host 만), UTM, ref, from 꼬리표 */
(function () {
  try {
    var KEY = 'latz_attr', TTL = 30 * 864e5;
    var cur = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (cur && cur.at && Date.now() - cur.at < TTL) return;
    var q = new URLSearchParams(location.search);
    var pick = function (n, max) { var v = (q.get(n) || '').trim(); return v ? v.slice(0, max || 100) : undefined; };
    var host;
    try { host = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ''; } catch (e) { host = ''; }
    // 우리 사이트 안에서 온 이동은 유입 사이트로 치지 않는다
    if (/(^|\.)latz\.co\.kr$/.test(host) || host === location.hostname) host = '';
    var v = {
      landing: location.pathname.slice(0, 200), ref_host: host ? host.slice(0, 100) : undefined,
      utm_source: pick('utm_source'), utm_medium: pick('utm_medium'), utm_campaign: pick('utm_campaign'),
      utm_content: pick('utm_content'), utm_term: pick('utm_term'), ref: pick('ref', 50), from: pick('from', 50), at: Date.now()
    };
    Object.keys(v).forEach(function (k) { if (v[k] === undefined) delete v[k]; });
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch (e) { /* 저장소를 못 쓰는 브라우저는 그냥 넘어간다 */ }
})();

/* 261228 7일 유입 보강: URL 에 utm_* 또는 fbclid 가 있으면 1st-party 쿠키 + localStorage(latz_utm_7d)에 7일간 보관한다.
   PG 결제창·본인인증 리다이렉트 뒤에도 주문 생성 시 유입 값이 유실되지 않도록 latz-auth.js / checkout.js 가 보조로 읽는다. */
(function () {
  try {
    var q = new URLSearchParams(location.search);
    var KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid'];
    var fresh = {};
    KEYS.forEach(function (k) {
      var val = (q.get(k) || '').trim();
      if (val) fresh[k] = val.slice(0, k === 'fbclid' ? 200 : 100);
    });
    if (!Object.keys(fresh).length) return;
    fresh.at = Date.now();
    var MAX_AGE = 7 * 86400; // 7일 (초)
    var raw = JSON.stringify(fresh);
    try { localStorage.setItem('latz_utm_7d', raw); } catch (e) { /* 무시 */ }
    var sec = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = 'latz_utm_7d=' + encodeURIComponent(raw) + '; Path=/; Max-Age=' + MAX_AGE + '; SameSite=Lax' + sec;
    if (fresh.fbclid && !/(?:^|; )_fbc=/.test(document.cookie)) {
      document.cookie = '_fbc=' + encodeURIComponent('fb.1.' + Date.now() + '.' + fresh.fbclid) + '; Path=/; Max-Age=' + MAX_AGE + '; SameSite=Lax' + sec;
    }
  } catch (e) { /* 무시 */ }
})();

/* 261215 가입 전 유입 경로 전체 기록 (latz_journey). 위 latz_attr 는 "첫 방문" 한 번만, 이것은 방문할 때마다 쌓는다.
   - 방문(세션) 하나 = 들어온 곳(다른 사이트 주소는 host 만, UTM 5종, ref, from) + 그 방문에서 본 페이지 순서(경로와 시각)
   - 새 방문으로 치는 때: 30분 넘게 아무 페이지도 안 봤거나, 다른 사이트·UTM·ref·from 꼬리표를 달고 들어왔을 때
   - 이 브라우저에만 두고(마지막 방문부터 90일), 회원가입을 마칠 때 account.js 가 서버로 보내 signup_attribution.journey 에 남긴 뒤 지운다
   - 개인정보는 없다: 이름·이메일·검색어 입력값은 적지 않고, 페이지 주소는 경로만(쿼리는 상품 묶음 n 만) 적는다
   - 최대 30번 방문(오래된 것부터 버림), 방문마다 40페이지(처음 10개 + 최근 30개), 전체 40KB */
(function () {
  try {
    var KEY = 'latz_journey', IDLE = 30 * 6e4, TTL = 90 * 864e5, MAX_VISITS = 30, MAX_PAGES = 40, KEEP_HEAD = 10, MAX_BYTES = 40000;
    var path = location.pathname;
    if (/^\/(admin|auth)\//.test(path)) return; // 관리자, 로그인 처리 화면은 적지 않는다
    var q = new URLSearchParams(location.search);
    var n = q.get('n');
    var page = (path + (n && /^[0-9]{1,3}$/.test(n) ? '?n=' + n : '')).slice(0, 200);
    var now = Date.now();
    var j = null;
    try { j = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { j = null; }
    if (!j || j.v !== 1 || !Array.isArray(j.s) || !(now - (j.last || 0) < TTL)) j = { v: 1, s: [], last: 0 };

    var host;
    try { host = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ''; } catch (e) { host = ''; }
    if (/(^|\.)latz\.co\.kr$/.test(host) || host === location.hostname) host = '';
    var src = {};
    if (host) src.ref_host = host.slice(0, 100);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) {
      var v = (q.get(k) || '').trim(); if (v) src[k] = v.slice(0, 100);
    });
    ['ref', 'from'].forEach(function (k) { var v = (q.get(k) || '').trim(); if (v) src[k] = v.slice(0, 50); });
    // 사이트 안 링크에 붙은 from 꼬리표(예: /shop/?from=hero)는 새 방문으로 치지 않는다
    var external = host || Object.keys(src).some(function (k) { return k !== 'from'; });

    var cur = j.s[j.s.length - 1];
    var fresh = false;
    if (!cur || now - (j.last || 0) > IDLE || external) {
      cur = { at: now, pages: [] };
      Object.keys(src).forEach(function (k) { cur[k] = src[k]; });
      j.s.push(cur);
      fresh = true;
    }
    if (!cur.sid) cur.sid = uuid(); // 261215 방문(세션) 번호: 서버 방문 기록(site_pageviews)에서 같은 방문을 묶는다
    var lastP = cur.pages[cur.pages.length - 1];
    if (!(lastP && lastP.p === page && now - lastP.t < 1e4)) cur.pages.push({ p: page, t: now }); // 새로고침은 한 번만
    if (cur.pages.length > MAX_PAGES) cur.pages.splice(KEEP_HEAD, cur.pages.length - MAX_PAGES);
    j.last = now;
    while (j.s.length > MAX_VISITS) j.s.shift();
    var out = JSON.stringify(j);
    while (out.length > MAX_BYTES && j.s.length > 1) { j.s.shift(); out = JSON.stringify(j); }
    localStorage.setItem(KEY, out);

    /* 261215 서버 방문 기록: 페이지를 열 때마다 /api/track 에 한 줄 (방문자 번호, 방문 번호, 페이지, 들어온 곳은 방문 첫 페이지에만)
       방문자 번호(latz_vid)는 이 브라우저에 만든 무작위 값. 마지막 방문부터 13개월 뒤 새로 만든다. 이름/연락처는 보내지 않는다 */
    var vid = null;
    try {
      var vv = JSON.parse(localStorage.getItem('latz_vid') || 'null');
      if (vv && /^[0-9a-f-]{36}$/.test(vv.id) && now - (vv.last || 0) < 395 * 864e5) vid = vv.id;
    } catch (e) { vid = null; }
    if (!vid) vid = uuid();
    localStorage.setItem('latz_vid', JSON.stringify({ id: vid, last: now }));
    var ua = navigator.userAgent || '';
    var device = /iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'mobile' : 'desktop';
    var t = { vid: vid, sid: cur.sid, path: page, device: device };
    if (fresh) Object.keys(src).forEach(function (k) { t[k] = src[k]; });
    if (window.fetch) {
      fetch('/api/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t), keepalive: true, credentials: 'same-origin' })
        .catch(function () { /* 기록 실패는 화면에 영향 없음 */ });
    }
    // 270101 상세페이지 행동 이벤트(detail.js)에서 같은 vid/sid 로 /api/track 에 보낼 수 있도록 공개 헬퍼 제공
    window.latzSession = { vid: vid, sid: cur.sid, path: page };
    window.latzSendPageEvent = function (ev) {
      try {
        if (!ev || !ev.event_type) return;
        var payload = { vid: vid, sid: cur.sid, path: page, event_type: ev.event_type };
        if (ev.section_id) payload.section_id = String(ev.section_id).slice(0, 40);
        if (ev.action_name) payload.action_name = String(ev.action_name).slice(0, 40);
        if (typeof ev.max_scroll_pct === 'number') payload.max_scroll_pct = Math.max(0, Math.min(100, Math.round(ev.max_scroll_pct)));
        if (typeof ev.dwell_ms === 'number') payload.dwell_ms = Math.max(0, Math.min(86400000, Math.round(ev.dwell_ms)));
        if (ev.meta && typeof ev.meta === 'object') payload.meta = ev.meta;
        var jsonStr = JSON.stringify(payload);
        if (navigator.sendBeacon && ev.event_type === 'page_exit') {
          navigator.sendBeacon('/api/track', new Blob([jsonStr], { type: 'application/json' }));
        } else if (window.fetch) {
          fetch('/api/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: jsonStr, keepalive: true, credentials: 'same-origin' })
            .catch(function () { /* 무시 */ });
        }
      } catch (e) { /* 무시 */ }
    };
  } catch (e) { /* 저장소를 못 쓰는 브라우저는 그냥 넘어간다 */ }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
})();
