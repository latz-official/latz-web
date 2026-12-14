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
