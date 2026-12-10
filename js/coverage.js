/* 담보·서류 찾기 — KCD 코드/질환명/초성 실시간 검색 · 청구서 탭 연결
   ① js/coverage-data.js  (window.COVERAGE_DB) : 실무 정밀 135개 코드 — 담보·서류·팁 수작업
   ② js/kcd-all.js        (window.KCD_ALL)     : 공식 KCD-9 전체 44,846개 코드(한글명·동의어)

   매칭 3단계
     1단계 정확 코드 일치 → 정밀 DB 내용 그대로
     2단계 상위 코드 폴백   → 예) S72.3 은 S72 의 담보·서류, 이름은 S72.3 공식 병명
     3단계 일반 KCD 분류    → 암·제자리암·경계성·양성·허혈성심장·뇌혈관·상해·질병 기본 안내
*/
(function () {
  'use strict';
  var root = document.getElementById('view-coverage');
  if (!root) return;

  var DB = window.COVERAGE_DB;
  var ITEMS = (DB && DB.items) ? DB.items.slice() : [];
  if (!ITEMS.length) return;

  var CAP = 60;                /* 한 번에 그리는 최대 카드 수 */

  var $ = function (s, r) { return (r || root).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); };

  var CAT = 'all';
  var Q = '';
  var OPEN = {};               /* 펼친 카드 기억 (코드 기준) */
  var CARDS = {};              /* 이번 화면에 그린 카드 → 청구서 연결용 */

  /* ---------- 공통 문자열 도구 ---------- */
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
  function codeKey(c) { return String(c).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function dotted(c) {
    var s = codeKey(c);
    return s.length > 3 ? s.slice(0, 3) + '.' + s.slice(3) : s;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function num(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* 초성 색인 — 이름 전체(공백 제거)와 낱말별, 동의어도 따로 */
  function choSet(name, extra) {
    var w = choWords(name);
    var e = extra ? choWords(extra) : [];
    return { w: w, a: w.join(''), ew: e, ea: e.join('') };
  }
  function anyStarts(list, q) {
    for (var i = 0; i < list.length; i++) if (list[i].indexOf(q) === 0) return true;
    return false;
  }
  /* ‘노년성 백내장’ 처럼 수식어 뒤에 붙은 병명도 앞자리로 셈합니다 */
  function isSep(ch) {
    return ' ,\u00b7()/\u00b7-[]'.indexOf(ch) >= 0 || ch === '\u0009';
  }
  function wordStarts(name, q) {
    var s = String(name || ''), i = s.indexOf(q);
    while (i > 0) {
      if (isSep(s.charAt(i - 1))) return true;
      i = s.indexOf(q, i + 1);
    }
    return false;
  }
  /* ‘[감기]’ 처럼 대괄호 안에 들어간 동의어 표기 */
  function inBracket(name, q) {
    var m = String(name || '').match(/\[[^\]]*\]/g);
    if (!m) return false;
    for (var i = 0; i < m.length; i++) if (m[i].indexOf(q) >= 0) return true;
    return false;
  }
  /* 낱말이 통째로 같은 경우 — ‘급성 비인두염[감기]’의 ‘감기’가 ‘감기약’보다 앞섭니다 */
  function wholeWord(name, q) {
    var s = String(name || '');
    if (!q) return false;
    var i = s.indexOf(q);
    while (i >= 0) {
      var before = i === 0 || isSep(s.charAt(i - 1));
      var end = i + q.length;
      var after = end >= s.length || isSep(s.charAt(end));
      if (before && after) return true;
      i = s.indexOf(q, i + 1);
    }
    return false;
  }
  /* 0=불일치, 1=이름 앞/낱말 앞, 2=동의어 앞 */
  function jamoHit(it, q) {
    var j = it._j || (it._j = choSet(it._jname, it._jextra));
    if (j.a.indexOf(q) === 0 || anyStarts(j.w, q)) return 1;
    if (j.ea.indexOf(q) === 0 || anyStarts(j.ew, q)) return 2;
    return 0;
  }

  /* ---------- 정밀 DB 색인 (135) ---------- */
  var DB_BY_CODE = {};         /* 'S720' → item */
  var DB_RANGES = [];          /* 'D00~D09' 같은 묶음 항목 */

  ITEMS.forEach(function (it, i) {
    it._i = i;
    it._nameFlat = flat(it.n);
    it._codeFlat = flat(it.c);
    it._hay = flat([it.c, it.n, it.k, it.cov.join(' '), it.doc.join(' '), it.why, it.g === 'i' ? '상해' : '질병'].join(' '));
    it._jname = it.n;
    it._jextra = it.k;
    if (String(it.c).indexOf('~') >= 0) {
      var p = String(it.c).split('~');
      DB_RANGES.push({ a: codeKey(p[0]), b: codeKey(p[1]), it: it });
    } else {
      DB_BY_CODE[codeKey(it.c)] = it;
    }
  });

  function dbRangeOf(key) {
    for (var i = 0; i < DB_RANGES.length; i++) {
      var r = DB_RANGES[i];
      if (key.charAt(0) !== r.a.charAt(0)) continue;
      var n = parseInt(key.slice(1, 3), 10);
      if (n >= parseInt(r.a.slice(1, 3), 10) && n <= parseInt(r.b.slice(1, 3), 10)) return r.it;
    }
    return null;
  }

  /* ---------- KCD 전체 색인 (첫 검색 때 한 번만) ---------- */
  var KCD = null;

  function buildKcd() {
    var A = window.KCD_ALL;
    if (!A || !A.t) return null;
    var lines = A.t.split('\n');
    var sx = A.sx || [];
    var out = new Array(lines.length);
    var by = Object.create(null);
    for (var i = 0; i < lines.length; i++) {
      var parts = lines[i].split('\t');
      var c = parts[0];
      var name = parts[1] || '';
      if (name.charAt(0) === '^') {
        var par = by[c.slice(0, -1)];
        name = (par ? par.name : '') + (sx[+name.slice(1)] || '');
      }
      var o = { c: c, name: name, syns: parts[2] ? parts[2].split('|') : null };
      out[i] = o;
      by[c] = o;
    }
    /* 외인분류(V~Y)는 사고 원인 코드라 병명·초성으로 찾지 않고 코드로만 찾습니다 */
    for (var j = 0; j < out.length; j++) {
      var it = out[j];
      var L = it.c.charAt(0);
      if (L === 'V' || L === 'W' || L === 'X' || L === 'Y') { it.ex = 1; continue; }
      it._n = flat(it.name);
      it._s = it.syns ? flat(it.syns.join(' ')) : '';
      it._jname = it.name;
      it._jextra = it.syns ? it.syns.join(' ') : '';
    }
    KCD = out;
    return out;
  }
  function kcdList() {
    if (KCD) return KCD;
    return buildKcd();
  }
  function kcdIncSet() {
    if (!window.KCD_ALL || !window.KCD_ALL.inc || !KCD) return {};
    if (!KCD.__inc) {
      var m = {};
      window.KCD_ALL.inc.split(' ').forEach(function (c) { m[c] = 1; });
      KCD.__inc = m;
    }
    return KCD.__inc;
  }

  /* ---------- 3단계 일반 안내 문구 ---------- */
  var GEN_NOTE = '일반 KCD 분류 기준 참고 안내 · 가입 상품 약관 확인';

  /* ---------- 오해 방지 표기 (2026-12-10) ----------
     “코드만 맞으면 수술비가 다 나온다”는 오해를 막습니다.
     · 카드를 펼치면 맨 위에 한 줄 경고를 둡니다.
     · 담보명 옆에 조건(수술 시 / 입원 시)을 바로 붙입니다.
     · 단순 상처·염좌와 일반 질병 폴백은 수술비를 기본 목록에서 빼고
       실손을 메인으로, 수술비는 조건부 안내로 따로 보여 줍니다. */
  var WARN_LINE = '※ 코드만으로 지급이 확정되지 않으며, 실제 처치·입원 여부 및 가입 약관에 따라 달라집니다.';
  var MINOR_NOTE = '수술·깊은 봉합(근육·힘줄·신경 등) 시 상해수술비 검토 (단순 창상봉합술은 약관 확인)';
  var DISEASE_NOTE = '실제 수술 시 질병수술비 (약관 확인) · 입원 시 질병입원일당';

  /* 담보명 옆에 조건을 붙입니다 — 상해수술비 (수술 시·약관 확인) 처럼 */
  function covHead(x) { return String(x).split('(')[0]; }
  function isLoss(x) { return covHead(x).indexOf('실손') >= 0; }
  function hasCond(s) { return /\([^)]*시\)/.test(s) || /수술\s*시/.test(s) || /입원\s*시/.test(s); }
  function condLabel(x) {
    var s = String(x);
    /* 이미 조건·확인·불가 문구가 있거나, 진단비(진단 시 지급)면 그대로 둡니다 */
    if (isLoss(s) || hasCond(s) || /없음|약관\s*확인/.test(s) || covHead(s).indexOf('진단비') >= 0) return s;
    if (s.indexOf('입원일당') >= 0) return s.indexOf('(') >= 0 ? s : s + ' (입원 시)';
    if (s.indexOf('수술') >= 0) return s + ' (수술 시·약관 확인)';
    return s;
  }

  /* 단순 상처·열린상처·타박상·염좌·좌상 — 골절·화상·장기·신경·힘줄 손상이 아닌 코드 */
  var MINOR3 = {};
  ('S00,S01,S10,S11,S20,S21,S30,S31,S40,S41,S50,S51,S60,S61,S70,S71,S80,S81,S90,S91,T00,T01,T14')
    .split(',').forEach(function (p) { MINOR3[p] = 1; });
  var MINOR_WORD = /열린\s*상처|찰과상|타박상|염좌|긴장|좌상|물림|표재성|멍/;
  var HEAVY_WORD = /골절|화상|파열|절단|탈구|신경|힘줄|인대\s*파열|장기|뇌|척수|개방/;

  function isMinorInjury(card) {
    if (card.g !== 'i') return false;
    var name = String(card.n || '');
    if (HEAVY_WORD.test(name)) return false;
    if (MINOR_WORD.test(name)) return true;
    return !!MINOR3[codeKey(card.c).slice(0, 3)];
  }

  /* 담보 목록을 기본(main)과 수술 조건부(cond)로 나눕니다 — 실손은 항상 맨 앞 */
  function splitCov(list) {
    var main = [], cond = [], loss = [], rest = [];
    (list || []).forEach(function (x) {
      if (!isLoss(x) && /수술/.test(covHead(x))) cond.push(x);
      else if (isLoss(x)) loss.push(x);
      else rest.push(x);
    });
    main = loss.concat(rest);
    return { main: main, cond: cond };
  }

  function fixCard(card) {
    var s;
    if (isMinorInjury(card)) {
      /* 열린상처·타박상·염좌 — 실손이 메인, 수술비는 조건부로 분리 */
      s = splitCov(card.cov);
      card.cov = s.main.map(function (x) { return isLoss(x) ? String(x).replace(/^실손의료비/, '상해 실손의료비') : x; });
      card.cv = (card.cv || []).filter(function (v) { return v !== '수술'; });
      if (card.why === '수술') card.why = '통원';
      card.condNote = MINOR_NOTE;
      card.condItems = s.cond;
    } else if (card.g === 'd' && card.lvl === 3 && card.kind === 'other') {
      /* 감기·비염·장염처럼 갈래가 잡히지 않는 일반 질병 — 질병수술비는 조건부로 분리 */
      s = splitCov(card.cov);
      card.cov = s.main.map(function (x) { return isLoss(x) ? String(x).replace(/^실손의료비/, '질병 실손의료비') : x; });
      card.cv = (card.cv || []).filter(function (v) { return v !== '수술'; });
      card.condNote = DISEASE_NOTE;
      card.condItems = s.cond;
    }
    return card;
  }

  function catOf(key) {
    var L = key.charAt(0);
    var n = parseInt(key.slice(1, 3), 10);
    if (isNaN(n)) return 'other';
    if (L === 'C' && n <= 97) return 'cancer';
    if (L === 'D' && n <= 9) return 'insitu';
    if (L === 'D' && n >= 37 && n <= 48) return 'border';
    if (L === 'D' && n >= 10 && n <= 36) return 'benign';
    if (L === 'I' && n >= 20 && n <= 25) return 'ischemic';
    if (L === 'I' && n >= 60 && n <= 69) return 'cerebral';
    if ((L === 'S' || L === 'T') && n <= 98) return 'injury';
    if ('VWXY'.indexOf(L) >= 0) return 'external';
    return 'other';
  }

  var GEN = {
    cancer: {
      g: 'd', cat: ['c'], cv: ['진단', '실손', '수술', '입원'], why: '진단',
      cov: ['암진단비(일반암 · 약관 기준)', '실손의료비(입원·통원)', '암수술비(수술 시)', '암입원일당', '항암방사선·약물치료비'],
      doc: ['진단서(병리조직검사 결과 포함)', '병리보고서', '입퇴원확인서(입원 시)', '수술확인서(수술 시)', '진료비 영수증·세부내역서'],
      tip: 'C00~C97은 악성 신생물입니다. 갑상선암(C73)·기타 피부암(C44)은 약관에서 소액암으로 따로 보는 상품이 많으니 증권을 확인하세요.'
    },
    insitu: {
      g: 'd', cat: ['c'], cv: ['진단', '실손', '수술'], why: '진단',
      cov: ['유사암 진단비(제자리암)', '실손의료비', '암수술비(약관에 따라)', '입원일당(입원 시)'],
      doc: ['진단서', '병리보고서', '입퇴원확인서(입원 시)', '진료비 세부내역서'],
      tip: 'D00~D09는 제자리암(상피내암)이라 일반암이 아니라 유사암으로 지급되는 경우가 많습니다. 가입 시기에 따라 명칭이 다릅니다.'
    },
    border: {
      g: 'd', cat: ['c'], cv: ['진단', '실손', '수술'], why: '진단',
      cov: ['유사암 진단비(경계성 종양)', '실손의료비', '질병수술비(수술 시)', '입원일당(입원 시)'],
      doc: ['진단서', '병리보고서', '수술확인서(수술 시)', '진료비 세부내역서'],
      tip: 'D37~D48은 행동양식 불명·미상 종양으로, 약관에서 경계성 종양(유사암)으로 보는 경우가 많습니다.'
    },
    benign: {
      g: 'd', cat: ['a'], cv: ['수술', '실손', '입원'], why: '수술',
      cov: ['질병수술비(수술 시)', '실손의료비(입원·통원)', '입원일당(입원 시)', '진단비는 약관 확인'],
      doc: ['진단서', '수술확인서(수술 시)', '입퇴원확인서(입원 시)', '진료비 세부내역서'],
      tip: '양성 종양은 진단비 대상이 아닌 경우가 대부분입니다. 수술·입원 실손과 N대 질병수술비 해당 여부를 봅니다.'
    },
    ischemic: {
      g: 'd', cat: ['h'], cv: ['진단', '수술', '실손', '입원'], why: '수술',
      cov: ['허혈성심장질환 진단비', '질병수술비(관상동맥·스텐트)', '실손의료비', '입원일당(입원 시)'],
      doc: ['진단서', '관상동맥조영술·CT 판독지', '수술확인서(시술 시)', '입퇴원확인서(입원 시)', '진료비 세부내역서'],
      tip: 'I20~I25는 허혈성 심장질환 특약 대상입니다. 스텐트·풍선확장은 약관상 수술로 보는 상품이 많고, 조영술만으로는 수술비가 어려울 수 있습니다.'
    },
    cerebral: {
      g: 'd', cat: ['h'], cv: ['진단', '수술', '입원', '장해', '실손'], why: '진단',
      cov: ['뇌혈관질환 진단비', '질병수술비(개두·코일색전)', '질병입원일당', '후유장해(뇌손상 시)', '실손의료비'],
      doc: ['진단서', '뇌 CT·MRI 판독지', '수술확인서(수술 시)', '입퇴원확인서', '진료비 세부내역서'],
      tip: 'I60~I69는 뇌혈관질환 특약 대상입니다. 뇌경색(I63)·뇌출혈(I61)은 진단비가 나오고, 후유장해는 장해진단서가 따로 필요합니다.'
    },
    injury: {
      g: 'i', cat: ['f'], cv: ['실손', '수술', '진단', '입원'], why: '수술',
      cov: ['실손의료비(입원·수술)', '상해진단비', '상해수술비 / 1~5종 수술비', '상해입원일당', '상해후유장해'],
      doc: ['진단서(KCD 코드 기재)', '입퇴원확인서(입원 시)', '수술확인서(수술 시)', '진료비 영수증·세부내역서', '사고경위서(회사 요구 시)'],
      tip: 'S·T 코드는 상해로 봅니다. 사고 일시·장소·기전이 초진기록에 남아 있어야 상해 담보 인정이 수월합니다.'
    },
    injuryFrac: {
      g: 'i', cat: ['f'], cv: ['실손', '수술', '진단', '입원'], why: '수술',
      cov: ['실손의료비(입원·수술)', '골절진단비(부위별 특약)', '상해수술비 / 1~5종 수술비', '상해입원일당', '상해후유장해'],
      doc: ['진단서(KCD 코드 기재)', '방사선(X-ray)·CT 판독지', '수술확인서(수술 시)', '입퇴원확인서(입원 시)', '진료비 세부내역서'],
      tip: '골절은 부위별 골절진단비 특약이 따로 있습니다. 깁스·보존치료만 해도 골절진단비는 받을 수 있지만 상해수술비는 어렵습니다.'
    },
    injuryBurn: {
      g: 'i', cat: ['f'], cv: ['실손', '수술', '진단', '입원'], why: '수술',
      cov: ['실손의료비(입원·수술)', '화상진단비·화상수술비(약관)', '상해수술비 / 1~5종 수술비', '상해입원일당', '상해후유장해'],
      doc: ['진단서(화상 범위·깊이 기재)', '입퇴원확인서(입원 시)', '수술확인서(식피술 등)', '진료비 세부내역서'],
      tip: '화상은 범위(체표면적 %)와 깊이가 진단서에 있어야 특약 판단이 됩니다. 식피술은 상해수술비 대상인지 약관을 보세요.'
    },
    external: {
      g: 'i', cat: ['f'], cv: ['실손', '진단', '입원'], why: '진단',
      cov: ['상해 담보(진단코드와 함께 청구)', '실손의료비', '상해입원일당', '상해후유장해'],
      doc: ['진단서(S·T 진단코드 기재)', '사고경위서', '입퇴원확인서(입원 시)', '진료비 세부내역서'],
      tip: 'V·W·X·Y는 사고 원인(외인) 분류라 진단명으로 쓰지 않습니다. 청구는 S·T 진단코드로 하고, 이 코드는 사고 경위 설명에 참고합니다.'
    },
    other: {
      g: 'd', cat: ['a'], cv: ['실손', '입원', '통원', '수술'], why: '통원',
      cov: ['실손의료비(입원·통원)', '질병입원일당(입원 시)', '질병수술비(수술 시)', '질병진단비(약관 지정 질환만)'],
      doc: ['진단서(KCD 코드 기재)', '진료비 영수증·세부내역서', '입퇴원확인서(입원 시)', '수술확인서(수술 시)'],
      tip: '질병 코드는 실손·입원일당이 중심입니다. 진단비는 약관에 이름이 적힌 질환만 나오니 증권의 보장목록을 먼저 보세요.'
    }
  };

  /* ---------- 카드 만들기 ---------- */
  function itemCard(it) {
    return {
      c: String(it.c), n: it.n, g: it.g, cat: (it.cat || []).slice(), nd: it.nd || '',
      cov: it.cov, doc: it.doc, tip: it.tip, why: it.why, cv: (it.cv || []).slice(),
      lvl: 1
    };
  }

  function genCard(kit, key) {
    var kind = catOf(key);
    if (kind === 'injury') {
      if (kit.name.indexOf('골절') >= 0) kind = 'injuryFrac';
      else if (kit.name.indexOf('화상') >= 0) kind = 'injuryBurn';
    }
    var g = GEN[kind] || GEN.other;
    return {
      c: dotted(key), n: kit.name, g: g.g, cat: g.cat.slice(), nd: '', kind: kind,
      cov: g.cov.slice(), doc: g.doc.slice(), tip: g.tip, why: g.why, cv: g.cv.slice(),
      lvl: 3
    };
  }

  function resolveCard(kit, key, incSet) {
    /* 1단계 — 정밀 DB 정확 일치 */
    var hit = DB_BY_CODE[key];
    if (hit) {
      var c1 = itemCard(hit);
      c1.c = dotted(key);
      c1.inc = !!incSet[key];
      return c1;
    }
    /* 1단계 — DB 묶음 항목(D00~D09 등)에 속하는 코드 */
    var rng = dbRangeOf(key);
    if (rng) {
      var cr = itemCard(rng);
      cr.c = dotted(key);
      cr.n = kit ? kit.name : rng.n;
      cr.base = String(rng.c);
      cr.inc = !!incSet[key];
      return cr;
    }
    /* 2단계 — 상위 3~5자리 코드 폴백 */
    var k = key;
    while (k.length > 3) {
      k = k.slice(0, k.length - 1);
      var up = DB_BY_CODE[k];
      if (up) {
        var c2 = itemCard(up);
        c2.c = dotted(key);
        c2.n = kit ? kit.name : up.n;
        c2.lvl = 2;
        c2.base = dotted(k);
        c2.baseName = up.n;
        c2.inc = !!incSet[key];
        return c2;
      }
    }
    /* 3단계 — KCD 대분류 규칙 */
    var c3 = genCard(kit || { name: '' }, key);
    c3.inc = !!incSet[key];
    return c3;
  }

  /* ---------- 검색 ---------- */
  function itemMatch(it, tokens) {
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (isJamo(t)) { if (!jamoHit(it, t)) return false; continue; }
      var f = flat(t);
      if (f && it._hay.indexOf(f) < 0) return false;
    }
    return true;
  }
  function itemCatOk(it) {
    if (CAT === 'all') return true;
    if (CAT === 'n') return !!it.nd;
    if (CAT === 'f') return it.g === 'i';
    return (it.cat || []).indexOf(CAT) >= 0;
  }
  function itemScore(it, q, strict) {
    if (isJamo(q)) return jamoHit(it, q) === 1 ? 2 : 5;
    var f = flat(q);
    if (!f) return 0;
    if (it._codeFlat === f) return 0;
    if (it._codeFlat.indexOf(f) === 0) return 1;
    if (it._nameFlat === f) return 2;
    if (strict) {
      if (String(it.n).slice(-q.length) === q) return 3;
      if (wholeWord(it.n, q) || inBracket(it.n, q) || wholeWord(it.k, q)) return 3;
    }
    if (it._nameFlat.indexOf(f) === 0 || wordStarts(it.n, q)) return 4;
    if (it._nameFlat.indexOf(f) >= 0) return 5;
    if (flat(it.why) === f) return 6;      /* ‘수술·입원·통원’ 같은 처치 키워드는 청구사유가 같은 항목을 먼저 */
    return 7;
  }

  /* 토큰마다 한 번만 계산해서 4만여 건에 재사용합니다 */
  function makeMatcher(tokens) {
    var ts = tokens.map(function (t) {
      var cf = codeKey(t);
      return {
        raw: t,
        jamo: isJamo(t),
        cf: cf,                                   /* 코드 검색용 (S72.3 → S723) */
        cfPre: /^[A-Z]/.test(cf),                 /* 알파벳으로 시작해야 코드 접두 검색 */
        f: flat(t),
        num: cf.length >= 2 && /^[0-9]/.test(cf)  /* 72.3 처럼 숫자만 */
      };
    });
    return function (it) {
      for (var i = 0; i < ts.length; i++) {
        var t = ts[i];
        if (t.jamo) {
          if (it.ex) return false;
          if (!jamoHit(it, t.raw)) return false;
          continue;
        }
        var ok = false;
        if (t.cfPre) {
          if (it.c === t.cf) ok = true;
          else if (it.c.indexOf(t.cf) === 0) ok = true;
        }
        if (!t.cf && !t.f) continue;      /* 마침표·물결만 있는 토큰은 무시 */
        if (!ok && !it.ex) {
          if (it._n.indexOf(t.f) >= 0) ok = true;
          else if (it._s && it._s.indexOf(t.f) >= 0) ok = true;
          else if (t.num && it.c.indexOf(t.cf) >= 0) ok = true;
        }
        if (!ok) return false;
      }
      return true;
    };
  }

  function kcdScore(it, q, strict) {
    if (isJamo(q)) return jamoHit(it, q) === 1 ? 2 : 5;
    var cf = codeKey(q);
    var f = flat(q);
    if (it.c === cf) return 0;
    if (/^[A-Z]/.test(cf) && it.c.indexOf(cf) === 0) return 1;
    if (!it.ex) {
      var nm = it.name || '';
      if (it._n === f) return 2;
      if (strict) {
        /* ‘노년백내장’(병명으로 끝) · ‘기타 백내장’(낱말 통째) · ‘[감기]’(대괄호 동의어)를 앞세웁니다 */
        if (nm.slice(-q.length) === q) return 3;
        if (wholeWord(nm, q) || inBracket(nm, q)) return 3;
        if (wholeWord(it._s, q)) return 3;
      }
      if (it._n.indexOf(f) === 0 || wordStarts(nm, q)) return 4;
      if (it._n.indexOf(f) >= 0) return 5;
      if (it._s && it._s.indexOf(f) >= 0) return 6;
    }
    return 6;
  }

  function search() {
    var tokens = Q.split(/\s+/).filter(Boolean)
      .filter(function (t) { return isJamo(t) || codeKey(t) || flat(t); });
    if (!tokens.length) {
      var list = ITEMS.filter(itemCatOk);
      list.sort(function (a, b) { return a._i - b._i; });
      return {
        cards: list.map(function (it) { return fixCard(itemCard(it)); }),
        total: ITEMS.length, capped: false, mode: 'db'
      };
    }

    var hits = [];
    var i, it;
    /* 정밀 DB 중 코드 묶음(D00~D09 등)은 전체 목록에 없으므로 따로 담습니다 */
    for (i = 0; i < DB_RANGES.length; i++) {
      var r = DB_RANGES[i].it;
      if (itemMatch(r, tokens)) hits.push({ db: r, s: itemScore(r, tokens[0], tokens.length === 1), len: String(r.n).length });
    }

    var kcd = kcdList();
    if (kcd) {
      var incSet = kcdIncSet();
      var match = makeMatcher(tokens);
      for (i = 0; i < kcd.length; i++) {
        it = kcd[i];
        if (!match(it)) continue;
        hits.push({ kit: it, key: it.c, s: kcdScore(it, tokens[0], tokens.length === 1), incSet: incSet, len: it.name.length });
      }
    }

    /* 점수 → 이름이 짧은 것(실제 병명일 가능성 높음) → 코드 순 */
    hits.sort(function (a, b) {
      if (a.s !== b.s) return a.s - b.s;
      if (a.len !== b.len) return a.len - b.len;
      var ca = a.kit ? a.kit.c : codeKey(a.db.c), cb = b.kit ? b.kit.c : codeKey(b.db.c);
      return ca < cb ? -1 : (ca > cb ? 1 : 0);
    });

    var cards = [];
    for (i = 0; i < hits.length; i++) {
      var h = hits[i];
      var card = h.kit ? resolveCard(h.kit, h.key, h.incSet || {}) : itemCard(h.db);
      fixCard(card);
      if (CAT !== 'all' && !cardCatOk(card)) continue;
      cards.push(card);
      if (cards.length >= CAP) break;
    }
    return {
      cards: cards, total: hits.length,
      capped: hits.length > cards.length, mode: 'kcd'
    };
  }
  function cardCatOk(card) {
    if (CAT === 'all') return true;
    if (CAT === 'n') return !!card.nd;
    if (CAT === 'f') return card.g === 'i';
    return (card.cat || []).indexOf(CAT) >= 0;
  }

  /* ---------- 그리기 ---------- */
  function condHtml(it) {
    if (!it.condNote) return '';
    var items = (it.condItems && it.condItems.length)
      ? '<span class="cov-cond-items">' + it.condItems.map(esc).join(' · ') + '</span>' : '';
    return '<p class="cov-cond"><b>조건부</b> ' + esc(it.condNote) + (items ? ' ' + items : '') + '</p>';
  }

  function cardHtml(it) {
    var kind = it.g === 'i'
      ? '<span class="cov-kind i">상해</span>'
      : '<span class="cov-kind d">질병</span>';
    var nd = it.nd
      ? '<span class="cov-nd"><b>N대</b> 질병수술비</span>'
      : '';
    var ndBody = it.nd
      ? '<span class="cov-nd body-only"><b>N대</b> 질병수술비 해당 가능 <em>(약관 확인)</em></span>'
      : '';
    var lvChip = it.lvl === 2
      ? '<span class="cov-lv">상위 ' + esc(it.base) + '</span>'
      : (it.lvl === 3 ? '<span class="cov-lv gen">일반</span>' : '');
    var src = '';
    if (it.lvl === 2) {
      src = '<p class="cov-src">정밀 DB에 없는 세부코드라 상위 분류 <b>' + esc(it.base) + ' ' + esc(it.baseName) +
        '</b>의 담보·서류를 보여 줍니다. 진단명은 이 코드의 공식 병명으로 들어갑니다.</p>';
    } else if (it.lvl === 3) {
      src = '<p class="cov-src warn">' + esc(GEN_NOTE) + '</p>';
    } else if (it.base) {
      src = '<p class="cov-src">정밀 DB의 묶음 항목 <b>' + esc(it.base) + '</b> 기준 담보·서류를 그대로 보여 줍니다.</p>';
    }
    var incNote = it.inc
      ? '<p class="cov-src inc">하위 세부코드가 있는 코드입니다. 청구서에는 끝자리까지 붙은 세부코드로 적습니다.</p>'
      : '';
    var cov = it.cov.map(function (x) { return '<li>' + esc(condLabel(x)) + '</li>'; }).join('');
    var doc = it.doc.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    var open = OPEN[it.c] ? ' open' : '';
    return '<article class="cov-card' + open + '" data-code="' + esc(it.c) + '">' +
      '<button class="cov-head" type="button" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="cov-code">' + esc(it.c) + '</span>' +
        '<span class="cov-name" title="' + esc(it.n) + '">' + esc(it.n) + '</span>' +
        lvChip + kind + nd +
        '<svg class="cov-arrow" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '</button>' +
      '<div class="cov-body">' +
        '<p class="cov-warn">' + esc(WARN_LINE) + '</p>' +
        src + incNote + ndBody +
        '<div class="cov-sec"><h4>청구 검토 담보 <span>(조건 충족 시 · 참고용)</span></h4><ul class="cov-list-cov">' + cov + '</ul>' + condHtml(it) + '</div>' +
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
    var res = search();
    var box = $('#covList');
    CARDS = {};
    res.cards.forEach(function (c) { CARDS[c.c] = c; });
    box.innerHTML = res.cards.map(cardHtml).join('');

    var cnt = $('#covCount');
    if (cnt) {
      var allN = (window.KCD_ALL && window.KCD_ALL.n) ? window.KCD_ALL.n : 0;
      if (res.mode === 'db' && CAT === 'all') {
        cnt.innerHTML = '대표 <b>' + ITEMS.length + '</b>개 코드' +
          (allN ? ' <span>/ KCD 전체 ' + num(allN) + '개 · 코드나 병명을 넣으면 바로 찾습니다</span>' : '');
      } else if (res.mode === 'db') {
        cnt.innerHTML = '대표 <b>' + res.cards.length + '</b>건 <span>/ 대표 ' + ITEMS.length + '개 코드</span>';
      } else {
        cnt.innerHTML = '검색 결과 <b>' + num(res.total) + '</b>건' +
          (res.capped ? ' <span class="cov-more">상위 ' + res.cards.length + '건 표시</span>' : '') +
          (allN ? ' <span>/ KCD 전체 ' + num(allN) + '개</span>' : '');
      }
    }
    var empty = $('#covEmpty');
    if (empty) empty.hidden = !!res.cards.length;

    /* 검색해서 6건 이하로 좁혀지면 자동으로 펼쳐 보여 줍니다 */
    if ((Q || CAT !== 'all') && res.cards.length && res.cards.length <= 6) {
      $$('.cov-card', box).forEach(function (c) {
        c.classList.add('open');
        var h = c.querySelector('.cov-head');
        if (h) h.setAttribute('aria-expanded', 'true');
      });
    }
    var bar = $('#covBar');
    if (bar) {
      var A = window.KCD_ALL;
      bar.textContent = (DB.note || '') +
        (A ? ' · 코드 데이터: ' + A.v + ' ' + A.d + ' 심평원 상병마스터(통계청 고시 · 공공누리 제1유형)' : '');
    }
  }

  /* ---------- 청구서 작성 탭으로 넘기기 ---------- */
  function toClaim(code) {
    var it = CARDS[code];
    if (!it) {
      var hit = ITEMS.filter(function (x) { return codeKey(x.c) === codeKey(code); })[0];
      it = hit ? itemCard(hit) : null;
    }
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
    inp.addEventListener('input', function () {
      Q = inp.value.trim();
      render();          /* 코드 파일(1.8MB)은 첫 검색 때 한 번만 풀어 씁니다 */
    });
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
    var note = $('#covNote');
    if (note && DB.note) note.textContent = DB.note;
    bind();
    render();
  }

  window.PORTAL_COVERAGE = { refresh: render, open: function (code) { OPEN[code] = true; render(); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
