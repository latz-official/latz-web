/* 261205 헤더 밑 혜택 띠: 문구를 하나씩 돌려 보여 줌. '동작 줄이기'면 첫 문구만 */
(function () {
  var band = document.querySelector('.promo-band');
  if (!band) return;
  var items = band.querySelectorAll('.pb-msg');
  if (items.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var i = 0;
  setInterval(function () {
    items[i].classList.remove('on');
    i = (i + 1) % items.length;
    items[i].classList.add('on');
  }, 3500);
})();
