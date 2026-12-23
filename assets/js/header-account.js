/* 261206 헤더 LOGIN·CART 연결 (묶음 ⓞ). 각 페이지 <head> 에 이 한 줄만 넣는다:
     <script src="/assets/js/header-account.js" defer></script>
   하는 일
   1) config.js → latz-auth.js 를 순서대로 불러온다 (이미 있으면 건너뜀)
   2) 헤더 .hd-right 의 Login·Cart 링크에 훅을 단다. 로그인 뒤 글자는 D25 B안(MY PAGE·LOGOUT·CART n)
      - Login: data-latz-account="login". ACCOUNTS_ENABLED 일 때만 /login/?next=… 로 연결 (지금은 그대로 '#')
               로그인 상태면 /account/ 로. 표시 방식(MY 등)은 D25 결정 뒤 site.css 쪽에서
               [data-latz-auth="signed-in"] / [data-latz-signed-in] 로 꾸밀 수 있게 속성만 둔다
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
      if (t === 'login' || t === '로그인' || a.hasAttribute('data-latz-account')) out.login = a;
      else if (t === 'cart' || t === '장바구니' || a.hasAttribute('data-latz-cart')) out.cart = a;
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
    // D25 (대표 결정 261206, B안 · 아티스트보틀클럽 참고): 로그인 전 LOGIN·CART, 로그인 뒤 MY PAGE·LOGOUT·CART n
    var ko = !!(l.login && l.login.hasAttribute('data-ko')) || !!(l.cart && l.cart.hasAttribute('data-ko'));
    var out = null;
    function logoutLink() {
      if (out) return out;
      out = document.createElement('a');
      out.href = '#'; out.textContent = ko ? '로그아웃' : 'Logout'; out.setAttribute('data-latz-logout', '');
      out.addEventListener('click', function (e) {
        e.preventDefault();
        if (A) A.signOut().then(function () { location.href = '/'; });
      });
      return out;
    }
    function paint() {
      var signedIn = !!(A && A.isSignedIn());
      if (l.login) {
        l.login.setAttribute('data-latz-account', signedIn ? 'account' : 'login');
        if (signedIn) {
          l.login.setAttribute('data-latz-signed-in', '');
          l.login.setAttribute('href', '/account/');
          l.login.innerHTML = ko
            ? '<span class="hd-lbl-full">마이페이지</span><span class="hd-lbl-short">MY</span>'
            : '<span class="hd-lbl-full">My Page</span><span class="hd-lbl-short">My</span>';
          l.login.setAttribute('aria-label', '마이페이지');
          if (!out || !out.parentNode) l.login.parentNode.insertBefore(logoutLink(), l.login.nextSibling);
        } else {
          l.login.removeAttribute('data-latz-signed-in');
          l.login.setAttribute('href', C.ACCOUNTS_ENABLED ? C.loginHref() : '#');
          l.login.textContent = ko ? '로그인' : 'Login';
          l.login.removeAttribute('aria-label');
          if (out && out.parentNode) out.parentNode.removeChild(out);
        }
      }
      // 261215 대표: 맨 위 혜택 띠를 누르면 로그인 전엔 회원가입, 로그인 뒤엔 마이페이지
      var band = document.querySelector('a.promo-band');
      if (band) band.setAttribute('href', signedIn ? '/account/' : '/signup/');
      if (l.cart && A) {
        var n = A.cartCount();
        var cartLbl = ko ? '장바구니' : 'Cart';
        if (n > 0) l.cart.setAttribute('data-count', String(n)); else l.cart.removeAttribute('data-count');
        // 261206 대표: 숫자에 색 넣어 다르게 보이게 → 키컬러 동그라미 뱃지
        l.cart.innerHTML = n > 0 ? cartLbl + '<span class="hd-cart-n">' + n + '</span>' : cartLbl;
        if (n > 0) l.cart.setAttribute('aria-label', '장바구니 ' + n + '개'); else l.cart.removeAttribute('aria-label');
      }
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
