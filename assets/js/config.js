/* 261206 LATZ 사이트 공개 설정 (묶음 ⓞ).
   여기에는 "공개 저장소에 들어가도 되는 값"만 둔다 (설계 1-2).
   - Supabase URL·publishable key: RLS 가 허락한 것만 할 수 있는 공개 키
   - 포트원 Store ID·채널 키: 결제창·본인인증창을 여는 식별자
   비밀 값(sb_secret_…, 포트원 API/웹훅 Secret, DB 비밀번호)은 절대 여기 넣지 않는다 → Vercel 환경변수에만.

   결제 모드 스위치 CHECKOUT_MODE (설계 D12)
   - 'smartstore': 지금. 구매하기 → /go/buy/ → 네이버 스마트스토어. 헤더 CART → /shop/
   - 'own'       : 자사 결제 오픈 후 (PG 심사·대표 결정 뒤). 구매하기 → 장바구니·주문서. 헤더 CART → /cart/
   ACCOUNTS_ENABLED: 로그인 화면(ⓐ)이 배포된 뒤 true. false 면 헤더 LOGIN 은 지금처럼 아무 데도 안 감 */
(function () {
  // 끝 점(latz.co.kr.)·대문자 주소도 같은 주소로 본다
  var HOST = location.hostname.replace(/\.$/, '').toLowerCase();
  var IS_PROD = /^(www\.)?latz\.co\.kr$/.test(HOST);
  var C = {
    SITE_URL: 'https://latz.co.kr',
    API_BASE: '/api',

    CHECKOUT_MODE: 'own',             // 'smartstore' | 'own'  (261206 이니시스 실채널 연결, 사전심사 위해 자사 결제 오픈)
    // 로그인·가입 화면 공개 여부. 운영 주소(latz.co.kr)에서는 원격 DB 적용·환경변수 입력·대표 결정 뒤 true 로.
    // 미리보기(*.vercel.app)·로컬에서는 시험할 수 있게 켜 둔다
    ACCOUNTS_ENABLED: true,           // 261206 대표 "로그인 켜기": 운영에도 로그인·가입 공개 (이메일 가입 확인 메일은 Supabase SMTP 연결 뒤 손님에게 감)
    // 로그인 방법별 켜기 (설계 5-1, D28). 'auto' = Supabase 대시보드에서 그 공급자를 켜면 버튼이 저절로 보임
    // 네이버는 커스텀 OIDC 공급자 식별자 NAVER_PROVIDER_ID 와 같은 이름으로 대시보드에 만든다
    AUTH_PROVIDERS: { email: true, kakao: 'auto', naver: true, google: 'auto' }, // 네이버는 커스텀 공급자라 /auth/v1/settings 에 안 나와서 true 로 고정  // 261216 대표: PR #7 전으로 원복 (네이버·구글·이메일)
    NAVER_PROVIDER_ID: 'custom:naver',

    SUPABASE_URL: 'https://grffukkiktmidxyqcbwn.supabase.co',          // 서울 ap-northeast-2
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_4pBYY1HUSw8v9f9VrYFkVg_OL6xVVLI',
    // 시험 DB 분리 (설계 7-1, 점검표 B5): 개발용 Supabase 프로젝트 latz-dev (261206 생성, 서울). 공개 값 두 개.
    // 운영 주소(latz.co.kr)가 아닌 곳(dev.latz.co.kr·home-skeleton 미리보기)은 이 개발 DB 로 가입·로그인한다.
    // 서버 쪽은 Vercel Preview 환경변수 SUPABASE_URL·SUPABASE_SECRET_KEY 가 같은 개발 프로젝트를 가리켜야 함
    SUPABASE_DEV: { url: 'https://nufkjgnsanlezooxzpey.supabase.co', key: 'sb_publishable_o7sTVkumQIAjlg_aMOwLCw_nyvu7Akb' },
    // supabase-js 는 CDN 에서 정확한 버전 + 무결성 해시(SRI)로만 불러온다. 버전 바꿀 때 두 줄을 같이 바꿀 것
    SUPABASE_JS_URL: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js',
    SUPABASE_JS_SRI: 'sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV',

    PORTONE_STORE_ID: 'store-cc0a6d08-8061-4532-8ed5-2397bb0f5092',
    PORTONE_CHANNEL_KEYS: {
      // 261206 운영(latz.co.kr)은 KG이니시스 실연동 채널 'KG이니시스-실연동'(MID MOI8570162, 실제 결제),
      // dev·미리보기·로컬은 KG이니시스 V2 테스트 채널 '이니시스-테스트'(공용 MID INIpayTest, 돈 안 나감)
      payment: IS_PROD ? 'channel-key-4c827b5b-32d5-44f3-863d-476d9ce64239' : 'channel-key-e925428e-8022-4ccb-935f-1680735de259',
      // 토스페이먼츠 테스트 채널 '토스-테스트'(tosspayments 신모듈, 공용 테스트 MID iamporttest_3, 돈 안 나감). 261206 토스 결제창 비교용.
      // 운영에서는 절대 안 쓰임: 아래 ?pg=toss 스위치가 운영 주소에서는 무시된다 (결정사항 40절)
      paymentTossTest: 'channel-key-6dfc0717-778a-4a23-bf1e-eea94c823775',
      // 261219 본인인증: NHN KCP 휴대폰 본인인증 실연동 채널 'KCP-본인인증-실연동' (사이트코드 PO0N6, kcp_v2).
      // KCP 본인인증은 테스트 채널을 따로 두지 않고 dev·미리보기도 이 실채널로 시험 (인증 1건마다 실제 요금).
      // 예전: KG이니시스 통합인증 테스트 채널 channel-key-ce7d9920-f3a3-4d05-adaf-60ae3efd8c6a
      identity: 'channel-key-a8ccd735-6dac-4876-a174-922e7004c470'
    },
    // 본인인증을 어느 PG 로 여는지 (본인인증창에 넘기는 PG별 값이 달라짐, checkout.js identityBypass)
    //   'inicis' = KG이니시스 통합인증 (지금: 테스트 채널, 은행·카카오·토스 앱 고르는 간편인증 화면)
    //   'danal'  = 다날 휴대폰 본인인증 (PASS 앱·문자. 261206 대표 "휴대폰 인증이 낫다" → 계약 신청, 결정사항 38절)
    // 다날 계약이 끝나면: 포트원 콘솔에 다날 실연동 채널(CPID·CPPWD·상품코드)을 추가하고, 그 채널 키를 위 identity 에 넣고 이 값을 'danal' 로.
    // 다날 본인인증은 테스트 채널이 없다 (다날 정책) → dev·미리보기도 실채널 하나로 시험한다 (인증 1건마다 실제 요금)
    // 261219 대표: 다날이 아니라 NHN KCP 로 계약 → 'kcp' (위 다날 설명은 옛 계획)
    IDENTITY_PG: 'kcp',
    // 261219 비회원은 결제 뒤에 본인인증 (대표 "결제 하고, 본인인증 해야지만 받아볼 수 있도록").
    // 인증해야 출고 (261222 기한·자동 취소 없음), 만 19세 미만이면 즉시 취소. 회원은 그대로 결제 전 1년 1회.
    // 성인 인증이 없거나 1년이 지난 회원도 같음 (261219 대표 "로그인한 사람도 똑같이"). 운영 포함 켬 (261219 대표 "다 반영")
    GUEST_VERIFY_AFTER_PAY: true,
    // 주문서에 보일 결제 수단 (이 순서대로). 쓸 수 있는 값:
    //   CARD 카드 · TRANSFER 실시간 계좌이체 · VIRTUAL_ACCOUNT 무통장입금(가상계좌) · MOBILE 휴대폰
    //   간편결제: KAKAOPAY 카카오페이 · NAVERPAY 네이버페이 · TOSSPAY 토스페이 · SAMSUNGPAY 삼성페이 · PAYCO 페이코
    // 간편결제는 KG이니시스에 수단별로 추가 신청·승인(261206 신청)이 끝난 것만 운영 목록에 넣는다.
    // 승인 전에는 dev·미리보기(이니시스 테스트 채널)에서만 보인다. 승인되면 PAY_METHODS_LIVE 에 그 값을 추가
    PAY_METHODS_LIVE: ['CARD', 'TRANSFER', 'VIRTUAL_ACCOUNT', 'MOBILE'],
    PAY_METHODS_TEST: ['CARD', 'KAKAOPAY', 'NAVERPAY', 'TOSSPAY', 'SAMSUNGPAY', 'PAYCO', 'TRANSFER', 'VIRTUAL_ACCOUNT', 'MOBILE'],
    PAY_REQUIRES_EMAIL: true,           // KG이니시스는 결제창에 구매자 이메일이 꼭 있어야 함 → true 면 주문서 이메일 필수
    VIRTUAL_ACCOUNT_HOURS: 24,          // 가상계좌 입금 기한 (시간). 이 시간 동안 재고를 잡아 둠 (서버가 최대 72시간으로 자름)

    // 화면 문구·버전 (동의 기록에 같이 저장)
    // api/_lib/policy.js 와 반드시 같아야 함. 시행일이 정해지면 'terms-2027-01-01' 처럼
    POLICY_VERSIONS: { terms: 'terms-2026-12-22', privacy: 'privacy-2026-12-22', marketing: 'marketing-draft-261206b' }
  };

  C.PAY_METHODS = IS_PROD ? C.PAY_METHODS_LIVE : C.PAY_METHODS_TEST;

  // 운영 주소 시험용: https://latz.co.kr/login/?accounts_preview=1 로 한 번 열면 이 브라우저에서만 회원 화면이 켜진다
  // (?accounts_preview=0 으로 끔). 화면 표시만 바꾸는 스위치이고, 권한은 서버·DB(RLS)가 따로 막는다
  try {
    var ap = new URLSearchParams(location.search).get('accounts_preview');
    if (ap === '1') localStorage.setItem('latz_accounts_preview', '1');
    if (ap === '0') localStorage.removeItem('latz_accounts_preview');
    if (localStorage.getItem('latz_accounts_preview') === '1') C.ACCOUNTS_ENABLED = true;
  } catch (e) { /* 무시 */ }

  // PG(KG이니시스) 사전검수·카드사 심사용: https://latz.co.kr/?checkout_preview=1 로 한 번 열면 이 브라우저에서만
  // 구매하기·CART 가 자사 장바구니·주문서로 간다 (?checkout_preview=0 으로 끔). /cart/·/checkout/ 은 원래 공개 주소이고,
  // 금액·재고·주문 확정은 서버가 따로 검사하므로 버튼 경로만 바꾸는 스위치다
  try {
    var cp = new URLSearchParams(location.search).get('checkout_preview');
    if (cp === '1') localStorage.setItem('latz_checkout_preview', '1');
    if (cp === '0') localStorage.removeItem('latz_checkout_preview');
    if (localStorage.getItem('latz_checkout_preview') === '1') C.CHECKOUT_MODE = 'own';
  } catch (e) { /* 무시 */ }

  // 결제창 PG 비교 (261206, 결정사항 40절): dev·미리보기·로컬에서 /checkout/?pg=toss 로 한 번 열면 이 브라우저에서만
  // 결제창이 토스페이먼츠 테스트 채널로 열린다 (?pg=inicis 로 되돌림). 운영 주소(latz.co.kr)에서는 이 스위치를 보지 않는다
  C.PAYMENT_PG = 'inicis';
  if (!IS_PROD) {
    try {
      var pg = new URLSearchParams(location.search).get('pg');
      if (pg === 'toss') localStorage.setItem('latz_pg', 'toss');
      if (pg === 'inicis') localStorage.removeItem('latz_pg');
      if (localStorage.getItem('latz_pg') === 'toss') {
        C.PAYMENT_PG = 'toss'; C.PORTONE_CHANNEL_KEYS.payment = C.PORTONE_CHANNEL_KEYS.paymentTossTest;
      }
    } catch (e) { /* 무시 */ }
  }

  // 개발 DB 는 시험 사이트·미리보기 주소에서만 (운영 주소의 변형으로는 절대 안 바뀜)
  if (!IS_PROD && /^(dev\.latz\.co\.kr|latz-[a-z0-9-]+-workspace-8581\.vercel\.app)$/.test(HOST) && C.SUPABASE_DEV.url && C.SUPABASE_DEV.key) {
    C.SUPABASE_URL = C.SUPABASE_DEV.url; C.SUPABASE_PUBLISHABLE_KEY = C.SUPABASE_DEV.key;
  }

  // 로컬 개발: http://localhost:3000/?dev_supabase=local 로 열면 로컬 Supabase(supabase start)를 쓴다.
  // localhost 에서만 동작. 값은 개발 서버(scripts/dev-server.mjs)가 알려 주는 로컬 공개 값
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    try {
      var q = new URLSearchParams(location.search).get('dev_supabase');
      if (q === 'off') sessionStorage.removeItem('latz_dev_supabase');
      if (q === 'local') {
        var x = new XMLHttpRequest(); x.open('GET', '/__dev/supabase', false); x.send();
        var d = JSON.parse(x.responseText); if (d.url && d.key) sessionStorage.setItem('latz_dev_supabase', JSON.stringify(d));
      }
      var dev = JSON.parse(sessionStorage.getItem('latz_dev_supabase') || 'null');
      if (dev && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(dev.url)) { C.SUPABASE_URL = dev.url; C.SUPABASE_PUBLISHABLE_KEY = dev.key; C.DEV_SUPABASE = true; }
    } catch (e) { /* 무시 */ }
  }

  /** 구매하기 버튼이 갈 곳. from = GA·NT 꼬리표용 위치 이름, sku·qty 는 자사 결제일 때만 씀, direct = /cart/ 건너뛰고 /checkout/ 직행 (비회원 바로구매) */
  C.checkoutHref = function (o) {
    o = o || {};
    var from = encodeURIComponent(o.from || 'etc');
    if (C.CHECKOUT_MODE === 'own') {
      if (o.direct && o.sku) {
        return '/checkout/?from=' + from + '&buy=' + encodeURIComponent(o.sku + ':' + Math.max(1, Math.min(20, +o.qty || 1)));
      }
      var q = '?from=' + from;
      if (o.sku) q += '&add=' + encodeURIComponent(o.sku) + '&qty=' + (Math.max(1, Math.min(20, +o.qty || 1)));
      return '/cart/' + q;
    }
    return '/go/buy/?from=' + from;
  };
  C.cartHref = function () { return C.CHECKOUT_MODE === 'own' ? '/cart/' : '/shop/'; };
  C.loginHref = function (next) {
    var n = next || (location.pathname + location.search);
    return '/login/?next=' + encodeURIComponent(n);
  };

  window.LATZ_CONFIG = Object.freeze(C);
})();
