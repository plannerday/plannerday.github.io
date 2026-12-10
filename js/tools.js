/* 상담 도구 — 고지의무 날짜 계산기 · 실손 세대별 예상 환급 비교 · 고객 카톡 안내 멘트
   서버 없음, 계산은 브라우저에서만. 고친 멘트만 localStorage 에 남깁니다. */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));

  /* ---------------- 날짜 도구 ---------------- */
  const p2 = (n) => String(n).padStart(2, '0');
  const fmtDot = (d) => d.getFullYear() + '.' + p2(d.getMonth() + 1) + '.' + p2(d.getDate());
  const fmtIso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const today0 = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };

  function parseDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '').trim());
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }

  /* N개월 전 같은 날 (그 달에 없는 날은 말일로 맞춤) */
  function addMonths(d, n) {
    const y = d.getFullYear(), mo = d.getMonth(), day = d.getDate();
    const first = new Date(y, mo + n, 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    first.setDate(Math.min(day, last));
    return first;
  }

  function elapsedText(from, to) {
    let y = to.getFullYear() - from.getFullYear();
    let m = to.getMonth() - from.getMonth();
    let d = to.getDate() - from.getDate();
    if (d < 0) {
      m -= 1;
      d += new Date(to.getFullYear(), to.getMonth(), 0).getDate();
    }
    if (m < 0) { y -= 1; m += 12; }
    const parts = [];
    if (y) parts.push(y + '년');
    if (m) parts.push(m + '개월');
    if (d || !parts.length) parts.push(d + '일');
    return parts.join(' ');
  }

  /* ---------------- 서브탭 ---------------- */
  function showPanel(id) {
    const now = $('#tool-' + id);
    $$('#view-tools .tool-tab').forEach((b) => {
      const on = b.dataset.panel === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ['disclose', 'silson', 'kakao'].forEach((k) => {
      const p = $('#tool-' + k);
      if (p) p.hidden = k !== id;
    });
    if (now && id === 'kakao') autosizeMsgs();
  }

  /* 멘트 편집칸은 내용 길이에 맞춰 늘립니다 */
  function autosize(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = (ta.scrollHeight + 2) + 'px';
  }
  function autosizeMsgs() {
    $$('#msgList textarea').forEach(autosize);
  }

  /* ══════════════════ 1) 고지의무 날짜 계산기 ══════════════════ */
  const CUTS = [
    { m: 3, label: '3개월', std: true },
    { m: 12, label: '1년', std: true },
    { m: 24, label: '2년', std: false },
    { m: 36, label: '3년', std: false },
    { m: 60, label: '5년', std: true },
    { m: 120, label: '10년', std: false }
  ];

  /* 청약서 문항 (표준사업방법서 · 간편심사 표준형)
     - 표준체 3·1·5 : 3개월(진단·치료·투약) / 1년(추가검사) / 5년(입원·수술·7일치료·30일투약) / 5년(10대 질병)
     - 간편 3·N·5  : 3개월(진찰·검사) / N년(입원·수술) / 5년(중대질병). 치료·투약 문항은 없음 */
  const SITS = {
    exam: {
      name: '단순 진찰·검사',
      std: { m: 3, q: '질병확정진단·치료·투약 문항' },
      simple: { m: 3, q: '진찰·검사(필요소견) 문항', chk: true }
    },
    reexam: {
      name: '추가검사·재검사 소견',
      std: { m: 12, q: '추가검사(재검사) 문항' },
      simple: { m: 3, q: '추가검사(재검사) 필요소견 문항' }
    },
    admit: {
      name: '입원·수술',
      std: { m: 60, q: '입원·수술 문항' },
      simple: { n: true, q: '입원·수술 문항' }
    },
    treat: {
      name: '계속 7일 이상 치료·30일 이상 투약',
      std: { m: 60, q: '계속 7일 이상 치료·30일 이상 투약 문항' },
      simple: null                       /* 간편심사는 통원·투약을 묻지 않음 */
    },
    major: {
      name: '암·10대 중대질병',
      std: { m: 60, q: '10대 질병(암·백혈병·고혈압·협심증·심근경색·심장판막증·간경화·뇌졸중·당뇨·HIV) 문항' },
      simple: { m: 60, q: '암 등 중대질병 문항', list: true }
    }
  };

  const PROGS = [
    { id: 'std', name: '표준체', code: '3·1·5', sub: '정상 심사', n: null },
    { id: 's325', name: '간편심사', code: '3·2·5', sub: '유병자 기본형', n: 2 },
    { id: 's335', name: '간편심사', code: '3·3·5', sub: '3년형', n: 3 },
    { id: 's355', name: '간편심사', code: '3·5·5', sub: '경증형', n: 5 },
    { id: 's3105', name: '간편심사', code: '3·10·5', sub: '초경증형', n: 10 }
  ];

  let sit = 'exam';

  function baseDate() {
    return parseDate($('#tdBase').value) || today0();
  }

  function renderCuts() {
    const base = baseDate();
    const box = $('#tdCuts');
    box.innerHTML = CUTS.map((c) => {
      const d = addMonths(base, -c.m);
      return '<div class="cut' + (c.std ? ' std' : '') + '">' +
        '<span class="cut-k">' + c.label + '</span>' +
        '<b class="cut-v">' + fmtDot(d) + '</b>' +
        '<span class="cut-n">이 날부터</span>' +
      '</div>';
    }).join('');
  }

  function judge() {
    const base = baseDate();
    const hx = parseDate($('#tdHx').value);
    const el = $('#tdElapsed');
    const res = $('#tdResult');
    renderCuts();

    if (!hx) {
      el.textContent = '';
      el.className = 'td-elapsed';
      res.innerHTML = '<p class="td-wait">고객의 <b>치료일·진단일</b>을 넣으면 표준체·간편심사별 고지 대상 여부를 바로 판별합니다.</p>';
      return;
    }
    if (hx > base) {
      el.className = 'td-elapsed warn';
      el.innerHTML = '치료일이 기준일보다 뒤입니다. 기준일과 치료일을 다시 확인해 주세요.';
      res.innerHTML = '';
      return;
    }

    const s = SITS[sit];
    el.className = 'td-elapsed';
    el.innerHTML = fmtDot(hx) + ' → ' + fmtDot(base) + ' · <b>' + elapsedText(hx, base) + '</b> 경과';

    const rows = PROGS.map((p) => {
      const conf = p.id === 'std' ? s.std : s.simple;
      if (!conf) {
        return { p: p, state: 'na', win: '문항 없음', q: '간편심사 청약서는 통원·투약을 묻지 않습니다' };
      }
      const months = conf.n ? p.n * 12 : conf.m;
      const cut = addMonths(base, -months);
      const inWin = hx >= cut;
      const span = months % 12 === 0 ? (months / 12) + '년' : months + '개월';
      const win = span + ' 이내' + (inWin ? '' : '(기간 밖)') + ' · ' + fmtDot(cut) + ' 이후';
      let state = inWin ? 'yes' : 'no';
      if (inWin && conf.chk) state = 'chk';
      let q = conf.q;
      if (conf.list) q += ' · 질병 목록은 상품(5대·10대)별로 다름';
      if (conf.chk && inWin) q += ' · 질병확정진단까지 묻는 상품이면 대상';
      return { p: p, state: state, win: win, q: q, inWin: inWin };
    });

    const LBL = { yes: '고지 대상', no: '대상 아님', na: '문항 없음', chk: '상품 확인' };
    res.innerHTML = rows.map((r) =>
      '<div class="tdr ' + r.state + '">' +
        '<div class="tdr-l"><b>' + r.p.name + ' ' + r.p.code + '</b><span>' + r.p.sub + '</span></div>' +
        '<div class="tdr-m">' + esc(r.win) + '<em> · ' + esc(r.q) + '</em></div>' +
        '<div class="tchip ' + r.state + '">' + LBL[r.state] + '</div>' +
      '</div>'
    ).join('');
  }

  function initDisclose() {
    const base = $('#tdBase');
    base.value = fmtIso(today0());
    base.addEventListener('change', judge);
    base.addEventListener('input', judge);
    $('#tdToday').addEventListener('click', () => { base.value = fmtIso(today0()); judge(); });
    $('#tdHx').addEventListener('change', judge);
    $('#tdHx').addEventListener('input', judge);
    $$('#tdSits button').forEach((b) => {
      b.addEventListener('click', () => {
        sit = b.dataset.sit;
        $$('#tdSits button').forEach((x) => x.classList.toggle('on', x === b));
        judge();
      });
    });
    judge();
  }

  /* ══════════════════ 2) 실손 세대별 비교 ══════════════════ */
  const GENS = [
    {
      id: 'g1', name: '1세대 구실손', period: '~2009.9',
      rule: '급여·비급여 0%(손보) · 통원 5,000원 공제 · 생보는 20%'
    },
    {
      id: 'g2s', name: '2세대 표준형', period: '2009.10~2017.3',
      rule: '급여 20% · 비급여 20% · 통원 공제금과 20% 중 큰 금액', g: 0.20, nb: 0.20,
      flat: { c: 10000, h: 15000, g: 20000 }
    },
    {
      id: 'g2x', name: '2세대 선택형Ⅱ', period: '2009.10~2017.3',
      rule: '급여 10% · 비급여 20% · 통원 공제금과 급여10%+비급여20% 중 큰 금액', g: 0.10, nb: 0.20,
      flat: { c: 10000, h: 15000, g: 20000 }
    },
    {
      id: 'g3s', name: '3세대 표준형', period: '2017.4~2021.6',
      rule: '급여 20% · 비급여 20% · 3대 비급여 30%', g: 0.20, nb: 0.20,
      flat: { c: 10000, h: 15000, g: 20000 }
    },
    {
      id: 'g3x', name: '3세대 선택형Ⅱ', period: '2017.4~2021.6',
      rule: '급여 10% · 비급여 20% · 3대 비급여 30%', g: 0.10, nb: 0.20,
      flat: { c: 10000, h: 15000, g: 20000 }
    },
    {
      id: 'g4', name: '4세대', period: '2021.7~2026.5',
      rule: '급여 20% · 비급여 30% · 통원 최소공제 급여 1만(종합·상급 2만)/비급여 3만',
      min: { c: 10000, h: 10000, g: 20000 }
    },
    {
      id: 'g5s', name: '5세대 중증(특약1)', period: '2026.5.6~',
      rule: '급여 20% · 통원 Max[건보율 30·40·50%, 1만/2만] · 중증 비급여 30% · 통원 Max[30%, 3만]'
    },
    {
      id: 'g5n', name: '5세대 비중증(특약2)', period: '2026.5.6~',
      rule: '급여 20% · 통원 Max[건보율 30·40·50%, 1만/2만] · 비중증 비급여 50% · 통원 Max[50%, 5만] · 3대 비급여 제외'
    }
  ];

  let slKind = 'out';
  let slInst = 'c';

  const won = (n) => n.toLocaleString('ko-KR') + '원';
  const numOf = (el) => Number(String(el.value || '').replace(/\D/g, '')) || 0;

  /* 세대별 예상 공제액 — base 는 그 세대가 보상하는 의료비 합계 */
  function calcSil(g, kind, inst, pay, nb, nb3) {
    const tot = pay + nb + nb3;
    const third = nb3 > 0 ? Math.max(20000, nb3 * 0.30) : 0;   /* 3세대 3대 비급여 특약: 2만원과 30% 중 큰 금액 */
    let base = tot;
    let ded = 0;

    if (g.id === 'g1') {
      ded = kind === 'in' ? 0 : 5000;
    } else if (g.id === 'g2s' || g.id === 'g2x') {
      const rate = pay * g.g + (nb + nb3) * g.nb;
      ded = kind === 'in' ? rate : Math.max(g.flat[inst], rate);
    } else if (g.id === 'g3s' || g.id === 'g3x') {
      const rate = pay * g.g + nb * g.nb;
      ded = kind === 'in' ? rate + third : Math.max(g.flat[inst], rate) + third;
    } else if (g.id === 'g4') {
      const nbTot = nb + nb3;
      if (kind === 'in') {
        ded = pay * 0.20 + nbTot * 0.30;
      } else {
        const gPay = Math.max(g.min[inst], pay * 0.20);
        const nbPay = nbTot > 0 ? Math.max(30000, nbTot * 0.30) : 0;
        ded = gPay + nbPay;
      }
    } else {
      /* 5세대(2026.5.6~)
         급여: 입원 20% / 통원 Max[건보 본인부담률(의원 30·병원 40·종합·상급 50%), 20%, 1만(병·의원)·2만(종합·상급)]
         비급여: 중증 특약1 30%(통원 Max[30%, 3만]) / 비중증 특약2 50%(통원 Max[50%, 5만], 3대 비급여 제외) */
      const gRate = { c: 0.30, h: 0.40, g: 0.50 }[inst];
      const gMin = { c: 10000, h: 10000, g: 20000 }[inst];
      const gDed = kind === 'in' ? pay * 0.20 : Math.max(pay * gRate, pay * 0.20, gMin);

      const severe = g.id === 'g5s';
      const nbBase = severe ? nb + nb3 : nb;          /* 비중증은 3대 비급여(도수·충격파·주사) 보장 제외 */
      if (!severe) base = pay + nb;
      const nbRate = severe ? 0.30 : 0.50;
      const nbMin = severe ? 30000 : 50000;
      const nbDed = nbBase > 0 ? (kind === 'in' ? nbBase * nbRate : Math.max(nbBase * nbRate, nbMin)) : 0;

      ded = gDed + nbDed;
    }
    ded = Math.min(Math.round(ded), base);
    return { base: base, ded: ded, get: base - ded };
  }

  function renderSil() {
    const pay = numOf($('#slPay'));
    const nb = numOf($('#slNb'));
    const nb3 = numOf($('#slNb3'));
    const tot = pay + nb + nb3;

    $('#slTotal').textContent = won(tot);
    $('#slTotalInfo').textContent = slKind === 'in' ? '입원 · 공제는 정률만' :
      (slInst === 'c' ? '통원 · 의원(공제 1만원)' : slInst === 'h' ? '통원 · 병원(공제 1만5천원)' : '통원 · 종합·상급종합(공제 2만원)');

    const out = GENS.map((g) => Object.assign({ g: g }, calcSil(g, slKind, slInst, pay, nb, nb3)));
    const best = out.reduce((a, b) => (b.get > a.get ? b : a), out[0]);

    $('#slTable').innerHTML =
      '<div class="sil-head"><span>세대</span><span>공제 기준</span><span>예상 공제액</span><span>예상 수령액</span></div>' +
      out.map((r) => {
        const isBest = tot > 0 && r.get === best.get;
        return '<div class="sil-row' + (isBest ? ' best' : '') + '">' +
          '<div class="sr-name"><b>' + r.g.name + '</b><span>' + r.g.period + '</span></div>' +
          '<div class="sr-rule">' + esc(r.g.rule) + '</div>' +
          '<div class="sr-ded"><span class="lb">공제</span>' + won(r.ded) + '</div>' +
          '<div class="sr-get">' + (isBest ? '<span class="tag">가장 많이</span>' : '') + '<b>' + won(r.get) + '</b></div>' +
        '</div>';
      }).join('');

    $('#slBest').textContent = tot > 0 ? '최대 ' + best.g.name + ' ' + won(best.get) : '진료비를 넣어 주세요';
  }

  function initSilson() {
    $$('#slKind button').forEach((b) => b.addEventListener('click', () => {
      slKind = b.dataset.v;
      $$('#slKind button').forEach((x) => x.classList.toggle('on', x === b));
      renderSil();
    }));
    $$('#slInst button').forEach((b) => b.addEventListener('click', () => {
      slInst = b.dataset.v;
      $$('#slInst button').forEach((x) => x.classList.toggle('on', x === b));
      renderSil();
    }));
    ['#slPay', '#slNb', '#slNb3'].forEach((sel) => {
      const el = $(sel);
      el.addEventListener('input', () => {
        const d = el.value.replace(/\D/g, '');
        el.value = d ? Number(d).toLocaleString('ko-KR') : '';
        renderSil();
      });
    });
    renderSil();
  }

  /* ══════════════════ 3) 카톡 안내 멘트 ══════════════════ */
  const MSGS = [
    {
      id: 'admit', icon: '🏥', title: '입원·수술 청구', when: '퇴원 후',
      text:
        '안녕하세요, 고객님. 입원하셨던 건으로 보험금 청구를 도와드리려고 연락드렸습니다.\n\n' +
        '퇴원하신 뒤에 아래 서류를 준비해 주시면 제가 청구까지 진행하겠습니다.\n' +
        '- 진단서 또는 입퇴원확인서\n' +
        '- 진료비 영수증과 세부내역서\n' +
        '- 수술확인서 (수술받으신 경우)\n' +
        '- 통장 사본이나 계좌번호\n\n' +
        '청구서는 제가 준비해서 보내 드릴게요. 서류는 사진으로 찍어 카톡에 보내 주셔도 됩니다. 글씨가 잘 보이게 한 장씩 찍어 주시면 좋습니다.'
    },
    {
      id: 'visit', icon: '💊', title: '단순 통원 실손', when: '외래·약국',
      text:
        '안녕하세요, 고객님. 병원 다녀오셨다고 하셔서 청구 안내드립니다.\n\n' +
        '통원은 아래 세 가지만 있으면 됩니다.\n' +
        '- 진료비 영수증\n' +
        '- 진료비 세부내역서\n' +
        '- 약국 영수증 (약 처방을 받으셨다면)\n\n' +
        '세부내역서는 병원 원무과에서 바로 떼어 주니, 나가시기 전에 말씀하시면 한 번에 받으실 수 있습니다.\n' +
        '사진으로 보내 주시면 제가 바로 접수하겠습니다.'
    },
    {
      id: 'fracture', icon: '🦴', title: '골절 청구', when: '상해',
      text:
        '안녕하세요, 고객님. 골절로 다치셨다니 많이 놀라셨겠습니다.\n\n' +
        '골절은 진단비와 치료비를 함께 청구할 수 있어서 서류를 조금 더 챙기셔야 합니다.\n' +
        '- 진단서 (다친 부위와 골절 코드가 꼭 들어가야 합니다)\n' +
        '- 진료비 영수증과 세부내역서\n' +
        '- 방사선(X-ray) 판독 결과지\n' +
        '- 통장 사본\n\n' +
        '깁스나 수술을 하셨다면 그 내용도 진단서에 적혀 있어야 하니 병원에 미리 말씀해 주세요.\n' +
        '서류가 나오는 대로 사진 보내 주시면 제가 확인해서 청구하겠습니다.'
    },
    {
      id: 'cancer', icon: '🎗️', title: '암·조직검사 청구', when: '진단 후',
      text:
        '안녕하세요, 고객님. 조직검사 결과가 나왔다고 하셔서 연락드렸습니다.\n\n' +
        '결과에 따라 청구할 수 있는 담보가 달라져서, 먼저 아래 서류를 봐야 합니다.\n' +
        '- 진단서 또는 병리조직검사 결과지\n' +
        '- 진료비 영수증과 세부내역서\n' +
        '- 통장 사본\n\n' +
        '결과지를 사진으로 보내 주시면 어떤 담보로 얼마나 청구할 수 있는지 제가 먼저 계산해서 알려드리겠습니다.\n' +
        '많이 걱정되시겠지만 청구는 제가 꼼꼼히 챙기겠습니다.'
    },
    {
      id: 'daily', icon: '🚗', title: '일배책 사고 접수', when: '사고 당일',
      text:
        '안녕하세요, 고객님. 일상생활배상책임(일배책) 사고 접수 안내드립니다.\n\n' +
        '사고는 시간이 지날수록 처리가 어려워지니 오늘 안에 접수를 해 두시는 게 좋습니다.\n' +
        '- 사고 경위서 (언제, 어디서, 어떻게 다치게 하셨는지)\n' +
        '- 상대방 피해를 확인할 수 있는 서류 (진단서·견적서·영수증 등)\n' +
        '- 현장 사진이나 블랙박스 영상\n\n' +
        '먼저 보험사 콜센터에 사고 접수를 해 주시고, 접수번호를 저에게 알려 주세요. 그 뒤 처리는 제가 맡겠습니다.'
    },
    {
      id: 'exclusion', icon: '⚠️', title: '면책·감액 안내', when: '청구 전',
      text:
        '안녕하세요, 고객님. 청구 건을 확인하다가 미리 말씀드릴 부분이 있어서 연락드렸습니다.\n\n' +
        '이번 건은 가입하신 상품의 면책·감액 조항이 적용될 수 있습니다.\n' +
        '- 사고일 기준 가입 경과 기간에 따라 일부만 지급되는 경우\n' +
        '- 자기부담금이나 공제금이 빠지는 경우\n' +
        '- 약관에서 보장하지 않는 치료 항목이 있는 경우\n\n' +
        '정확한 금액은 보험사 심사 후에 정해지지만, 예상 금액은 제가 미리 계산해서 알려드리겠습니다.\n' +
        '이해가 안 되시는 부분은 편하게 물어봐 주세요.'
    },
    {
      id: 'history', icon: '📄', title: '과거 병력·건보공단 내역 요청', when: '가입 심사',
      text:
        '안녕하세요, 고객님. 가입 심사 때 확인이 필요한 서류가 있어 연락드렸습니다.\n\n' +
        '최근 진료 이력을 확인해야 해서 아래 두 가지를 부탁드립니다.\n' +
        '- 국민건강보험공단 진료 내역 (정부24 또는 The건강보험 앱에서 발급)\n' +
        '- 해당 병원 진료기록부나 진단서\n\n' +
        '건강보험공단 내역은 본인만 발급받으실 수 있어서 직접 하셔야 합니다.\n' +
        '발급이 어려우시면 방법을 하나씩 알려드릴 테니 편하게 말씀해 주세요.'
    },
    {
      id: 'delegate', icon: '✍️', title: '청구 위임·신분증 요청', when: '대리 청구',
      text:
        '안녕하세요, 고객님. 제가 대신 청구를 진행하려면 아래 두 가지가 필요합니다.\n\n' +
        '- 신분증 사본 (주민등록증 또는 운전면허증)\n' +
        '- 보험금 청구 위임장 (제가 보내 드리는 양식에 서명해 주시면 됩니다)\n\n' +
        '위임장은 카톡으로 보내 드릴게요. 서명해서 사진으로 회신해 주시면 접수부터 지급까지 제가 맡아서 진행하겠습니다.'
    }
  ];

  const MSG_KEY = (id) => 'tool.msg.' + id;
  const stored = (id) => { try { return localStorage.getItem(MSG_KEY(id)); } catch (e) { return null; } };
  const store = (id, v) => { try { localStorage.setItem(MSG_KEY(id), v); } catch (e) {} };

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function renderMsgs() {
    $('#msgList').innerHTML = MSGS.map((m) =>
      '<div class="msg-item" data-id="' + m.id + '">' +
        '<div class="msg-top"><h3>' + m.icon + ' ' + esc(m.title) + '</h3><span class="msg-when">' + esc(m.when) + '</span></div>' +
        '<textarea rows="6" aria-label="' + esc(m.title) + ' 멘트">' + esc(stored(m.id) || m.text) + '</textarea>' +
        '<div class="msg-foot">' +
          '<button type="button" class="msg-copy">카톡 멘트 복사</button>' +
          '<button type="button" class="msg-reset" title="처음 문구로 되돌리기">되돌리기</button>' +
        '</div>' +
      '</div>'
    ).join('');
  }

  function initMsgs() {
    renderMsgs();
    autosizeMsgs();
    window.addEventListener('resize', () => { if (!$('#tool-kakao').hidden) autosizeMsgs(); });
    const box = $('#msgList');

    box.addEventListener('input', (e) => {
      const ta = e.target.closest('textarea');
      if (!ta) return;
      autosize(ta);
      const id = ta.closest('.msg-item').dataset.id;
      const def = MSGS.filter((m) => m.id === id)[0];
      if (ta.value === def.text) { try { localStorage.removeItem(MSG_KEY(id)); } catch (err) {} }
      else store(id, ta.value);
    });

    box.addEventListener('click', (e) => {
      const item = e.target.closest('.msg-item');
      if (!item) return;
      const id = item.dataset.id;
      const btn = e.target.closest('.msg-copy');
      if (btn) {
        const ta = item.querySelector('textarea');
        copyText(ta.value).then((ok) => {
          if (!ok) { if (window.PORTAL_TOAST) window.PORTAL_TOAST('복사하지 못했습니다', '문구를 길게 눌러 직접 복사해 주세요'); return; }
          btn.classList.add('done');
          btn.textContent = '복사됨 ✓';
          setTimeout(() => { btn.classList.remove('done'); btn.textContent = '카톡 멘트 복사'; }, 1800);
        });
        return;
      }
      const rst = e.target.closest('.msg-reset');
      if (rst) {
        const def = MSGS.filter((m) => m.id === id)[0];
        const ta = item.querySelector('textarea');
        ta.value = def.text;
        autosize(ta);
        try { localStorage.removeItem(MSG_KEY(id)); } catch (err) {}
        const cb = item.querySelector('.msg-copy');
        cb.classList.remove('done');
        cb.textContent = '카톡 멘트 복사';
        if (window.PORTAL_TOAST) window.PORTAL_TOAST('처음 문구로 되돌렸습니다', def.title);
      }
    });
  }

  /* ---------------- 도구 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function boot() {
    if (!$('#view-tools')) return;
    $$('#view-tools .tool-tab').forEach((b) => b.addEventListener('click', () => showPanel(b.dataset.panel)));
    initDisclose();
    initSilson();
    initMsgs();
    showPanel('disclose');
  }

  window.PORTAL_TOOLS = { show: showPanel };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
