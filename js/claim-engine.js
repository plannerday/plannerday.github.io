/* ─────────────────────────────────────────────────────────────
   청구서 실시간 미리보기 엔진 (0원 포털 · 서버 없음)
   왼쪽 입력 → 오른쪽 A4 서식에 SVG 로 바로 찍기 → 인쇄(A4 6장)

   · 좌표/서식은 js/claim-forms.js 의 보험사 정의를 그대로 씁니다.
     (삼성화재 좌표 = 2026-12-03 PC 검수 통과값)
   · 입력값은 이 브라우저(localStorage)에만 남습니다.
   ───────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var root = document.getElementById('view-claim');
  if (!root) return;

  var $ = function (s, r) { return (r || root).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); };

  var META = window.CLAIM_META || { pageW: 595.276, pageH: 841.89 };
  var FORMS = (window.CLAIM_FORMS || []).slice();
  var READY = FORMS.filter(function (f) { return f.ready && f.pages && f.ops; });
  var FORM = READY[0] || null;

  var PAGES = FORM ? FORM.pages : [];
  var OPS = FORM ? FORM.ops : {};

  var SVGNS = 'http://www.w3.org/2000/svg';
  var XLINK = 'http://www.w3.org/1999/xlink';
  var FF = 'Pretendard, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

  function pad2(n) { return String(n).length < 2 ? '0' + n : String(n); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

  /* ---------- 상태 ---------- */
  var DEF = {
    agent_name: '', agent_phone: '',
    name: '', job: '', rrn: '', phone: '', addr: '',
    contractor_same: true, cname: '', crrn: '',
    claim_type: 'disease', additional: false, other_ins: false,
    acc_y: '', acc_m: '', acc_d: '', place: '', hospital: '', diagnosis: '', desc: '',
    coverages: ['실손', '입원', '진단'],
    med: false,
    bank: '', account: '', holder: '', hrrn: '',
    sign_date: today(), claimant_same: true, claimant: '', claimant_rrn: '', claimant_phone: '',
    legal_rep: false,
    id_type: '', id_issue_date: '', id_license_no: '', id_license_serial: '',
    consent_req: true, consent_opt: true
  };
  var S = {};
  function sk(k) { return k.indexOf('agent_') === 0 ? 'sf.' + k : 'claim_' + k; }
  /* 최근 고객은 보험사를 바꿔도 한 목록을 씁니다.
     예전에는 보험사마다 다른 키(sf.recents, hd.recents …)에 저장해서
     새로고침하면 첫 보험사(삼성화재) 목록만 보여 기록이 사라진 것처럼 보였습니다. */
  var RECENTS_KEY = 'portal.recents';
  var RECENTS_DONE = 'portal.recents.migrated';
  var RECENTS_MAX = 30;
  var LAST_FORM_KEY = 'portal.lastForm';

  function loadState() {
    for (var k in DEF) {
      var raw = null;
      try { raw = localStorage.getItem(sk(k)); } catch (e) { raw = null; }
      if (raw === null) { S[k] = DEF[k]; continue; }
      if (typeof DEF[k] === 'boolean') S[k] = (raw === 'true');
      else if (Array.isArray(DEF[k])) { try { S[k] = JSON.parse(raw) || []; } catch (e) { S[k] = []; } }
      else S[k] = raw;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(S.sign_date || '')) S.sign_date = today();
    /* 입력 버튼 이름은 '후유장해', 서식 조건 이름은 '장해' — 같은 담보라 예전에 저장된 '후유장해'를 '장해'로 맞춥니다 */
    if (S.coverages.indexOf('후유장해') >= 0) {
      S.coverages = S.coverages.map(function (v) { return v === '후유장해' ? '장해' : v; });
      put('coverages', S.coverages);
    }
  }
  function put(k, v) {
    try {
      localStorage.setItem(sk(k), typeof v === 'boolean' ? String(v) : (Array.isArray(v) ? JSON.stringify(v) : v));
    } catch (e) {}
  }

  var SIG = null, SIG2 = null;
  try {
    SIG = localStorage.getItem('claim_signature') || null;
    SIG2 = localStorage.getItem('claim_signature2') || null;
  } catch (e) { SIG = null; SIG2 = null; }

  /* 수익자(청구자)가 피보험자와 다른 사람인가 — 다를 때만 수익자 칸·서명이 따로 필요합니다
     · ‘피보험자와 같음’ 체크(claimant_same)가 켜져 있으면 무조건 같은 사람
     · 체크를 풀고 다른 이름을 적었을 때만 다른 사람으로 봅니다 (이름을 안 적으면 피보험자로 처리) */
  function isSame() { return S.claimant_same !== false; }
  function isDiff() {
    if (isSame()) return false;
    var c = String(S.claimant || '').trim();
    return !!c && c !== String(S.name || '').trim();
  }

  /* ---------- 값 계산 ---------- */
  /* 치료병원 한 칸에 "OO병원 정형외과"처럼 같이 적은 경우 → 병원명 / 진료과로 나눠 찍기
     (한화 서식은 '병원' '과' 글자가 미리 인쇄되어 있어서 끝 글자는 떼고 찍습니다) */
  function hospitalParts() {
    var s = String(S.hospital || '').trim();
    if (!s) return ['', '', ''];
    var name = s, dept = '';
    var m = s.match(/^(\S.*?)\s+(\S*과)$/);
    if (m && m[1]) { name = m[1]; dept = m[2]; }
    var full = name;                       /* ‘병원’ 글자가 미리 안 찍힌 서식(KB 등)은 전체 이름 */
    var n2 = name.replace(/\s*병원$/, '');
    if (n2) name = n2;
    var d2 = dept.replace(/\s*과$/, '');
    if (dept && d2) dept = d2;
    return [name, dept, full];
  }
  function fieldVal(k) {
    switch (k) {
      case 'insured_name': return S.name;
      case 'agent_name': return S.agent_name;
      case 'addr': return S.addr;
      case 'holder_rrn':
        return String(S.hrrn || '').replace(/\D/g, '') || S.rrn;
      case 'holder_rrn_text':
        /* 예금주 주민번호를 칸 구분 없는 한 줄 칸에 찍을 때 (000000-0000000) */
        var hd = String(S.hrrn || '').replace(/\D/g, '') || String(S.rrn || '').replace(/\D/g, '');
        return hd.length > 6 ? hd.slice(0, 6) + '-' + hd.slice(6) : hd;
      case 'hospital_only': return hospitalParts()[0];
      case 'hospital_full': return hospitalParts()[2];
      case 'hospital_dept': return hospitalParts()[1];
      case 'hospital_dept_full':
        /* 진료과목 칸에 '과'를 떼지 않고 그대로 (예별손해보험처럼 라벨이 '진료과목'인 서식) */
        var hd = String(S.hospital || '').trim();
        var md = hd.match(/^(\S.*?)\s+(\S*과)$/);
        return md && md[2] ? md[2] : '';
      case 'insured_job': return S.job;
      case 'insured_phone': return S.phone;
      case 'insured_rrn': return S.rrn;
      case 'insured_birth6':
        /* 동의서 머리 '생년월일/성별' 칸 — 주민번호 앞 6자리 + 성별 한 자리 */
        var b6 = String(S.rrn || '').replace(/\D/g, '');
        if (b6.length < 7) return b6;
        return b6.slice(0, 6) + '-' + b6.charAt(6);
      case 'sign_year': return String(S.sign_date || '').slice(0, 4);
      case 'sign_month': return String(S.sign_date || '').slice(5, 7);
      case 'sign_day': return String(S.sign_date || '').slice(8, 10);
      case 'contractor_name': return S.contractor_same ? S.name : S.cname;
      case 'contractor_rrn': return S.contractor_same ? S.rrn : S.crrn;
      case 'claimant_rrn':
        /* 수익자(청구권자) 주민번호 — 다를 때는 수익자 칸 값을, 본인 청구면 피보험자 주민번호를 찍습니다 */
        return isDiff() ? (S.claimant_rrn || '') : S.rrn;
      case 'insured_rrn_front':
        /* 주민번호가 한 줄 칸이고 가운데 '-'만 인쇄된 서식(처브라이프생명) — 앞 6자리/뒤 7자리를 나눠 찍습니다 */
        return String(S.rrn || '').replace(/\D/g, '').slice(0, 6);
      case 'insured_rrn_back':
        return String(S.rrn || '').replace(/\D/g, '').slice(6, 13);
      case 'claimant_rrn_front':
        var crf = String(isDiff() ? (S.claimant_rrn || '') : (S.rrn || '')).replace(/\D/g, '');
        return crf.slice(0, 6);
      case 'claimant_rrn_back':
        var crb = String(isDiff() ? (S.claimant_rrn || '') : (S.rrn || '')).replace(/\D/g, '');
        return crb.slice(6, 13);
      case 'claimant_phone':
        return isDiff() ? (S.claimant_phone || '') : S.phone;
      case 'insured_name_echo':
        /* 작성자·피보험자 칸에는 늘 피보험자 이름 (수익자가 달라도 섞이지 않게) */
        return S.name;
      case 'id_license_no':
        return S.id_type === '운전면허증' ? S.id_license_no : '';
      case 'id_license_serial':
        return S.id_type === '운전면허증' ? S.id_license_serial : '';
      case 'id_issue_text':
        /* 신원확인증 발급일을 '년 월 일' 구분 없는 한 칸에 찍을 때 (메트라이프생명) */
        return String(S.id_issue_date || '');
      case 'id_issue_y':
      case 'id_issue_m':
      case 'id_issue_d':
        /* 신원확인증(주민등록증) 발급일자 — '2020 년 5 월 12 일' 처럼 앞 0 없이 */
        if (S.id_type !== '주민등록증') return '';
        var idp = String(S.id_issue_date || '').split('-');
        var idi = k === 'id_issue_y' ? 0 : (k === 'id_issue_m' ? 1 : 2);
        var idv = (idp[idi] || '').replace(/^0+(?=\d)/, '');
        return idv;
      case 'claimant': return isDiff() ? S.claimant : S.name;
      case 'acc_y': return S.acc_y;
      case 'acc_m': return S.acc_m;
      case 'acc_d': return S.acc_d;
      case 'acc_date_kr':
        /* 사고일시가 한 칸으로 뚫린 서식(흥국화재) — '2026년 11월 28일' 한 줄로 */
        var ay = String(S.acc_y || '').trim(), am = String(S.acc_m || '').trim(), ad = String(S.acc_d || '').trim();
        if (!ay && !am && !ad) return '';
        var kr = [];
        if (ay) kr.push(ay + '년');
        if (am) kr.push(parseInt(am, 10) + '월');
        if (ad) kr.push(parseInt(ad, 10) + '일');
        return kr.join(' ');
      case 'acc_date_dot':
        /* 사고일시를 구분선 없는 한 칸에 '2026.11.28' 로 찍을 때 (AIA생명) */
        var ay3 = String(S.acc_y || '').trim(), am3 = String(S.acc_m || '').trim(), ad3 = String(S.acc_d || '').trim();
        if (!ay3 && !am3 && !ad3) return '';
        var dt3 = [];
        if (ay3) dt3.push(ay3);
        if (am3) dt3.push(pad2(parseInt(am3, 10)));
        if (ad3) dt3.push(pad2(parseInt(ad3, 10)));
        return dt3.join('.');
      case 'accident_place': return S.place;
      case 'place_desc':
        /* 사고장소와 경위를 한 칸에 같이 적는 서식(삼성생명) — '장소 / 경위' */
        var pp = String(S.place || '').trim(), dd = String(S.desc || '').trim();
        return [pp, dd].filter(function (v) { return v; }).join(' / ');
      case 'accident_desc': return S.desc;
      case 'accident_desc_full':
        /* 사고경위 한 칸뿐인 서식(처브라이프생명) — 경위 / 병원 / 진단명을 한 줄로 이어 찍습니다 */
        var segs = [String(S.desc || '').trim(), String(S.hospital || '').trim()];
        var dx = String(S.diagnosis || '').trim();
        if (dx) segs.push('진단: ' + dx);
        return segs.filter(function (v) { return v; }).join(' / ');
      case 'hospital': return S.hospital;
      case 'diagnosis': return S.diagnosis;
      case 'bank': return S.bank;
      case 'bank_short':
        /* '은행' 글자가 미리 인쇄된 서식(DB생명) — 은행명 끝의 '은행'을 떼고 찍습니다 */
        return String(S.bank || '').replace(/\s*은행$/, '').trim();
      case 'account': return S.account;
      case 'holder': return S.holder;
      case 'agent_contact_line':
        var t = [S.agent_name, S.agent_phone].filter(function (v) { return v && String(v).trim(); }).join(' ');
        return t ? '청구관련연락처 : ' + t : '';
      case 'agent_contact_label':
        /* 제목 옆 여백에 두 줄로 넣을 때 — 첫 줄: '청구관련연락처 : 이름' */
        var an = String(S.agent_name || '').trim(), ap = String(S.agent_phone || '').trim();
        if (!an && !ap) return '';
        return an ? '청구관련연락처 : ' + an : '청구관련연락처';
      case 'agent_contact_tel':
        return String(S.agent_phone || '').trim();
    }
    return '';
  }

  /* 담보 선택 여부 — '장해' 조건은 화면의 '후유장해' 선택도 같은 담보로 봅니다 */
  function covOn(x) {
    return S.coverages.indexOf(x) >= 0 || (x === '장해' && S.coverages.indexOf('후유장해') >= 0);
  }

  function cond(c) {
    if (!c) return true;
    for (var k in c) {
      var v = c[k];
      if (k === 'claim' && S.claim_type !== v) return false;
      if (k === 'cv' && !covOn(v)) return false;
      /* cvAny: 담보 목록 중 하나라도 / cvNone: 담보 목록 중 아무것도 (삼성생명 실손입원·실손통원 구분) */
      if (k === 'cvAny' && !(v || []).some(covOn)) return false;
      if (k === 'cvNone' && (v || []).some(covOn)) return false;
      /* claimantDiff: 보험금 수익자가 피보험자와 다른 사람일 때만 (동의서 수익자 칸·서명란) */
      if (k === 'claimantDiff' && isDiff() !== !!v) return false;
      /* legalRep: '법정대리인(친권자) 동의란 채우기'를 체크했을 때만 (만 14세 미만 자녀 등) */
      if (k === 'legalRep' && !!S.legal_rep !== !!v) return false;
      if (k === 'med' && !!S.med !== !!v) return false;
      if (k === 'additional' && !!S.additional !== !!v) return false;
      if (k === 'other_ins' && !!S.other_ins !== !!v) return false;
      if (k === 'same' && !!S.contractor_same !== !!v) return false;
      if (k === 'traffic' && (S.claim_type === 'traffic') !== !!v) return false;
      if (k === 'consent' && !(v === 'req' ? S.consent_req : S.consent_opt)) return false;
      /* idType: 신원확인증 종류(주민등록증/운전면허증)에 따라 칸을 나눌 때 (농협생명) */
      if (k === 'idType' && S.id_type !== v) return false;
    }
    return true;
  }

  /* ---------- 글자 폭 재기 (canvas) ---------- */
  var measCtx = null;
  function measure(text, sz) {
    if (!measCtx) { var c = document.createElement('canvas'); measCtx = c.getContext('2d'); }
    measCtx.font = '100px ' + FF;
    return measCtx.measureText(text).width * sz / 100;
  }

  /* ---------- 페이지 그리기 ---------- */
  var REF = [];

  function mkText(x, y, sz, bg, bw, fill) {
    var t = document.createElementNS(SVGNS, 'text');
    t.setAttribute('x', x);
    t.setAttribute('y', y);
    t.setAttribute('font-size', sz);
    if (fill) t.style.fill = fill;   /* op.fill: 남색 띠 위 흰 글씨처럼 서식 배경에 맞춰 찍을 때 */
    t.textContent = '';
    var box = null;
    if (bg) {
      /* 서식에 미리 인쇄된 안내문/예시 위에 쓸 때: 글자 뒤만 흰색으로 덮어 깔끔하게
         (bw 를 주면 그 폭만큼 고정으로 덮습니다 — '성명' 같은 회색 안내글 가리기) */
      box = document.createElementNS(SVGNS, 'rect');
      box.setAttribute('fill', '#ffffff');
    }
    return { el: t, sz: sz, bg: box, bgw: bw || 0 };
  }
  function setText(node, text, sz, maxW) {
    if (text == null) text = '';
    text = String(text);
    if (!text) { node.el.textContent = ''; node.el.style.display = 'none'; if (node.bg) node.bg.style.display = 'none'; return; }
    node.el.style.display = '';
    if (node.el.textContent !== text) node.el.textContent = text;
    var s = sz;
    if (maxW) {
      var w = measure(text, sz);
      if (w > maxW) s = Math.max(5, Math.round(sz * maxW / w * 100) / 100);
    }
    if (node.el.getAttribute('font-size') !== String(s)) node.el.setAttribute('font-size', s);
    if (node.bg) {
      var bw = node.bgw || measure(text, s);
      node.bg.style.display = '';
      node.bg.setAttribute('x', parseFloat(node.el.getAttribute('x')) - 0.8);
      node.bg.setAttribute('y', parseFloat(node.el.getAttribute('y')) - s * 1.05);
      node.bg.setAttribute('width', bw + 1.6);
      node.bg.setAttribute('height', s * 1.3);
    }
  }

  /* 긴 문장을 정해진 폭에 맞춰 여러 줄로 나눔 (넓지 않은 서식 칸용) */
  function wrapText(text, maxW, sz, maxLines) {
    var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!t) return [];
    var lines = [], cur = '';
    for (var i = 0; i < t.length; i++) {
      var ch = t.charAt(i);
      var next = cur + ch;
      if (cur && measure(next, sz) > maxW) {
        lines.push(cur);
        if (lines.length >= maxLines - 1) {
          lines.push(t.slice(i).replace(/^\s+/, ''));
          return lines;
        }
        cur = (ch === ' ') ? '' : ch;
      } else {
        cur = next;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  /* 마지막 줄이 칸 폭을 넘을 때: …를 붙여 잘라 냄 (op.clip 전용) */
  function fitLine(text, maxW, sz) {
    if (measure(text, sz) <= maxW) return text;
    var t = text;
    while (t.length > 1 && measure(t + '…', sz) > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  function buildPages() {
    var host = $('#claim-pages');
    host.innerHTML = '';
    REF = [];
    PAGES.forEach(function (meta, idx) {
      var block = document.createElement('div');
      block.className = 'pgblock';

      var cap = document.createElement('div');
      cap.className = 'cap';
      var no = document.createElement('span');
      no.className = 'no';
      no.textContent = (idx + 1) + ' / ' + PAGES.length;
      var capText = document.createElement('span');
      capText.textContent = meta.cap;
      cap.appendChild(no);
      cap.appendChild(capText);
      block.appendChild(cap);

      var box = document.createElement('div');
      box.className = 'pageBox';

      var img = document.createElement('img');
      img.className = 'bg';
      img.src = meta.src;
      img.alt = '';
      box.appendChild(img);

      var svg = document.createElementNS(SVGNS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + META.pageW + ' ' + META.pageH);
      svg.setAttribute('preserveAspectRatio', 'none');
      box.appendChild(svg);
      block.appendChild(box);
      host.appendChild(block);

      var ops = OPS[String(idx)] || [];
      ops.forEach(function (op) { buildOp(svg, op); });
    });
  }

  function buildOp(svg, op) {
    if (op.t === 'wipe') {
      /* 서식에 미리 인쇄된 안내문/예시를 통째로 가릴 때 (흰 사각형) */
      var w = document.createElementNS(SVGNS, 'rect');
      w.setAttribute('x', op.x);
      w.setAttribute('y', op.y);
      w.setAttribute('width', op.w);
      w.setAttribute('height', op.h);
      w.setAttribute('fill', '#ffffff');
      svg.appendChild(w);
      REF.push({ op: op, kind: 'wipe', el: w });
      return;
    }
    if (op.t === 'txt' || op.t === 'date') {
      var n = mkText(op.x, op.y, op.sz, op.bg, op.bw, op.fill);
      if (op.fw) n.el.setAttribute('font-weight', op.fw);
      if (n.bg) svg.appendChild(n.bg);
      svg.appendChild(n.el);
      REF.push({ op: op, kind: op.t, node: n });
      return;
    }
    if (op.t === 'para') {
      /* 여러 줄로 나눠 찍기 (좁은 칸에 긴 사고경위를 적는 서식) */
      var ns2 = [];
      var cnt = op.lines || 2;
      for (var li = 0; li < cnt; li++) {
        var nl = mkText(op.x, op.y + li * (op.lh || op.sz * 1.25), op.sz, op.bg, op.bw, op.fill);
        if (op.fw) nl.el.setAttribute('font-weight', op.fw);
        if (nl.bg) svg.appendChild(nl.bg);
        svg.appendChild(nl.el);
        ns2.push(nl);
      }
      REF.push({ op: op, kind: 'para', nodes: ns2 });
      return;
    }
    if (op.t === 'digits') {
      /* 한 칸에 한 글자씩 (주민번호·휴대전화·계좌번호처럼 네모칸이 나뉜 서식) */
      var ns = [];
      (op.xs || []).forEach(function (cx) {
        var n = mkText(cx, op.y, op.sz);
        n.el.setAttribute('text-anchor', 'middle');
        svg.appendChild(n.el);
        ns.push(n);
      });
      REF.push({ op: op, kind: 'digits', nodes: ns });
      return;
    }
    if (op.t === 'rrn' || op.t === 'rrn2') {
      var a = mkText(op.x1, op.y, op.sz);
      var b = mkText(op.x2, op.y, op.sz, op.w2 || 52);
      svg.appendChild(a.el); svg.appendChild(b.el);
      REF.push({ op: op, kind: 'rrn', a: a, b: b });
      return;
    }
    if (op.t === 'chk') {
      var sz = op.sz || 9;
      var th = Math.max(0.9, sz * 0.12);
      var d = 'M' + op.x + ' ' + (op.y - sz * 0.38) +
              ' L' + (op.x + sz * 0.30) + ' ' + op.y +
              ' L' + (op.x + sz * 0.92) + ' ' + (op.y - sz * 0.92);
      var p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('class', 'ck');
      p.setAttribute('stroke-width', th);
      svg.appendChild(p);
      REF.push({ op: op, kind: 'chk', el: p });
      return;
    }
    if (op.t === 'sig') {
      var im = document.createElementNS(SVGNS, 'image');
      im.setAttribute('x', op.x);
      im.setAttribute('y', op.y);
      im.setAttribute('width', op.w);
      im.setAttribute('height', op.h);
      im.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svg.appendChild(im);
      REF.push({ op: op, kind: 'sig', el: im });
      return;
    }
  }

  function render() {
    for (var i = 0; i < REF.length; i++) {
      var r = REF[i], op = r.op, ok = cond(op.if);
      if (r.kind === 'chk' || r.kind === 'wipe') { r.el.style.display = ok ? '' : 'none'; continue; }
      if (r.kind === 'para') {
        var pv = ok ? String(fieldVal(op.k) == null ? '' : fieldVal(op.k)).replace(/\s+/g, ' ').trim() : '';
        var pl = pv ? wrapText(pv, op.w, op.sz, r.nodes.length) : [];
        var psz = op.sz;
        if (op.clip && pl.length) {
          /* 좁은 칸(사고경위)에서 긴 글이 옆 칸으로 넘치지 않게: 글자를 줄여 맞추고,
             최소 크기로도 안 들어가면 마지막 줄을 …로 자릅니다. */
          while (psz > 5.2 && measure(pl[pl.length - 1], psz) > op.w) {
            psz = Math.round((psz - 0.3) * 10) / 10;
            pl = wrapText(pv, op.w, psz, r.nodes.length);
          }
          if (measure(pl[pl.length - 1], psz) > op.w) pl[pl.length - 1] = fitLine(pl[pl.length - 1], op.w, psz);
        }
        for (var pi = 0; pi < r.nodes.length; pi++) setText(r.nodes[pi], pl[pi] || '', psz, op.w);
        continue;
      }
      if (r.kind === 'digits') {
        var dg = ok ? String(fieldVal(op.k) || '').replace(/\D/g, '') : '';
        for (var d = 0; d < r.nodes.length; d++) {
          var n = r.nodes[d];
          if (d < dg.length) {
            n.el.style.display = '';
            if (n.el.textContent !== dg[d]) n.el.textContent = dg[d];
          } else {
            n.el.style.display = 'none';
          }
        }
        continue;
      }
      if (r.kind === 'sig') {
        /* who:'claimant' = 수익자(대리인) 서명란 → 수익자 서명. 본인 청구면 피보험자 서명을 그대로 씁니다 */
        var sigImg = (op.who === 'claimant' && isDiff()) ? SIG2 : SIG;
        if (ok && sigImg) {
          r.el.setAttribute('href', sigImg);
          r.el.setAttributeNS(XLINK, 'xlink:href', sigImg);
          r.el.style.display = '';
        } else {
          r.el.style.display = 'none';
        }
        continue;
      }
      if (!ok) {
        if (r.kind === 'rrn') { r.a.el.style.display = 'none'; r.b.el.style.display = 'none'; }
        else r.node.el.style.display = 'none';
        continue;
      }
      if (r.kind === 'date') {
        var dstr = op.src === 'id_issue' ? (S.id_type === '주민등록증' ? (S.id_issue_date || '') : '') : (S.sign_date || '');
        var parts = dstr.split('-');
        var idx = op.part === 'y' ? 0 : (op.part === 'm' ? 1 : 2);
        var v = parts[idx] || '';
        if (op.yy && v.length > 2) v = v.slice(-2);
        setText(r.node, v, op.sz, op.w);
        continue;
      }
      if (r.kind === 'rrn') {
        var digits = String(fieldVal(op.k) || '').replace(/\D/g, '');
        if (digits.length < 13) { r.a.el.style.display = 'none'; r.b.el.style.display = 'none'; continue; }
        setText(r.a, digits.slice(0, 6), op.sz, 26);
        setText(r.b, digits.slice(6, 13), op.sz, op.w2 || 52);
        continue;
      }
      var text = (op.lit != null) ? op.lit : fieldVal(op.k);   /* lit = 입력값이 아니라 서식에 늘 찍는 고정 글자 */
      if (op.yy && text && text.length > 2) text = text.slice(-2);
      setText(r.node, text, op.sz, op.w);
    }
    syncForm();
  }

  /* ---------- 폼 값 <-> 상태 ---------- */
  function syncForm() {
    $$('input[type=text],input[type=tel],input[type=date],textarea').forEach(function (el) {
      var k = el.getAttribute('data-k');
      if (!k) return;
      if (document.activeElement === el) return;
      var v = S[k] == null ? '' : S[k];
      if (el.value !== String(v)) el.value = v;
    });
    $$('input[type=checkbox][data-k]').forEach(function (el) {
      el.checked = !!S[el.getAttribute('data-k')];
    });
    $$('[data-radio]').forEach(function (g) {
      var k = g.getAttribute('data-k');
      $$('button', g).forEach(function (b) {
        var on = String(S[k]) === b.getAttribute('data-v');
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
    $$('[data-multi]').forEach(function (g) {
      var k = g.getAttribute('data-k');
      var list = S[k] || [];
      $$('button', g).forEach(function (b) { b.classList.toggle('on', list.indexOf(b.getAttribute('data-v')) >= 0); });
    });
    var cbox = $('#claim-cbox');
    if (cbox) cbox.style.display = S.contractor_same ? 'none' : '';
    $('#claim-agentTag').textContent = (S.agent_name || S.agent_phone) ? '저장됨' : '';

    /* 수익자(청구자) — 처음부터 항상 보이는 칸. ‘피보험자와 같음’이면 피보험자 값을 그대로 비춥니다 */
    var diff = isDiff(), same = isSame();
    [['cl-claimant', 'name', 'claimant'], ['cl-cla_rrn', 'rrn', 'claimant_rrn'], ['cl-cla_phone', 'phone', 'claimant_phone']]
      .forEach(function (p) {
        var el = document.getElementById(p[0]);
        if (!el) return;
        el.readOnly = same;
        el.classList.toggle('auto', same);
        if (document.activeElement === el) return;
        var v = same ? (S[p[1]] || '') : (S[p[2]] || '');
        if (el.value !== String(v)) el.value = v;
      });
    var bTag = $('#claim-benefTag');
    if (bTag) {
      bTag.textContent = same ? '피보험자와 같음' : (diff ? '다른 사람' : '직접 입력');
      bTag.classList.toggle('on', !same);
    }
    var bNote = $('#claim-benefNote');
    if (bNote) {
      bNote.innerHTML = same
        ? '체크를 풀면 수익자 성명·주민번호·연락처를 직접 적을 수 있고, 그 값이 서식의 수익자·청구인 칸에 찍힙니다.'
        : (diff
          ? '서식에 수익자·청구인 칸이 있는 보험사는 위에 적은 이름으로 찍히고, 서명은 아래 <b>수익자(청구자) 서명</b>이 들어갑니다. 주민번호·연락처 칸이 있는 보험사(AIG·라이나·삼성생명·한화생명)는 그 값도 찍히니 함께 적어 주세요.'
          : '수익자 이름을 적으면 피보험자와 다른 사람으로 처리됩니다. 주민번호·연락처는 그 칸이 있는 보험사에만 찍힙니다.');
    }
    var sig2box = $('#claim-sig2box');
    if (sig2box) {
      sig2box.hidden = false;
      sig2box.classList.toggle('auto', same);
    }
    var auto2 = $('#claim-sigauto2');
    if (auto2) auto2.hidden = !same;
    var sig2Note = $('#claim-sig2Note');
    if (sig2Note) sig2Note.textContent = same
      ? '피보험자 서명이 수익자(청구인) 서명란에도 그대로 찍힙니다.'
      : '수익자·대리인 서명란에 이 서명이 찍힙니다.';
    /* 법정대리인(친권자) 동의란 — 피보험자와 청구인이 다를 때만 고를 수 있습니다 */
    var lrow = $('#claim-legalRow'), lnote = $('#claim-legalNote'), lchk = $('#cl-legalRep');
    if (lrow && lchk) {
      lrow.classList.toggle('dim', !diff);
      lchk.disabled = !diff;
      if (lnote) {
        lnote.textContent = !diff
          ? '피보험자와 청구인이 다를 때(자녀 청구·부모 대리 등) 체크할 수 있습니다.'
          : (S.legal_rep
            ? '법정대리인(친권자) 칸에 청구인 이름과 청구인 서명이 함께 찍힙니다.'
            : '필요할 때만 체크하세요. 체크하지 않으면 법정대리인 칸은 비어 있습니다.');
      }
    }
    var sigLab = $('#claim-sigLabel');
    if (sigLab) sigLab.textContent = diff ? '피보험자 서명' : '피보험자(청구인) 서명';
    var sigNote = $('#claim-sighintNote');
    if (sigNote) sigNote.textContent = diff
      ? '청구서 작성란과 동의서 피보험자 서명란에 찍힙니다.'
      : '청구서 작성란과 동의서 서명란에 함께 찍힙니다.';

    /* 신원확인증 — 이 칸을 쓰는 서식(삼성생명)에서만 보입니다 */
    var idBox = $('#claim-idBox');
    if (idBox) {
      var useId = !!(FORM && FORM.idcard);
      idBox.hidden = !useId;
      if (useId) {
        var reg = $('#claim-idReg'), lic = $('#claim-idLic');
        if (reg) reg.hidden = S.id_type !== '주민등록증';
        if (lic) lic.hidden = S.id_type !== '운전면허증';
        var note = $('#claim-idNote');
        if (note) note.textContent = FORM.idcardNote || '주민등록증은 발급일자, 운전면허증은 면허번호를 적습니다';
      }
    }

    $('#claim-sighint').style.display = SIG ? 'none' : '';
    $('#claim-sigmsg').textContent = SIG ? '서명 들어갔습니다' : '';
    var h2 = $('#claim-sighint2'), m2 = $('#claim-sigmsg2');
    if (h2) h2.style.display = (!same && !SIG2) ? '' : 'none';
    if (m2) m2.textContent = same ? '피보험자 서명 자동 적용' : (SIG2 ? '서명 들어갔습니다' : '');
    /* 숨어 있다가 방금 펼쳐진 패드는 폭을 다시 재야 그릴 수 있습니다 */
    pads.forEach(function (p) { p.resize(); });
  }

  /* ---------- 입력 포맷 ---------- */
  function fmt(el) {
    var f = el.getAttribute('data-fmt');
    if (!f) return;
    var v = el.value;
    if (f === 'rrn') {
      var d = v.replace(/\D/g, '').slice(0, 13);
      el.value = d.length > 6 ? d.slice(0, 6) + '-' + d.slice(6) : d;
    } else if (f === 'phone') {
      var p = v.replace(/\D/g, '').slice(0, 11);
      if (p.length > 7) el.value = p.slice(0, 3) + '-' + p.slice(3, 7) + '-' + p.slice(7);
      else if (p.length > 3) el.value = p.slice(0, 3) + '-' + p.slice(3);
      else el.value = p;
    } else if (f === 'account') {
      el.value = v.replace(/[^\d-]/g, '');
    } else if (f === 'license') {
      /* 운전면허번호 11-22-333333-44 */
      var dl = v.replace(/\D/g, '').slice(0, 12);
      var lim = [2, 4, 10, 12], out = [], prev = 0;
      for (var li = 0; li < lim.length; li++) {
        if (dl.length <= prev) break;
        out.push(dl.slice(prev, lim[li]));
        prev = lim[li];
      }
      el.value = out.join('-');
    } else if (f === 'digits2') {
      el.value = v.replace(/\D/g, '').slice(0, 2);
    } else if (f === 'digits4') {
      el.value = v.replace(/\D/g, '').slice(0, 4);
    }
  }

  /* ---------- 서명 패드 (피보험자 / 수익자 2개) ---------- */
  var pads = [];

  function trimmedSig(p) {
    var c = p.c, w = c.width, h = c.height;
    if (!w || !h) return null;
    var data;
    try { data = p.ctx.getImageData(0, 0, w, h).data; } catch (e) { return null; }
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    var pd = Math.max(4, Math.round(w * 0.012));
    minX = Math.max(0, minX - pd); minY = Math.max(0, minY - pd);
    maxX = Math.min(w - 1, maxX + pd); maxY = Math.min(h - 1, maxY + pd);
    var out = document.createElement('canvas');
    out.width = maxX - minX + 1; out.height = maxY - minY + 1;
    out.getContext('2d').drawImage(c, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  }

  function makePad(canvasId, hintId, msgId, getSig, setSig) {
    var c = document.getElementById(canvasId);
    if (!c) return null;
    var p = {
      c: c, ctx: null, dpr: 1, w: 0, h: 0, drawing: false, last: null,
      hint: document.getElementById(hintId), msg: document.getElementById(msgId),
      get: getSig, set: setSig
    };

    p.resize = function () {
      var r = p.c.getBoundingClientRect();
      if (!r.width) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.round(r.width), h = Math.round(r.height);
      if (w === p.w && h === p.h && p.ctx) return;
      p.w = w; p.h = h; p.dpr = dpr;
      p.c.width = w * dpr; p.c.height = h * dpr;
      p.ctx = p.c.getContext('2d');
      p.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      p.ctx.lineWidth = 2.1;
      p.ctx.lineCap = 'round';
      p.ctx.lineJoin = 'round';
      p.ctx.strokeStyle = '#101828';
      var s = p.get();
      if (s) p.draw(s);
    };
    p.draw = function (dataUrl) {
      var img = new Image();
      img.onload = function () {
        if (!p.ctx) return;
        p.ctx.clearRect(0, 0, p.w, p.h);
        var iw = img.width, ih = img.height;
        if (!iw || !ih) return;
        var sc = Math.min(p.w * 0.92 / iw, p.h * 0.88 / ih);
        var dw = iw * sc, dh = ih * sc;
        p.ctx.drawImage(img, (p.w - dw) / 2, (p.h - dh) / 2, dw, dh);
      };
      img.src = dataUrl;
    };
    p.pos = function (e) {
      var r = p.c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    p.start = function (e) {
      if (!p.ctx) p.resize();
      if (!p.ctx) return;
      e.preventDefault();
      p.drawing = true;
      p.last = p.pos(e);
      try { p.c.setPointerCapture(e.pointerId); } catch (err) {}
      p.ctx.beginPath();
      p.ctx.moveTo(p.last.x, p.last.y);
      p.ctx.lineTo(p.last.x + 0.1, p.last.y + 0.1);
      p.ctx.stroke();
    };
    p.move = function (e) {
      if (!p.drawing || !p.ctx) return;
      e.preventDefault();
      var q = p.pos(e);
      p.ctx.beginPath();
      p.ctx.moveTo(p.last.x, p.last.y);
      p.ctx.lineTo(q.x, q.y);
      p.ctx.stroke();
      p.last = q;
    };
    p.end = function (e) {
      if (!p.drawing) return;
      p.drawing = false;
      try { p.c.releasePointerCapture(e.pointerId); } catch (err) {}
      var d = trimmedSig(p);
      if (!d) return;
      p.set(d);
      render();
    };
    p.clear = function () {
      p.set(null);
      if (p.ctx) p.ctx.clearRect(0, 0, p.w, p.h);
      render();
    };
    /* 저장된 서명을 패드에 다시 그립니다(최근 고객 불러오기 등) */
    p.redraw = function () {
      if (!p.ctx) p.resize();
      if (!p.ctx) return;
      p.ctx.clearRect(0, 0, p.w, p.h);
      var s = p.get();
      if (s) p.draw(s);
    };

    p.c.addEventListener('pointerdown', p.start);
    p.c.addEventListener('pointermove', p.move);
    p.c.addEventListener('pointerup', p.end);
    p.c.addEventListener('pointercancel', p.end);
    p.c.addEventListener('pointerleave', function (e) { if (p.drawing && e.buttons === 0) p.end(e); });

    pads.push(p);
    p.resize();
    return p;
  }

  function padSetup() {
    makePad('claim-sigpad', 'claim-sighint', 'claim-sigmsg',
      function () { return SIG; },
      function (v) {
        SIG = v;
        try { if (v) localStorage.setItem('claim_signature', v); else localStorage.removeItem('claim_signature'); } catch (e) {}
      });
    makePad('claim-sigpad2', 'claim-sighint2', 'claim-sigmsg2',
      function () { return SIG2; },
      function (v) {
        SIG2 = v;
        try { if (v) localStorage.setItem('claim_signature2', v); else localStorage.removeItem('claim_signature2'); } catch (e) {}
      });
    window.addEventListener('resize', function () { pads.forEach(function (p) { p.resize(); }); });
  }

  /* ---------- 최근 고객 (모든 보험사 공통 1개 목록) ---------- */
  function readRecentList(key) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || '[]');
      return (v && v.length) ? v : [];
    } catch (e) { return []; }
  }
  function recents() { return readRecentList(RECENTS_KEY); }

  /* 용량(localStorage) 초과 시 오래된 기록부터 줄여 다시 저장 — 서명 그림이 커서 넘칠 때 대비 */
  function writeRecents(list) {
    var arr = list.slice();
    for (;;) {
      try { localStorage.setItem(RECENTS_KEY, JSON.stringify(arr)); return arr; }
      catch (e) { if (!arr.length) return arr; arr.pop(); }
    }
  }

  function formOfRecentKey(key) {
    for (var i = 0; i < FORMS.length; i++) if (FORMS[i].recentsKey === key) return FORMS[i];
    return null;
  }

  /* 예전 보험사별 키(sf.recents, hd.recents …)의 기록을 통합 목록으로 한 번만 옮깁니다.
     옮긴 뒤 통합 목록에서 지운 고객이 다시 살아나지 않도록 1회만 실행합니다. */
  function migrateRecents() {
    try { if (localStorage.getItem(RECENTS_DONE) === '1') return; } catch (e) { return; }
    var keys = [];
    FORMS.forEach(function (f) {
      if (f.recentsKey && keys.indexOf(f.recentsKey) < 0) keys.push(f.recentsKey);
    });
    try {
      for (var k in localStorage) {
        if (typeof k === 'string' && /\.recents$/.test(k) && keys.indexOf(k) < 0) keys.push(k);
      }
    } catch (e) {}
    var list = recents();
    keys.forEach(function (key) {
      var f = formOfRecentKey(key);
      readRecentList(key).forEach(function (ent) {
        if (!ent || typeof ent !== 'object') return;
        var dup = list.some(function (x) {
          return x && String(x.at) === String(ent.at) && x.name === ent.name && (x.date || '') === (ent.date || '');
        });
        if (dup) return;
        if (f) {
          if (!ent.insurerId) ent.insurerId = f.id;
          if (!ent.insurerName) ent.insurerName = f.name;
        }
        list.push(ent);
      });
    });
    list.sort(function (a, b) { return (Number(b && b.at) || 0) - (Number(a && a.at) || 0); });
    writeRecents(list.slice(0, RECENTS_MAX));
    try { localStorage.setItem(RECENTS_DONE, '1'); } catch (e) {}
  }

  function saveRecent() {
    var list = recents();
    var entry = {
      name: S.name || '(이름 없음)', date: today(), at: Date.now(),
      insurerId: FORM ? FORM.id : '', insurerName: FORM ? FORM.name : '',
      state: JSON.parse(JSON.stringify(S)), sig: SIG, sig2: SIG2
    };
    /* 같은 고객을 여러 보험사로 인쇄할 수 있으므로 이름 + 날짜 + 보험사가 같을 때만 덮어씁니다.
       (보험사 정보가 없는 예전 기록은 이름 + 날짜가 같으면 갱신) */
    var idx = -1;
    for (var i = 0; i < list.length; i++) {
      var e = list[i] || {};
      if (e.name === entry.name && e.date === entry.date && (!e.insurerId || e.insurerId === entry.insurerId)) { idx = i; break; }
    }
    if (idx >= 0) list.splice(idx, 1);
    list.unshift(entry);
    list = list.slice(0, RECENTS_MAX);
    writeRecents(list);
    renderRecents();
  }
  function renderRecents() {
    var ul = $('#claim-recents'), list = recents();
    ul.innerHTML = '';
    $('#claim-recTag').textContent = list.length ? list.length + '명' : '';
    if (!list.length) {
      var p = document.createElement('li');
      p.className = 'empty';
      p.textContent = '아직 저장된 고객이 없습니다.';
      ul.appendChild(p);
      return;
    }
    list.forEach(function (ent, i) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'rc-main';
      var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = ent.name;
      var meta = document.createElement('span'); meta.className = 'meta';
      var dt = document.createElement('span'); dt.className = 'dt'; dt.textContent = ent.date;
      meta.appendChild(dt);
      if (ent.insurerName) {
        var ins = document.createElement('span'); ins.className = 'ins'; ins.textContent = ent.insurerName;
        meta.appendChild(ins);
      }
      b.appendChild(nm); b.appendChild(meta);
      b.addEventListener('click', function () { loadRecent(i); });
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'rc-del'; del.textContent = '×';
      del.setAttribute('aria-label', ent.name + ' 삭제');
      del.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var cur = recents();
        cur.splice(i, 1);
        writeRecents(cur);
        renderRecents();
      });
      li.appendChild(b); li.appendChild(del);
      ul.appendChild(li);
    });
  }
  function loadRecent(i) {
    var ent = recents()[i];
    if (!ent) return;
    var st = ent.state || {};
    for (var k in DEF) if (Object.prototype.hasOwnProperty.call(st, k)) S[k] = st[k];
    for (var k2 in DEF) put(k2, S[k2]);
    SIG = ent.sig || null;
    SIG2 = ent.sig2 || null;
    try {
      if (SIG) localStorage.setItem('claim_signature', SIG);
      else localStorage.removeItem('claim_signature');
      if (SIG2) localStorage.setItem('claim_signature2', SIG2);
      else localStorage.removeItem('claim_signature2');
    } catch (e) {}
    /* 입력칸에 커서가 남아 있으면 syncForm이 그 칸을 건너뛰므로 먼저 초점을 뺍니다
       (고객 이름을 고치다가 바로 최근 고객을 눌렀을 때 예전 이름이 남는 것을 막음) */
    var ae = document.activeElement;
    if (ae && ae !== document.body && ae.blur) ae.blur();
    /* 인쇄했던 보험사 서식으로 함께 열어 줍니다 (입력값·서명은 위에서 이미 이 고객 것으로 바뀐 상태) */
    if (ent.insurerId && FORM && ent.insurerId !== FORM.id) {
      var f = FORMS.filter(function (x) { return x.id === ent.insurerId && x.ready; })[0];
      if (f) selectForm(f.id);
    }
    render();
    pads.forEach(function (p) { p.resize(); p.redraw(); });
    root.setAttribute('data-view', 'form');
    $$('.claim-tabs button').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-view') === 'form'); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- 초기화 ---------- */
  function resetAll() {
    /* 설계사 본인 정보는 고객을 바꿔도 남깁니다 (서명은 고객마다 새로) */
    var keepAgent = { agent_name: S.agent_name, agent_phone: S.agent_phone };
    Object.keys(DEF).forEach(function (k) {
      S[k] = Array.isArray(DEF[k]) ? DEF[k].slice() : DEF[k];
    });
    S.sign_date = today();
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf('claim_') === 0) localStorage.removeItem(k);
      });
    } catch (e) {}
    S.agent_name = keepAgent.agent_name;
    S.agent_phone = keepAgent.agent_phone;
    put('agent_name', S.agent_name);
    put('agent_phone', S.agent_phone);
    SIG = null;
    SIG2 = null;
    pads.forEach(function (p) { if (p.ctx) p.ctx.clearRect(0, 0, p.w, p.h); });
    $('#claim-confirm').classList.remove('show');
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- 보험사 선택 (분류 탭 + 초성 검색 + 최근 사용 + 가나다순) ---------- */
  var INS_GROUPS = ['손해보험', '생명보험', '기타'];
  var RECENT_INS_KEY = 'portal.recentInsurers';
  var RECENT_INS_MAX = 5;
  /* 전산 바로가기(app.js)와 같은 즐겨찾기 목록을 씁니다 */
  var FAV_KEY = 'ip.favs.v1';
  function readFavs() {
    try { var v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function writeFavs(a) { try { localStorage.setItem(FAV_KEY, JSON.stringify(a)); } catch (e) {} }
  function isFav(id) { return readFavs().indexOf(id) >= 0; }
  function toggleFav(id) {
    var cur = readFavs();
    var has = cur.indexOf(id) >= 0;
    writeFavs(has ? cur.filter(function (x) { return x !== id; }) : cur.concat([id]));
    return !has;
  }
  var CAT = 'all';          /* 전체 / 손해보험 / 생명보험 / 기타 */
  var Q = '';               /* 검색어 */
  var SUG = true;           /* 검색 드롭다운을 열어 둘지 (바깥을 누르면 닫힘) */

  /* 한글 → 영문/숫자 순서로 정렬 (가나다순) */
  function insRank(ch) {
    if (!ch) return 9;
    if (/[\uAC00-\uD7A3]/.test(ch)) return 0;
    if (/[A-Za-z]/.test(ch)) return 1;
    if (/[0-9]/.test(ch)) return 2;
    return 3;
  }
  function sortKo(a, b) {
    var ra = insRank(a.name.charAt(0)), rb = insRank(b.name.charAt(0));
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name, 'ko');
  }

  /* 초성 추출 — 'ㅎㄷ' 로 '현대해상' 찾기 */
  var CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  function chosung(str) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) out += CHO[Math.floor((c - 0xAC00) / 588)];
      else out += str.charAt(i);
    }
    return out;
  }
  function isSubseq(needle, hay) {
    var j = 0;
    for (var i = 0; i < hay.length && j < needle.length; i++) if (hay.charAt(i) === needle.charAt(j)) j++;
    return j === needle.length;
  }
  function matchIns(f, q) {
    if (!q) return true;
    var low = q.toLowerCase();
    if ((f.name + ' ' + (f.short || '') + ' ' + f.id).toLowerCase().indexOf(low) >= 0) return true;
    return isSubseq(q, chosung(f.name)) || isSubseq(q, chosung(f.short || ''));
  }

  function readyList() { return FORMS.filter(function (f) { return f.ready && f.pages && f.ops; }); }
  function readyById(id) {
    var a = readyList();
    for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i];
    return null;
  }

  function readRecentIns() {
    try {
      var v = JSON.parse(localStorage.getItem(RECENT_INS_KEY) || '[]');
      return (v && v.length) ? v : [];
    } catch (e) { return []; }
  }
  /* 처음 방문: 인쇄 기록(portal.recents)이 있으면 그 보험사들로 최근 사용을 채웁니다 */
  function seedRecentIns() {
    try { if (localStorage.getItem(RECENT_INS_KEY) !== null) return; } catch (e) { return; }
    var ids = [], list = recents();
    for (var i = 0; i < list.length && ids.length < RECENT_INS_MAX; i++) {
      var id = list[i] && list[i].insurerId;
      if (id && ids.indexOf(id) < 0 && readyById(id)) ids.push(id);
    }
    try { localStorage.setItem(RECENT_INS_KEY, JSON.stringify(ids)); } catch (e) {}
  }
  function pushRecentIns(id) {
    var list = readRecentIns().filter(function (x) { return x !== id; });
    list.unshift(id);
    try { localStorage.setItem(RECENT_INS_KEY, JSON.stringify(list.slice(0, RECENT_INS_MAX))); } catch (e) {}
  }

  /* 분류 탭을 누르면 검색어는 살리고 목록만 좁힙니다 */
  function setCat(cat) { CAT = cat || 'all'; SUG = true; renderInsurers(); }

  function renderRecentIns() {
    var box = $('#claim-insRecentBox'), list = $('#claim-insRecent');
    if (!box || !list) return;
    var ids = readRecentIns().slice(0, RECENT_INS_MAX);
    list.innerHTML = '';
    var shown = 0;
    ids.forEach(function (id) {
      var f = readyById(id);
      if (!f) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ins-chip' + (FORM && FORM.id === id ? ' on' : '');
      b.setAttribute('data-id', id);
      b.textContent = f.short || f.name;
      b.addEventListener('click', function () { selectInsurer(id); });
      list.appendChild(b);
      shown++;
    });
    box.hidden = !shown;
  }

  function renderFavIns() {
    var box = $('#claim-insFavBox'), list = $('#claim-insFav');
    if (!box || !list) return;
    var favs = readFavs();
    var items = readyList().filter(function (f) {
      return favs.indexOf(f.id) >= 0 &&
        (CAT === 'all' || (f.group || '손해보험') === CAT) && matchIns(f, Q);
    }).sort(sortKo);
    list.innerHTML = '';
    items.forEach(function (f) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ins-chip' + (FORM && FORM.id === f.id ? ' on' : '');
      b.setAttribute('data-id', f.id);
      b.textContent = f.short || f.name;
      b.addEventListener('click', function () { selectInsurer(f.id); });
      list.appendChild(b);
    });
    box.hidden = !items.length;
  }

  function renderSuggest() {
    var box = $('#claim-insSuggest'), inp = $('#claim-insSearch');
    if (!box || !inp) return;
    if (!Q || !SUG) { box.hidden = true; box.innerHTML = ''; inp.setAttribute('aria-expanded', 'false'); return; }
    var hits = readyList().sort(sortKo).filter(function (f) { return matchIns(f, Q); }).slice(0, 7);
    box.innerHTML = '';
    if (!hits.length) {
      var p = document.createElement('div');
      p.className = 'ins-sg-empty';
      p.textContent = '검색 결과가 없습니다.';
      box.appendChild(p);
    }
    hits.forEach(function (f) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ins-sg' + (FORM && FORM.id === f.id ? ' on' : '');
      b.innerHTML = '<span class="nm"></span><span class="bg"></span>';
      b.querySelector('.nm').textContent = f.name;
      b.querySelector('.bg').textContent = f.group || '손해보험';
      b.querySelector('.bg').setAttribute('data-g', f.group || '손해보험');
      b.addEventListener('click', function () { selectInsurer(f.id); });
      box.appendChild(b);
    });
    box.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
  }

  function pillRow(group, list) {
    var row = document.createElement('div');
    row.className = 'ins-group' + (CAT === 'all' ? '' : ' solo');
    row.setAttribute('data-group', group);
    if (CAT === 'all') {
      var lb = document.createElement('span');
      lb.className = 'ins-glb';
      lb.textContent = group;
      row.appendChild(lb);
    }
    var pills = document.createElement('div');
    pills.className = 'ins-pills';
    list.forEach(function (f) {
      var fav = isFav(f.id);
      var wrap = document.createElement('span');
      wrap.className = 'ins-pill' + ((FORM && f.id === FORM.id) ? ' on' : '') + (fav ? ' fav' : '');
      wrap.setAttribute('data-id', f.id);
      var star = document.createElement('button');
      star.type = 'button';
      star.className = 'ins-star' + (fav ? ' on' : '');
      star.setAttribute('aria-pressed', fav ? 'true' : 'false');
      star.setAttribute('aria-label', f.name + ' 즐겨찾기');
      star.title = '즐겨찾기';
      star.textContent = '★';
      star.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleFav(f.id);
        renderInsurers();
      });
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ins-pname';
      b.textContent = f.name;
      b.setAttribute('data-id', f.id);
      b.addEventListener('click', function () { selectInsurer(f.id); });
      wrap.appendChild(star);
      wrap.appendChild(b);
      pills.appendChild(wrap);
    });
    row.appendChild(pills);
    return row;
  }

  function renderInsurers() {
    var box = $('#claim-insPills');
    if (!box) return;
    box.innerHTML = '';   /* 보험사를 바꿀 때마다 다시 그리므로 기존 버튼을 먼저 지웁니다 */

    /* 분류 탭 숫자 */
    var all = readyList();
    $$('#claim-catTabs [data-cnt]').forEach(function (b) {
      var c = b.getAttribute('data-cnt');
      var n = c === 'all' ? all.length : all.filter(function (f) { return (f.group || '손해보험') === c; }).length;
      b.textContent = n;
    });
    $$('#claim-catTabs button').forEach(function (b) {
      var on = (b.getAttribute('data-cat') || 'all') === CAT;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    var pool = all.filter(function (f) {
      return (CAT === 'all' || (f.group || '손해보험') === CAT) && matchIns(f, Q);
    }).sort(sortKo);

    var shown = 0;
    if (CAT === 'all') {
      INS_GROUPS.forEach(function (group) {
        var list = pool.filter(function (f) { return (f.group || '손해보험') === group; });
        if (!list.length) return;
        box.appendChild(pillRow(group, list));
        shown += list.length;
      });
    } else {
      if (pool.length) { box.appendChild(pillRow(CAT, pool)); shown = pool.length; }
    }
    if (!shown) {
      var p = document.createElement('p');
      p.className = 'ins-none';
      p.textContent = Q ? '‘' + Q + '’ 검색 결과가 없습니다.' : '해당 분류에 등록된 보험사가 없습니다.';
      box.appendChild(p);
    }

    renderFavIns();
    renderRecentIns();
    renderSuggest();

    var soon = [];
    FORMS.forEach(function (f) { if (!f.ready) soon.push(f.name); });
    var btn = $('#claim-insSoonBtn'), list2 = $('#claim-insSoonList');
    if (!btn || !list2) return;
    list2.innerHTML = '';
    btn.textContent = '준비 중 ' + soon.length + '개사';
    list2.hidden = true;
    if (!soon.length) { btn.hidden = true; return; }
    btn.hidden = false;
    soon.forEach(function (name) {
      var b = document.createElement('button');
      b.type = 'button';
      b.disabled = true;
      b.title = '서식 검수 후 순차 추가됩니다';
      b.textContent = name;
      list2.appendChild(b);
    });
    btn.onclick = function () {
      list2.hidden = !list2.hidden;
      btn.textContent = list2.hidden ? '준비 중 ' + soon.length + '개사' : '접기';
    };
  }

  /* 보험사 적용 — 분류 탭·검색어를 초기화하고 목록에 active 표시 */
  function selectInsurer(id) {
    var f = readyById(id);
    if (!f) return false;
    CAT = 'all';
    Q = '';
    SUG = false;
    var inp = $('#claim-insSearch');
    if (inp) { inp.value = ''; inp.setAttribute('aria-expanded', 'false'); }
    pushRecentIns(id);
    if (f !== FORM) selectForm(id);
    else renderInsurers();
    renderFavIns();
    renderRecentIns();
    return true;
  }

  /* 다른 화면(전산 바로가기 상세 시트 · 담보·서류 찾기)에서 청구서를 바로 열 때 쓰는 연결구 */
  window.PORTAL_CLAIM = {
    select: selectInsurer,
    current: function () { return FORM ? FORM.id : ''; },
    /* 담보 찾기 카드의 [이 내용으로 청구서 작성] — 진단명·청구 담보·사고 구분을 한 번에 채웁니다.
       values: { claim_type:'disease'|'injury', coverages:[...], diagnosis:'…' } */
    fill: function (values) {
      if (!FORM || !values) return false;
      Object.keys(values).forEach(function (k) {
        if (!(k in DEF)) return;
        var v = values[k];
        if (Array.isArray(DEF[k]) && !Array.isArray(v)) v = [v];
        S[k] = v;
        put(k, S[k]);
      });
      render();          /* A4 미리보기 + 입력칸/버튼 표시를 모두 상태값에 맞춤 */
      return true;
    }
  };

  function selectForm(id) {
    var f = FORMS.filter(function (x) { return x.id === id && x.ready; })[0];
    if (!f || f === FORM) return;
    FORM = f;
    PAGES = f.pages;
    OPS = f.ops;
    try { localStorage.setItem(LAST_FORM_KEY, f.id); } catch (e) {}
    renderInsurers();
    buildPages();
    render();
    renderRecents();
    updateHead(true);
  }

  /* 새로고침해도 마지막에 고른 보험사로 돌아옵니다 (처음 방문은 삼성화재 기본) */
  function restoreLastForm() {
    var id = null;
    try { id = localStorage.getItem(LAST_FORM_KEY); } catch (e) { id = null; }
    if (!id) return;
    var f = FORMS.filter(function (x) { return x.id === id && x.ready && x.pages && x.ops; })[0];
    if (!f || f === FORM) return;
    FORM = f; PAGES = f.pages; OPS = f.ops;
  }

  /* userPick: 사용자가 보험사 버튼을 직접 눌렀을 때만 브라우저 탭 제목을 바꿉니다.
     첫 화면(삼성화재 기본)에서 제목을 덮어쓰면 구글 검색 결과 제목이
     '설계사데이 · 삼성화재 보험금 청구서' 로 잡히므로, 기본 제목은 그대로 둡니다. */
  function updateHead(userPick) {
    var h = $('#claim-title');
    if (!h || !FORM) return;
    h.innerHTML = '';
    var b = document.createElement('b');
    b.textContent = FORM.name;
    h.appendChild(b);
    h.appendChild(document.createTextNode(' 보험금 청구서'));
    /* 대표 고객센터 원터치 전화 — 휴대폰은 tel:, PC 는 번호 복사 */
    var pi = null, pList = window.PORTAL_INSURERS || [];
    for (var pi_i = 0; pi_i < pList.length; pi_i++) if (pList[pi_i].id === FORM.id) { pi = pList[pi_i]; break; }
    if (pi && pi.tel) {
      var telNum = String(pi.tel).replace(/\D/g, '');
      if (telNum.length >= 8) {
        var telA = document.createElement('a');
        telA.className = 'claim-tel';
        telA.href = 'tel:' + telNum;
        telA.setAttribute('data-copy', pi.tel);
        telA.setAttribute('aria-label', FORM.name + ' 고객센터 ' + pi.tel + '로 전화');
        telA.innerHTML = '<span class="ct-ic" aria-hidden="true">☎</span><span class="ct-num">' + pi.tel + '</span>';
        telA.addEventListener('click', function (e) {
          if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
            e.preventDefault();
            var txt = String(this.getAttribute('data-copy') || '');
            var done = function () { if (window.PORTAL_TOAST) window.PORTAL_TOAST('번호를 복사했습니다', '붙여넣기 해서 걸어 주세요'); };
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done).catch(function () {});
            else done();
          }
        });
        h.appendChild(telA);
      }
    }
    var sub = $('#claim-subline');
    if (sub) {
      sub.innerHTML = '<span>왼쪽에 입력하면 오른쪽 서류에 바로 찍힙니다</span>' +
        '<span class="hide-sm"> · 인쇄하면 A4 ' + PAGES.length + '장</span>';
    }
    var pc = $('#claim-print-pages');
    if (pc) pc.textContent = 'A4 ' + PAGES.length + '장';
    var rq = $('#claim-reqNote');
    if (rq) rq.textContent = FORM.consentReq || '';
    var opn = $('#claim-optNote');
    if (opn) opn.textContent = FORM.consentOpt || '';
    var orow = $('#claim-optRow');
    if (orow) orow.style.display = FORM.consentOpt ? '' : 'none';
    if (userPick) document.title = '설계사데이 · ' + FORM.name + ' 보험금 청구서';
  }

  /* ---------- 이벤트 ---------- */
  var printFired = false;
  window.addEventListener('beforeprint', function () { printFired = true; });

  /* ---------- 보험사 선택 줄 이벤트 (분류 탭 · 초성 검색) ---------- */
  function bindInsPicker() {
    var catBox = $('#claim-catTabs');
    if (catBox) {
      catBox.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        setCat(b.getAttribute('data-cat'));
      });
    }
    var inp = $('#claim-insSearch');
    if (inp) {
      inp.addEventListener('input', function () {
        Q = inp.value.trim();
        SUG = true;
        renderInsurers();
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { Q = ''; inp.value = ''; SUG = false; renderInsurers(); inp.blur(); }
        if (e.key === 'Enter') {
          var first = $('#claim-insSuggest .ins-sg');
          if (first && !$('#claim-insSuggest').hidden) { e.preventDefault(); first.click(); }
        }
      });
      inp.addEventListener('focus', function () { if (Q) { SUG = true; renderSuggest(); } });
    }
    /* 입력칸 바깥을 누르면 드롭다운만 닫습니다(목록 필터는 그대로) */
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('.ins-find')) return;
      if (SUG) { SUG = false; var box = $('#claim-insSuggest'); if (box) box.hidden = true; }
    });
  }

  function bind() {
    $$('input[data-k],textarea[data-k]').forEach(function (el) {
      var k = el.getAttribute('data-k');
      var isChk = el.type === 'checkbox';
      el.addEventListener('input', function () {
        if (!isChk) fmt(el);
        S[k] = isChk ? el.checked : el.value;
        put(k, S[k]);
        render();
      });
      if (isChk) el.addEventListener('change', function () { S[k] = el.checked; put(k, S[k]); render(); });
    });

    $$('[data-radio]').forEach(function (g) {
      var k = g.getAttribute('data-k');
      g.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var v = b.getAttribute('data-v');
        S[k] = (v === 'true') ? true : (v === 'false' ? false : v);
        put(k, S[k]);
        render();
      });
    });

    $$('[data-multi]').forEach(function (g) {
      var k = g.getAttribute('data-k');
      g.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var v = b.getAttribute('data-v');
        var list = (S[k] || []).slice();
        var i = list.indexOf(v);
        if (i >= 0) list.splice(i, 1); else list.push(v);
        S[k] = list;
        put(k, list);
        render();
      });
    });

    /* 서명 패드 이벤트는 makePad 안에서 이미 묶었습니다 — 여기서는 지우기 버튼만 */
    $('#claim-sigclear').addEventListener('click', function () { if (pads[0]) pads[0].clear(); });
    var sc2 = $('#claim-sigclear2');
    if (sc2) sc2.addEventListener('click', function () { if (pads[1]) pads[1].clear(); });

    /* ‘피보험자와 같음’ 체크 — 풀면 피보험자 값을 수익자 칸에 채워 바로 고칠 수 있게 */
    var sameChk = $('#cl-csame2');
    if (sameChk) {
      sameChk.addEventListener('change', function () {
        S.claimant_same = sameChk.checked;
        put('claimant_same', S.claimant_same);
        if (!S.claimant_same) {
          /* 체크를 풀면 이름만 피보험자 값으로 채워 둡니다 — 주민번호·연락처는 수익자 것으로 직접 적어야
             엉뚱한 번호가 남지 않습니다. (이름을 고치기 전에는 같은 사람으로 처리) */
          if (!String(S.claimant || '').trim()) { S.claimant = S.name || ''; put('claimant', S.claimant); }
        }
        render();
        pads.forEach(function (p) { p.resize(); });
      });
    }

    $('#claim-reset').addEventListener('click', function () {
      if (window.matchMedia('(max-width: 999px)').matches) {
        root.setAttribute('data-view', 'form');
        $$('.claim-tabs button').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-view') === 'form'); });
      }
      $('#claim-confirm').classList.add('show');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $('#claim-cfNo').addEventListener('click', function () { $('#claim-confirm').classList.remove('show'); });
    $('#claim-cfYes').addEventListener('click', resetAll);

    $('#claim-print').addEventListener('click', function () {
      printFired = false;
      saveRecent();
      setTimeout(function () { try { window.print(); } catch (e) {} }, 60);
      setTimeout(function () {
        if (!printFired) {
          $('#claim-pnote').classList.add('show');
          setTimeout(function () { $('#claim-pnote').classList.remove('show'); }, 12000);
        }
      }, 1500);
    });

    $$('.claim-tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-view');
        root.setAttribute('data-view', v);
        $$('.claim-tabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
        window.scrollTo({ top: 0, behavior: 'auto' });
      });
    });
  }

  /* ---------- 시작 ---------- */
  function boot() {
    if (!FORM) {
      var f = $('#claim-formbox');
      if (f) {
        f.innerHTML = '<div class="card"><h2>준비 중</h2><p class="hint">청구서 서식이 아직 등록되지 않았습니다.</p></div>';
      }
      return;
    }
    restoreLastForm();
    migrateRecents();
    seedRecentIns();
    updateHead();
    bindInsPicker();
    renderInsurers();
    loadState();
    buildPages();
    bind();
    padSetup();
    render();
    renderRecents();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
