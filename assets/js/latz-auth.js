/* 261206 로그인 상태 공통 (묶음 ⓞ). config.js 다음에 불러온다.
   window.LatzAuth
     .ready                 Promise<session|null>  첫 로그인 상태 확인이 끝나면 풀림
     .getClient()           Promise<SupabaseClient> supabase-js 를 (필요할 때만) 불러와 만든다. 로그인·가입 화면(ⓐ)은 이걸로 시작
     .getSession()          Promise<session|null>
     .getUser()             Promise<user|null>
     .isSignedIn()          boolean (마지막으로 알려진 상태)
     .onChange(fn)          fn({ signedIn, user, event }) — 'latz:auth' 이벤트로도 document 에 알림
     .signOut()
     .api(path, opts)       서버 함수 호출. 로그인돼 있으면 Authorization: Bearer 를 붙임.
                            opts = { method, body, idempotencyKey, auth: 'auto'|'required'|'none' }
                            성공: JSON, 실패: Error(code, status, fields) throw
     .cartCount() / .setCartCount(n)  헤더 장바구니 수량 훅 ('latz:cart' 이벤트)
   - 로그인한 적이 없는 방문자에게는 supabase-js 를 내려받지 않는다(페이지 속도). 저장된 세션이 있을 때만 자동으로 불러옴
   - 회원 ID·금액을 서버에 보내지 않는다. 서버는 토큰에서 회원을 확인한다 */
(function () {
  var C = window.LATZ_CONFIG;
  if (!C || window.LatzAuth) return;

  var projectRef = (C.SUPABASE_URL.match(/^https:\/\/([^.]+)\./) || [])[1] || '';
  var STORAGE_KEY = 'sb-' + projectRef + '-auth-token';
  var GUEST_CART_KEY = 'latz_cart_v1';

  var clientPromise = null;
  var state = { signedIn: false, user: null };
  var listeners = [];
  var memberCartCount = null;

  function safeGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }

  function hasStoredSession() {
    var raw = safeGet(STORAGE_KEY);
    return !!raw && raw.indexOf('access_token') >= 0;
  }
  function urlHasAuthResult() {
    return /[?&]code=|access_token=|error_description=/.test(location.search + location.hash);
  }

  function loadSdk() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(window.supabase);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = C.SUPABASE_JS_URL;
      s.integrity = C.SUPABASE_JS_SRI;
      s.crossOrigin = 'anonymous';
      s.referrerPolicy = 'no-referrer';
      s.onload = function () { window.supabase ? resolve(window.supabase) : reject(new Error('sdk_unavailable')); };
      s.onerror = function () { reject(new Error('sdk_load_failed')); };
      document.head.appendChild(s);
    });
  }

  function getClient() {
    if (!clientPromise) {
      clientPromise = loadSdk().then(function (sb) {
        var client = sb.createClient(C.SUPABASE_URL, C.SUPABASE_PUBLISHABLE_KEY, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: STORAGE_KEY }
        });
        client.auth.onAuthStateChange(function (event, session) { setState(session, event); });
        return client;
      });
      clientPromise.catch(function () { clientPromise = null; });
    }
    return clientPromise;
  }

  function setState(session, event) {
    var user = session && session.user ? session.user : null;
    var changed = (!!user) !== state.signedIn || (user && state.user && user.id !== state.user.id);
    state = { signedIn: !!user, user: user };
    document.documentElement.setAttribute('data-latz-auth', user ? 'signed-in' : 'signed-out');
    if (changed || event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') emit(event || 'CHANGE');
  }

  function emit(event) {
    var detail = { signedIn: state.signedIn, user: state.user, event: event };
    listeners.slice().forEach(function (fn) { try { fn(detail); } catch (e) { /* 다른 화면 오류가 번지지 않게 */ } });
    try { document.dispatchEvent(new CustomEvent('latz:auth', { detail: detail })); } catch (e) { /* 옛 브라우저 */ }
  }

  function getSession() {
    if (!clientPromise && !hasStoredSession() && !urlHasAuthResult()) return Promise.resolve(null);
    return getClient().then(function (c) { return c.auth.getSession(); })
      .then(function (r) { return r && r.data ? r.data.session : null; })
      .catch(function () { return null; });
  }

  var ready = getSession().then(function (session) { setState(session, 'INITIAL_SESSION'); return session; });

  function api(path, opts) {
    opts = opts || {};
    var mode = opts.auth || 'auto';
    var headers = { 'accept': 'application/json' };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
    var tokenP = mode === 'none' ? Promise.resolve(null) : getSession().then(function (s) { return s ? s.access_token : null; });
    return tokenP.then(function (token) {
      if (mode === 'required' && !token) { var e0 = new Error('unauthorized'); e0.code = 'unauthorized'; e0.status = 401; throw e0; }
      if (token) headers['authorization'] = 'Bearer ' + token;
      return fetch(C.API_BASE + path, {
        method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
        headers: headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        credentials: 'same-origin',
        cache: 'no-store'
      });
    }).then(function (res) {
      return res.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = (data && data.error) || {};
          var e = new Error(err.message || '요청을 처리하지 못했습니다.');
          e.code = err.code || 'http_' + res.status; e.status = res.status; e.fields = err.fields; e.sku = err.sku; e.requestId = data && data.requestId;
          throw e;
        }
        return data;
      });
    });
  }

  /** 멱등 키 (주문 생성 등 두 번 눌러도 한 번만 처리) */
  function newIdempotencyKey() {
    var a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  function cartCount() {
    if (memberCartCount != null) return memberCartCount;
    try {
      var items = JSON.parse(safeGet(GUEST_CART_KEY) || '[]');
      return Array.isArray(items) ? items.reduce(function (n, i) { return n + (+i.qty || 0); }, 0) : 0;
    } catch (e) { return 0; }
  }
  function setCartCount(n) {
    memberCartCount = n == null ? null : Math.max(0, n | 0);
    try { document.dispatchEvent(new CustomEvent('latz:cart', { detail: { count: cartCount() } })); } catch (e) { /* 무시 */ }
  }
  window.addEventListener('storage', function (e) { if (e.key === GUEST_CART_KEY) setCartCount(memberCartCount); });

  /* 261215 유입 경로 (ga.js 가 이 브라우저에 모아 둔 값). 가입·주문 요청에 붙여 보낸다. 못 읽으면 빈 객체 */
  function tracking() {
    var out = {};
    try {
      var v = JSON.parse(localStorage.getItem('latz_vid') || 'null');
      if (v && /^[0-9a-f-]{36}$/.test(v.id)) out.visitorId = v.id;
    } catch (e) { /* 무시 */ }
    try {
      var at = JSON.parse(localStorage.getItem('latz_attr') || 'null');
      var u7 = null;
      try { u7 = JSON.parse(localStorage.getItem('latz_utm_7d') || 'null'); } catch (e) { /* 무시 */ }
      if (!u7) {
        try {
          var cm = document.cookie.match(/(?:^|; )latz_utm_7d=([^;]*)/);
          if (cm) u7 = JSON.parse(decodeURIComponent(cm[1]));
        } catch (e) { /* 무시 */ }
      }
      if (u7 && u7.at && Date.now() - Number(u7.at) > 7 * 864e5) u7 = null;
      var att = {};
      if (at && typeof at === 'object') {
        ['landing', 'ref_host', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'from'].forEach(function (k) {
          if (typeof at[k] === 'string' && at[k]) att[k] = at[k].slice(0, 100);
        });
        if (typeof at.at === 'number') att.at = String(at.at);
      }
      if (u7 && typeof u7 === 'object') {
        ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) {
          if (!att[k] && typeof u7[k] === 'string' && u7[k]) att[k] = u7[k].slice(0, 100);
        });
        if (!att.at && typeof u7.at === 'number') att.at = String(u7.at);
      }
      if (Object.keys(att).length) out.attribution = att;
    } catch (e) { /* 무시 */ }
    try {
      var j = JSON.parse(localStorage.getItem('latz_journey') || 'null');
      if (j && Array.isArray(j.s)) {
        var keys = ['ref_host', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'from'];
        var js = j.s.slice(-30).map(function (v) {
          if (!v || typeof v.at !== 'number' || !Array.isArray(v.pages)) return null;
          var o = { at: Math.floor(v.at), pages: [] };
          keys.forEach(function (k) { if (typeof v[k] === 'string' && v[k]) o[k] = v[k].slice(0, k === 'ref' || k === 'from' ? 50 : 100); });
          o.pages = v.pages.filter(function (pg) { return pg && typeof pg.p === 'string' && pg.p && typeof pg.t === 'number'; })
            .slice(0, 40).map(function (pg) { return { p: pg.p.slice(0, 200), t: Math.floor(pg.t) }; });
          return o;
        }).filter(Boolean);
        while (js.length > 1 && JSON.stringify(js).length > 40000) js.shift();
        if (js.length) out.journey = js;
      }
    } catch (e) { /* 무시 */ }
    return out;
  }

  window.LatzAuth = {
    tracking: tracking,
    ready: ready,
    getClient: getClient,
    getSession: getSession,
    getUser: function () { return getSession().then(function (s) { return s ? s.user : null; }); },
    isSignedIn: function () { return state.signedIn; },
    onChange: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },
    signOut: function () {
      try { localStorage.removeItem('latz_pending_consents'); } catch (e) {}
      return getClient().then(function (c) { return c.auth.signOut(); })
        .catch(function () { /* 네트워크 실패여도 로컬 세션은 지움 */ try { localStorage.removeItem(STORAGE_KEY); } catch (e) {} })
        .then(function () { setState(null, 'SIGNED_OUT'); });
    },
    api: api,
    newIdempotencyKey: newIdempotencyKey,
    cartCount: cartCount,
    setCartCount: setCartCount,
    GUEST_CART_KEY: GUEST_CART_KEY
  };
})();
