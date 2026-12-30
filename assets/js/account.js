/* 261206 회원 화면 동작 (묶음 ⓐ). <body data-page="…"> 로 화면을 고른다.
   로그인·가입은 Supabase Auth(supabase-js), 필수 동의 기록·탈퇴는 서버 함수(/api/account/*)가 한다.
   회원정보 수정·선택 동의 켜고 끄기는 RLS 가 허락한 범위(본인 줄, 정해진 칸)에서 브라우저가 직접 한다. */
(function () {
  var C = window.LATZ_CONFIG, A = window.LatzAuth;
  var page = document.body.getAttribute('data-page');
  if (!C || !A || !page) return;
  var PENDING_KEY = 'latz_pending_consents';
  // 메일 확인을 7일 안에 안 끝낸 가입 대기값(이메일 포함)은 공용 PC 에 남지 않게 지운다
  try { var _p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); if (_p && !(Date.now() - _p.at < 7 * 864e5)) localStorage.removeItem(PENDING_KEY); } catch (e) { try { localStorage.removeItem(PENDING_KEY); } catch (e2) {} }
  // 261209 가입 경로 표시 (예: /signup/wadiz/ = 와디즈 동봉물 QR). 그 화면에서 시작한 가입을 소셜 로그인·이메일 확인 뒤에도 알아볼 수 있게
  // 이 브라우저에 7일 두었다가, 가입을 마치기 전 회원의 user_metadata.signup_source 에 옮겨 적는다. 261215부터 가입 완료(complete_signup, 340)가 이 값을 보고 경로 전용 가입 쿠폰(예: 와디즈 2만원)을 자동 발급한다
  var SOURCE_KEY = 'latz_signup_source';
  function readSource() {
    try { var v = JSON.parse(localStorage.getItem(SOURCE_KEY) || 'null'); if (v && /^[a-z0-9_-]{1,20}$/.test(v.src) && Date.now() - v.at < 7 * 864e5) return v; localStorage.removeItem(SOURCE_KEY); } catch (e) { try { localStorage.removeItem(SOURCE_KEY); } catch (e2) {} }
    return null;
  }
  function clearSource() { try { localStorage.removeItem(SOURCE_KEY); } catch (e) {} }
  (function markSource() {
    var src = document.body.getAttribute('data-signup-source'); if (!src) return;
    var until = Date.parse(document.body.getAttribute('data-source-until') || '');
    var open = !(until && Date.now() >= until);
    Array.prototype.forEach.call(document.querySelectorAll('[data-source-open]'), function (el) { el.hidden = !open; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-source-closed]'), function (el) { el.hidden = open; });
    if (open) { try { localStorage.setItem(SOURCE_KEY, JSON.stringify({ src: src, at: Date.now() })); } catch (e) {} }
  })();
  /** 가입을 마치기 전 회원에게만 경로를 적는다 (이미 적혀 있으면 그대로). 실패해도 가입은 계속 */
  function tagSource(client, user) {
    var v = readSource(), meta = (user && user.user_metadata) || {};
    if (!v || meta.signup_source) { clearSource(); return Promise.resolve(); }
    return client.auth.updateUser({ data: { signup_source: v.src, signup_source_at: new Date(v.at).toISOString() } })
      .then(function (r) { if (!(r && r.error)) clearSource(); }, function () {});
  }
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // ------------------------------------------------------------ 공통
  function msg(text, kind) {
    var el = $('.acct-msg'); if (!el) return;
    el.textContent = text || ''; el.hidden = !text;
    el.className = 'acct-msg' + (kind ? ' is-' + kind : '');
    if (text) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function busy(form, on) { $$('button[type=submit]', form).forEach(function (b) { b.disabled = !!on; }); }

  /** ?next= 는 우리 사이트 안 경로만 (열린 리디렉트 방지) */
  function nextPath(fallback) {
    var n = new URLSearchParams(location.search).get('next') || '';
    if (/^\/(?!\/)[^\s\\]*$/.test(n) && !/^\/(login|signup|auth\/(callback|confirm))\//.test(n)) return n;
    return fallback || '/account/';
  }
  function withNext(path) { return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'next=' + encodeURIComponent(nextPath()); }
  function go(path) { location.replace(path); }
  function callbackUrl() { return location.origin + withNext('/auth/callback/'); }

  function pwOk(p) { return typeof p === 'string' && p.length >= 8 && p.length <= 72 && /[A-Za-z]/.test(p) && /[0-9]/.test(p); }
  function emailOk(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254; }

  function authErrorText(e) {
    var m = (e && (e.code || e.message)) || '';
    if (/invalid_credentials|Invalid login credentials/i.test(m)) return '이메일 또는 비밀번호가 맞지 않습니다.';
    if (/email_not_confirmed|Email not confirmed/i.test(m)) return '이메일 확인이 아직 안 됐습니다. 받은 메일의 링크를 눌러 주세요.';
    if (/weak_password|Password should/i.test(m)) return '비밀번호가 너무 약합니다. 8자 이상, 영문과 숫자를 섞어 주세요.';
    if (/over_email_send_rate_limit|rate limit|too many/i.test(m)) return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
    if (/same_password|should be different/i.test(m)) return '이전과 다른 비밀번호를 입력해 주세요.';
    if (/user_already_exists|already registered/i.test(m)) return '이미 가입된 이메일입니다. 로그인해 주세요.';
    return (e && e.status === 0) || /fetch|network/i.test(m) ? '연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.' : '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  }

  function readConsents(form) {
    var box = $('[data-consents]', form) || form;
    var v = function (n) { var i = $('input[name="' + n + '"]', box); return !!(i && i.checked); };
    return { age_19: v('age_19'), terms: v('terms'), privacy_notice: v('privacy_notice'),
             marketing_use: v('marketing_use'), ad_email: v('ad_email'), ad_kakao: v('ad_kakao') };
  }
  function wireConsents(form) {
    var box = $('[data-consents]', form); if (!box) return;
    var all = $('[data-all]', box);
    var items = $$('input[type=checkbox]:not([data-all])', box);
    all.addEventListener('change', function () { items.forEach(function (i) { i.checked = all.checked; }); });
    items.forEach(function (i) { i.addEventListener('change', function () { all.checked = items.every(function (x) { return x.checked; }); }); });
  }
  function requiredOk(c) { return c.age_19 && c.terms && c.privacy_notice; }

  /** 네이버 회원이면 네이버 접근 토큰 (서버가 네이버 프로필에서 이메일·이름을 채움. 네이버 OIDC 토큰엔 이메일이 없음) */
  function naverToken(session) {
    var am = session && session.user && session.user.app_metadata || {};
    var naver = am.provider === (C.NAVER_PROVIDER_ID || 'custom:naver') || (am.providers || []).indexOf(C.NAVER_PROVIDER_ID || 'custom:naver') >= 0;
    return naver && session.provider_token ? session.provider_token : null;
  }

  function completeSignup(consents, extra) {
    var body = { consents: consents, versions: { terms: C.POLICY_VERSIONS.terms, privacy: C.POLICY_VERSIONS.privacy, marketing: C.POLICY_VERSIONS.marketing } };
    if (extra && extra.naver_token) body.naver_token = extra.naver_token;
    if (extra && extra.contact_email) body.contact_email = extra.contact_email;
    // 261211 가입 경로: ga.js 가 첫 방문 때 적어 둔 값 (없거나 못 읽으면 생략)
    try {
      var at = JSON.parse(localStorage.getItem('latz_attr') || 'null');
      if (at && typeof at === 'object') {
        var att = {};
        ['landing', 'ref_host', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'from'].forEach(function (k) {
          if (typeof at[k] === 'string' && at[k]) att[k] = at[k].slice(0, 100);
        });
        if (typeof at.at === 'number') att.at = String(at.at);
        if (Object.keys(att).length) body.attribution = att;
      }
    } catch (e) { /* 무시 */ }
    // 261215 가입 화면 출처: 보통은 tagSource 가 회원 정보에 적어 두지만, 그게 실패했을 때를 위해 같이 보낸다 (경로별 가입 쿠폰)
    var src = readSource();
    if (src) body.source = src.src;
    // 261215 가입 전 방문 기록 (ga.js 의 latz_journey). 서버가 받는 모양으로만 골라 보낸다
    var journey = readJourney();
    if (journey) body.journey = journey;
    // 261215 방문자 번호: 방문 기록(site_pageviews)과 이 회원을 잇는다
    try { var tv = A.tracking ? A.tracking().visitorId : null; if (tv) body.visitorId = tv; } catch (e) { /* 무시 */ }
    return A.api('/account/complete-signup', { auth: 'required', body: body }).then(function (r) {
      if (r && !r.already) {
        clearSource(); try { localStorage.removeItem('latz_journey'); } catch (e) {}
        if (window.latzTrack) window.latzTrack('CompleteRegistration', { status: true });   // 261218 Meta 픽셀 가입 완료 (처음 한 번만)
      }
      return r;
    });
  }
  function readJourney() {
    try {
      var j = JSON.parse(localStorage.getItem('latz_journey') || 'null');
      if (!j || !Array.isArray(j.s)) return null;
      var keys = ['ref_host', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'from'];
      var out = j.s.slice(-30).map(function (v) {
        if (!v || typeof v.at !== 'number' || !Array.isArray(v.pages)) return null;
        var o = { at: Math.floor(v.at), pages: [] };
        keys.forEach(function (k) { if (typeof v[k] === 'string' && v[k]) o[k] = v[k].slice(0, k === 'ref' || k === 'from' ? 50 : 100); });
        o.pages = v.pages.filter(function (pg) { return pg && typeof pg.p === 'string' && pg.p && typeof pg.t === 'number'; })
          .slice(0, 40).map(function (pg) { return { p: pg.p.slice(0, 200), t: Math.floor(pg.t) }; });
        return o;
      }).filter(Boolean);
      while (out.length > 1 && JSON.stringify(out).length > 40000) out.shift();
      return out.length ? out : null;
    } catch (e) { return null; }
  }

  function getProfile(client, userId) {
    return client.from('profiles').select('display_name,email,phone,signup_completed_at').eq('user_id', userId).maybeSingle()
      .then(function (r) { if (r.error) throw r.error; return r.data; });
  }

  /** 로그인 직후: 가입 미완료면 (저장해 둔 동의가 있으면 바로 기록, 없으면 동의 화면) */
  function afterLogin(session) {
    return A.getClient().then(function (client) {
      return getProfile(client, session.user.id).then(function (p) {
        if (p && p.signup_completed_at) { clearSource(); go(nextPath()); return; }
        return tagSource(client, session.user).then(function () {
          var pending = null;
          try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) { pending = null; }
          var meta = session.user.user_metadata || {};
          if (!pending && meta.pending_consents && meta.pending_consents_at) {
            pending = { email: session.user.email, consents: meta.pending_consents, at: +meta.pending_consents_at };
          }
          var fresh = pending && pending.email && session.user.email && pending.email.toLowerCase() === session.user.email.toLowerCase()
            && Date.now() - pending.at < 7 * 864e5 && requiredOk(pending.consents || {});
          if (!fresh) { go(withNext('/account/welcome/')); return; }
          return completeSignup(pending.consents).then(function () {
            try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
            go(nextPath());
          }, function () { go(withNext('/account/welcome/')); });
        });
      });
    });
  }

  /** 로그인 + 가입 완료가 필요한 화면 */
  function requireMember() {
    return A.getSession().then(function (s) {
      if (!s) { go(C.loginHref(location.pathname + location.search)); return new Promise(function () {}); }
      return A.getClient().then(function (client) {
        return getProfile(client, s.user.id).then(function (p) {
          if (!p || !p.signup_completed_at) { go('/account/welcome/?next=' + encodeURIComponent(location.pathname)); return new Promise(function () {}); }
          return { session: s, client: client, profile: p };
        });
      });
    });
  }

  // 공급자 이름 → Supabase 에서 부르는 이름. 네이버는 커스텀 OIDC 공급자(대시보드에서 만든 식별자와 같아야 함)
  function providerId(p) { return p === 'naver' ? (C.NAVER_PROVIDER_ID || 'custom:naver') : p; }
  var PROVIDER_LABEL = { kakao: '카카오', naver: '네이버', google: 'Google', email: '이메일' };

  /** 버튼 보이기: AUTH_PROVIDERS 값이 true 면 항상, 'auto' 면 Supabase 에서 켜져 있을 때만 (/auth/v1/settings) */
  function enabledProviders() {
    var want = C.AUTH_PROVIDERS || {};
    var auto = Object.keys(want).filter(function (k) { return want[k] === 'auto'; });
    if (!auto.length) return Promise.resolve(want);
    return fetch(C.SUPABASE_URL + '/auth/v1/settings', { headers: { apikey: C.SUPABASE_PUBLISHABLE_KEY } })
      .then(function (r) { return r.ok ? r.json() : {}; }, function () { return {}; })
      .then(function (st) {
        var ext = (st && st.external) || {}, out = {};
        Object.keys(want).forEach(function (k) {
          out[k] = want[k] === true || (want[k] === 'auto' && !!(ext[k] || ext[providerId(k)]));
        });
        return out;
      });
  }

  function wireSocial() {
    return enabledProviders().then(function (on) {
      var any = false;
      $$('[data-provider]').forEach(function (b) {
        var p = b.getAttribute('data-provider');
        if (!on[p]) return;
        b.hidden = false; any = true;
        b.addEventListener('click', function () {
          msg('');
          A.getClient().then(function (client) {
            return client.auth.signInWithOAuth({ provider: providerId(p), options: { redirectTo: callbackUrl() } });
          }).then(function (r) { if (r && r.error) msg(authErrorText(r.error), 'error'); }, function (e) { msg(authErrorText(e), 'error'); });
        });
      });
      var or = $('[data-or]'); if (or) or.hidden = !any;
    });
  }

  /** 소셜 회원은 이메일이 없을 수 있음 → "카카오로 로그인한 회원" 처럼 보여 줌 */
  function loginLabel(user) {
    var p = (user.app_metadata && user.app_metadata.provider) || 'email';
    p = String(p).replace(/^custom:/, '');
    return user.email || ((PROVIDER_LABEL[p] || p) + '로 로그인한 회원');
  }

  $$('[data-pw-toggle]').forEach(function (b) {
    b.addEventListener('click', function () {
      var inp = b.parentNode.querySelector('input'); var show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      b.setAttribute('aria-pressed', show ? 'true' : 'false');
      b.setAttribute('aria-label', show ? '비밀번호 숨기기' : '비밀번호 보기');
    });
  });
  $$('[data-keep-next]').forEach(function (a) { if (new URLSearchParams(location.search).get('next')) a.href = withNext(a.getAttribute('href')); });
  $$('[data-signout]').forEach(function (b) { b.addEventListener('click', function () { A.signOut().then(function () { go('/'); }); }); });

  if (!C.ACCOUNTS_ENABLED && page !== 'callback' && page !== 'confirm') {
    msg('회원 서비스는 준비 중입니다. 지금은 회원가입 없이 구매하실 수 있습니다.');
    $$('form, [data-social], .btn-sub').forEach(function (f) { f.hidden = true; });
    return;
  }

  // ------------------------------------------------------------ 화면별
  var H = {};

  H.login = function () {
    wireSocial();
    A.getSession().then(function (s) { if (s) afterLogin(s); });
    var f = $('[data-form=login]');
    f.addEventListener('submit', function (e) {
      e.preventDefault(); msg('');
      var email = f.email.value.trim(), pw = f.password.value;
      if (!emailOk(email) || !pw) { msg('이메일과 비밀번호를 입력해 주세요.', 'error'); return; }
      busy(f, true);
      A.getClient().then(function (client) { return client.auth.signInWithPassword({ email: email, password: pw }); })
        .then(function (r) {
          if (r.error) throw r.error;
          return afterLogin(r.data.session);
        })
        .catch(function (err) { msg(authErrorText(err), 'error'); busy(f, false); });
    });
  };

  H.signup = function () {
    wireSocial();
    var f = $('[data-form=signup]');
    if (!f) return;   // 261207 가입 첫 화면(/signup/)은 간편가입 버튼만, 이메일 가입 양식은 /signup/email/
    wireConsents(f);
    f.addEventListener('submit', function (e) {
      e.preventDefault(); msg('');
      var email = f.email.value.trim(), pw = f.password.value, pw2 = f.password2.value;
      var c = readConsents(f);
      if (!emailOk(email)) { msg('이메일 주소를 확인해 주세요.', 'error'); f.email.focus(); return; }
      if (!pwOk(pw)) { msg('비밀번호는 8자 이상, 영문과 숫자를 섞어 주세요.', 'error'); f.password.focus(); return; }
      if (pw !== pw2) { msg('비밀번호 확인이 맞지 않습니다.', 'error'); f.password2.focus(); return; }
      if (!requiredOk(c)) { msg('필수 항목에 모두 동의해 주세요.', 'error'); return; }
      busy(f, true);
      // 메일 확인 뒤 콜백에서 바로 기록할 수 있게 동의 내용을 이 브라우저에 잠시 둔다 (서버가 다시 검증)
      try { localStorage.setItem(PENDING_KEY, JSON.stringify({ email: email, consents: c, at: Date.now() })); } catch (e2) {}
      A.getClient().then(function (client) {
        var src = readSource(), opts = { emailRedirectTo: callbackUrl(), data: {} };
        if (src) { opts.data.signup_source = src.src; opts.data.signup_source_at = new Date(src.at).toISOString(); }
        // 261215 대표: 메일 링크가 다른 브라우저(메일 앱 등)에서 열려도 동의를 다시 묻지 않게 가입 정보에도 둔다 (서버가 다시 검증)
        opts.data.pending_consents = c; opts.data.pending_consents_at = Date.now();
        return client.auth.signUp({ email: email, password: pw, options: opts });
      }).then(function (r) {
        if (r.error) throw r.error;
        if (r.data && r.data.session) return afterLogin(r.data.session);   // 메일 확인을 끈 환경
        f.hidden = true; $$('[data-social],[data-or]').forEach(function (x) { x.hidden = true; });
        var d = $('[data-done]'); $('[data-email]', d).textContent = email; d.hidden = false;
        var t = $('.acct-title'); if (t) t.textContent = '메일을 확인해 주세요';
        var l = $('.acct-lead'); if (l) l.hidden = true;
      }).catch(function (err) { msg(authErrorText(err), 'error'); busy(f, false); });
    });
  };

  H.callback = function () {
    var q = new URLSearchParams(location.search + '&' + location.hash.replace(/^#/, ''));
    if (q.get('error_description') || q.get('error')) {
      msg('로그인하지 못했습니다. 링크가 만료됐을 수 있습니다. 다시 시도해 주세요.', 'error');
      return;
    }
    A.getClient().then(function (client) { return client.auth.getSession(); }).then(function (r) {
      var s = r && r.data && r.data.session;
      if (!s) { msg('로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요.', 'error'); setTimeout(function () { go(withNext('/login/')); }, 1800); return; }
      return afterLogin(s);
    }).catch(function () { msg('로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요.', 'error'); });
  };

  /** 인증 메일 링크 (/auth/confirm/?token_hash=…&type=…&redirect_to=…)
   *  메일 링크를 latz.co.kr 로 받아 여기서 확인한다. 다른 기기·브라우저에서 열어도 된다(PKCE 코드 불필요). */
  H.confirm = function () {
    var raw = location.search.replace(/^\?/, '');
    var q = new URLSearchParams(raw.split('&redirect_to=')[0]);
    var hash = q.get('token_hash') || '';
    var type = ({ email: 'email', signup: 'email', magiclink: 'email', recovery: 'recovery', email_change: 'email_change' })[q.get('type') || ''];
    // 가입 전에 보던 화면(next)만 꺼내고, 주소창에서 토큰을 지운다
    var next = '';
    var rt = raw.split('&redirect_to=')[1];
    if (rt) {
      try {
        var u = new URL(decodeURIComponent(rt), location.origin);
        if (u.origin === location.origin) next = u.searchParams.get('next') || '';
      } catch (e) { next = ''; }
    }
    history.replaceState(null, '', location.pathname + (next ? '?next=' + encodeURIComponent(next) : ''));
    var lead = $('[data-lead]'), spin = $('[data-spinner]'), after = $('[data-after]');
    function fail(text) {
      if (spin) spin.hidden = true;
      if (lead) lead.hidden = true;
      if (after) after.hidden = false;
      msg(text, 'error');
    }
    if (!hash || !type) { fail('링크가 올바르지 않습니다. 메일의 버튼을 다시 눌러 주세요.'); return; }
    A.getClient().then(function (client) {
      return client.auth.verifyOtp({ token_hash: hash, type: type });
    }).then(function (r) {
      if (r.error) throw r.error;
      var s = r.data && r.data.session;
      if (type === 'recovery') { go('/account/reset-password/?mode=set'); return; }
      if (type === 'email_change') {
        if (spin) spin.hidden = true;
        if (lead) lead.hidden = true;
        if (s) { msg('이메일 주소를 바꿨습니다.', 'ok'); setTimeout(function () { go('/account/profile/'); }, 1400); }
        else msg('확인했습니다. 다른 주소로 보낸 메일의 링크도 눌러 주시면 변경이 끝납니다.', 'ok');
        return;
      }
      if (!s) { fail('확인하지 못했습니다. 로그인해 주세요.'); return; }
      return afterLogin(s);
    }).catch(function () {
      fail('링크가 만료됐거나 이미 사용됐습니다. 로그인하거나 메일을 다시 받아 주세요.');
    });
  };

  H.welcome = function () {
    var f = $('[data-form=welcome]');
    wireConsents(f);
    var contact = $('[data-contact]', f), contactInput = f.contact_email, hint = $('[data-contact-hint]', f);
    var sess = null, contactRequired = false;
    // 로그인 이메일이 없는 회원(네이버 등)은 주문·배송 안내용 이메일을 받는다.
    // 네이버 토큰이 있으면 서버가 네이버에 등록된 이메일을 먼저 쓰므로 비워 둬도 된다
    function showContact(required, text) {
      contactRequired = required; contact.hidden = false; contactInput.required = required;
      if (hint) hint.textContent = text;
    }
    A.getSession().then(function (s) {
      if (!s) { go(withNext('/login/')); return; }
      sess = s;
      if (!s.user.email) {
        if (naverToken(s)) showContact(false, '비워 두면 네이버에 등록된 이메일을 씁니다');
        else showContact(true, '주문/배송 안내를 받을 주소');
      }
      A.getClient().then(function (client) { return getProfile(client, s.user.id); })
        .then(function (p) { if (p && p.signup_completed_at && p.email) go(nextPath()); });
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault(); msg('');
      var c = readConsents(f);
      if (!requiredOk(c)) { msg('필수 항목에 모두 동의해 주세요.', 'error'); return; }
      var ce = contact.hidden ? '' : contactInput.value.trim();
      if (ce && !emailOk(ce)) { msg('이메일 주소를 확인해 주세요.', 'error'); return; }
      if (contactRequired && !ce) { msg('주문/배송 안내를 받을 이메일을 적어 주세요.', 'error'); return; }
      busy(f, true);
      completeSignup(c, { naver_token: naverToken(sess), contact_email: ce || null }).then(function (r) {
        try { localStorage.removeItem(PENDING_KEY); } catch (e2) {}
        if (r && r.needsEmail) {
          // 네이버에서 이메일을 받지 못함 → 가입은 끝났고, 이메일만 마저 받는다
          showContact(true, '네이버에서 이메일을 받지 못했습니다. 주문/배송 안내를 받을 주소를 적어 주세요');
          msg('이메일만 적어 주시면 끝납니다.', 'error'); busy(f, false); contactInput.focus();
          return;
        }
        go(nextPath());
      }, function (err) { msg(err.message || '처리하지 못했습니다.', 'error'); busy(f, false); });
    });
  };

  H.reset = function () {
    var req = $('[data-form=reset-request]'), set = $('[data-form=reset-set]');
    var recovering = new URLSearchParams(location.search).get('mode') === 'set';
    function showSet() { req.hidden = true; set.hidden = false; }
    if (recovering) {
      A.getClient().then(function (client) {
        client.auth.onAuthStateChange(function (ev) { if (ev === 'PASSWORD_RECOVERY') showSet(); });
        return client.auth.getSession();
      }).then(function (r) {
        if (r && r.data && r.data.session) showSet();
        else msg('링크가 만료됐습니다. 재설정 메일을 다시 받아 주세요.', 'error');
      });
    }
    req.addEventListener('submit', function (e) {
      e.preventDefault(); msg('');
      var email = req.email.value.trim();
      if (!emailOk(email)) { msg('이메일 주소를 확인해 주세요.', 'error'); return; }
      busy(req, true);
      A.getClient().then(function (client) {
        return client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/account/reset-password/?mode=set' });
      }).then(function (r) {
        if (r.error) throw r.error;
        // 가입 여부를 알려 주지 않기 위해 항상 같은 문구
        msg('입력하신 주소로 가입된 계정이 있으면 재설정 메일을 보냈습니다. 메일의 링크를 눌러 주세요.', 'ok');
      }).catch(function (err) { msg(authErrorText(err), 'error'); }).then(function () { busy(req, false); });
    });
    set.addEventListener('submit', function (e) {
      e.preventDefault(); msg('');
      var pw = set.password.value;
      if (!pwOk(pw)) { msg('비밀번호는 8자 이상, 영문과 숫자를 섞어 주세요.', 'error'); return; }
      if (pw !== set.password2.value) { msg('비밀번호 확인이 맞지 않습니다.', 'error'); return; }
      busy(set, true);
      A.getClient().then(function (client) { return client.auth.updateUser({ password: pw }); })
        .then(function (r) {
          if (r.error) throw r.error;
          set.hidden = true;
          msg('비밀번호를 바꿨습니다.', 'ok');
          setTimeout(function () { go('/account/'); }, 1200);
        }).catch(function (err) { msg(authErrorText(err), 'error'); busy(set, false); });
    });
  };

  H.account = function () {
    requireMember().then(function (m) {
      var name = (m.profile && m.profile.display_name) || loginLabel(m.session.user);
      $('[data-hello]').textContent = name + '님, 반갑습니다.';
    });
  };

  // 261208 주문 내역: 회원 본인 주문만 (RLS orders_select_own). 자세히/취소는 주문 조회 화면으로 넘김
  H.orders = function () {
    var box = $('[data-orders]');
    var LABEL = { pending_payment: '결제 대기', paid: '결제 완료', preparing: '배송 준비 중', shipping: '배송 중', delivered: '배송 완료',
                  cancelled: '주문 취소', refunded: '환불 완료' };
    var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var won = function (n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; };
    var day = function (iso) { var d = new Date(iso); return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.'; };
    function trackUrl(o) {
      if (!o.tracking_no) return '';
      var no = String(o.tracking_no).replace(/[^0-9A-Za-z]/g, '');
      if (!o.courier || /우체국/.test(o.courier)) return 'https://service.epost.go.kr/trace.RetrieveDomRigiTraceList.comm?sid1=' + encodeURIComponent(no);
      return '';
    }
    // 261217 같은 구성 다시 담기: /cart/?items=sku:qty,… (장바구니를 이 구성으로 바꿈, 가격은 지금 가격으로 다시 계산)
    function again(o) {
      var list = (o.order_items || []).filter(function (i) { return /^[a-z0-9-]{1,40}$/.test(i.sku || '') && i.qty >= 1; })
        .map(function (i) { return i.sku + ':' + Math.min(20, i.qty); });
      if (!list.length) return '';
      return '<p class="ord-track"><a style="margin-left:0" href="/cart/?items=' + encodeURIComponent(list.join(',')) + '&amp;from=reorder"'
        + ' aria-label="주문 ' + esc(o.order_no) + '과 같은 구성 장바구니에 다시 담기">같은 구성 다시 담기</a></p>';
    }
    requireMember().then(function (m) {
      return A.getClient().then(function (client) {
        return client.from('orders')
          .select('id,order_no,status,total,courier,tracking_no,created_at,order_items(sku,name,qty,gift)')
          .eq('user_id', m.session.user.id).neq('status', 'expired')
          .order('created_at', { ascending: false }).limit(50);
      });
    }).then(function (r) {
      if (r.error) throw r.error;
      var rows = r.data || [];
      box.removeAttribute('aria-busy');
      if (!rows.length) {
        box.innerHTML = '<li class="ord-empty">아직 주문이 없습니다. <a href="/shop/">샵 둘러보기</a></li>';
        return;
      }
      box.innerHTML = rows.map(function (o) {
        var items = (o.order_items || []).map(function (i) { return esc(i.name) + ' ' + esc(i.qty) + '개'; }).join(', ');
        var off = ['cancelled', 'refunded'].indexOf(o.status) >= 0;
        var tu = trackUrl(o);
        var track = o.tracking_no
          ? '<p class="ord-track">' + esc(o.courier || '우체국택배') + ' ' + esc(o.tracking_no) + (tu ? ' <a href="' + esc(tu) + '" target="_blank" rel="noopener">배송 조회</a>' : '') + '</p>'
          : '';
        return '<li class="ord"><a class="ord-main" href="/order/lookup/?no=' + encodeURIComponent(o.order_no) + '">'
          + '<span class="ord-top"><b>' + esc(o.order_no) + '</b><span class="badge' + (off ? ' is-off' : o.status === 'pending_payment' ? '' : ' is-ok') + '">' + esc(LABEL[o.status] || o.status) + '</span></span>'
          + '<span class="ord-items">' + items + '</span>'
          + '<span class="ord-meta">' + day(o.created_at) + ' / ' + won(o.total) + '</span></a>' + track + again(o) + '</li>';
      }).join('');
    }).catch(function () {
      box.removeAttribute('aria-busy');
      box.innerHTML = '<li class="ord-empty">주문 내역을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</li>';
    });
  };

  // 261216 쿠폰: 회원 본인이 받은 쿠폰만 (RLS coupon_issues_own, coupons_read). 사용 가능한 것을 위에, 기간이 짧은 순
  H.coupons = function () {
    var box = $('[data-coupons]');
    var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var won = function (n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; };
    var day = function (t) { var d = new Date(t); return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.'; };
    // 상태: used = 사용함 / 기간 지남(발급 만료일 또는 쿠폰 종료일) = 만료 / 나머지(available, 결제 대기 주문이 잡아 둔 reserved) = 사용 가능
    function view(ci) {
      var c = ci.coupons || {}, now = Date.now();
      var end = Date.parse(ci.expires_at);
      if (c.ends_at && Date.parse(c.ends_at) < end) end = Date.parse(c.ends_at);
      var state = ci.status === 'used' ? 'used' : (ci.status === 'expired' || end <= now) ? 'expired' : 'ok';
      return { ci: ci, c: c, end: end, state: state };
    }
    function benefit(c) {
      if (c.kind === 'percent') return c.value + '% 할인';
      return won(c.value) + ' 할인';
    }
    function terms(c) {
      var t = [];
      t.push(c.min_subtotal > 0 ? won(c.min_subtotal) + ' 이상 주문 시' : '금액 조건 없음');
      if (c.kind === 'percent' && c.max_discount) t.push('최대 ' + won(c.max_discount) + ' 할인');
      if (c.first_order_only) t.push('첫 주문에만');
      if (c.applies_to_skus && c.applies_to_skus.length) t.push('일부 상품에만');
      return t.join(' / ');
    }
    requireMember().then(function (m) {
      return m.client.from('coupon_issues')
        .select('id,status,issued_at,expires_at,coupons(name,kind,value,max_discount,min_subtotal,applies_to_skus,first_order_only,ends_at)')
        .eq('user_id', m.session.user.id).neq('status', 'revoked')
        .order('issued_at', { ascending: false }).limit(100);
    }).then(function (r) {
      if (r.error) throw r.error;
      var LABEL = { ok: '사용 가능', used: '사용함', expired: '만료' };
      var rank = { ok: 0, used: 1, expired: 2 };
      var rows = (r.data || []).map(view).sort(function (a, b) {
        if (rank[a.state] !== rank[b.state]) return rank[a.state] - rank[b.state];
        return a.state === 'ok' ? a.end - b.end : Date.parse(b.ci.issued_at) - Date.parse(a.ci.issued_at);
      });
      box.removeAttribute('aria-busy');
      if (!rows.length) {
        box.innerHTML = '<li class="ord-empty">아직 받은 쿠폰이 없습니다. 쿠폰을 받으면 여기에 보입니다.</li>';
        return;
      }
      var okCount = rows.filter(function (v) { return v.state === 'ok'; }).length;
      var lead = $('.acct-lead');
      if (lead) lead.innerHTML = '사용 가능한 쿠폰 <b>' + okCount + '장</b>. 주문서의 쿠폰 칸에서 고를 수 있습니다.';
      box.innerHTML = rows.map(function (v) {
        var left = Math.ceil((v.end - Date.now()) / 864e5);
        var soon = v.state === 'ok' && left <= 7 ? ' <em class="cpn-soon">' + (left <= 1 ? '오늘까지' : left + '일 남음') + '</em>' : '';
        var when = v.state === 'ok' ? day(v.end) + '까지' + soon : v.state === 'used' ? day(v.ci.issued_at) + ' 받음' : day(v.end) + ' 만료';
        return '<li class="cpn is-' + v.state + '">'
          + '<div class="cpn-amt">' + esc(benefit(v.c)) + '</div>'
          + '<div class="cpn-body"><span class="cpn-top"><b>' + esc(v.c.name || '쿠폰') + '</b><span class="badge' + (v.state === 'ok' ? ' is-ok' : ' is-off') + '">' + LABEL[v.state] + '</span></span>'
          + '<span class="cpn-terms">' + esc(terms(v.c)) + '</span>'
          + '<span class="cpn-when">' + when + '</span></div></li>';
      }).join('');
    }).catch(function () {
      box.removeAttribute('aria-busy');
      box.innerHTML = '<li class="ord-empty">쿠폰을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</li>';
    });
  };

  H.profile = function () {
    var pf =$('[data-form=profile]'), mf = $('[data-form=marketing]');
    var current = {};
    requireMember().then(function (m) {
      var client = m.client, uid = m.session.user.id;
      pf.login_email.value = loginLabel(m.session.user);
      pf.display_name.value = (m.profile && m.profile.display_name) || '';
      pf.phone.value = (m.profile && m.profile.phone) || '';

      client.from('current_consents').select('item,agreed,agreed_at').eq('user_id', uid).then(function (r) {
        (r.data || []).forEach(function (row) { current[row.item] = row; var i = mf[row.item]; if (i) i.checked = !!row.agreed; });
        var dates = ['ad_email', 'ad_kakao'].filter(function (k) { return current[k] && current[k].agreed; })
          .map(function (k) { return (k === 'ad_email' ? '이메일' : '카카오톡') + ' ' + current[k].agreed_at.slice(0, 10) + ' 동의'; });
        $('[data-consent-dates]').textContent = dates.length ? dates.join(' / ') + ' (2년마다 다시 확인합니다)' : '언제든지 켜고 끌 수 있습니다.';
      });

      client.from('adult_verifications').select('verified_at,valid_until').maybeSingle().then(function (r) {
        var a = r.data, el = $('[data-adult]'), note = $('[data-adult-note]');
        if (a && new Date(a.valid_until) > new Date()) {
          el.textContent = '인증 완료 / ' + a.valid_until.slice(0, 10) + '까지 유효합니다.';
          if (note) note.hidden = true;
        } else {
          el.textContent = '아직 인증 전입니다.';
          if (note) note.hidden = false;
        }
      });

      // 261208 저장한 배송지: 조회·추가·삭제 (최대 5개, 주문서에서도 저장 가능)
      var al = $('[data-addresses]'), af = $('[data-form=address]'), addrAct = $('[data-addr-actions]');
      var addrOpen = $('[data-addr-open]'), addrCancel = $('[data-addr-cancel]');
      var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
      function addrEmpty() { al.innerHTML = '<li class="addr-empty">저장한 배송지가 없습니다. 아래 "배송지 추가" 또는 주문서에서 저장할 수 있습니다.</li>'; }
      function syncAddrLimit(count) {
        if (!addrAct) return;
        addrAct.hidden = count >= 5 || (af && !af.hidden);
      }
      function loadAddresses() {
        return client.from('addresses').select('id,label,recipient,postcode,address1,address2,is_default').eq('user_id', uid)
          .order('is_default', { ascending: false }).order('created_at', { ascending: false }).then(function (r) {
            al.removeAttribute('aria-busy');
            if (r.error) { al.innerHTML = '<li class="addr-empty">배송지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</li>'; return; }
            var list = r.data || [];
            if (!list.length) { addrEmpty(); syncAddrLimit(0); return; }
            al.innerHTML = list.map(function (a) {
              return '<li class="addr" data-id="' + esc(a.id) + '"><div><b>' + esc(a.label || a.recipient) + (a.is_default ? ' <em>기본</em>' : '') + '</b>' +
                '<span>' + esc(a.recipient) + ' / (' + esc(a.postcode) + ') ' + esc(a.address1) + (a.address2 ? ' ' + esc(a.address2) : '') + '</span></div>' +
                '<button type="button" class="addr-del">지우기</button></li>';
            }).join('');
            syncAddrLimit(list.length);
          });
      }
      loadAddresses();
      al.addEventListener('click', function (e) {
        var b = e.target.closest('.addr-del'); if (!b) return;
        var li = b.closest('.addr');
        if (!window.confirm('이 배송지를 지울까요?')) return;
        b.disabled = true;
        client.from('addresses').delete().eq('id', li.dataset.id).then(function (r) {
          if (r.error) { b.disabled = false; msg('지우지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error'); return; }
          msg('배송지를 지웠습니다.', 'ok');
          loadAddresses();
        });
      });

      if (addrOpen && af) {
        addrOpen.addEventListener('click', function () {
          af.hidden = false;
          if (addrAct) addrAct.hidden = true;
          if (!af.recipient.value && pf.display_name.value.trim()) af.recipient.value = pf.display_name.value.trim();
          if (!af.phone.value && pf.phone.value.trim()) af.phone.value = pf.phone.value.trim();
          if (!al.querySelector('.addr')) af.is_default.checked = true;
          af.recipient.focus();
        });
        if (addrCancel) addrCancel.addEventListener('click', function () {
          af.reset(); af.hidden = true;
          syncAddrLimit(al.querySelectorAll('.addr').length);
        });
        var postBtn = af.querySelector('[data-postcode]');
        if (postBtn) postBtn.addEventListener('click', function () {
          new Promise(function (ok, no) {
            if (window.daum && window.daum.Postcode) return ok();
            var s = document.createElement('script');
            s.src = 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
            s.async = true;
            s.onload = function () { ok(); };
            s.onerror = function () { no(); };
            document.head.appendChild(s);
          }).then(function () {
            new window.daum.Postcode({
              oncomplete: function (d) {
                af.postcode.value = d.zonecode;
                af.address1.value = d.roadAddress || d.jibunAddress;
                af.address2.focus();
              }
            }).open();
          }).catch(function () { msg('주소 찾기를 열지 못했습니다. 우편번호와 주소를 직접 적어 주세요.', 'error'); });
        });
        af.addEventListener('submit', function (e) {
          e.preventDefault(); msg('');
          var recipient = af.recipient.value.trim();
          var phone = af.phone.value.replace(/\D/g, '');
          var postcode = af.postcode.value.trim();
          var address1 = af.address1.value.trim();
          if (!recipient) { msg('받는 분 이름을 입력해 주세요.', 'error'); af.recipient.focus(); return; }
          if (!/^0[0-9]{8,10}$/.test(phone)) { msg('연락처를 숫자만 입력해 주세요. 예: 01012345678', 'error'); af.phone.focus(); return; }
          if (!/^[0-9]{5}$/.test(postcode)) { msg('우편번호 5자리를 입력해 주세요.', 'error'); af.postcode.focus(); return; }
          if (!address1) { msg('주소를 입력해 주세요.', 'error'); af.address1.focus(); return; }
          busy(af, true);
          var isDefault = !!af.is_default.checked || !al.querySelector('.addr');
          var clearDefault = isDefault
            ? client.from('addresses').update({ is_default: false }).eq('user_id', uid).eq('is_default', true)
            : Promise.resolve({ error: null });
          clearDefault.then(function (cr) {
            if (cr && cr.error) throw cr.error;
            return client.from('addresses').insert({
              label: af.label.value.trim() || null,
              recipient: recipient,
              phone: phone,
              postcode: postcode,
              address1: address1,
              address2: af.address2.value.trim() || null,
              memo: af.memo.value.trim() || null,
              is_default: isDefault
            });
          }).then(function (r) {
            if (r.error) throw r.error;
            af.reset(); af.hidden = true;
            msg('배송지를 저장했습니다.', 'ok');
            return loadAddresses();
          }).catch(function (err) {
            var m = err && /address_limit/.test(err.message || '')
              ? '배송지는 최대 5개까지 저장할 수 있습니다.'
              : '배송지를 저장하지 못했습니다. 입력값을 확인해 주세요.';
            msg(m, 'error');
          }).then(function () { busy(af, false); });
        });
      }

      pf.addEventListener('submit', function (e) {
        e.preventDefault(); msg('');
        var name = pf.display_name.value.trim(), phone = pf.phone.value.replace(/\D/g, '');
        if (phone && !/^01[0-9]{8,9}$/.test(phone)) { msg('휴대전화번호를 숫자만 입력해 주세요. 예: 01012345678', 'error'); return; }
        busy(pf, true);
        client.from('profiles').update({ display_name: name || null, phone: phone || null }).eq('user_id', uid)
          .then(function (r) { if (r.error) throw r.error; msg('저장했습니다.', 'ok'); })
          .catch(function () { msg('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error'); })
          .then(function () { busy(pf, false); });
      });

      mf.addEventListener('submit', function (e) {
        e.preventDefault(); msg('');
        var rows = ['marketing_use', 'ad_email', 'ad_kakao'].filter(function (k) {
          return mf[k].checked !== !!(current[k] && current[k].agreed);
        }).map(function (k) { return { item: k, version: C.POLICY_VERSIONS.marketing, agreed: mf[k].checked, source: 'account' }; });
        if (!rows.length) { msg('바뀐 내용이 없습니다.'); return; }
        busy(mf, true);
        client.from('consents').insert(rows).then(function (r) {
          if (r.error) throw r.error;
          rows.forEach(function (x) { current[x.item] = { agreed: x.agreed, agreed_at: new Date().toISOString() }; });
          msg('수신 동의를 저장했습니다. (' + new Date().toLocaleDateString('ko-KR') + ' 기준)', 'ok');
        }).catch(function () { msg('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error'); })
          .then(function () { busy(mf, false); });
      });
    });
  };

  H['delete'] = function () {
    var f = $('[data-form=delete]');
    requireMember();
    f.addEventListener('submit', function (e) {
      e.preventDefault(); msg('');
      if (!f.confirm.checked) { msg('안내를 확인하고 체크해 주세요.', 'error'); return; }
      busy(f, true);
      A.api('/account/delete', { auth: 'required', body: { confirm: true } }).then(function () {
        return A.signOut().then(function () {
          f.hidden = true; $('.acct-prose').hidden = true;
          var back = $('.acct-links a'); if (back) { back.href = '/'; back.textContent = '홈으로'; }
          msg('탈퇴가 끝났습니다. 그동안 라츠를 이용해 주셔서 감사합니다.', 'ok');
        });
      }, function (err) {
        busy(f, false);
        if (err.code === 'reauth_required') {
          msg('보안을 위해 다시 로그인한 뒤 탈퇴해 주세요. 잠시 후 로그인 화면으로 이동합니다.', 'error');
          setTimeout(function () { A.signOut().then(function () { go('/login/?next=' + encodeURIComponent('/account/delete/')); }); }, 2000);
        } else msg(err.message || '처리하지 못했습니다.', 'error');
      });
    });
  };

  if (H[page]) H[page]();
})();
