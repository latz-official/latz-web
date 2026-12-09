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
  var IMG = { 'latz-6': 'shop2-p6', 'latz-12': 'shop2-p12', 'latz-24': 'shop2-p24', 'latz-48': 'shop2-p48' };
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
    // 재고 수량은 서버가 10개 미만일 때만 알려 줌(available). 부족 여부는 short
    var out = l.soldOut || l.short;
    var max = l.available != null ? Math.min(20, l.available) : 20;
    return '<li class="line' + (out ? ' is-out' : '') + '" data-sku="' + esc(l.sku) + '">' +
      '<span class="thumb"><img src="/assets/img/gen/' + (IMG[l.sku] || 'shop2-p6') + '-720.webp" alt="" width="76" height="76" loading="lazy">' +
      (editable ? '' : '<span class="qty-badge" aria-label="수량 ' + l.qty + '개">' + l.qty + '</span>') + '</span>' +
      '<div><p class="line-name">' + esc(l.name) + '</p><p class="line-sub">' +
      (l.listPrice > l.unitPrice ? '<s title="캔당 6,500원 정상가 기준">' + won(l.listPrice) + '</s> ' : '') + won(l.unitPrice) +
      (l.listPrice > l.unitPrice ? ' <small style="opacity:.7">(캔당 6,500원 정상가 대비)</small>' : '') +
      (l.gift ? ' / 사은품 ' + esc(l.gift) : '') + '</p></div>' +
      '<p class="line-price">' + won(l.lineTotal) + '</p>' +
      (editable ? '<div class="line-ctl"><span class="stepper"><button type="button" data-d="-1" aria-label="수량 빼기"' + (l.qty <= 1 ? ' disabled' : '') + '>−</button>' +
        '<output aria-live="polite">' + l.qty + '</output><button type="button" data-d="1" aria-label="수량 더하기"' + (l.qty >= max ? ' disabled' : '') + '>+</button></span>' +
        '<button type="button" class="rm" data-rm aria-label="' + esc(l.name) + ' 삭제"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg></button></div>' : '') +
      (out ? '<p class="line-warn">' + (l.soldOut ? '품절된 상품입니다. 삭제해 주세요.'
        : l.available != null ? '남은 재고가 ' + l.available + '개입니다. 수량을 줄여 주세요.' : '재고가 부족합니다. 수량을 줄여 주세요.') + '</p>'
        : editable && l.available != null ? '<p class="line-low">' + l.available + '개 남았어요</p>' : '') +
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
    var pt = document.querySelector('[data-paybar-total]'); if (pt) pt.textContent = won(q.total);
    // 무료배송까지 남은 캔 (장바구니)
    var sb = document.querySelector('[data-ship-bar]');
    if (sb && q.freeMinCans) {
      var left = Math.max(0, q.freeMinCans - q.cans);
      sb.hidden = false;
      sb.querySelector('[data-ship-bar-text]').innerHTML = left ? '<b>' + left + '캔</b> 더 담으면 무료배송이에요' : '무료배송 조건을 채웠어요';
      sb.querySelector('[data-ship-bar-fill]').style.width = Math.min(100, Math.round(q.cans / q.freeMinCans * 100)) + '%';
    }
    Array.prototype.forEach.call(root.querySelectorAll('[data-row="discount"]'), function (e) { e.hidden = !q.discount; });
    var dl = root.querySelector('dt[data-row="discount"]');
    if (dl) dl.textContent = q.discountKind === 'first_order' ? '첫 주문 할인 (' + q.firstOrder.rate + '%)' : '쿠폰 할인';
    // 첫 주문 할인 안내: 인증 전(모름)·대상·이미 받음. 261210부터 꺼져 있음(active:false) → 안내 숨김 (혜택은 가입 쿠폰)
    var fo = root.querySelector('[data-fo-hint]'), f = q.firstOrder;
    if (fo) fo.hidden = true;
    if (fo && f && f.active !== false) {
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

  // ------------------------------------------------------------ 모바일 아래 고정 결제 막대
  // 화면의 원래 버튼(주문하기·결제하기)이 보이지 않을 때만 띄우고, 누르면 원래 버튼을 대신 누른다
  function paybar() {
    var bar = document.querySelector('[data-paybar]');
    var main = document.querySelector('[data-go-checkout], [data-pay]');
    if (!bar || !main) return;
    bar.querySelector('[data-paybar-go]').addEventListener('click', function () { main.click(); });
    var visible = true;
    function sync() {
      var off = main.disabled || main.getAttribute('aria-disabled') === 'true';
      bar.hidden = visible || !main.offsetParent;   // 버튼이 숨은 화면(빈 장바구니 등)에서는 안 띄움
      bar.querySelector('[data-paybar-go]').classList.toggle('is-disabled', off);
      document.body.style.paddingBottom = visible ? '' : bar.offsetHeight + 'px';
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; sync(); }).observe(main);
    }
    new MutationObserver(sync).observe(main, { attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paybar); else paybar();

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
      root.classList.toggle('is-empty', !items.length);   // 빈 장바구니: 오른쪽 결제 상자 숨기고 가운데로
      if (!items.length) { linesEl.innerHTML = ''; return; }
      var my = ++seq;
      window.LatzAuth.api('/orders/quote', { body: { items: items } }).then(function (q) {
        if (my !== seq) return;
        msg('');
        linesEl.innerHTML = q.lines.map(function (l) { return lineHtml(l, true); }).join('');
        fillSummary(q);
        var blocked = q.lines.some(function (l) { return l.soldOut || l.short; }) || (q.shortage && q.shortage.length);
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
