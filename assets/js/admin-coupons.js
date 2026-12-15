/* 261211 쿠폰 관리자 화면 (/admin/coupons/). config.js, latz-auth.js 다음에 불러온다. admin-orders.js 를 본떠 따로 만든 파일이다.
   1) 로그인 안 했으면 로그인 화면으로 (돌아올 곳 /admin/coupons/)
   2) 2단계 인증(OTP 앱) 안 했으면: 등록한 적 없으면 QR 등록, 있으면 6자리 코드 입력
   3) 회원 찾기 (api/admin/coupons/members) → 카드: 가입 방법, 가입 경로, 주문 요약, 쿠폰 목록, 쿠폰 발급 (grant), 회수 (revoke)
   권한(관리자 역할, 2단계 인증, 8시간, 발급과 회수는 owner)은 서버가 매번 다시 확인한다. 이 화면은 보여 주기만 한다 */
(function () {
  var A = window.LatzAuth;
  var C = window.LATZ_CONFIG;
  if (!A || !C) return;

  var PAGE = '/admin/coupons/';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var won = function (n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; };
  var PROVIDER = { email: '이메일', kakao: '카카오', google: '구글', 'custom:naver': '네이버', naver: '네이버' };
  var STATUS = { available: '사용 가능', reserved: '결제 중', used: '사용함', expired: '기간 끝남', revoked: '회수됨' };

  var state = { members: [], q: '' };

  function msg(text, kind) {
    var el = $('[data-msg]');
    if (!text) { el.hidden = true; return; }
    el.textContent = text; el.className = 'adm-msg' + (kind ? ' ' + kind : ''); el.hidden = false;
  }
  function fmtDate(s, withTime) {
    if (!s) return '';
    var d = new Date(s);
    if (isNaN(d.getTime())) return '';
    var t = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    return withTime ? t + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) : t;
  }
  function phone(p) {
    if (!p) return '';
    return p.length === 11 ? p.slice(0, 3) + '-' + p.slice(3, 7) + '-' + p.slice(7) : p.length === 10 ? p.slice(0, 3) + '-' + p.slice(3, 6) + '-' + p.slice(6) : p;
  }
  function toLogin() { location.replace(C.loginHref(PAGE)); }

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
    if (totp) $('[data-qr]', box).src = totp.qr_code;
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

  // ---------------------------------------------------------------- 오류 처리
  // writeAction: 발급, 회수 같은 쓰기 동작. 권한이 모자라면 화면을 닫지 않고 안내만 한다 (조회는 되는 staff 계정)
  function handleApiError(err, writeAction) {
    if (err.code === 'mfa_required') { A.getClient().then(gate); return; }
    if (err.code === 'reauth_required' || err.code === 'unauthorized' || err.code === 'token_expired') {
      msg('다시 로그인해 주세요.', 'err');
      A.signOut().then(toLogin);
      return;
    }
    if (err.code === 'forbidden') {
      if (writeAction) { msg('쿠폰 발급과 회수는 대표(owner) 계정만 할 수 있습니다.', 'err'); return; }
      msg('이 계정에는 관리자 권한이 없습니다.', 'err'); $('[data-main]').hidden = true; return;
    }
    msg(err.message || '요청을 처리하지 못했습니다.', 'err');
  }

  // ---------------------------------------------------------------- 목록
  function load(q) {
    var list = $('[data-list]');
    list.setAttribute('aria-busy', 'true');
    state.q = q == null ? state.q : q;
    var url = '/admin/coupons/members' + (state.q ? '?q=' + encodeURIComponent(state.q) : '');
    return A.api(url, { auth: 'required' }).then(function (r) { state.members = r.members || []; render(); })
      .catch(function (e) { list.setAttribute('aria-busy', 'false'); list.innerHTML = ''; handleApiError(e); });
  }

  function render() {
    var list = $('[data-list]');
    list.setAttribute('aria-busy', 'false');
    $('[data-count]').textContent = state.q ? '검색 결과 ' + state.members.length + '명' : '최근 가입 ' + state.members.length + '명';
    if (!state.members.length) { list.innerHTML = '<li class="adm-empty">찾은 회원이 없습니다</li>'; return; }
    list.innerHTML = state.members.map(card).join('');
  }

  function discountText(c) {
    var t = c.kind === 'percent' ? c.value + '% 할인' : won(c.value) + ' 할인';
    return t + (c.minSubtotal ? ', ' + won(c.minSubtotal) + ' 이상' : '');
  }

  function pathText(m) {
    var a = m.attribution, parts = [];
    if (a) {
      var utm = [a.utm_source, a.utm_medium, a.utm_campaign].filter(Boolean).join(' / ');
      if (utm) parts.push('UTM ' + utm + (a.utm_content ? ' (' + a.utm_content + ')' : '') + (a.utm_term ? ' 검색어 ' + a.utm_term : ''));
      if (a.referrer_host) parts.push('들어온 사이트 ' + a.referrer_host);
      if (a.landing_path) parts.push('첫 페이지 ' + a.landing_path);
      if (a.from_tag) parts.push('링크 꼬리표 ' + a.from_tag);
      if (a.ref_code) parts.push('추천 코드 ' + a.ref_code);
      if (a.first_seen_at) parts.push('첫 방문 ' + fmtDate(a.first_seen_at, true));
      if (!parts.length) parts.push('직접 들어옴 (UTM, 들어온 사이트 없음)');
    }
    if (m.signupSource) parts.push('가입 화면 출처 ' + (SOURCE[m.signupSource] ? SOURCE[m.signupSource] + ' (' + m.signupSource + ')' : m.signupSource));
    if (!parts.length) return '<span class="none">기록 없음 (가입 경로 기록을 넣기 전에 가입했거나 값이 없음)</span>';
    return parts.map(esc).join('<br>') + journeyHtml(a && a.journey);
  }

  // 261215 가입 전 방문 기록: 방문마다 [날짜, 들어온 곳] + 본 페이지 순서. 오래된 방문부터
  var SOURCE = { wadiz: '와디즈 동봉물 QR', box: '팜플렛 QR' };
  function visitFrom(v) {
    var utm = [v.utm_source, v.utm_medium, v.utm_campaign].filter(Boolean).join(' / ');
    var t = [];
    if (utm) t.push('UTM ' + utm + (v.utm_content ? ' (' + v.utm_content + ')' : '') + (v.utm_term ? ' 검색어 ' + v.utm_term : ''));
    if (v.ref_host) t.push(v.ref_host);
    if (v.ref) t.push('ref ' + v.ref);
    if (v.from) t.push('from ' + v.from);
    return t.length ? t.join(', ') : '직접 / 다시 방문';
  }
  function journeyHtml(j) {
    if (!Array.isArray(j) || !j.length) return '';
    var pages = j.reduce(function (n, v) { return n + ((v && v.pages) || []).length; }, 0);
    var h = '<details class="jr"><summary>가입 전 방문 ' + j.length + '번, 페이지 ' + pages + '개 보기</summary><ol>';
    j.forEach(function (v, i) {
      if (!v) return;
      var ps = (v.pages || []).map(function (p) { return esc(p.p); }).join(' → ');
      h += '<li><b>' + (i + 1) + '. ' + esc(fmtDate(v.at, true)) + '</b> ' + esc(visitFrom(v))
        + (ps ? '<br><small>' + ps + '</small>' : '') + '</li>';
    });
    return h + '</ol></details>';
  }

  function couponRow(c) {
    var h = '<li class="cp"><div><b>' + esc(c.name) + '</b><span class="stt ' + esc(c.status) + '">' + esc(STATUS[c.status] || c.status) + '</span>'
      + '<small>' + esc(discountText(c)) + ' / 코드 ' + esc(c.code) + '<br>발급 ' + esc(fmtDate(c.issuedAt, true)) + ' / 만료 ' + esc(fmtDate(c.expiresAt, true)) + '</small></div>';
    h += c.status === 'available' ? '<button type="button" class="adm-btn ghost sm" data-revoke="' + esc(c.issueId) + '">회수</button>' : '<span></span>';
    return h + '</li>';
  }

  function grantForm(m) {
    return '<details class="gr"><summary>쿠폰 발급</summary>'
      + '<form data-grant novalidate>'
      + '<div class="presets"><button type="button" class="adm-btn ghost sm" data-preset="p10">10% 2장 30일</button>'
      + '<button type="button" class="adm-btn ghost sm" data-preset="f3000">3,000원 1장 30일</button></div>'
      + '<div class="fields">'
      + '<label>종류<select name="kind"><option value="percent">퍼센트 할인</option><option value="fixed">정액 할인</option></select></label>'
      + '<label>값 (퍼센트 또는 원)<input name="value" type="number" inputmode="numeric" min="1" max="10000000" value="10" required></label>'
      + '<label>최소 주문금액 (원, 0이면 제한 없음)<input name="minSubtotal" type="number" inputmode="numeric" min="0" max="10000000" value="0"></label>'
      + '<label>유효기간 (일)<input name="validDays" type="number" inputmode="numeric" min="1" max="365" value="30" required></label>'
      + '<label>장수 (1~10)<input name="count" type="number" inputmode="numeric" min="1" max="10" value="2" required></label>'
      + '<label class="wide">쿠폰 이름 (고객에게 보임, 50자까지)<input name="name" maxlength="50" value="라츠 10% 할인 쿠폰" required></label>'
      + '</div>'
      + '<p class="none" style="margin:0;font-size:12px">쿠폰은 한 장씩 따로 발급되고, 주문 한 번에 1장만 쓸 수 있습니다. 장수가 2 이상이면 이름 뒤에 (1/2)가 붙습니다.</p>'
      + '<button type="submit" class="adm-btn">발급하기</button></form></details>';
  }

  function card(m) {
    var prov = PROVIDER[m.provider] || m.provider || '';
    var o = m.orders || {};
    var h = '<li class="mem" data-uid="' + esc(m.userId) + '">';
    h += '<div><h2>' + esc(m.name || '(이름 없음)') + '</h2><p class="sub">' + esc(m.email || '(이메일 없음)') + (m.phone ? ' / ' + esc(phone(m.phone)) : '') + '</p></div>';
    h += '<div class="grid">'
      + '<div><h3>가입</h3><p>' + esc(prov) + ' / ' + esc(fmtDate(m.createdAt, true)) + (m.signupDone ? '' : '<br><span class="none">가입 미완료</span>') + '</p></div>'
      + '<div><h3>주문</h3><p>' + (o.paidCount ? esc(o.paidCount) + '건, ' + esc(won(o.paidTotal)) + '<br><small>최근 ' + esc(o.lastOrderNo || '') + '</small>' : '<span class="none">결제한 주문 없음</span>') + '</p></div>'
      + '<div style="grid-column:1/-1"><h3>가입 경로</h3><p>' + pathText(m) + '</p></div></div>';
    h += '<div><h3 style="margin-bottom:8px">쿠폰 ' + (m.coupons || []).length + '장</h3>'
      + ((m.coupons || []).length ? '<ul class="cp-list">' + m.coupons.map(couponRow).join('') + '</ul>' : '<p class="none">쿠폰이 없습니다</p>') + '</div>';
    h += grantForm(m) + '</li>';
    return h;
  }

  // 한 회원만 다시 불러와 카드를 바꾼다 (검색어는 그대로)
  function refreshOne(userId) {
    return A.api('/admin/coupons/members?q=' + encodeURIComponent(userId), { auth: 'required' }).then(function (r) {
      var fresh = (r.members || [])[0];
      if (!fresh) return;
      state.members = state.members.map(function (m) { return m.userId === userId ? fresh : m; });
      var el = $('[data-uid="' + userId + '"]');
      if (el) { var tmp = document.createElement('div'); tmp.innerHTML = card(fresh); el.replaceWith(tmp.firstChild); }
    });
  }

  var PRESETS = {
    p10: { kind: 'percent', value: 10, minSubtotal: 0, validDays: 30, count: 2, name: '라츠 10% 할인 쿠폰' },
    f3000: { kind: 'fixed', value: 3000, minSubtotal: 0, validDays: 30, count: 1, name: '라츠 3,000원 할인 쿠폰' }
  };

  function bind() {
    $('[data-search]').addEventListener('submit', function (ev) {
      ev.preventDefault(); msg('');
      load(String(ev.target.q.value || '').trim());
    });
    $('[data-signout]').addEventListener('click', function () { A.signOut().then(toLogin); });
    var list = $('[data-list]');

    list.addEventListener('click', function (ev) {
      var p = ev.target.closest('[data-preset]');
      if (p) {
        var f = p.closest('form'), v = PRESETS[p.getAttribute('data-preset')];
        Object.keys(v).forEach(function (k) { f[k].value = v[k]; });
        return;
      }
      var r = ev.target.closest('[data-revoke]');
      if (r) {
        if (!window.confirm('이 쿠폰을 회수할까요? 회수하면 고객이 쓸 수 없습니다.')) return;
        var uid = r.closest('[data-uid]').getAttribute('data-uid');
        r.disabled = true;
        A.api('/admin/coupons/revoke', { method: 'POST', body: { issueId: r.getAttribute('data-revoke') }, auth: 'required' })
          .then(function () { msg('쿠폰을 회수했습니다.', 'ok'); return refreshOne(uid); })
          .catch(function (e) { r.disabled = false; handleApiError(e, true); });
      }
    });

    list.addEventListener('submit', function (ev) {
      var f = ev.target.closest('[data-grant]');
      if (!f) return;
      ev.preventDefault();
      var uid = f.closest('[data-uid]').getAttribute('data-uid');
      var body = {
        userId: uid, count: parseInt(f.count.value, 10), kind: f.kind.value, value: parseInt(f.value.value, 10),
        minSubtotal: parseInt(f.minSubtotal.value || '0', 10), validDays: parseInt(f.validDays.value, 10), name: String(f.name.value || '').trim()
      };
      var bad = !(body.count >= 1 && body.count <= 10) || !(body.validDays >= 1 && body.validDays <= 365) || !body.name || body.name.length > 50
        || !(body.value >= 1) || (body.kind === 'percent' && body.value > 100) || (body.kind === 'fixed' && body.value < 100) || !(body.minSubtotal >= 0);
      if (bad) { msg('입력값을 확인해 주세요. 장수 1~10, 퍼센트 1~100, 정액 100원 이상, 유효기간 1~365일, 이름 50자까지입니다.', 'err'); return; }
      var who = ($('h2', f.closest('[data-uid]')).textContent || '') + ' (' + ($('.sub', f.closest('[data-uid]')).textContent || '') + ')';
      var what = (body.kind === 'percent' ? body.value + '% 할인' : won(body.value) + ' 할인') + ' 쿠폰 ' + body.count + '장, ' + body.validDays + '일';
      if (!window.confirm(who + '\n' + what + '을 발급할까요?')) return;
      var btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      A.api('/admin/coupons/grant', { method: 'POST', body: body, auth: 'required' }).then(function (r) {
        msg(r.issued.length + '장을 발급했습니다.', 'ok');
        return refreshOne(uid);
      }).catch(function (e) { btn.disabled = false; handleApiError(e, true); });
    });
  }

  function start() {
    $('[data-main]').hidden = false;
    load('');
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
