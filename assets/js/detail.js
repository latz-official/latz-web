/* 261208 상품 상세(/shop/latz/) 상세정보 아래쪽.
   - 상세 이미지 시안 A/B/C: 시험 주소(dev.latz.co.kr, 로컬)에서만 오른쪽 아래 단추로 바꿔 봄. ?d=b 처럼 주소로도 고름.
     실제 사이트에서는 단추가 없고 HTML 에 보이는 시안(A)만 보임.
   - 휴대폰 아래 고정 구매 바: 위 구매 상자의 구매하기(#pd-buy)가 화면 위로 지나가면 보임. 누르면 #pd-buy 를 그대로 누름 (결제 동작은 그대로) */
(function () {
  var $ = function (id) { return document.getElementById(id); };

  var host = location.hostname;
  var isDev = host === 'dev.latz.co.kr' || host === 'localhost' || host === '127.0.0.1';
  var detail = $('detail');
  if (detail && isDev) {
    var sets = detail.querySelectorAll('.dt-set');
    if (sets.length > 1) {
      var show = function (v) {
        sets.forEach(function (s) { s.hidden = s.dataset.set !== v; });
        sw.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.set === v ? 'true' : 'false'); });
      };
      var sw = document.createElement('div');
      sw.className = 'dt-switch';
      sw.innerHTML = '<span>시안</span>';
      sets.forEach(function (s) {
        var b = document.createElement('button');
        b.type = 'button'; b.dataset.set = s.dataset.set; b.title = s.dataset.name;
        b.textContent = s.dataset.set.toUpperCase();
        b.addEventListener('click', function () {
          show(s.dataset.set);
          var u = new URL(location.href); u.searchParams.set('d', s.dataset.set); history.replaceState(null, '', u);
          detail.scrollIntoView();
        });
        sw.appendChild(b);
      });
      document.body.appendChild(sw);
      var want = new URLSearchParams(location.search).get('d');
      show(want && detail.querySelector('.dt-set[data-set="' + want + '"]') ? want : 'e');
    }
  }

  // 261214 모바일 v2 iframe 높이를 안의 내용에 맞춤 (같은 사이트라 안을 읽을 수 있음)
  var fr = document.querySelector('.dt-m');
  if (fr) {
    var fit = function () {
      try { var d = fr.contentDocument; if (d && d.body) fr.style.height = d.documentElement.scrollHeight + 'px'; } catch (e) {}
    };
    fr.addEventListener('load', function () {
      fit();
      try { new ResizeObserver(fit).observe(fr.contentDocument.body); } catch (e) {}
      try { fr.contentWindow.addEventListener('resize', fit); } catch (e) {}
    });
    window.addEventListener('resize', fit);
  }

  var bar = $('dt-bar'), buy = $('pd-buy');
  if (!bar || !buy || !('IntersectionObserver' in window)) return;
  function sync() {
    $('dt-bar-n').textContent = '라츠 355ml ' + ($('pd-n') ? $('pd-n').textContent : '');
    $('dt-bar-price').textContent = $('pd-total') ? $('pd-total').textContent : '';
    $('dt-bar-buy').textContent = buy.textContent;
  }
  var barIo = new IntersectionObserver(function (es) {
    var e = es[0];
    var past = !e.isIntersecting && e.boundingClientRect.top < 0;
    if (past) sync();
    bar.classList.toggle('on', past);
    bar.setAttribute('aria-hidden', past ? 'false' : 'true');
    $('dt-bar-buy').tabIndex = past ? 0 : -1;
  });
  barIo.observe(buy);
  $('dt-bar-buy').addEventListener('click', function () { buy.click(); });
})();

/* 270101 상세페이지 행동/스크롤/섹션별 도달률/체류시간/이탈 섹션 추적 (GA4 + Supabase /api/track)
   - /shop/latz/ 의 모바일 v2 iframe 내부 <section id="S_*"> 를 IntersectionObserver 로 감시한다 (동일 도메인이라 직접 접근 가능)
   - 탭이 가려진 시간은 체류시간에서 빼고(active dwell), pagehide 시점에 최대 스크롤 %, 체류시간(ms), 마지막/이탈 섹션을 sendBeacon 으로 전송한다 */
(function () {
  var started = Date.now();
  var activeMs = 0;
  var visibleSince = document.visibilityState === 'hidden' ? 0 : Date.now();
  var maxScrollPct = 0;
  var seenSections = {};
  var sectionOrder = [];
  var lastSection = 'TOP';
  var exitSent = false;

  function nowDwellMs() {
    var cur = visibleSince ? Date.now() - visibleSince : 0;
    return Math.max(0, Math.round(activeMs + cur));
  }

  function sendGa(name, params) {
    try { if (window.gtag) window.gtag('event', name, params); } catch (e) { /* 무시 */ }
  }

  function sendDb(ev) {
    try { if (window.latzSendPageEvent) window.latzSendPageEvent(ev); } catch (e) { /* 무시 */ }
  }

  function recordSection(sectionId) {
    if (!sectionId) return;
    lastSection = sectionId;
    if (seenSections[sectionId]) return;
    seenSections[sectionId] = true;
    sectionOrder.push(sectionId);
    var payload = {
      event_type: 'section_view',
      section_id: sectionId,
      max_scroll_pct: maxScrollPct,
      dwell_ms: nowDwellMs()
    };
    sendDb(payload);
    sendGa('detail_section_view', {
      section_id: sectionId,
      scroll_pct: maxScrollPct,
      dwell_sec: Math.round(payload.dwell_ms / 1000),
      page_path: location.pathname
    });
  }

  function recordAction(actionName, meta) {
    var dwell = nowDwellMs();
    sendDb({
      event_type: 'action',
      action_name: actionName,
      section_id: lastSection,
      max_scroll_pct: maxScrollPct,
      dwell_ms: dwell,
      meta: meta || undefined
    });
    var gaParams = { action_name: actionName, section_id: lastSection, dwell_sec: Math.round(dwell / 1000), page_path: location.pathname };
    if (meta && meta.sku) gaParams.sku = meta.sku;
    sendGa('detail_action', gaParams);
  }

  function calcScrollPct() {
    var doc = document.documentElement;
    var scrollTop = window.scrollY || doc.scrollTop || 0;
    var viewH = window.innerHeight || doc.clientHeight || 0;
    var totalH = Math.max(doc.scrollHeight || 0, document.body ? document.body.scrollHeight : 0, viewH);
    var pct = totalH <= viewH ? 100 : Math.round(((scrollTop + viewH) / totalH) * 100);
    if (pct > maxScrollPct) maxScrollPct = Math.min(100, Math.max(0, pct));
  }

  var trackedSecs = [];
  function checkVisibleSectionsFallback() {
    var frEl = document.querySelector('.dt-m');
    if (!frEl || !trackedSecs.length) return;
    var frRect = frEl.getBoundingClientRect();
    var vh = window.innerHeight || document.documentElement.clientHeight || 0;
    for (var i = 0; i < trackedSecs.length; i++) {
      var el = trackedSecs[i];
      var r = el.getBoundingClientRect();
      var absTop = frRect.top + r.top;
      var absBottom = frRect.top + r.bottom;
      if (absBottom > 0 && absTop < vh * 0.85) {
        var id = el.getAttribute('data-section') || el.id;
        if (id) recordSection(id);
      }
    }
  }

  var scrollTimer = null;
  window.addEventListener('scroll', function () {
    if (scrollTimer) return;
    scrollTimer = setTimeout(function () { scrollTimer = null; calcScrollPct(); checkVisibleSectionsFallback(); }, 150);
  }, { passive: true });
  calcScrollPct();

  function sendExit() {
    if (exitSent) return;
    exitSent = true;
    calcScrollPct();
    var dwell = nowDwellMs();
    sendDb({
      event_type: 'page_exit',
      section_id: lastSection,
      max_scroll_pct: maxScrollPct,
      dwell_ms: dwell,
      meta: { sections_count: sectionOrder.length, last_section: lastSection }
    });
    sendGa('detail_exit', {
      exit_section: lastSection,
      max_scroll_pct: maxScrollPct,
      dwell_sec: Math.round(dwell / 1000),
      sections_count: sectionOrder.length,
      page_path: location.pathname
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      if (visibleSince) { activeMs += Date.now() - visibleSince; visibleSince = 0; }
      sendExit();
    } else {
      visibleSince = Date.now();
      exitSent = false; // 다시 탭으로 돌아오면 다음 이탈 시 갱신 기록
    }
  });
  window.addEventListener('pagehide', sendExit);

  // iframe 내부 섹션 감시
  function observeFrameSections(fr) {
    if (!('IntersectionObserver' in window)) return;
    var bound = false;
    function attach() {
      if (bound) return;
      var d;
      try { d = fr.contentDocument; } catch (e) { return; }
      if (!d || !d.body) return;
      var secs = d.querySelectorAll('section[id], [data-section]');
      if (!secs.length) return;
      bound = true;
      trackedSecs = Array.prototype.slice.call(secs);
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            var id = entry.target.getAttribute('data-section') || entry.target.id;
            if (id) recordSection(id);
          }
        });
      }, { root: null, threshold: [0.15, 0.4] });
      secs.forEach(function (el) { io.observe(el); });
      checkVisibleSectionsFallback();
    }
    fr.addEventListener('load', attach);
    setTimeout(attach, 400);
    setTimeout(attach, 1500);
  }

  var fr = document.querySelector('.dt-m');
  if (fr) observeFrameSections(fr);

  // 상단 구매 박스 / 주요 액션 감시
  var buy = document.getElementById('pd-buy');
  if (buy) buy.addEventListener('click', function () {
    var sel = document.querySelector('.pd-opt[aria-pressed="true"], .pd-opt.on, input[name="pack"]:checked');
    var sku = sel ? (sel.getAttribute('data-sku') || sel.value || '') : '';
    recordAction('buy_click', sku ? { sku: sku } : undefined);
  });
  var stickyBuy = document.getElementById('dt-bar-buy');
  if (stickyBuy) stickyBuy.addEventListener('click', function () { recordAction('sticky_buy_click'); });

  document.addEventListener('click', function (e) {
    var opt = e.target.closest && e.target.closest('.pd-opt, [data-pack], .pd-box');
    if (opt) {
      recordAction('box_select', { label: String(opt.textContent || '').trim().slice(0, 40) });
      return;
    }
    var band = e.target.closest && e.target.closest('.promo-band, .pd-coupon');
    if (band) {
      recordAction('coupon_bar_click');
      return;
    }
  });

  // 초기 진입 기록 (started 변수는 체류 계산용)
  void started;
})();
