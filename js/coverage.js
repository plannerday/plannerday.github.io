/* 담보·서류 찾기 — KCD 코드/질환명/초성 실시간 검색 · 청구서 탭 연결
   DB 는 js/coverage-data.js (window.COVERAGE_DB) 를 씁니다. */
(function () {
  'use strict';
  var root = document.getElementById('view-coverage');
  if (!root) return;

  var DB = window.COVERAGE_DB;
  var ITEMS = (DB && DB.items) ? DB.items.slice() : [];
  if (!ITEMS.length) return;

  var $ = function (s, r) { return (r || root).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); };

  var CATS = [
    { id: 'all', label: '전체' },
    { id: 'f', label: '골절·상해' },
    { id: 'c', label: '암·유사암' },
    { id: 'h', label: '뇌·심장' },
    { id: 'n', label: '다빈도 수술(N대)' },
    { id: 'a', label: '입원·통원' }
  ];
  var CAT = 'all';
  var Q = '';
  var OPEN = {};               /* 펼친 카드 기억 (코드 기준) */

  /* ---------- 검색 인덱스 ---------- */
  var CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

  function flat(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[\s.\-_()\/·,]/g, '');
  }
  function choOfWord(w) {
    var out = '';
    for (var i = 0; i < w.length; i++) {
      var code = w.charCodeAt(i);
      if (code >= 0xAC00 && code <= 0xD7A3) out += CHO[Math.floor((code - 0xAC00) / 588)];
      else out += w.charAt(i).toLowerCase();
    }
    return out;
  }
  function choWords(s) {
    return String(s || '').split(/[\s,·()\/\-]+/).filter(Boolean).map(choOfWord);
  }
  function isJamo(s) { return /^[ㄱ-ㅎ]+$/.test(s); }

  ITEMS.forEach(function (it, i) {
    it._i = i;
    it._nameFlat = flat(it.n);
    it._codeFlat = flat(it.c);
    it._hay = flat([it.c, it.n, it.k, it.cov.join(' '), it.doc.join(' '), it.why, it.g === 'i' ? '상해' : '질병'].join(' '));
    it._cho = choWords(it.n + ' ' + it.k);
  });

  function matchTokens(it, tokens) {
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (isJamo(t)) {
        var hit = false;
        for (var j = 0; j < it._cho.length; j++) { if (it._cho[j].indexOf(t) >= 0) { hit = true; break; } }
        if (!hit) return false;
      } else {
        var f = flat(t);
        if (!f) continue;
        if (it._hay.indexOf(f) < 0) return false;
      }
    }
    return true;
  }

  function catOk(it) {
    if (CAT === 'all') return true;
    if (CAT === 'n') return !!it.nd;
    if (CAT === 'f') return it.g === 'i';
    return (it.cat || []).indexOf(CAT) >= 0;
  }

  function scoreOf(it, q) {
    var f = flat(q);
    if (!f) return 0;
    if (it._codeFlat === f) return 0;
    if (it._codeFlat.indexOf(f) === 0) return 1;
    if (it._nameFlat.indexOf(f) === 0) return 2;
    if (it._nameFlat.indexOf(f) >= 0) return 3;
    if (flat(it.why) === f) return 4;      /* ‘수술·입원·통원’ 같은 처치 키워드는 청구사유가 같은 항목을 먼저 */
    return 5;
  }

  function search() {
    var tokens = Q.split(/\s+/).filter(Boolean);
    var list = ITEMS.filter(function (it) { return catOk(it) && (!tokens.length || matchTokens(it, tokens)); });
    if (tokens.length) {
      var q0 = tokens[0];
      list.sort(function (a, b) {
        var d = scoreOf(a, q0) - scoreOf(b, q0);
        return d !== 0 ? d : a._i - b._i;
      });
    }
    return list;
  }

  /* ---------- 그리기 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function cardHtml(it) {
    var kind = it.g === 'i'
      ? '<span class="cov-kind i">상해</span>'
      : '<span class="cov-kind d">질병</span>';
    var nd = it.nd
      ? '<span class="cov-nd"><b>' + esc(it.nd) + '</b> 질병수술비</span>'
      : '';
    var ndBody = it.nd
      ? '<span class="cov-nd body-only"><b>' + esc(it.nd) + '</b> 질병수술비 해당 가능 <em>(약관 분류표 확인)</em></span>'
      : '';
    var cov = it.cov.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    var doc = it.doc.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    var open = OPEN[it.c] ? ' open' : '';
    return '<article class="cov-card' + open + '" data-code="' + esc(it.c) + '">' +
      '<button class="cov-head" type="button" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="cov-code">' + esc(it.c) + '</span>' +
        '<span class="cov-name" title="' + esc(it.n) + '">' + esc(it.n) + '</span>' +
        kind + nd +
        '<svg class="cov-arrow" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '</button>' +
      '<div class="cov-body">' +
        ndBody +
        '<div class="cov-sec"><h4>청구 가능 대표 담보 <span>참고용</span></h4><ul class="cov-list-cov">' + cov + '</ul></div>' +
        '<div class="cov-sec doc"><h4>기본 구비서류</h4><ul>' + doc + '</ul></div>' +
        '<p class="cov-tip"><b>체크</b>' + esc(it.tip) + '</p>' +
        '<div class="cov-act">' +
          '<span class="cov-why">청구사유 예: ' + esc(it.why) + '</span>' +
          '<button type="button" class="cov-link" data-code="' + esc(it.c) + '">이 내용으로 청구서 작성</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function render() {
    var list = search();
    var box = $('#covList');
    box.innerHTML = list.map(cardHtml).join('');

    var cnt = $('#covCount');
    if (cnt) {
      cnt.innerHTML = Q || CAT !== 'all'
        ? '검색 결과 <b>' + list.length + '</b>건 <span>/ 전체 ' + ITEMS.length + '개 코드</span>'
        : '전체 <b>' + ITEMS.length + '</b>개 코드';
    }
    var empty = $('#covEmpty');
    if (empty) empty.hidden = !!list.length;

    /* 검색해서 6건 이하로 좁혀지면 자동으로 펼쳐 보여 줍니다 */
    if ((Q || CAT !== 'all') && list.length && list.length <= 6) {
      $$('.cov-card', box).forEach(function (c) {
        c.classList.add('open');
        var h = c.querySelector('.cov-head');
        if (h) h.setAttribute('aria-expanded', 'true');
      });
    }
    var bar = $('#covBar');
    if (bar) bar.textContent = DB.note || '';
  }

  /* ---------- 청구서 작성 탭으로 넘기기 ---------- */
  function toClaim(code) {
    var it = ITEMS.filter(function (x) { return x.c === code; })[0];
    if (!it) return;
    if (window.PORTAL_TABS) window.PORTAL_TABS.show('claim');
    var ok = window.PORTAL_CLAIM && window.PORTAL_CLAIM.fill({
      claim_type: it.g === 'i' ? 'injury' : 'disease',
      coverages: (it.cv || []).slice(),
      diagnosis: it.n + ' (' + it.c + ')'
    });
    var diag = document.getElementById('cl-diagnosis');
    if (diag) {
      diag.classList.add('cov-flash');
      setTimeout(function () { diag.classList.remove('cov-flash'); }, 2200);
      try { diag.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { diag.scrollIntoView(); }
    }
    if (window.PORTAL_TOAST) {
      if (ok) window.PORTAL_TOAST(it.n + ' (' + it.c + ')', '청구서 탭에 진단명·청구 담보를 넣었습니다');
      else window.PORTAL_TOAST('청구서를 열 수 없습니다', '청구서 서식 로딩을 확인해 주세요');
    }
  }

  /* ---------- 이벤트 ---------- */
  function bind() {
    var inp = $('#covSearch');
    inp.addEventListener('input', function () { Q = inp.value.trim(); render(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { inp.value = ''; Q = ''; render(); }
    });
    var clear = $('#covClear');
    if (clear) clear.addEventListener('click', function () { inp.value = ''; Q = ''; render(); inp.focus(); });

    $('#covChips').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-cat]');
      if (!b) return;
      CAT = b.getAttribute('data-cat');
      $$('button', $('#covChips')).forEach(function (x) {
        var on = x.getAttribute('data-cat') === CAT;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      render();
    });

    $('#covList').addEventListener('click', function (e) {
      var linkBtn = e.target.closest('.cov-link');
      if (linkBtn) { e.preventDefault(); toClaim(linkBtn.getAttribute('data-code')); return; }
      var head = e.target.closest('.cov-head');
      if (!head) return;
      var card = head.closest('.cov-card');
      var on = !card.classList.contains('open');
      card.classList.toggle('open', on);
      head.setAttribute('aria-expanded', on ? 'true' : 'false');
      OPEN[card.getAttribute('data-code')] = on;
    });
  }

  function boot() {
    /* 안내 문구는 DB 것을 그대로 사용 */
    var note = $('#covNote');
    if (note && DB.note) note.textContent = DB.note;
    bind();
    render();
  }

  window.PORTAL_COVERAGE = { refresh: render, open: function (code) { OPEN[code] = true; render(); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
