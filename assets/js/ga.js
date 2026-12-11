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
  gtag('config', ID);
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href*="/go/buy"], a[href*="/cart/"][href*="add="], a[href*="/shop/"][href*="from="]');
    if (!a) return;
    var href = a.getAttribute('href') || '';
    var m = /[?&]from=([\w-]+)/.exec(href);
    // 261205: 서브 페이지 구매하기는 샵으로 감 → 'click_shop', 스마트스토어로 가는 건 'click_buy'
    gtag('event', href.indexOf('/go/buy') >= 0 || href.indexOf('add=') >= 0 ? 'click_buy' : 'click_shop', { from: m ? m[1] : 'etc', page: location.pathname, transport_type: 'beacon' });
  });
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
