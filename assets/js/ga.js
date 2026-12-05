/* 261205 Google Analytics 4. 측정 ID 를 넣으면 켜지고, 비어 있으면 아무것도 하지 않는다.
   - 방문(page_view)은 자동
   - 구매하기 버튼 클릭: 'click_buy' 이벤트, from = 버튼 위치(hero, shop, sticky ...)
   - 스마트스토어 쪽 유입·구매는 NT 꼬리표로 스마트스토어 통계에서 본다 (go/buy/index.html) */
(function () {
  var ID = 'G-H1Y88S010K'; // GA4 속성 '라츠 LATZ 웹사이트' (casey@lagerchill.com, 261205)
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
    var a = e.target.closest && e.target.closest('a[href*="/go/buy"]');
    if (!a) return;
    var m = /[?&]from=([\w-]+)/.exec(a.getAttribute('href') || '');
    gtag('event', 'click_buy', { from: m ? m[1] : 'etc', page: location.pathname, transport_type: 'beacon' });
  });
})();
