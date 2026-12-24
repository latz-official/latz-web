/* 261208 관리자 출고 처리 화면 (/admin/orders/). config.js, latz-auth.js 다음에 불러온다.
   1) 로그인 안 했으면 로그인 화면으로 (돌아올 곳 /admin/orders/)
   2) 2단계 인증(OTP 앱) 안 했으면: 등록한 적 없으면 QR 등록, 있으면 6자리 코드 입력
   3) 주문 목록 (api/admin/orders/shipping) → 배송 준비 중 / 운송장 입력(배송 중) / 배송 완료
   권한(관리자 역할, 2단계 인증, 8시간)은 서버가 매번 다시 확인한다. 이 화면은 보여 주기만 한다 */
(function () {
  var A = window.LatzAuth;
  var C = window.LATZ_CONFIG;
  if (!A || !C) return;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var won = function (n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; };
  var LABEL = { paid: '결제 완료', preparing: '배송 준비 중', shipping: '배송 중', delivered: '배송 완료' };
  var COURIERS = ['우체국택배', 'CJ대한통운', '한진택배', '롯데택배', '로젠택배'];

  var state = { tab: 'paid', orders: [], delivered: null };

  function msg(text, kind) {
    var el = $('[data-msg]');
    if (!text) { el.hidden = true; return; }
    el.textContent = text; el.className = 'adm-msg' + (kind ? ' ' + kind : ''); el.hidden = false;
  }
  function fmtDate(s) {
    if (!s) return '';
    var d = new Date(s);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function phone(p) {
    if (!p) return '';
    return p.length === 11 ? p.slice(0, 3) + '-' + p.slice(3, 7) + '-' + p.slice(7) : p.length === 10 ? p.slice(0, 3) + '-' + p.slice(3, 6) + '-' + p.slice(6) : p;
  }
  function trackUrl(o) {
    if (!o.trackingNo) return null;
    if (o.courier && !/우체국/.test(o.courier)) return null;
    return 'https://service.epost.go.kr/trace.RetrieveDomRigiTraceList.comm?sid1=' + encodeURIComponent(String(o.trackingNo).replace(/[^0-9A-Za-z]/g, ''));
  }
  function toLogin() { location.replace(C.loginHref('/admin/orders/')); }

  // ---------------------------------------------------------------- 2단계 인증
  function gate(client) {
    var box = $('[data-gate]');
    $('[data-main]').hidden = true;
    box.hidden = false;
    box.innerHTML = '<div class="adm-gate"><p>확인 중입니다</p></div>';
    return client.auth.mfa.listFactors().then(function (r) {
      if (r.error) throw r.error;
      var all = (r.data && r.data.all) || [];
      var ok = all.filter(function (f) { return f.factor_type === 'totp' && f.status === 'verified'; })[0];
      if (ok) return askCode(client, ok.id, false);
      // 끝내지 못한 등록은 지우고 새로
      var stale = all.filter(function (f) { return f.factor_type === 'totp' && f.status !== 'verified'; });
      return Promise.all(stale.map(function (f) { return client.auth.mfa.unenroll({ factorId: f.id }); }))
        .then(function () { return client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'LATZ 관리자 ' + new Date().toISOString().slice(0, 10) }); })
        .then(function (e) {
          if (e.error) throw e.error;
          return askCode(client, e.data.id, e.data.totp);
        });
    }).catch(function (err) {
      box.innerHTML = '<div class="adm-gate"><h2>2단계 인증을 열지 못했습니다</h2><p>' + esc(err && err.message) + '</p></div>';
    });
  }

  function askCode(client, factorId, totp) {
    var box = $('[data-gate]');
    var html = '<form class="adm-gate" data-otp novalidate>';
    if (totp) {
      html += '<h2>2단계 인증 등록</h2>'
        + '<p>관리자 화면은 OTP 앱으로 한 번 더 확인합니다. Google Authenticator 같은 OTP 앱에서 아래 QR을 찍어 주세요.</p>'
        + '<img alt="OTP 등록 QR 코드" data-qr>'
        + '<p>QR을 못 찍으면 이 값을 앱에 직접 넣어 주세요.</p><code>' + esc(totp.secret) + '</code>'
        + '<p>앱에 뜬 6자리 숫자를 넣어 주세요.</p>';
    } else {
      html += '<h2>2단계 인증</h2><p>OTP 앱에 뜬 6자리 숫자를 넣어 주세요.</p>';
    }
    html += '<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required aria-label="6자리 인증 숫자">'
      + '<button type="submit">확인</button><p class="adm-err" role="alert"></p></form>';
    box.innerHTML = html;
    if (totp) $('[data-qr]', box).src = totp.qr_code;   // data: SVG (속성으로 넣어 HTML 로 해석되지 않게)
    var form = $('[data-otp]', box);
    var input = form.code;
    input.focus();
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var code = String(input.value || '').replace(/\D/g, '');
      if (code.length !== 6) { $('.adm-err', form).textContent = '6자리 숫자를 넣어 주세요.'; return; }
      form.querySelector('button').disabled = true;
      client.auth.mfa.challengeAndVerify({ factorId: factorId, code: code }).then(function (r) {
        if (r.error) throw r.error;
        box.hidden = true; box.innerHTML = '';
        start();
      }).catch(function () {
        form.querySelector('button').disabled = false;
        $('.adm-err', form).textContent = '숫자가 맞지 않습니다. 앱의 새 숫자로 다시 넣어 주세요.';
        input.select();
      });
    });
  }

  // ---------------------------------------------------------------- 목록
  function handleApiError(err) {
    if (err.code === 'mfa_required') { A.getClient().then(gate); return; }
    if (err.code === 'reauth_required' || err.code === 'unauthorized' || err.code === 'token_expired') {
      msg('다시 로그인해 주세요.', 'err');
      A.signOut().then(toLogin);
      return;
    }
    if (err.code === 'forbidden') { msg('이 계정에는 관리자 권한이 없습니다.', 'err'); $('[data-main]').hidden = true; return; }
    msg(err.message || '요청을 처리하지 못했습니다.', 'err');
  }

  function load() {
    var list = $('[data-list]');
    list.setAttribute('aria-busy', 'true');
    var p = state.tab === 'delivered'
      ? A.api('/admin/orders/shipping?status=delivered', { auth: 'required' }).then(function (r) { state.delivered = r.orders; })
      : A.api('/admin/orders/shipping?status=paid,preparing,shipping', { auth: 'required' }).then(function (r) { state.orders = r.orders; });
    return p.then(render).catch(function (e) { list.setAttribute('aria-busy', 'false'); list.innerHTML = ''; handleApiError(e); });
  }

  function render() {
    var list = $('[data-list]');
    $$('.adm-tab').forEach(function (b) {
      var t = b.getAttribute('data-tab');
      b.setAttribute('aria-pressed', String(t === state.tab));
      var n = t === 'delivered' ? (state.delivered ? state.delivered.length : '') : state.orders.filter(function (o) { return o.status === t; }).length;
      $('.n', b).textContent = n === '' ? '' : String(n);
    });
    var rows = state.tab === 'delivered' ? (state.delivered || []) : state.orders.filter(function (o) { return o.status === state.tab; });
    list.setAttribute('aria-busy', 'false');
    if (!rows.length) { list.innerHTML = '<li class="adm-empty">' + esc(LABEL[state.tab]) + ' 주문이 없습니다</li>'; return; }
    list.innerHTML = rows.map(card).join('');
  }

  function card(o) {
    var r = o.recipient || {};
    var addr = '(' + (r.postcode || '') + ') ' + (r.address1 || '') + (r.address2 ? ' ' + r.address2 : '');
    var items = (o.items || []).map(function (i) { return esc(i.name) + ' x ' + esc(i.qty) + (i.gift ? ' <small>(' + esc(i.gift) + ')</small>' : ''); }).join('<br>');
    var h = '<li class="adm-card' + (o.cancellationPending ? ' warn' : '') + '" data-id="' + esc(o.orderId) + '">';
    h += '<div><h3>주문</h3><p class="no">' + esc(o.orderNo) + '</p><p>결제 ' + esc(fmtDate(o.paidAt)) + '</p>'
      + '<p>' + esc(won(o.total)) + (o.refunded ? ' <small>(환불 ' + esc(won(o.refunded)) + ')</small>' : '') + '</p>'
      + '<span class="st ' + esc(o.status) + '">' + esc(LABEL[o.status] || o.status) + '</span>'
      + (o.adultPending ? ' <span class="st" title="본인인증 전에는 출고할 수 없습니다. 만 19세 미만으로 확인되면 취소됩니다.">본인인증 대기</span>' : '')
      + (o.buyerType === 'guest' ? ' <span class="st">비회원</span>' : '') + '</div>';
    h += '<div><h3>받는 분</h3><p><b>' + esc(r.name) + '</b> ' + esc(phone(r.phone)) + '</p><p>' + esc(addr) + '</p>'
      + (r.memo ? '<p class="memo">메모: ' + esc(r.memo) + '</p>' : '')
      + (o.orderer && o.orderer.name !== r.name ? '<p><small>주문자 ' + esc(o.orderer.name) + ' ' + esc(phone(o.orderer.phone)) + '</small></p>' : '')
      + '<button type="button" class="copy" data-copy>주소 복사</button>'
      + (o.status === 'paid' || o.status === 'preparing'
        ? '<details class="adm-addr-edit"><summary>배송지 수정</summary><form data-addr novalidate>'
          + '<input name="recipientName" placeholder="받는 분 이름" maxlength="60" value="' + esc(r.name || '') + '" required aria-label="받는 분 이름">'
          + '<input name="recipientPhone" inputmode="numeric" placeholder="연락처 (숫자만)" maxlength="13" value="' + esc(r.phone || '') + '" required aria-label="받는 분 연락처">'
          + '<input name="postcode" inputmode="numeric" placeholder="우편번호 (5자리)" maxlength="5" value="' + esc(r.postcode || '') + '" required aria-label="우편번호">'
          + '<input name="address1" placeholder="기본 주소" maxlength="200" value="' + esc(r.address1 || '') + '" required aria-label="기본 주소">'
          + '<input name="address2" placeholder="상세 주소 (선택)" maxlength="200" value="' + esc(r.address2 || '') + '" aria-label="상세 주소">'
          + '<input name="deliveryMemo" placeholder="배송 메모 (선택)" maxlength="200" value="' + esc(r.memo || '') + '" aria-label="배송 메모">'
          + '<div class="row"><button type="submit">배송지 저장</button></div>'
          + '</form></details>'
        : '') + '</div>';
    h += '<div><h3>상품</h3><p>' + items + '</p></div>';
    h += '<div><h3>유입</h3>' + sourceHtml(o.source) + '</div>';
    h += '<div class="adm-act">' + actions(o) + '</div></li>';
    return h;
  }

  // 261215 주문 유입 경로: 처음 들어온 곳, 주문 전 방문 횟수와 방문마다 들어온 곳
  function sourceHtml(src) {
    if (!src) return '<p><small>기록 없음 (유입 기록 기능 전 주문이거나 브라우저 저장소를 막은 경우)</small></p>';
    var first = src.utmSource ? src.utmSource + (src.utmMedium ? ' / ' + src.utmMedium : '') + (src.utmCampaign ? ' / ' + src.utmCampaign : '')
      : src.refHost || (src.from ? 'from=' + src.from : '직접 방문');
    var h = '<p>처음: <b>' + esc(first) + '</b></p>';
    if (src.landing) h += '<p><small>첫 페이지 ' + esc(src.landing) + (src.firstSeenAt ? ' · ' + esc(fmtDate(src.firstSeenAt)) : '') + '</small></p>';
    if (src.visits) {
      h += '<details><summary>주문 전 방문 ' + esc(src.visits) + '번</summary><ol>' + (src.trail || []).map(function (v) {
        return '<li>' + esc(fmtDate(new Date(v.at).toISOString())) + ' · ' + esc(v.from || '직접') + ' · ' + esc(v.pages) + '페이지</li>';
      }).join('') + '</ol></details>';
    }
    return h;
  }

  function courierSelect(cur) {
    var c = cur || '우체국택배';
    var opts = COURIERS.indexOf(c) < 0 ? COURIERS.concat([c]) : COURIERS;
    return '<select name="courier" aria-label="택배사">' + opts.map(function (x) { return '<option' + (x === c ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>';
  }

  function actions(o) {
    if (o.cancellationPending) return '<h3>처리</h3><p>취소/환불이 진행 중입니다. 출고하지 마세요.</p>';
    var tu = trackUrl(o);
    if (o.status === 'delivered') {
      return '<h3>배송</h3><p class="track">' + esc(o.courier) + ' ' + esc(o.trackingNo) + (tu ? ' <a href="' + esc(tu) + '" target="_blank" rel="noopener">조회</a>' : '') + '</p><p>완료 ' + esc(fmtDate(o.deliveredAt)) + '</p>';
    }
    var form = '<form data-ship novalidate><h3>' + (o.status === 'shipping' ? '운송장 고치기' : '운송장 입력') + '</h3>'
      + '<div class="row">' + courierSelect(o.courier) + '<input name="trackingNo" inputmode="numeric" autocomplete="off" maxlength="40" placeholder="운송장 번호" value="' + esc(o.status === 'shipping' ? o.trackingNo : '') + '" aria-label="운송장 번호"></div>'
      + '<div class="row"><button type="submit">' + (o.status === 'shipping' ? '운송장 고치기' : '출고 (배송 중으로)') + '</button></div></form>';
    var extra = '';
    if (o.status === 'paid') extra = '<div class="row"><button type="button" class="ghost" data-act="preparing">배송 준비 중으로</button></div>';
    if (o.status === 'paid' || o.status === 'preparing') {
      extra += '<div class="row"><button type="button" class="danger" data-refund>주문 취소/환불</button></div>';
    }
    if (o.status === 'shipping') {
      extra = '<p class="track">' + esc(o.courier) + ' ' + esc(o.trackingNo) + (tu ? ' <a href="' + esc(tu) + '" target="_blank" rel="noopener">조회</a>' : '') + ' <small>(출고 ' + esc(fmtDate(o.shippedAt)) + ')</small></p>'
        + '<div class="row"><button type="button" class="ghost" data-act="delivered">배송 완료로</button></div>';
    }
    return form + extra;
  }

  function findOrder(id) {
    return state.orders.concat(state.delivered || []).filter(function (o) { return o.orderId === id; })[0];
  }

  function send(id, body, btn) {
    btn.disabled = true;
    body.orderId = id;
    return A.api('/admin/orders/shipping', { method: 'POST', body: body, auth: 'required' }).then(function (r) {
      var o = findOrder(id);
      if (o) { o.status = r.status; o.courier = r.courier; o.trackingNo = r.trackingNo; o.shippedAt = r.shippedAt; o.deliveredAt = r.deliveredAt; }
      if (r.status === 'delivered') state.delivered = null;   // 배송 완료 탭은 다음에 열 때 새로
      var text = r.corrected ? r.orderNo + ' 운송장을 고쳤습니다.'
        : r.status === 'shipping' ? r.orderNo + ' 출고 처리했습니다. 배송 시작 안내가 고객에게 나갑니다.'
          : r.orderNo + ' ' + LABEL[r.status] + '(으)로 바꿨습니다.';
      msg(text, 'ok');
      render();
    }).catch(function (e) { btn.disabled = false; handleApiError(e); });
  }

  function bind() {
    $$('.adm-tab').forEach(function (b) {
      b.addEventListener('click', function () {
        state.tab = b.getAttribute('data-tab'); msg('');
        if (state.tab === 'delivered' && !state.delivered) load(); else render();
      });
    });
    $('[data-refresh]').addEventListener('click', function () { msg(''); state.delivered = null; load(); });
    $('[data-signout]').addEventListener('click', function () { A.signOut().then(toLogin); });
    var list = $('[data-list]');
    list.addEventListener('submit', function (ev) {
      var af = ev.target.closest('[data-addr]');
      if (af) {
        ev.preventDefault();
        var aid = af.closest('[data-id]').getAttribute('data-id');
        var abtn = af.querySelector('button[type=submit]');
        var ph = String(af.recipientPhone.value || '').replace(/\D/g, '');
        var pc = String(af.postcode.value || '').replace(/\D/g, '');
        if (!af.recipientName.value.trim()) { msg('받는 분 이름을 입력해 주세요.', 'err'); af.recipientName.focus(); return; }
        if (!/^010\d{8}$/.test(ph)) { msg('휴대전화번호를 010으로 시작하는 11자리 숫자로 입력해 주세요.', 'err'); af.recipientPhone.focus(); return; }
        if (!/^\d{5}$/.test(pc)) { msg('우편번호는 숫자 5자리로 입력해 주세요.', 'err'); af.postcode.focus(); return; }
        if (!af.address1.value.trim()) { msg('기본 주소를 입력해 주세요.', 'err'); af.address1.focus(); return; }
        abtn.disabled = true;
        A.api('/admin/orders/address', {
          method: 'POST', auth: 'required',
          body: {
            orderId: aid,
            recipientName: af.recipientName.value.trim(),
            recipientPhone: ph,
            postcode: pc,
            address1: af.address1.value.trim(),
            address2: af.address2.value.trim() || undefined,
            deliveryMemo: af.deliveryMemo.value.trim() || undefined,
          },
        }).then(function (r) {
          var o = findOrder(aid);
          if (o) o.recipient = r.recipient;
          msg(r.orderNo + ' 배송지를 수정했습니다.', 'ok');
          render();
        }).catch(function (e) { abtn.disabled = false; handleApiError(e); });
        return;
      }
      var f = ev.target.closest('[data-ship]');
      if (!f) return;
      ev.preventDefault();
      var id = f.closest('[data-id]').getAttribute('data-id');
      var no = String(f.trackingNo.value || '').replace(/[\s-]/g, '');
      if (!/^[0-9A-Za-z]{6,30}$/.test(no)) { msg('운송장 번호를 확인해 주세요. 숫자와 영문 6~30자입니다.', 'err'); f.trackingNo.focus(); return; }
      send(id, { action: 'shipping', courier: f.courier.value, trackingNo: no }, f.querySelector('button[type=submit]'));
    });
    list.addEventListener('click', function (ev) {
      var rf = ev.target.closest('[data-refund]');
      if (rf) {
        var rid = rf.closest('[data-id]').getAttribute('data-id');
        var ro = findOrder(rid);
        if (!ro) return;
        var reason = window.prompt('주문 ' + ro.orderNo + ' (' + won(ro.total) + ') 전액 취소/환불 사유를 입력해 주세요:', '고객 요청 취소');
        if (reason == null) return;
        reason = String(reason).trim();
        if (!reason) { msg('취소 사유를 입력해 주세요.', 'err'); return; }
        if (!window.confirm('정말 ' + ro.orderNo + ' 주문을 전액 취소/환불할까요? (' + won(ro.total) + ')')) return;
        rf.disabled = true;
        A.api('/admin/orders/refund', {
          method: 'POST', auth: 'required',
          body: { orderId: rid, reason: reason, restock: 'all' },
        }).then(function (r) {
          if (r.status === 'failed') { rf.disabled = false; msg(ro.orderNo + ' 환불을 처리하지 못했습니다. 포트원 콘솔을 확인해 주세요.', 'err'); return; }
          msg(ro.orderNo + (r.status === 'pending' ? ' 취소/환불을 접수했습니다.' : ' 전액 취소/환불 완료했습니다.'), 'ok');
          load();
        }).catch(function (e) { rf.disabled = false; handleApiError(e); });
        return;
      }
      var b = ev.target.closest('[data-act]');
      if (b) {
        var id = b.closest('[data-id]').getAttribute('data-id');
        var act = b.getAttribute('data-act');
        if (act === 'delivered' && !window.confirm('배송 완료로 바꿀까요?')) return;
        send(id, { action: act }, b);
        return;
      }
      var c = ev.target.closest('[data-copy]');
      if (c) {
        var o = findOrder(c.closest('[data-id]').getAttribute('data-id'));
        if (!o) return;
        var r = o.recipient || {};
        var t = [r.name, phone(r.phone), '(' + r.postcode + ') ' + r.address1 + (r.address2 ? ' ' + r.address2 : ''), r.memo ? '메모: ' + r.memo : ''].filter(Boolean).join('\n');
        if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { c.textContent = '복사됨'; setTimeout(function () { c.textContent = '주소 복사'; }, 1500); });
      }
    });
  }

  function start() {
    $('[data-main]').hidden = false;
    load();
  }

  A.ready.then(function (session) {
    if (!session) { toLogin(); return; }
    bind();
    return A.getClient().then(function (client) {
      return client.auth.mfa.getAuthenticatorAssuranceLevel().then(function (r) {
        if (r.data && r.data.currentLevel === 'aal2') start(); else gate(client);
      });
    });
  }).catch(function () { msg('화면을 불러오지 못했습니다. 새로고침해 주세요.', 'err'); });
})();
