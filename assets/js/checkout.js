/* 261206 주문서·주문 완료·주문 조회 화면 (묶음 ⓑ). cart.js 다음에 불러온다.
   흐름: 주문서 → (성인 인증: 회원 1년 1회 / 비회원 주문마다) → /api/orders/create (서버가 금액 계산·재고 예약)
        → 포트원 결제창 → /order/complete/ 에서 /api/payments/complete (서버가 포트원에 직접 확인)
   - 브라우저는 금액을 서버에 보내지 않는다. 결제창 금액도 create 응답의 total 을 그대로 씀
   - 본인인증 채널 키(config.js)가 비어 있으면: localhost 에서만 시험용 우회 패널을 띄움 (서버도 로컬·시험 모드에서만 허락)
   - 비회원 조회 토큰·인증용 임시 키는 sessionStorage(이 탭)에만 둔다 */
(function () {
  var C = window.LATZ_CONFIG, A = window.LatzAuth, U = window.LatzOrderUi;
  if (!C || !A || !U) return;
  var SDK = 'https://cdn.portone.io/v2/browser-sdk.js';
  var PENDING_KEY = 'latz_pending_order';
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

  function ss(k, v) {
    try {
      if (v === undefined) return JSON.parse(sessionStorage.getItem(k) || 'null');
      if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  function secret() { return A.newIdempotencyKey() + A.newIdempotencyKey(); }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function loadScript(src) {
    return new Promise(function (ok, no) {
      if (document.querySelector('script[src="' + src + '"]')) return ok();
      var s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = function () { ok(); }; s.onerror = function () { no(new Error('스크립트를 불러오지 못했습니다.')); };
      document.head.appendChild(s);
    });
  }
  function loadPortone() { return window.PortOne ? Promise.resolve() : loadScript(SDK); }
  function finalSum(dl, a) {
    var rows = [['상품 금액', U.won(a.subtotal)]];
    if (a.discount) rows.push([a.discountKind === 'first_order' ? '첫 주문 할인' : '쿠폰 할인', '−' + U.won(a.discount)]);
    rows.push(['배송비', a.shippingFee ? U.won(a.shippingFee) : '무료']);
    rows.push(['합계', U.won(a.total)]);
    if (a.refunded) rows.push(['환불된 금액', U.won(a.refunded)]);
    dl.innerHTML = rows.map(function (r, i) {
      var tot = r[0] === '합계';
      return '<dt' + (tot ? ' class="sum-total"' : '') + '>' + r[0] + '</dt><dd>' + r[1] + '</dd>';
    }).join('');
  }
  var METHOD = { card: '카드', transfer: '계좌이체', virtual_account: '가상계좌', mobile: '휴대폰' };
  function methodText(m) {
    if (!m) return '';
    if (m.indexOf('easy_pay') === 0) return { 'easy_pay:kakaopay': '카카오페이', 'easy_pay:naverpay': '네이버페이', 'easy_pay:tosspay': '토스페이', 'easy_pay:samsungpay': '삼성페이', 'easy_pay:payco': '페이코' }[m] || '간편결제';
    return METHOD[m] || m;
  }
  function fmtDate(s) {
    if (!s) return '';
    var d = new Date(s);
    return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function orderKv(dl, o) {
    var r = o.recipient || {};
    var rows = [
      ['주문번호', '<b>' + U.esc(o.orderNo) + '</b>'],
      ['주문 상태', U.esc(o.statusLabel)],
      ['주문일', U.esc(fmtDate(o.createdAt))],
      ['받는 분', U.esc((r.name || '') + ' ' + (r.phone || ''))],
      ['주소', U.esc((r.postcode ? '(' + r.postcode + ') ' : '') + (r.address1 || '') + (r.address2 ? ' ' + r.address2 : ''))]
    ];
    if (r.memo) rows.push(['배송 메모', U.esc(r.memo)]);
    if (o.payment) rows.push(['결제', U.esc(methodText(o.payment.method)) + (o.payment.receiptUrl ? ' / <a href="' + U.esc(o.payment.receiptUrl) + '" target="_blank" rel="noopener">영수증</a>' : '')]);
    if (o.shipping) rows.push(['운송장', U.esc(o.shipping.courier + ' ' + o.shipping.trackingNo)]);
    if (o.expiresAt) rows.push(['결제 기한', U.esc(fmtDate(o.expiresAt))]);
    dl.innerHTML = rows.map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + x[1] + '</dd>'; }).join('');
  }
  // 가상계좌 입금 안내 (완료 화면·주문 조회)
  function depositKv(dl, va, total) {
    if (!va) { dl.innerHTML = '<dt>입금 계좌</dt><dd>주문 조회에서 확인해 주세요.</dd>'; return; }
    var rows = [
      ['은행', U.esc(va.bank || '')],
      ['계좌번호', '<b>' + U.esc(va.accountNumber) + '</b>'],
      ['예금주', U.esc(va.holder || '')],
      ['입금할 금액', '<b>' + U.won(va.amount || total) + '</b>'],
      ['입금 기한', U.esc(fmtDate(va.dueAt))]
    ];
    dl.innerHTML = rows.filter(function (x) { return x[1]; }).map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + x[1] + '</dd>'; }).join('');
  }
  function itemsHtml(o) {
    return o.items.map(function (i) {
      return U.lineHtml({ sku: i.sku, name: i.name, qty: i.qty, unitPrice: i.unitPrice, listPrice: i.unitPrice, lineTotal: i.lineTotal, gift: i.gift, available: null }, false);
    }).join('');
  }

  // ======================================================================== 주문서
  function checkoutPage(form) {
    // 261227 비회원 바로 구매: /checkout/?buy=latz-24:1 로 직행하면 장바구니를 그 구성으로 덮어쓰고 주소를 정리 (뒤로 갔다가 다시 눌러도 수량이 2배가 되지 않음)
    var qParams = new URLSearchParams(location.search);
    var buyParam = qParams.get('buy');
    if (buyParam && window.LatzCart.parseItems) {
      var directItems = window.LatzCart.parseItems(buyParam);
      if (directItems.length && window.LatzCart.replace) window.LatzCart.replace(directItems);
      history.replaceState(null, '', '/checkout/');
    }
    var items = window.LatzCart.items();
    if (!items.length) { location.replace('/cart/'); return; }
    var f = form.elements;
    var linesEl = form.querySelector('[data-lines]'), payBtn = form.querySelector('[data-pay]');
    var member = null, info = null, quote = null, busy = false;
    var guestKey = null, ivId = null;   // 비회원 성인 인증 (이 탭에서만)
    var testIv = form.querySelector('[data-test-iv]');
    var ivNeedsTest = !C.PORTONE_CHANNEL_KEYS.identity;
    // 포트원 스크립트를 미리 받아 둔다: 결제하기를 누른 뒤 기다림이 길면 본인인증·결제 팝업이 브라우저에 막힐 수 있음
    loadPortone().catch(function () { /* 누를 때 다시 시도 */ });

    // 결제 수단: config.js PAY_METHODS 에 있는 것만 그 순서대로 보이고, 첫 번째를 기본 선택
    (function payMethods() {
      var want = C.PAY_METHODS || ['CARD'], box = form.querySelector('[name="pay_method"]').closest('fieldset');
      var radios = Array.prototype.slice.call(form.querySelectorAll('[name="pay_method"]'));
      radios.forEach(function (r) { r.closest('label').hidden = want.indexOf(r.value) < 0; });
      want.forEach(function (v) { var r = radios.filter(function (x) { return x.value === v; })[0]; if (r) box.appendChild(r.closest('label')); });
      var first = radios.filter(function (r) { return r.value === want[0]; })[0];
      if (first) first.checked = true;
      var hint = form.querySelector('[data-va-hint]');
      function sync() { if (hint) hint.hidden = f.pay_method.value !== 'VIRTUAL_ACCOUNT'; }
      box.addEventListener('change', sync); sync();
      if (C.PAY_REQUIRES_EMAIL) {
        f.orderer_email.required = true;
        var lab = f.orderer_email.closest('label').querySelector('small');
        if (lab) lab.textContent = '결제 확인과 주문 안내를 보내 드립니다 (필수)';
      }
    })();

    function refreshQuote() {
      var coupon = f.coupon && f.coupon.value ? f.coupon.value : null;
      var qb = { items: items, couponIssueId: coupon };
      if (!member && ivId) qb.guest = { guestKey: guestKey, identityVerificationId: ivId };   // 인증 뒤: 첫 주문 할인까지 계산
      return A.api('/orders/quote', { body: qb }).then(function (q) {
        // 261218 Meta 픽셀 + 270101 GA4 begin_checkout: 주문서 금액을 처음 받았을 때 한 번만
        if (!quote && window.latzTrack) window.latzTrack('InitiateCheckout', { value: q.total, currency: 'KRW', content_type: 'product',
          content_ids: q.lines.map(function (l) { return l.sku; }),
          contents: q.lines.map(function (l) { return { id: l.sku, quantity: l.qty, item_price: l.unitPrice }; }),
          items: q.lines.map(function (l) { return { item_id: l.sku, item_name: l.name || l.sku, price: l.unitPrice, quantity: l.qty }; }),
          num_items: q.lines.reduce(function (n, l) { return n + l.qty; }, 0) });
        quote = q;
        linesEl.innerHTML = q.lines.map(function (l) { return U.lineHtml(l, false); }).join('');
        U.fillSummary(q);
        if (member && q.coupons && q.coupons.length) {
          var sel = form.querySelector('[data-coupons]'), cur = sel.value;
          sel.innerHTML = '<option value="">쿠폰을 쓰지 않음</option>' + q.coupons.map(function (c) {
            return '<option value="' + U.esc(c.id) + '"' + (c.usable ? '' : ' disabled') + '>' + U.esc(c.name) +
              (c.usable ? ' (−' + U.won(c.discount) + ')' : ' (지금 주문에는 쓸 수 없음)') + '</option>';
          }).join('');
          sel.value = cur;
          form.querySelector('[data-coupon-card]').hidden = false;
        }
        if (q.coupon && !q.coupon.ok) { f.coupon.value = ''; U.msg('이 쿠폰은 지금 주문에 쓸 수 없습니다.', 'error'); return refreshQuote(); }
        if (q.coupon && q.coupon.ok && !q.coupon.applied) U.msg('첫 주문 할인이 쿠폰보다 커서 첫 주문 할인을 적용합니다. 쿠폰은 그대로 남아 있어요.', 'ok');
        var blocked = q.lines.some(function (l) { return l.soldOut || l.short; });
        payBtn.disabled = blocked;
        if (blocked) U.msg('재고가 부족한 상품이 있습니다. 장바구니에서 수량을 바꿔 주세요.', 'error');
        return q;
      }).catch(function (e) { U.msg(e.message || '주문 금액을 불러오지 못했습니다.', 'error'); payBtn.disabled = true; });
    }

    function fillAddress(a) {
      f.recipient_name.value = a.recipient || ''; f.recipient_phone.value = a.phone || '';
      f.postcode.value = a.postcode || ''; f.address1.value = a.address1 || ''; f.address2.value = a.address2 || ''; f.memo.value = a.memo || '';
    }

    A.ready.then(function (session) {
      member = session ? session.user : null;
      form.querySelector('[data-guest-note]').hidden = !!member;
      var ll = form.querySelector('[data-login-link]'); if (ll) ll.href = C.loginHref('/checkout/');
      form.querySelector('[data-adult-hint]').textContent = member ? (C.GUEST_VERIFY_AFTER_PAY
          ? '성인 인증 기록이 없으면 결제 뒤에 한 번 인증합니다 (1년 유효). 본인인증을 하셔야 발송됩니다. 인증 전에는 상품이 발송되지 않습니다. 만 19세 미만으로 확인되면 주문이 취소되고 결제 금액은 전액 환불됩니다.'
          : '회원은 결제 전에 인증하고, 1년에 한 번만 합니다.')
        : C.GUEST_VERIFY_AFTER_PAY ? '비회원은 결제 뒤에 인증합니다. 본인인증을 하셔야 발송됩니다. 인증 전에는 상품이 발송되지 않습니다. 만 19세 미만으로 확인되면 주문이 취소되고 결제 금액은 전액 환불됩니다.'
          : '비회원은 주문할 때마다 결제 직전에 인증합니다.';
      if (!member) return refreshQuote();
      form.querySelector('[data-save-address]').hidden = false;
      return A.api('/orders/checkout-info').then(function (d) {
        info = d;
        if (!d.signupCompleted) { location.href = '/account/welcome/?next=' + encodeURIComponent('/checkout/'); return; }
        if (!f.orderer_name.value) f.orderer_name.value = d.orderer.name;
        if (!f.orderer_phone.value) f.orderer_phone.value = d.orderer.phone;
        if (!f.orderer_email.value) f.orderer_email.value = d.orderer.email;
        if (d.adult.verified) form.querySelector('[data-adult-hint]').textContent = '성인 인증이 ' + fmtDate(d.adult.validUntil).replace(/ .*$/, '') + '까지 유효합니다.';
        if (d.addresses.length) {
          var sel = form.querySelector('[data-saved]');
          sel.innerHTML = '<option value="">새 배송지 입력</option>' + d.addresses.map(function (a, i) {
            return '<option value="' + i + '">' + U.esc((a.label ? a.label + ' / ' : '') + a.recipient + ' / ' + a.address1) + '</option>';
          }).join('');
          form.querySelector('[data-saved-wrap]').hidden = false;
          sel.value = '0'; fillAddress(d.addresses[0]);
          sel.addEventListener('change', function () { if (sel.value !== '') fillAddress(d.addresses[+sel.value]); });
        }
        return refreshQuote();
      });
    }).catch(function (e) { U.msg(e.message || '주문서를 불러오지 못했습니다.', 'error'); });

    if (f.coupon) f.coupon.addEventListener('change', function () { U.msg(''); refreshQuote(); });
    f.same_as_orderer.addEventListener('change', function () {
      if (!f.same_as_orderer.checked) return;
      f.recipient_name.value = f.orderer_name.value; f.recipient_phone.value = f.orderer_phone.value;
    });
    // 마케팅 하위 항목: 큰 항목을 켜면 둘 다 켜고, 하위를 켜면 큰 항목도 켬. 기본은 모두 꺼짐
    f.marketing_use.addEventListener('change', function () { f.ad_email.checked = f.ad_kakao.checked = f.marketing_use.checked; });
    [f.ad_email, f.ad_kakao].forEach(function (c) {
      c.addEventListener('change', function () { if (c.checked) f.marketing_use.checked = true; });
    });

    // 주소 찾기: 카카오(다음) 우편번호. 누를 때만 불러옴
    form.querySelector('[data-postcode]').addEventListener('click', function () {
      loadScript('https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js').then(function () {
        new window.daum.Postcode({
          oncomplete: function (d) {
            f.postcode.value = d.zonecode;
            f.address1.value = d.roadAddress || d.jibunAddress;
            f.address2.focus();
          }
        }).open();
      }).catch(function () { U.msg('주소 찾기를 열지 못했습니다. 우편번호와 주소를 직접 적어 주세요.', 'error'); });
    });

    function collect() {
      var bad = [];
      function need(el, ok) { el.setAttribute('aria-invalid', ok ? 'false' : 'true'); if (!ok) bad.push(el); }
      need(f.orderer_name, !!f.orderer_name.value.trim());
      need(f.orderer_phone, /^010\d{7,8}$/.test(digits(f.orderer_phone.value)));
      need(f.orderer_email, (!C.PAY_REQUIRES_EMAIL && !f.orderer_email.value) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.orderer_email.value.trim()));
      need(f.recipient_name, !!f.recipient_name.value.trim());
      need(f.recipient_phone, /^0\d{8,10}$/.test(digits(f.recipient_phone.value)));
      need(f.postcode, /^\d{5}$/.test(f.postcode.value.trim()));
      need(f.address1, !!f.address1.value.trim());
      need(f.agree_purchase, f.agree_purchase.checked);
      if (bad.length) {
        U.msg(f.agree_purchase.checked ? '빨간 칸을 확인해 주세요. 휴대전화번호는 010으로 시작하는 숫자만 적어 주세요.' : '주문 내용 확인/동의(필수)에 체크해 주세요.', 'error');
        bad[0].focus();
        return null;
      }
      var body = {
        items: items,
        couponIssueId: member && f.coupon.value ? f.coupon.value : null,
        orderer: { name: f.orderer_name.value.trim(), phone: digits(f.orderer_phone.value), email: f.orderer_email.value.trim() },
        recipient: {
          name: f.recipient_name.value.trim(), phone: digits(f.recipient_phone.value), postcode: f.postcode.value.trim(),
          address1: f.address1.value.trim(), address2: f.address2.value.trim(), memo: f.memo.value.trim()
        },
        saveAddress: !!(member && f.save_address.checked),
        purchaseTerms: { agreed: true, version: C.POLICY_VERSIONS.terms },
        // [선택] 동의하지 않아도(모두 false) 주문은 그대로 진행
        consents: { marketing_use: f.marketing_use.checked, ad_email: f.ad_email.checked, ad_kakao: f.ad_kakao.checked },
        marketingVersion: C.POLICY_VERSIONS.marketing
      };
      if (!body.couponIssueId) delete body.couponIssueId;
      return body;
    }

    // ---- 성인 인증: 끝나면 resolve(비회원은 인증 ID)
    function verifyAdult() {
      if (member && info && info.adult.verified) return Promise.resolve(null);
      if (!member && ivId) return Promise.resolve(ivId);
      if (C.GUEST_VERIFY_AFTER_PAY) return Promise.resolve(null);   // 261219 비회원·미인증 회원은 결제 뒤 인증 (주문 완료 화면)
      if (!member) guestKey = guestKey || secret();
      return A.api('/identity/start', { body: member ? {} : { guestKey: guestKey } }).then(function (s) {
        if (s.testBypass || ivNeedsTest) {
          if (!s.testBypass) throw Object.assign(new Error('본인인증을 아직 준비 중입니다. 잠시 뒤 다시 시도해 주세요.'), { code: 'identity_unavailable' });
          return testBypass(s.identityVerificationId);
        }
        ss('latz_iv_draft', { guestKey: guestKey, id: s.identityVerificationId, fields: draftFields() });
        return loadPortone().then(function () {
          return window.PortOne.requestIdentityVerification({
            storeId: C.PORTONE_STORE_ID, identityVerificationId: s.identityVerificationId,
            channelKey: C.PORTONE_CHANNEL_KEYS.identity,
            redirectUrl: location.origin + '/checkout/',
            bypass: identityBypass()
          });
        }).then(function (r) {
          ss('latz_iv_draft', null);
          if (r && r.code) throw Object.assign(new Error(r.message || '본인인증이 완료되지 않았습니다.'), { code: 'identity_cancelled' });
          return confirmIv(s.identityVerificationId, null);
        });
      });
    }
    // PG별로 본인인증창에 그대로 넘기는 값 (config.js IDENTITY_PG)
    // 다날: AGELIMIT 19 = 만 19세 미만은 인증창에서 먼저 막음 (최종 판정은 서버가 생년월일로 다시 함)
    //       CPTITLE = 본인확인 쓰는 사이트 주소 (KISA ePrivacy Clean 연동용, 안 넣으면 '포트원'으로 찍힘)
    function identityBypass() {
      if (C.IDENTITY_PG === 'danal') return { danal: { AGELIMIT: 19, CPTITLE: 'latz.co.kr' } };
      return undefined;
    }
    function confirmIv(id, testBirthDate) {
      var body = { identityVerificationId: id };
      if (!member) body.guestKey = guestKey;
      if (testBirthDate) body.testBirthDate = testBirthDate;
      return A.api('/identity/confirm', { body: body }).then(function (r) {
        if (!r.verified) {
          var m = r.reason === 'under_19' ? '만 19세 이상만 구매할 수 있습니다.' : r.reason === 'expired' ? '인증 시간이 지났습니다. 다시 결제하기를 눌러 주세요.' : '본인인증이 완료되지 않았습니다.';
          throw Object.assign(new Error(m), { code: r.reason || 'not_verified' });
        }
        if (member) { info = info || { adult: {} }; info.adult = { verified: true, validUntil: r.validUntil }; return null; }
        ivId = id; return id;
      });
    }
    function testBypass(id) {
      if (!LOCAL) return Promise.reject(new Error('본인인증을 할 수 없습니다.'));
      testIv.hidden = false;
      testIv.scrollIntoView({ block: 'center', behavior: 'smooth' });
      U.msg('시험용 본인인증: 생년월일을 고르고 "인증한 것으로 하기"를 눌러 주세요.', 'ok');
      return new Promise(function (ok, no) {
        var go = testIv.querySelector('[data-test-iv-go]');
        go.onclick = function () {
          go.onclick = null;
          confirmIv(id, f.test_birth.value).then(function (v) { testIv.hidden = true; U.msg(''); ok(v); }, no);
        };
      });
    }

    // 모바일은 본인인증 뒤 이 주소로 돌아온다 (?identityVerificationId=…). 적어 둔 입력값을 되살리고 인증 결과를 확인
    var DRAFT_FIELDS = ['orderer_name', 'orderer_phone', 'orderer_email', 'recipient_name', 'recipient_phone', 'postcode', 'address1', 'address2', 'memo'];
    function draftFields() { var o = {}; DRAFT_FIELDS.forEach(function (k) { o[k] = f[k].value; }); o.pay_method = f.pay_method.value; return o; }
    (function resumeIv() {
      var q = new URLSearchParams(location.search), back = q.get('identityVerificationId'), d = ss('latz_iv_draft');
      if (!back) return;
      history.replaceState(null, '', '/checkout/');
      ss('latz_iv_draft', null);
      if (!d || d.id !== back) return;
      guestKey = d.guestKey;
      DRAFT_FIELDS.forEach(function (k) { if (d.fields[k]) f[k].value = d.fields[k]; });
      Array.prototype.forEach.call(form.querySelectorAll('[name="pay_method"]'), function (r) { r.checked = r.value === d.fields.pay_method; });
      if (q.get('code')) { U.msg('본인인증이 완료되지 않았습니다. 다시 결제하기를 눌러 주세요.', 'error'); return; }
      A.ready.then(function () { return confirmIv(back, null); })
        .then(function () { U.msg('본인인증이 끝났습니다. 동의에 체크하고 결제하기를 눌러 주세요.', 'ok'); })
        .catch(function (e) { U.msg(e.message, 'error'); });
    })();

    var EASY_PAY = { KAKAOPAY: 'KakaoPay', NAVERPAY: '네이버페이', TOSSPAY: 'toss pay', SAMSUNGPAY: '그외결제 → 삼성페이', PAYCO: 'PAYCO' };
    // 모바일은 결제창이 페이지 이동(redirect)이라 팝업 문제가 없음
    var IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
    function payMethodArgs(v) {
      // 간편결제: 이니시스 결제창이 그 회사 화면으로 바로 넘어간다 (config.js PAY_METHODS 에 넣어야 보임)
      // PC 에서 카카오페이·토스페이·페이코·삼성페이는 이니시스가 새 팝업 창을 여는데, 결제하기를 누른 뒤 주문 만들기를 기다리는 사이
      // 브라우저가 팝업을 막을 수 있다(261206 시험: 화면이 회색으로만 남음). 그래서 PC 는 이니시스 결제창을 열고 손님이 그 안의
      // 해당 버튼을 직접 누르게 한다(이 경로는 261206 카카오페이 실제 결제로 확인). 네이버페이는 PC 도 창 안에 바로 떠서 직접 호출
      if (EASY_PAY[v] && !IS_MOBILE && v !== 'NAVERPAY') return { payMethod: 'CARD', easyPayHint: EASY_PAY[v] };
      if (EASY_PAY[v]) return { payMethod: 'EASY_PAY', easyPay: { easyPayProvider: v } };
      // 가상계좌: 입금 기한. 서버는 계좌가 발급되면 이 기한까지 주문·재고를 잡아 둔다 (최대 72시간)
      if (v === 'VIRTUAL_ACCOUNT') return { payMethod: v, virtualAccount: { accountExpiry: { validHours: C.VIRTUAL_ACCOUNT_HOURS || 24 } } };
      // 휴대폰 결제: 실물 상품이라고 알려야 함 (PG 필수 값)
      if (v === 'MOBILE') return { payMethod: v, productType: 'PRODUCT_TYPE_REAL' };
      return { payMethod: v };
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      U.msg('');
      var body = collect();
      if (!body) return;
      if (quote && quote.lines.some(function (l) { return l.soldOut || l.short; })) {
        U.msg('재고가 부족한 상품이 있습니다. 장바구니에서 수량을 바꿔 주세요.', 'error'); return;
      }
      busy = true; payBtn.disabled = true; payBtn.textContent = '확인 중…';
      var pending = ss(PENDING_KEY);
      // 같은 주문서에서 다시 누르면 같은 멱등 키 → 서버가 처음 만든 주문을 돌려줌 (주문 두 번 생기지 않음)
      var idem = (pending && pending.draft && pending.idem) || A.newIdempotencyKey();
      var guestToken = (pending && pending.draft && pending.guestToken) || (member ? null : secret());
      var shown = quote ? quote.total : null;
      verifyAdult().then(function (iv) {
        // 본인인증 뒤 금액 다시 계산 (첫 주문 할인이 켜져 있을 때). 보여 준 금액과 다르면 멈추고 새 금액을 확인받음
        return refreshQuote().then(function (q) {
          if (!q) throw Object.assign(new Error('주문 금액을 다시 확인하지 못했습니다. 다시 결제하기를 눌러 주세요.'), { code: 'requote_failed' });
          if (q.total !== shown) {
            throw Object.assign(new Error(q.discountKind === 'first_order'
              ? '첫 주문 할인이 적용되었습니다. 최종 금액 ' + U.won(q.total) + '을 확인하고 결제하기를 다시 눌러 주세요.'
              : '결제 금액이 ' + U.won(q.total) + '으로 바뀌었습니다. 확인하고 결제하기를 다시 눌러 주세요.'), { code: 'amount_changed', soft: true });
          }
          return iv;
        });
      }).then(function (iv) {
        if (!member) {
          body.guest = { accessToken: guestToken, guestKey: guestKey || (guestKey = secret()) };
          if (iv) body.guest.identityVerificationId = iv;
        }
        // 261215 유입 경로 (방문자 번호, 첫 방문, 주문 전 방문 기록). 비회원 주문도 어디서 왔는지 남긴다
        try { var tr = A.tracking ? A.tracking() : {}; Object.keys(tr).forEach(function (k) { body[k] = tr[k]; }); } catch (e) { /* 무시 */ }
        // 261218 Meta 픽셀 브라우저 번호(_fbp)·광고 클릭 번호(_fbc). 서버가 결제 확정 때 전환 API 로 '구매'를 보낼 때 같이 보낸다
        try {
          var ck = function (n) { var m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : undefined; };
          var mt = { fbp: ck('_fbp'), fbc: ck('_fbc') };
          if (!mt.fbc) {
            var fc = new URLSearchParams(location.search).get('fbclid');
            if (!fc) {
              try {
                var u7 = JSON.parse(localStorage.getItem('latz_utm_7d') || 'null') || (ck('latz_utm_7d') ? JSON.parse(ck('latz_utm_7d')) : null);
                if (u7 && u7.fbclid && (!u7.at || Date.now() - Number(u7.at) <= 7 * 864e5)) fc = u7.fbclid;
              } catch (e) { /* 무시 */ }
            }
            if (fc) mt.fbc = 'fb.1.' + Date.now() + '.' + fc;
          }
          if (mt.fbp || mt.fbc) body.meta = mt;
        } catch (e) { /* 무시 */ }
        ss(PENDING_KEY, { draft: true, idem: idem, guestToken: guestToken });
        payBtn.textContent = '주문 만드는 중…';
        return A.api('/orders/create', { body: body, idempotencyKey: idem });
      }).then(function (o) {
        if (quote && o.amounts.total !== quote.total) {
          // 드물게 그 사이 값이 바뀐 경우(쿠폰 만료 등). 다시 누르면 새 주문을 만듦(이전 결제 대기 주문은 서버가 정리·만료)
          ss(PENDING_KEY, null);
          return refreshQuote().then(function () {
            throw Object.assign(new Error('결제 금액이 ' + U.won(o.amounts.total) + '으로 바뀌었습니다. 확인하고 결제하기를 다시 눌러 주세요.'), { code: 'amount_changed', soft: true });
          });
        }
        ss(PENDING_KEY, { orderId: o.orderId, orderNo: o.orderNo, paymentId: o.paymentId, guestToken: guestToken, skus: items.map(function (i) { return i.sku; }) });
        payBtn.textContent = '결제창 여는 중…';
        return loadPortone().then(function () {
          var req = {
            storeId: C.PORTONE_STORE_ID, channelKey: C.PORTONE_CHANNEL_KEYS.payment,
            paymentId: o.paymentId, orderName: o.orderName, totalAmount: o.amounts.total, currency: 'KRW',
            customer: { fullName: body.orderer.name, phoneNumber: body.orderer.phone, email: body.orderer.email || undefined },
            redirectUrl: location.origin + '/order/complete/'
          };
          var pm = payMethodArgs(f.pay_method.value);
          if (pm.easyPayHint) { U.msg('결제창이 열리면 아래쪽의 \'' + pm.easyPayHint + '\' 버튼을 눌러 결제해 주세요.', 'ok'); delete pm.easyPayHint; }
          for (var k in pm) req[k] = pm[k];
          return window.PortOne.requestPayment(req);
        }).then(function (r) {
          // PC: 결제창이 닫히면 여기로. 모바일: redirectUrl 로 이동하므로 여기 오지 않음
          var q = '?paymentId=' + encodeURIComponent(o.paymentId) + (r && r.code ? '&code=' + encodeURIComponent(r.code) : '');
          location.href = '/order/complete/' + q;
        });
      }).catch(function (err) {
        busy = false; payBtn.disabled = false; payBtn.textContent = '결제하기';
        if (err.code === 'needs_adult_verification') { if (info) info.adult.verified = false; ivId = null; }
        if (err.code === 'identity_used' || err.code === 'identity_expired') ivId = null;
        if (err.code === 'out_of_stock' || err.code === 'product_unavailable') { refreshQuote(); }
        if (err.code === 'order_closed') ss(PENDING_KEY, null);
        U.msg(err.message || '주문하지 못했습니다. 다시 시도해 주세요.', err.soft ? 'ok' : 'error');
        if (err.soft) form.querySelector('[data-summary]').scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    });
  }

  // ======================================================================== 261219 비회원 결제 뒤 본인인증
  // 주문 완료·주문 조회 화면에 '본인인증하기' 카드. 인증 → /api/orders/verify-adult → 성인이면 출고, 만 19세 미만이면 전액 취소
  // 모바일은 인증창이 페이지 이동이라 주문 조회 화면(?identityVerificationId=…)으로 돌아온다. 이어서 할 정보는 이 탭 sessionStorage 에만
  var ADULT_KEY = 'latz_adult_iv';
  function adultCard(scope, o, auth, rerender) {
    var card = scope.querySelector('[data-adult-card]');
    if (!card) return;
    card.hidden = !(o.adult && o.adult.required && auth && (auth.guestToken || auth.phone || auth.member));
    if (card.hidden) return;
    var btn = card.querySelector('[data-adult-go]');
    btn.onclick = function () {
      btn.disabled = true; btn.textContent = '본인인증 여는 중…';
      var guestKey = auth.member ? null : secret();   // 회원은 로그인으로 확인 (인증 요청이 회원에게 묶임)
      A.api('/identity/start', { body: guestKey ? { guestKey: guestKey } : {} }).then(function (s) {
        var job = { id: s.identityVerificationId, guestKey: guestKey, auth: auth };
        if (s.testBypass) {
          if (!LOCAL) throw new Error('본인인증을 할 수 없습니다.');
          var t = card.querySelector('[data-adult-test]'); t.hidden = false;
          job.testBirthDate = t.querySelector('input').value;
          return finishAdult(job, rerender || function () {});
        }
        ss(ADULT_KEY, job);
        return loadPortone().then(function () {
          return window.PortOne.requestIdentityVerification({
            storeId: C.PORTONE_STORE_ID, identityVerificationId: s.identityVerificationId,
            channelKey: C.PORTONE_CHANNEL_KEYS.identity,
            redirectUrl: location.origin + '/order/lookup/',
            bypass: C.IDENTITY_PG === 'danal' ? { danal: { AGELIMIT: 19, CPTITLE: 'latz.co.kr' } } : undefined
          });
        }).then(function (r) {
          ss(ADULT_KEY, null);
          if (r && r.code) throw new Error(r.message || '본인인증이 완료되지 않았습니다.');
          return finishAdult(job, rerender || function (fresh) { adultCard(scope, fresh, auth); });
        });
      }).catch(function (e) { U.msg(e.message || '본인인증을 하지 못했습니다.', 'error'); })
        .then(function () { btn.disabled = false; btn.textContent = '본인인증하기'; });
    };
  }
  function finishAdult(job, rerender) {
    var body = { identityVerificationId: job.id };
    if (job.guestKey) body.guestKey = job.guestKey;
    for (var k in job.auth) if (k !== 'member') body[k] = job.auth[k];
    if (job.testBirthDate) body.testBirthDate = job.testBirthDate;
    return A.api('/orders/verify-adult', { body: body }).then(function (r) {
      rerender(r.order);
      var x = r.result || {};
      if (x.already) U.msg('이미 본인인증을 마친 주문입니다.', 'ok');
      else if (!x.verified) U.msg('본인인증이 완료되지 않았습니다. 다시 본인인증하기를 눌러 주세요.', 'error');
      else if (!x.adult) U.msg('만 19세 미만은 구매할 수 없어 주문을 취소했습니다. 결제한 금액은 결제 수단으로 환불됩니다.', 'error');
      else U.msg('본인인증이 끝났습니다. 영업일 1~3일 안에 출고합니다.'
        + (x.firstOrderRefund > 0 ? (x.refund === 'succeeded' || x.refund === 'pending'
          ? ' 첫 주문 할인 ' + U.won(x.firstOrderRefund) + '은 결제 수단으로 환불됩니다.'
          : ' 첫 주문 할인 ' + U.won(x.firstOrderRefund) + '은 확인 뒤 환불해 드립니다.') : ''), 'ok');
      var m = document.querySelector('.acct-msg'); if (m) m.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }).catch(function (e) { U.msg(e.message || '본인인증 결과를 확인하지 못했습니다. 주문 조회에서 다시 시도해 주세요.', 'error'); });
  }

  // ======================================================================== 주문 완료
  function completePage(root) {
    var p = new URLSearchParams(location.search);
    var pending = ss(PENDING_KEY) || {};
    var paymentId = p.get('paymentId') || pending.paymentId;
    var code = p.get('code');
    function show(state) {
      Array.prototype.forEach.call(root.querySelectorAll('[data-state]'), function (el) { el.hidden = el.getAttribute('data-state') !== state; });
    }
    if (!paymentId) { show('fail'); root.querySelector('[data-fail-reason]').textContent = '확인할 결제 정보가 없습니다.'; return; }
    history.replaceState(null, '', '/order/complete/');
    var tries = 0;
    function check() {
      var body = { paymentId: paymentId };
      if (pending.guestToken) body.guestToken = pending.guestToken;
      if (code) body.abandoned = true;
      A.ready.then(function () { return A.api('/payments/complete', { body: body }); }).then(function (r) {
        var o = r.order;
        root.querySelector('[data-items-card]').hidden = false;
        root.querySelector('[data-lines]').innerHTML = itemsHtml(o);
        finalSum(root.querySelector('[data-sum-final]'), o.amounts);
        if (r.status === 'paid') {
          show('ok');
          if (o.adult) adultCard(root, o, pending.guestToken ? { orderNo: o.orderNo, guestToken: pending.guestToken }
            : o.buyerType === 'member' ? { orderNo: o.orderNo, member: true } : null);
          orderKv(root.querySelector('[data-order-kv]'), o);
          if (pending.skus) window.LatzCart.removeSkus(pending.skus);
          root.querySelector('[data-guest-keep]').hidden = o.buyerType !== 'guest';
          // 이 탭에서는 조회 토큰으로 바로 조회 가능
          if (pending.guestToken) ss('latz_last_guest', { orderNo: o.orderNo, guestToken: pending.guestToken });
          root.querySelector('[data-lookup-link]').href = '/order/lookup/?no=' + encodeURIComponent(o.orderNo);
          ss(PENDING_KEY, null);
          // 261218 Meta 픽셀 구매 + 270101 GA4 purchase (items, transaction_id, value 통합). eventID = 주문번호
          if (window.latzTrack) window.latzTrack('Purchase', { value: o.amounts.total, currency: 'KRW', content_type: 'product',
            content_ids: o.items.map(function (i) { return i.sku; }),
            contents: o.items.map(function (i) { return { id: i.sku, quantity: i.qty, item_price: i.unitPrice }; }),
            items: o.items.map(function (i) { return { item_id: i.sku, item_name: i.name || i.sku, price: i.unitPrice, quantity: i.qty }; }),
            num_items: o.items.reduce(function (n, i) { return n + i.qty; }, 0) }, o.orderNo);
          return;
        }
        if (r.status === 'awaiting_deposit') {
          // 가상계좌 발급: 주문은 접수(재고 잡힘), 입금하면 웹훅이 확정. 장바구니는 비움
          show('deposit');
          depositKv(root.querySelector('[data-deposit-kv]'), r.virtualAccount, o.amounts.total);
          orderKv(root.querySelector('[data-state="deposit"] [data-order-kv]'), o);
          if (pending.skus) window.LatzCart.removeSkus(pending.skus);
          root.querySelector('[data-guest-keep]').hidden = o.buyerType !== 'guest';
          if (pending.guestToken) ss('latz_last_guest', { orderNo: o.orderNo, guestToken: pending.guestToken });
          root.querySelector('[data-lookup-link]').href = '/order/lookup/?no=' + encodeURIComponent(o.orderNo);
          ss(PENDING_KEY, null);
          return;
        }
        if (r.status === 'pending' && !code && tries < 4) { tries += 1; return setTimeout(check, 1500 * tries); }
        if (r.status === 'pending') { show('pending'); return; }
        show('fail');
        root.querySelector('[data-retry]').hidden = false;
        ss(PENDING_KEY, null);
        var why = { payment_failed: '결제를 취소했거나 결제에 실패했습니다. 주문서에서 다시 결제해 주세요.',
          amount_mismatch: '결제 금액이 주문과 달라 결제를 자동으로 취소했습니다.',
          out_of_stock: '결제하는 사이 재고가 떨어져 결제를 자동으로 취소했습니다.',
          expired: '결제 시간(30분)이 지나 주문이 닫혔습니다.', order_closed: '이미 닫힌 주문이라 결제를 자동으로 취소했습니다.' };
        root.querySelector('[data-fail-reason]').textContent = why[r.reason] || (code ? '결제가 완료되지 않았습니다.' : '결제를 확인하지 못했습니다.');
      }).catch(function (e) {
        if (tries < 3 && (!e.status || e.status >= 500)) { tries += 1; return setTimeout(check, 1500 * tries); }
        show('pending');
        U.msg(e.message || '결제를 확인하지 못했습니다.', 'error');
      });
    }
    check();
  }

  // ======================================================================== 주문 조회·취소
  function lookupPage(form) {
    var res = document.querySelector('[data-result]');
    var f = form.elements, cur = null, auth = null;
    var p = new URLSearchParams(location.search);
    var last = ss('latz_last_guest');
    A.ready.then(function (s) { form.querySelector('[data-phone-opt]').hidden = !s; });

    function render(o) {
      cur = o;
      res.hidden = false;
      res.querySelector('[data-order-no]').textContent = o.orderNo;
      var st = res.querySelector('[data-status]');
      st.textContent = o.statusLabel;
      st.className = 'badge' + (['cancelled', 'refunded', 'expired'].indexOf(o.status) >= 0 ? ' is-off' : o.status === 'pending_payment' ? '' : ' is-ok');
      orderKv(res.querySelector('[data-order-kv]'), o);
      adultCard(res, o, auth && o.buyerType === 'member' ? { orderNo: o.orderNo, member: true } : auth, render);
      var dep = res.querySelector('[data-deposit]');
      if (dep) { dep.hidden = !o.deposit; if (o.deposit) depositKv(dep.querySelector('[data-deposit-kv]'), o.deposit, o.amounts.total); }
      res.querySelector('[data-lines]').innerHTML = itemsHtml(o);
      finalSum(res.querySelector('[data-sum-final]'), o.amounts);
      var ac = res.querySelector('[data-addr-card]');
      var canEditAddr = !o.masked && o.status === 'paid';
      if (ac) {
        ac.hidden = !canEditAddr;
        if (canEditAddr) {
          var af = ac.querySelector('[data-form="address"]');
          var ar = o.recipient || {};
          af.recipient_name.value = ar.name || '';
          af.recipient_phone.value = '';
          af.postcode.value = ar.postcode || '';
          af.address1.value = ar.address1 || '';
          af.address2.value = ar.address2 || '';
          af.delivery_memo.value = ar.memo || '';
        }
      }
      var cc = res.querySelector('[data-cancel-card]');
      cc.hidden = !o.cancellable;
      var help = res.querySelector('[data-cancel-help]');
      var helpCard = res.querySelector('[data-inquiry-card]');
      var inqBtns = res.querySelector('[data-inquiry-btns]');
      var kakaoFb = res.querySelector('[data-kakao-fallback]');
      // 전화번호로만 조회한 비회원 결제 주문: 받는 분 정보는 가려지고 직접 수정/취소는 보안상 제한 → 변경/취소 버튼으로 카카오톡 채널 연결
      var guestPaid = o.masked && o.status === 'paid' && !(o.amounts && o.amounts.refunded);
      help.textContent = guestPaid
        ? '전화번호로 조회한 주문은 본인 보호를 위해 받는 분 정보를 일부 가립니다. 배송지 변경은 아래 카카오톡 채널로 요청해 주세요.'
        : '배송지 변경이나 주문 취소/반품은 카카오톡 채널로 요청해 주세요.';
      help.hidden = !guestPaid && (o.cancellable || ['preparing', 'shipping', 'delivered'].indexOf(o.status) < 0);
      if (inqBtns) inqBtns.hidden = true;
      if (kakaoFb) kakaoFb.hidden = false;
      if (helpCard) helpCard.hidden = ['cancelled', 'refunded', 'expired'].indexOf(o.status) >= 0;
      res.querySelector('[data-cancel-note]').textContent = o.status === 'pending_payment'
        ? '아직 결제 전인 주문입니다. 취소하면 주문이 닫힙니다.'
        : '배송 준비 전이라 바로 취소할 수 있습니다. 결제한 ' + U.won(o.amounts.total) + '은 결제 수단으로 환불됩니다 (카드는 영업일 3~5일).';
    }
    function lookup(body) {
      U.msg('');
      return A.api('/orders/lookup', { body: body }).then(function (r) { auth = body; render(r.order); })
        .catch(function (e) {
          res.hidden = true;
          U.msg(e.status === 404 ? '주문을 찾을 수 없습니다. 주문번호와 휴대전화번호를 확인해 주세요.' : e.status === 429 ? '조회를 너무 많이 했습니다. 잠시 뒤 다시 시도해 주세요.' : (e.message || '조회하지 못했습니다.'), 'error');
        });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var no = f.order_no.value.trim().toUpperCase(), ph = digits(f.phone.value);
      if (!/^L\d{6}-\d{5,}$/.test(no)) { U.msg('주문번호를 확인해 주세요. 예: L261206-48203917', 'error'); f.order_no.focus(); return; }
      var body = { orderNo: no };
      // 이 탭에서 방금 한 주문이면 조회 토큰을 우선 (전화번호로 조회하면 가려 보이고 결제한 주문은 취소 못 함)
      if (last && last.orderNo === no) body.guestToken = last.guestToken;
      else if (ph) body.phone = ph;
      else if (!A.isSignedIn()) { U.msg('주문할 때 적은 휴대전화번호를 입력해 주세요.', 'error'); f.phone.focus(); return; }
      lookup(body);
    });
    // 261219 결제 뒤 본인인증을 하고 (모바일) 이 주소로 돌아온 경우
    var backIv = p.get('identityVerificationId'), saved = ss(ADULT_KEY);
    if (backIv) {
      history.replaceState(null, '', '/order/lookup/' + (saved ? '?no=' + encodeURIComponent(saved.auth.orderNo) : ''));
      ss(ADULT_KEY, null);
      if (saved && saved.id === backIv) {
        f.order_no.value = saved.auth.orderNo;
        var clean = {}; for (var k in saved.auth) if (k !== 'member') clean[k] = saved.auth[k];   // 조회·취소 API 에는 회원 표시 안 보냄
        if (p.get('code')) { U.msg('본인인증이 완료되지 않았습니다. 주문을 조회한 뒤 다시 본인인증하기를 눌러 주세요.', 'error'); A.ready.then(function () { lookup(clean); }); return; }
        auth = clean;
        A.ready.then(function () { return finishAdult(saved, render); });
        return;
      }
    }
    var no = p.get('no');
    if (no) {
      f.order_no.value = no;
      if (last && last.orderNo === no) lookup({ orderNo: no, guestToken: last.guestToken });
      else A.ready.then(function (s) { if (s) lookup({ orderNo: no }); });
    }
    var addrForm = res.querySelector('[data-form="address"]');
    if (addrForm) {
      addrForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!cur || !auth) return;
        var ph = digits(addrForm.recipient_phone.value);
        var pc = digits(addrForm.postcode.value);
        if (!addrForm.recipient_name.value.trim()) { U.msg('받는 분 이름을 입력해 주세요.', 'error'); addrForm.recipient_name.focus(); return; }
        if (ph && !/^010\d{8}$/.test(ph)) { U.msg('받는 분 휴대전화번호를 확인해 주세요. (010으로 시작하는 11자리)', 'error'); addrForm.recipient_phone.focus(); return; }
        if (!/^\d{5}$/.test(pc)) { U.msg('우편번호는 숫자 5자리로 입력해 주세요.', 'error'); addrForm.postcode.focus(); return; }
        if (!addrForm.address1.value.trim()) { U.msg('기본 주소를 입력해 주세요.', 'error'); addrForm.address1.focus(); return; }
        var btn = addrForm.querySelector('button[type="submit"]'); btn.disabled = true;
        var body = {}; for (var k in auth) body[k] = auth[k];
        body.recipientName = addrForm.recipient_name.value.trim();
        if (ph) body.recipientPhone = ph;
        body.postcode = pc;
        body.address1 = addrForm.address1.value.trim();
        if (addrForm.address2.value.trim()) body.address2 = addrForm.address2.value.trim();
        if (addrForm.delivery_memo.value.trim()) body.deliveryMemo = addrForm.delivery_memo.value.trim();
        A.api('/orders/address', { body: body }).then(function (r) {
          render(r.order);
          U.msg('배송지를 변경했습니다.', 'ok');
        }).catch(function (err) { U.msg(err.message || '배송지를 변경하지 못했습니다.', 'error'); })
          .then(function () { btn.disabled = false; });
      });
    }
    res.querySelector('[data-cancel]').addEventListener('click', function () {
      if (!cur || !auth) return;
      if (!window.confirm('주문 ' + cur.orderNo + '을(를) 취소할까요?')) return;
      var btn = this; btn.disabled = true;
      var body = {}; for (var k in auth) body[k] = auth[k];
      var reason = res.querySelector('[name="cancel_reason"]').value.trim();
      if (reason) body.reason = reason;
      A.api('/orders/cancel', { body: body }).then(function (r) {
        render(r.order);
        if (r.result === 'failed') U.msg('환불을 처리하지 못했습니다. 카카오톡 채널로 문의해 주세요.', 'error');
        else U.msg(r.result === 'pending' ? '취소를 접수했습니다. 환불 처리가 끝나면 상태가 바뀝니다.' : '주문을 취소했습니다.', 'ok');
      }).catch(function (e) { U.msg(e.message || '취소하지 못했습니다.', 'error'); })
        .then(function () { btn.disabled = false; });
    });
  }

  function init() {
    var page = document.body.getAttribute('data-page');
    if (page === 'checkout') checkoutPage(document.querySelector('[data-form="checkout"]'));
    if (page === 'complete') completePage(document.querySelector('[data-complete]'));
    if (page === 'lookup') lookupPage(document.querySelector('[data-form="lookup"]'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
