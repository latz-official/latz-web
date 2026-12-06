/* 261206 헤더 LOGIN·CART 연결 (묶음 ⓞ). 각 페이지 <head> 에 이 한 줄만 넣는다:
     <script src="/assets/js/header-account.js" defer></script>
   하는 일
   1) config.js → latz-auth.js 를 순서대로 불러온다 (이미 있으면 건너뜀)
   2) 헤더 .hd-right 의 Login·Cart 링크에 훅을 단다. 글자·디자인(클래스·스타일)은 바꾸지 않는다
      - Login: data-latz-account="login". ACCOUNTS_ENABLED 일 때만 /login/?next=… 로 연결 (지금은 그대로 '#')
               로그인 상태면 글자를 'Logout' 으로 바꾸고 누르면 로그아웃 뒤 첫 화면으로 (261206 대표 결정). 꾸밈은
               [data-latz-auth="signed-in"] / [data-latz-signed-in] 로 할 수 있다
      - Cart : data-latz-cart, 주소는 CHECKOUT_MODE 에 따라 (/shop/ ↔ /cart/), 수량은 data-count 속성으로만
   3) <html data-latz-auth="signed-in|signed-out"> (latz-auth.js 가 설정) */
(function () {
  var here = document.currentScript && document.currentScript.src;
  var base = here ? here.replace(/header-account\.js(\?.*)?$/, '') : '/assets/js/';

  function load(src, test) {
    return new Promise(function (resolve) {
      if (test()) return resolve();
      var s = document.createElement('script');
      s.src = base + src; s.async = false;
      s.onload = s.onerror = function () { resolve(); };
      document.head.appendChild(s);
    });
  }

  function findLinks() {
    var box = document.querySelector('.site-header .hd-right');
    if (!box) return {};
    var out = {};
    Array.prototype.forEach.call(box.querySelectorAll('a'), function (a) {
      var t = (a.textContent || '').trim().toLowerCase();
      if (t === 'login' || a.hasAttribute('data-latz-account')) out.login = a;
      else if (t === 'cart' || a.hasAttribute('data-latz-cart')) out.cart = a;
    });
    return out;
  }

  function wire() {
    var C = window.LATZ_CONFIG, A = window.LatzAuth;
    if (!C) return;
    var l = findLinks();
    if (l.cart) {
      l.cart.setAttribute('data-latz-cart', '');
      l.cart.setAttribute('href', C.cartHref());
    }
    function paint() {
      var signedIn = !!(A && A.isSignedIn());
      if (l.login) {
        l.login.setAttribute('data-latz-account', signedIn ? 'account' : 'login');
        if (signedIn) {
          l.login.setAttribute('data-latz-signed-in', ''); l.login.setAttribute('href', '/');
          l.login.textContent = 'Logout'; l.login.setAttribute('aria-label', '로그아웃');
        } else {
          l.login.removeAttribute('data-latz-signed-in');
          l.login.textContent = 'Login'; l.login.removeAttribute('aria-label');
          l.login.setAttribute('href', C.ACCOUNTS_ENABLED ? C.loginHref() : '#');
        }
      }
      if (l.cart && A) {
        var n = A.cartCount();
        if (n > 0) l.cart.setAttribute('data-count', String(n)); else l.cart.removeAttribute('data-count');
      }
    }
    if (l.login && A) {
      l.login.addEventListener('click', function (e) {
        if (!A.isSignedIn()) return;
        e.preventDefault();
        A.signOut().then(function () { location.href = '/'; });
      });
    }
    paint();
    if (A) {
      A.onChange(paint);
      document.addEventListener('latz:cart', paint);
    }
  }

  function start() {
    load('config.js', function () { return !!window.LATZ_CONFIG; })
      .then(function () { return load('latz-auth.js', function () { return !!window.LatzAuth; }); })
      .then(function () {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
        else wire();
      });
  }
  start();
})();
