/* 261208 상품 상세(/shop/latz/) 아래쪽 상세정보 구역.
   - 구성 고르기 카드: 가격은 shop.js 의 LATZ_PACKS 그대로 (값을 여기서 따로 두지 않음)
   - 휴대폰 아래 고정 구매 바: 위 구매 상자의 구매하기(#pd-buy)가 화면 위로 지나가면 보임. 누르면 #pd-buy 를 그대로 누름 (결제 동작은 그대로) */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var packs = window.LATZ_PACKS || [];
  var curN = +new URLSearchParams(location.search).get('n') || 24;

  var pick = $('dt-pick');
  if (pick && typeof won === 'function') {
    pick.querySelectorAll('a[data-n]').forEach(function (a) {
      var p = packs.filter(function (x) { return x.n === +a.dataset.n; })[0];
      if (!p) return;
      a.querySelector('em').textContent = won(p.price) + (p.ship ? ' + 배송비 ' + won(p.ship) : ' / 무료배송');
    });
    function mark() {
      var n = +new URLSearchParams(location.search).get('n') || curN;
      pick.querySelectorAll('a[data-n]').forEach(function (a) { a.classList.toggle('on', +a.dataset.n === n); });
    }
    mark();
  }

  var bar = $('dt-bar'), buy = $('pd-buy');
  if (!bar || !buy || !('IntersectionObserver' in window)) return;
  function sync() {
    $('dt-bar-n').textContent = '라츠 355ml ' + ($('pd-n') ? $('pd-n').textContent : '');
    $('dt-bar-price').textContent = $('pd-total') ? $('pd-total').textContent : '';
    $('dt-bar-buy').textContent = buy.textContent;
  }
  var barIo = new IntersectionObserver(function (es) {
    var e = es[0];
    var past = !e.isIntersecting && e.boundingClientRect.top < 0;
    if (past) sync();
    bar.classList.toggle('on', past);
    bar.setAttribute('aria-hidden', past ? 'false' : 'true');
    $('dt-bar-buy').tabIndex = past ? 0 : -1;
  });
  barIo.observe(buy);
  $('dt-bar-buy').addEventListener('click', function () { buy.click(); });
})();
