/* 261205 헤더 밑 혜택 띠: 문구를 가로로 길게 이어 붙여 오른쪽에서 왼쪽으로 흘려 보냄(전광판식).
   같은 묶음을 두 번 이어 붙이고 -50%만큼 옮겨 끊김 없이 돈다. '동작 줄이기'면 첫 문구만 가운데 고정.
   문구가 하나뿐이면 흘리지 않고 가운데 고정 (261210 대표: '회원가입 시 쿠폰 지급' 하나, 고정) */
(function () {
  var band = document.querySelector('.promo-band');
  if (!band) return;
  var items = band.querySelectorAll('.pb-msg');
  if (items.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var texts = Array.prototype.map.call(items, function (s) { return s.textContent; });
  var label = texts.join(' / ');
  function group() {
    var g = document.createElement('span');
    g.className = 'pb-group';
    g.setAttribute('aria-hidden', 'true');
    texts.forEach(function (t) {
      var s = document.createElement('span');
      s.className = 'pb-item';
      s.textContent = t;
      g.appendChild(s);
    });
    return g;
  }
  var track = document.createElement('span');
  track.className = 'pb-track';
  track.appendChild(group());
  band.textContent = '';
  band.setAttribute('aria-label', label);
  band.appendChild(track);
  band.classList.add('pb-run');
  // 한 묶음이 화면 폭보다 짧으면 채울 때까지 늘린 뒤, 통째로 한 번 더 붙인다
  var first = track.firstChild;
  while (first.offsetWidth < band.offsetWidth && first.childNodes.length < 40) {
    texts.forEach(function (t) {
      var s = document.createElement('span'); s.className = 'pb-item'; s.textContent = t; first.appendChild(s);
    });
  }
  track.appendChild(first.cloneNode(true));
  // 속도: 초당 약 40px (70px은 빠르다고 함)
  track.style.animationDuration = Math.round(first.offsetWidth / 40) + 's';
})();
