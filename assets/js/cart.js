/* 261206 장바구니 (묶음 ⓑ). latz-auth.js 다음에 불러온다.
   window.LatzCart
     .items()               [{ sku, qty }]  이 브라우저에 담긴 상품 (회원·비회원 같음, localStorage)
     .add(sku, qty) / .set(sku, qty) / .remove(sku) / .clear() / .removeSkus([sku…])
   - 가격·배송비·재고는 여기서 계산하지 않는다. 화면 표시용 금액도 서버 /api/orders/quote 가 DB 기준으로 계산
   - /cart/?add=latz-24&qty=1 로 들어오면 담고 주소를 정리한다 (config.js checkoutHref 가 만드는 주소) */
(function () {
  var KEY = 'latz_cart_v1';
  var SKU = /^[a-z0-9-]{1,40}$/;

  function read() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(v) ? v.filter(function (i) { return i && SKU.test(i.sku) && i.qty >= 1; })
        .map(function (i) { return { sku: i.sku, qty: Math.min(20, Math.max(1, i.qty | 0)) }; }) : [];
    } catch (e) { return []; }
  }
  function write(items) {
    try { localStorage.setItem(KEY, JSON.stringify(items.slice(0, 10))); } catch (e) { /* 저장 불가(사생활 보호 모드 등) */ }
    if (window.LatzAuth) window.LatzAuth.setCartCount(null);
  }
  var api = {
    items: read,
    add: function (sku, qty) {
      if (!SKU.test(sku)) return;
      var items = read(), hit = items.filter(function (i) { return i.sku === sku; })[0];
      if (hit) hit.qty = Math.min(20, hit.qty + (qty || 1)); else items.push({ sku: sku, qty: Math.min(20, Math.max(1, qty || 1)) });
      write(items);
    },
    set: function (sku, qty) {
      write(read().map(function (i) { return i.sku === sku ? { sku: sku, qty: Math.min(20, Math.max(1, qty | 0)) } : i; }));
    },
    remove: function (sku) { write(read().filter(function (i) { return i.sku !== sku; })); },
    removeSkus: function (skus) { write(read().filter(function (i) { return skus.indexOf(i.sku) < 0; })); },
    clear: function () { write([]); }
  };
  window.LatzCart = api;

  // ------------------------------------------------------------ 공통 화면 도우미 (checkout.js 도 씀)
  var IMG = { 'latz-6': 'pack-6', 'latz-12': 'pack-12', 'latz-24': 'pack-24', 'latz-48': 'pack-24' };
  function won(v) { return (+v || 0).toLocaleString('ko-KR') + '원'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function msg(text, kind) {
    var el = document.querySelector('.acct-msg');
    if (!el) return;
    if (!text) { el.hidden = true; return; }
    el.textContent = text; el.hidden = false;
    el.className = 'acct-msg' + (kind === 'error' ? ' is-error' : kind === 'ok' ? ' is-ok' : '');
    if (kind === 'error') el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function lineHtml(l, editable) {
    var out = l.soldOut || (l.available != null && l.qty > l.available);
    return '<li class="line' + (out ? ' is-out' : '') + '" data-sku="' + esc(l.sku) + '">' +
      '<img src="/assets/img/gen/' + (IMG[l.sku] || 'pack-6') + '-720.webp" alt="" width="64" height="64" loading="lazy">' +
      '<div><p class="line-name">' + esc(l.name) + '</p><p class="line-sub">' +
      (l.listPrice > l.unitPrice ? '<s>' + won(l.listPrice) + '</s>' : '') + won(l.unitPrice) + (editable ? '' : ' × ' + l.qty + '개') +
      (l.gift ? ' · 사은품 ' + esc(l.gift) : '') + '</p></div>' +
      '<p class="line-price">' + won(l.lineTotal) + '</p>' +
      (editable ? '<div class="line-ctl"><span class="stepper"><button type="button" data-d="-1" aria-label="수량 빼기"' + (l.qty <= 1 ? ' disabled' : '') + '>−</button>' +
        '<output aria-live="polite">' + l.qty + '</output><button type="button" data-d="1" aria-label="수량 더하기"' + (l.qty >= Math.min(20, l.available || 20) ? ' disabled' : '') + '>+</button></span>' +
        '<button type="button" class="rm" data-rm>삭제</button></div>' : '') +
      (out ? '<p class="line-warn">' + (l.soldOut ? '품절된 상품입니다. 삭제해 주세요.' : '남은 재고가 ' + l.available + '개입니다. 수량을 줄여 주세요.') + '</p>' : '') +
      '</li>';
  }
  function fillSummary(q) {
    var root = document.querySelector('[data-summary]');
    if (!root) return;
    function set(k, v) { var e = root.querySelector('[data-sum="' + k + '"]'); if (e) e.textContent = v; }
    set('subtotal', won(q.subtotal));
    set('shipping', q.shippingFee ? won(q.shippingFee) : '무료');
    set('discount', '−' + won(q.discount || 0));
    set('total', won(q.total));
    Array.prototype.forEach.call(root.querySelectorAll('[data-row="discount"]'), function (e) { e.hidden = !q.discount; });
    var dl = root.querySelector('dt[data-row="discount"]');
    if (dl) dl.textContent = q.discountKind === 'first_order' ? '첫 주문 할인 (10%)' : '쿠폰 할인';
    // 첫 주문 10% 할인 안내: 인증 전(모름)·대상·이미 받음
    var fo = root.querySelector('[data-fo-hint]'), f = q.firstOrder;
    if (fo && f) {
      fo.hidden = false;
      fo.textContent = f.eligible === null ? '첫 주문이면 결제 직전 본인인증 뒤 상품 금액의 ' + f.rate + '%를 할인해 드립니다.'
        : f.eligible && q.discountKind === 'first_order' ? '첫 주문 ' + f.rate + '% 할인이 적용되었습니다.'
        : f.eligible ? '쿠폰 할인이 더 커서 쿠폰을 적용했습니다. 첫 주문 할인은 다음 주문에 쓸 수 있습니다.'
        : '첫 주문 할인은 이미 받으셨습니다.';
    }
    var hint = root.querySelector('[data-ship-hint]');
    if (hint) hint.textContent = q.shippingFee ? '총 ' + q.freeMinCans + '캔부터 무료배송 (지금 ' + q.cans + '캔)' : '무료배송';
  }
  window.LatzOrderUi = { won: won, esc: esc, msg: msg, lineHtml: lineHtml, fillSummary: fillSummary };

  // ------------------------------------------------------------ /cart/ 화면
  function cartPage() {
    var root = document.querySelector('[data-cart]');
    if (!root) return;
    var params = new URLSearchParams(location.search);
    var add = params.get('add');
    if (add && SKU.test(add)) {
      api.add(add, Math.min(20, Math.max(1, parseInt(params.get('qty'), 10) || 1)));
      history.replaceState(null, '', '/cart/');
    }
    var linesEl = root.querySelector('[data-lines]'), emptyEl = root.querySelector('[data-empty]');
    var go = root.querySelector('[data-go-checkout]');
    var seq = 0;

    function render() {
      var items = read();
      emptyEl.hidden = items.length > 0;
      root.querySelector('[data-summary]').hidden = !items.length;
      if (!items.length) { linesEl.innerHTML = ''; return; }
      var my = ++seq;
      window.LatzAuth.api('/orders/quote', { body: { items: items } }).then(function (q) {
        if (my !== seq) return;
        msg('');
        linesEl.innerHTML = q.lines.map(function (l) { return lineHtml(l, true); }).join('');
        fillSummary(q);
        var blocked = q.lines.some(function (l) { return l.soldOut || l.qty > l.available; }) || (q.shortage && q.shortage.length);
        go.classList.toggle('is-disabled', !!blocked);
        go.setAttribute('aria-disabled', blocked ? 'true' : 'false');
        if (blocked) msg('재고가 부족한 상품이 있습니다. 수량을 줄이거나 삭제한 뒤 주문해 주세요.', 'error');
      }).catch(function (e) {
        if (my !== seq) return;
        if (e.code === 'product_unavailable' && e.sku) { api.remove(e.sku); msg('판매가 끝난 상품을 장바구니에서 뺐습니다.', 'error'); return render(); }
        msg(e.message || '장바구니를 불러오지 못했습니다.', 'error');
      });
    }
    linesEl.addEventListener('click', function (e) {
      var li = e.target.closest('[data-sku]'); if (!li) return;
      var sku = li.getAttribute('data-sku');
      if (e.target.closest('[data-rm]')) { api.remove(sku); return render(); }
      var b = e.target.closest('[data-d]'); if (!b) return;
      var cur = read().filter(function (i) { return i.sku === sku; })[0];
      if (cur) { api.set(sku, cur.qty + (+b.getAttribute('data-d'))); render(); }
    });
    go.addEventListener('click', function (e) {
      if (go.getAttribute('aria-disabled') === 'true') { e.preventDefault(); msg('재고가 부족한 상품이 있습니다. 수량을 줄이거나 삭제한 뒤 주문해 주세요.', 'error'); }
    });
    window.addEventListener('storage', function (e) { if (e.key === KEY) render(); });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cartPage); else cartPage();
})();
