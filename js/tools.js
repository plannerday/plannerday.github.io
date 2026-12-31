/* 상담 도구 — 고지의무 날짜 계산기 · 실손 세대별 예상 환급 비교 · 진단코드 함정·분쟁 · 고객 카톡 안내 멘트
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
    ['disclose', 'insage', 'silson', 'pitfall', 'surgery', 'pdf', 'kakao', 'yearend', 'newyear', 'issue', 'qa', 'dcheck'].forEach((k) => {
      const p = $('#tool-' + k);
      if (p) p.hidden = k !== id;
    });
    if (now && id === 'kakao') autosizeMsgs();
    if (now && id === 'qa') autosizeQa();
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

  /* ══════════════════ 1-1) 보험나이·상령일 계산기 ══════════════════
     표준약관(생명보험 제21조·질병상해보험 제23조): 계약일 현재 만 나이에서
     6개월 미만 끝수는 버리고, 6개월 이상은 1년으로 계산합니다.
     상령일 = 생일 + 6개월(그 달에 같은 날이 없으면 말일). */
  const IA_WD = ['일', '월', '화', '수', '목', '금', '토'];
  const iaYmd = (d) => d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + IA_WD[d.getDay()] + ')';
  const iaMd = (d) => (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  const iaYmdShort = (d) => d.getFullYear() + '.' + p2(d.getMonth() + 1) + '.' + p2(d.getDate());
  const iaDiff = (from, to) => Math.round((new Date(to.getFullYear(), to.getMonth(), to.getDate()) - new Date(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000);

  /* 생일 + 6개월 · 그 달에 같은 날짜가 없으면 말일 */
  function iaAdd6(d) {
    const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    const t = new Date(y, m + 6, 1);
    const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    return new Date(t.getFullYear(), t.getMonth(), Math.min(day, last));
  }
  /* 2월 29일생은 평년에 3월 1일을 생일로 봅니다 */
  function iaBirthdayIn(year, bm, bd) {
    if (bm === 2 && bd === 29 && new Date(year, 1, 29).getMonth() !== 1) return new Date(year, 2, 1);
    return new Date(year, bm - 1, bd);
  }
  function iaState(birth, base) {
    const by = birth.getFullYear(), bm = birth.getMonth() + 1, bd = birth.getDate();
    const thisB = iaBirthdayIn(base.getFullYear(), bm, bd);
    const passed = base >= thisB;
    const man = base.getFullYear() - by - (passed ? 0 : 1);
    const lastB = passed ? thisB : iaBirthdayIn(base.getFullYear() - 1, bm, bd);
    const cycleSang = iaAdd6(lastB);
    const bumped = base >= cycleSang;
    const ins = man + (bumped ? 1 : 0);
    const nextCycleB = iaBirthdayIn(passed ? base.getFullYear() + 1 : base.getFullYear(), bm, bd);
    let target, isToday = false, nextLater = null;
    if (base < cycleSang) {
      target = cycleSang;
    } else if (base.getTime() === cycleSang.getTime()) {
      target = cycleSang;
      isToday = true;
      nextLater = iaAdd6(nextCycleB);
    } else {
      target = iaAdd6(nextCycleB);
    }
    const last = new Date(target.getFullYear(), target.getMonth(), target.getDate() - 1);
    return {
      man: man, ins: ins, bumped: bumped, target: target, last: last,
      days: iaDiff(base, target), isToday: isToday, nextLater: nextLater,
      nextLaterDays: nextLater ? iaDiff(base, nextLater) : null,
      clamped: target.getDate() !== bd && !(bm === 2 && bd === 29),
      feb29: bm === 2 && bd === 29
    };
  }

  function iaBuildMsg(st) {
    if (st.isToday) {
      const ln = new Date(st.nextLater.getFullYear(), st.nextLater.getMonth(), st.nextLater.getDate() - 1);
      return '고객님, 오늘(' + iaMd(st.target) + ')이 상령일이라 알려드려요.\n\n' +
        '오늘부터 보험나이가 ' + st.ins + '세로 한 살 올라갔어요. 같은 보장이라도 보험료가 조금 달라질 수 있어요.\n\n' +
        '다음 상령일은 ' + iaMd(st.nextLater) + '이고, ' + iaMd(ln) + '까지는 지금 나이 기준으로 가입할 수 있어요.\n\n' +
        '궁금하신 점 있으시면 편하게 말씀 주세요.';
    }
    const md = iaMd(st.target), lastMd = iaMd(st.last);
    const when = st.days === 1 ? '내일(' + md + ')' : md;
    return '고객님, ' + when + '이 상령일이라 미리 알려드려요.\n\n' +
      '상령일이 지나면 보험나이가 ' + st.ins + '세에서 ' + (st.ins + 1) + '세로 한 살 올라가요. ' +
      '보험료가 오르기 전 마지막 날은 ' + lastMd + '이에요.\n\n' +
      '가입 예정이거나 궁금하신 점 있으시면 편하게 말씀 주세요. 제가 확인해서 알려드릴게요.';
  }

  function renderInsage() {
    const bEl = $('#iaBirth'), baseEl = $('#iaBase');
    if (!bEl || !baseEl) return;
    const birth = parseDate(bEl.value);
    const base = parseDate(baseEl.value) || today0();
    const wait = $('#iaWait'), res = $('#iaResult'), chip = $('#iaChip');
    const msg = $('#iaMsg'), copy = $('#iaCopy'), note = $('#iaNote'), tile = $('#iaDdayTile');
    function empty(txt) {
      wait.hidden = false; wait.textContent = txt; res.hidden = true;
      chip.textContent = '생년월일을 입력하세요';
      msg.value = ''; copy.disabled = true; note.hidden = true; note.innerHTML = '';
    }
    if (!birth) { empty('생년월일을 입력하면 만 나이와 보험나이, 다음 상령일까지 남은 날을 바로 계산해 드립니다.'); return; }
    if (birth > base) { empty('생년월일이 기준일보다 늦습니다. 기준일을 생년월일 이후로 맞춰 주세요.'); return; }

    const st = iaState(birth, base);
    wait.hidden = true; res.hidden = false; note.innerHTML = '';
    $('#iaMan').textContent = st.man + '세';
    const thisB = iaBirthdayIn(base.getFullYear(), birth.getMonth() + 1, birth.getDate());
    $('#iaManSub').textContent = '생일 ' + (birth.getMonth() + 1) + '월 ' + birth.getDate() + '일 · ' + (base >= thisB ? '생일 지남' : '생일 전');
    $('#iaIns').textContent = st.ins + '세';
    $('#iaInsSub').textContent = st.bumped ? '만 나이 + 1' : '만 나이와 같음';
    $('#iaDday').textContent = st.days === 0 ? 'D-DAY' : 'D-' + st.days;
    $('#iaDdaySub').textContent = iaYmdShort(st.target);
    tile.classList.toggle('hot', st.days === 0 || st.days <= 7);

    if (st.isToday) {
      const ln = new Date(st.nextLater.getFullYear(), st.nextLater.getMonth(), st.nextLater.getDate() - 1);
      $('#iaNextDate').innerHTML = esc(iaYmd(st.nextLater)) + ' <em>D-' + st.nextLaterDays + '</em>';
      $('#iaLastDate').innerHTML = esc(iaYmd(ln)) + ' <em>D-' + (st.nextLaterDays - 1) + '</em>';
      note.innerHTML = '오늘이 상령일이라 보험나이가 <b>' + st.ins + '세</b>로 올라갔어요. 위 날짜는 내년 상령일이고, 그 전날까지는 지금 나이 기준으로 가입할 수 있어요.';
    } else {
      $('#iaNextDate').innerHTML = esc(iaYmd(st.target)) + ' <em>D-' + st.days + '</em>';
      const left = st.days - 1;
      $('#iaLastDate').innerHTML = esc(iaYmd(st.last)) + ' <em>' + (left === 0 ? '오늘' : 'D-' + left) + '</em>';
      if (st.feb29) {
        note.innerHTML = '2월 29일생은 평년에 3월 1일을 생일로 보고 계산했습니다. 보험사 화면에 따라 하루 이틀 다를 수 있어요.';
      } else if (st.clamped) {
        note.innerHTML = '생일이 ' + (birth.getMonth() + 1) + '월 ' + birth.getDate() + '일이라 6개월 뒤 같은 날짜가 없는 달은 말일을 상령일로 계산했습니다. 보험사 청약 화면에 따라 하루 이틀 다를 수 있어요.';
      }
    }
    note.hidden = !note.innerHTML;
    chip.textContent = st.ins + '세 · ' + (st.isToday ? '오늘 상령일' : 'D-' + st.days);
    msg.value = iaBuildMsg(st);
    autosize(msg);
    copy.disabled = false;
  }

  function initInsage() {
    const bEl = $('#iaBirth'), baseEl = $('#iaBase');
    if (!bEl || !baseEl) return;
    baseEl.value = fmtIso(today0());
    bEl.addEventListener('change', renderInsage);
    bEl.addEventListener('input', renderInsage);
    baseEl.addEventListener('change', renderInsage);
    baseEl.addEventListener('input', renderInsage);
    $('#iaToday').addEventListener('click', () => { baseEl.value = fmtIso(today0()); renderInsage(); });
    $('#iaCopy').addEventListener('click', () => {
      const text = ($('#iaMsg').value || '').trim();
      if (!text) return;
      copyText(text).then((ok) => copyFlash($('#iaCopy'), ok, '복사됨 ✓', '카톡 문구 복사', '상령일 카톡 문구를 복사했습니다', '카톡에 붙여넣어 보내세요'));
    });
    renderInsage();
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

  /* ══════════════════ 3) 진단코드 함정·분쟁 ══════════════════ */
  const PF_CATS = { cancer: '암·유사암', brain: '뇌혈관', heart: '심장', surg: '수술·의증' };

  const PITFALLS = [
    {
      id: 'polyp', cat: 'cancer', tag: 'D12 · D13',
      title: '대장·위 용종·선종 — 병리지에 ‘고등급 이형성증’이 있으면',
      lead: '진단서는 양성(D12)인데 병리지에 고등급 이형성증·상피내암·유암종이 있으면 유사암 청구를 다퉈 볼 수 있습니다.',
      trap: '진단서 상병코드가 D12(대장 양성신생물)·D13(위 등 소화계통 양성신생물)이어도, 병리조직검사결과지에 High-grade dysplasia(고등급 이형성증, 흔히 ‘하이그레이드’), Carcinoma in situ(상피내암), 유암종(NET) 문구가 있으면 제자리암(유사암) 청구를 검토할 수 있습니다. 반대로 ‘저등급 이형성증’·‘증식성 용종’만 적혀 있으면 유사암은 어렵고 실손·수술비만 남습니다. 단순 조직생검(Biopsy)만 한 경우는 약관상 수술에서 빠져 수술비가 면책되므로, 폴립절제술·EMR·ESD처럼 실제로 절제했는지 수술기록으로 확인해야 합니다.',
      docs: ['병리조직검사결과지(이형성 등급·유암종 문구)', '진단서(D12·D13)', '수술·시술확인서(폴립절제·EMR·ESD)', '내시경 결과지', '진료비 세부내역서'],
      say: '조직검사 결과지를 먼저 보고 싶습니다. 고등급 이형성증이나 상피내암 문구가 있으면 유사암으로 청구할 수 있는지 확인해 드릴게요. 용종을 떼어낸 방식도 함께 봐야 합니다.',
      keys: 'D12 D13 대장 위 용종 선종 폴립 하이그레이드 high-grade dysplasia 이형성증 점막내암 상피내암 carcinoma situ 유암종 NET 신경내분비 EMR ESD 생검 biopsy 조직검사 절제'
    },
    {
      id: 'instiu', cat: 'cancer', tag: 'D00~D09 · D37~D48',
      title: '제자리암·경계성종양 — ‘암’인데 유사암(10~20%)으로 지급',
      lead: '점막 침윤 깊이와 병리 등급, 가입연도 약관에 따라 일반암과 유사암이 갈립니다.',
      trap: '제자리암(D00~D09)과 경계성종양(D37~D48)은 일반암 담보가 아니라 유사암 담보(가입금액의 10~20%)로 지급되는 상품이 많습니다. 위·대장 점막내암은 점막층에만 머문 상피내암인지 점막하까지 침윤했는지로 일반암과 제자리암이 갈리고, 직장 신경내분비종양(NET)은 분화도가 G1이면 D37.5(직장의 행동양식 불명 신생물)로 잡혀 경계성, G2·G3이거나 전이가 있으면 C계열 악성으로 잡힙니다. 2019년 전후로 유사암 지급률·재진단 조건이 개정돼 가입연도 약관 확인이 필수입니다.',
      docs: ['병리조직검사결과지(침윤 깊이·분화도)', '진단서(D00~D09·D37~D48)', '가입연도 약관(유사암 지급률·정의)', '수술확인서', '내시경·영상 판독지'],
      say: '지금 코드는 제자리암 쪽이라 일반암이 아니라 유사암으로 지급될 가능성이 큽니다. 가입하신 시기 약관의 유사암 지급률을 같이 확인해서 예상 금액을 계산해 드릴게요.',
      keys: 'D00 D01 D05 D06 D09 D37 D48 D37.5 제자리암 상피내암 경계성종양 유사암 점막내암 점막하 침윤 NET 신경내분비 직장 분화도'
    },
    {
      id: 'thyroid', cat: 'cancer', tag: 'C73 · C44',
      title: '갑상선암·기타피부암 — 유사암인데 림프절 전이가 있으면',
      lead: '원발부위 기준 약관인지에 따라 림프절 전이(C77) 동반 시 일반암 인정이 갈립니다.',
      trap: '갑상선암(C73)과 기타 피부암(C44)은 일반암이 아닌 유사암으로 분류돼 일부만 지급되는 상품이 많습니다. 림프절 전이(C77)가 확인되면 가입 시기 약관에 따라 원발부위 기준으로 일반암을 인정하는 상품과, 전이 여부와 상관없이 원발부위(갑상선·피부) 기준으로 유사암 처리하는 상품이 갈립니다. 악성 흑색종은 C43으로 C44에 들어가지 않고 일반암으로 처리되는 점도 함께 확인하세요.',
      docs: ['병리조직검사결과지(조직형·전이 여부)', '진단서(C73·C44)', '림프절 초음파·CT·PET 판독지', '수술확인서(갑상선 절제·림프절 곽청)', '가입연도 약관(원발부위 기준)'],
      say: '갑상선암은 상품에 따라 일반암이 아니라 유사암으로 지급됩니다. 림프절 전이가 있었는지에 따라 결과가 달라지니 병리지와 영상 판독지를 같이 확인해 볼게요.',
      keys: 'C73 C44 C77 C43 갑상선 갑상선암 피부암 기타피부암 흑색종 림프절 전이 원발부위 유사암'
    },
    {
      id: 'brain', cat: 'brain', tag: 'I60~I69 · G45',
      title: '뇌혈관질환 vs 뇌졸중 — I67·I69·G45는 뇌졸중 담보에서 빠진다',
      lead: '같은 뇌혈관 질환이라도 담보 정의에 따라 지급되는 특약이 다릅니다.',
      trap: 'I63(뇌경색)은 뇌졸중·뇌혈관질환 담보에 모두 해당하지만, I65~I66(뇌전동맥 폐쇄·협착), I67(기타 뇌혈관질환), I69(뇌혈관질환 후유증)은 뇌졸중 담보에서 빠지고 뇌혈관질환 담보로만 청구되는 경우가 많습니다. 뇌출혈 담보는 I60~I62만 해당합니다. G45(일과성 뇌허혈발작·TIA)는 구 약관에서 제외하고 신 약관에서 뇌혈관질환에 포함하는 상품이 있어 가입연도 확인이 필수입니다. 진단서에 I63과 I67·I69가 함께 적히면 주 진단코드가 무엇인지 먼저 보세요.',
      docs: ['진단서(주 진단코드 확인)', '뇌 MRI·MRA·CT 판독지', '입퇴원확인서', '가입연도 약관(뇌졸중·뇌혈관질환 정의)', '초진기록지'],
      say: '진단서에 적힌 코드가 뇌졸중 담보에 해당하는지부터 보겠습니다. 같은 뇌혈관 질환이라도 I67이나 I69는 뇌졸중 담보에서는 빠지는 경우가 있어요.',
      keys: 'I60 I61 I62 I63 I65 I66 I67 I69 G45 뇌혈관 뇌졸중 뇌출혈 뇌경색 TIA 일과성 뇌허혈 후유증 협착 폐쇄'
    },
    {
      id: 'heart', cat: 'heart', tag: 'I20~I25 · I21',
      title: '허혈성심장질환 vs 급성심근경색 — 협심증(I20)은 급성심근경색 담보 면책',
      lead: 'I25.2(오래된 심근경색)도 급성심근경색 진단비는 인정되지 않는 경우가 많습니다.',
      trap: 'I20(협심증, 변이형 협심증 포함)과 I25(만성 허혈심장병)는 허혈성심장질환 담보에는 해당하지만 급성심근경색 담보에서는 빠집니다. 급성심근경색 담보는 I21(급성심근경색)이 기준이고, I22(재발성)·I23(합병증)·I24(기타)는 약관에 따라 갈립니다. I25.2(오래된 심근경색)는 지나간 심근경색이라 급성심근경색 진단비를 받기 어려워 분쟁이 잦습니다. 스텐트 삽입·관상동맥 우회술은 1~5종 수술비 해당 여부를 따로 봐야 합니다.',
      docs: ['진단서(I20·I21·I25 구분)', '관상동맥 조영술·CT 판독지', '심전도·심근효소 검사지', '시술·수술확인서(스텐트·우회술)', '가입연도 약관'],
      say: '협심증으로 진단받으셨으면 허혈성심장질환 담보는 되지만 급성심근경색 담보는 안 되는 경우가 많습니다. 진단서 코드와 시술 기록을 함께 확인해 볼게요.',
      keys: 'I20 I21 I22 I23 I24 I25 I25.2 협심증 심근경색 급성심근경색 허혈성심장 스텐트 관상동맥 협착'
    },
    {
      id: 'ruleout', cat: 'surg', tag: 'R/O · 의증',
      title: '‘임상적 추정(의증, R/O)’ 진단서 — 진단비 거절 1순위',
      lead: '확진 전 진단서로 청구하면 진단비가 거절됩니다.',
      trap: '진단서에 최종확진이 아니라 임상적 추정, 의증, R/O(rule out)로 적히면 진단비는 지급 거절되는 경우가 대부분입니다. 확진 전에는 진단비를 넣지 말고 조직검사·영상검사 결과로 확진이 나온 뒤 최종 진단서를 다시 떼는 편이 안전합니다. 진단서에 확진으로 적혀 있어도 병리지 코드가 다르면 보험사가 병리지를 기준으로 심사하므로 두 서류의 코드가 같은지 대조해야 합니다.',
      docs: ['최종 진단서(확진)', '병리조직검사결과지', '영상 판독지', '초진·경과 기록지'],
      say: '진단서에 의증으로 적혀 있으면 지금 넣으면 거절될 수 있습니다. 확진이 나온 뒤 진단서를 다시 떼서 넣는 게 좋아요. 그때까지 필요한 검사 결과지를 모아 두시면 제가 정리하겠습니다.',
      keys: '의증 추정 R/O rule out 임상적 추정 확진 진단서 거절 부지급'
    },
    {
      id: 'surgery5', cat: 'surg', tag: '1~5종 · N대',
      title: '내시경 용종절제·치핵·관절경 — 1~5종과 N대 수술비 기준이 다르다',
      lead: '같은 시술도 상품·약관에 따라 종수와 해당 여부가 갈립니다.',
      trap: '생보 1~5종 수술분류표(구 1~3종 포함)와 손보 N대 질병수술비는 같은 시술도 종수와 해당 여부가 다릅니다. 내시경 용종절제(EMR·ESD), 치핵 수술, 관절 내시경, 백내장 수술 등은 상품별 N대 질환 목록에 들어 있는지, 1~5종 몇 종으로 분류되는지가 갈립니다. 약관의 수술의 정의에서 흡인·천자·신경차단술·도수치료·물리치료는 수술에서 빠지므로, 시술 이름이 아니라 실제 처치 내용으로 판단해야 합니다.',
      docs: ['수술·시술확인서(처치명 기재)', '진단서', '1~5종 수술분류표·N대 질병수술비 약관', '진료비 세부내역서'],
      say: '같은 용종절제라도 상품에 따라 1~5종에 걸리기도 하고 N대에 걸리기도 합니다. 가입하신 증권과 수술분류표를 보고 어느 쪽으로 청구할지 정해 드릴게요.',
      keys: '1~5종 1종 2종 3종 5종 N대 수술 수술비 용종절제 EMR ESD 치핵 내시경 관절경 백내장 흡인 천자 신경차단 수술의 정의'
    },
    {
      id: 'metastasis', cat: 'cancer', tag: 'C77~C80',
      title: '재진단암·전이암 — 원발부위 기준 특약이면 면책',
      lead: '최초 진단 1회만 지급하는 특약이면 전이암은 나오지 않습니다.',
      trap: '최초 암 진단 뒤 다른 부위에 전이암(C77~C80)이 생겼을 때, 원발부위 기준 특약(최초 진단 1회만 지급)이면 재진단암 담보가 나오지 않습니다. 전이·재발을 포함하는 특약이거나 원발부위가 다르게 인정되면 지급됩니다. C80(부위 불명)은 원발부위를 특정하기 어려워 심사가 길어지고 원발부위 확인서류를 요구하는 경우가 많습니다.',
      docs: ['최초 암 진단서·병리지(원발부위)', '전이 부위 조직검사·영상 판독지', '재진단암 특약 약관(원발부위 기준 여부)', '진료기록지'],
      say: '전이암은 가입하신 재진단암 특약이 원발부위 기준인지에 따라 결과가 달라집니다. 처음 암 진단서와 이번 병리지를 같이 놓고 확인해 볼게요.',
      keys: 'C77 C78 C79 C80 전이암 재진단암 재발 원발부위 전이'
    },
    {
      id: 'corn', cat: 'surg', tag: 'L84 · B07',
      title: '티눈·사마귀 질병수술비 — 냉동·레이저·소작은 수술 아님',
      lead: '한때 지급되던 냉동치료가 약관 개정·면책 판례로 거절되는 대표 분쟁 항목입니다.',
      trap: '티눈(L84)·사마귀(B07)로 냉동치료·레이저·소작을 받고 질병수술비를 청구하던 관행이 있었지만, 약관이 수술의 정의를 ‘흡인·천자·신경차단 등 제외, 절단·절제 등’으로 좁히고 면책 조항을 둔 뒤로는 지급 거절이 늘었습니다. 법원 판단도 사안마다 갈려서, 절제·적출처럼 조직을 제거했는지, 그 시술이 사회통념상 수술에 해당하는지가 쟁점이 됩니다. 같은 처치를 받아도 가입 시기·약관에 따라 결과가 달라지므로, 지금은 청구 전에 수술확인서의 실제 처치명(절제술인지 냉동·소작·레이저인지)과 가입 당시 약관을 먼저 대조해야 합니다.',
      docs: ['수술확인서(절제 vs 냉동·소작·레이저 구분)', '진단서(L84·B07)', '가입 당시 약관(수술 정의·면책 특약)', '진료비 세부내역서'],
      say: '티눈·사마귀는 냉동이나 레이저로만 하면 수술비가 안 나오는 상품이 많습니다. 절제를 했는지, 가입하신 약관이 어떤지 먼저 확인하고 청구 여부를 정할게요.',
      keys: 'L84 B07 티눈 사마귀 굳은살 냉동 레이저 소작 질병수술비 수술의 정의 면책 판례 절제'
    },
    {
      id: 'mammotome', cat: 'surg', tag: 'D24 · 맘모톰',
      title: '맘모톰(진공보조 유방병변절제) — 수술비·입원 필요성 다툼',
      lead: '절제술이지만 생검으로 분류되면 수술비가 거절되고, 실손도 통원 처리되는 경우가 많습니다.',
      trap: '유방 양성병변(D24)을 맘모톰(진공보조 생검·절제 시스템)으로 제거하면 1~5종·N대 수술비 청구를 시도하게 되는데, 약관이 진공보조 생검을 흡인·천자·생검으로 보아 수술에서 제외하는 상품이 많아 거절 다툼이 생깁니다. 실손은 입원이 아니라 통원으로 처리되는 경우가 많고, 하루 입원 후 시술받은 건은 입원 필요성을 두고 심사에서 다툼이 잦습니다(입원 필요성은 진단서·간호기록으로 의학적 필요성을 따집니다). 시술명·마취·조직 제거 범위를 수술확인서에서 확인하세요.',
      docs: ['수술·시술확인서(진공보조 절제·마취 기재)', '병리조직검사결과지(D24 등)', '입퇴원확인서·간호기록(입원 필요성)', '가입 약관(수술의 정의)', '진료비 세부내역서'],
      say: '맘모톰은 상품에 따라 수술비가 되기도 하고 생검으로 봐서 안 되기도 합니다. 수술확인서와 약관을 먼저 확인하고, 입원이 아니어도 실손으로 청구할 수 있는 부분을 챙겨 드릴게요.',
      keys: 'D24 맘모톰 mammotome 진공보조 유방 양성병변 섬유선종 생검 절제 입원 필요성 통원 실손'
    },
    {
      id: 'cataract', cat: 'surg', tag: 'H25 · 다초점',
      title: '백내장 다초점·난시교정 렌즈 — 비급여 렌즈값과 입원 필요성',
      lead: '수술비는 3종으로 잡히는 상품이 많고, 렌즈 차액은 비급여로 실손에서 공제됩니다.',
      trap: '백내장(H25) 수술은 1~5종 분류표에서 3종(수정체 적출)으로 잡히는 상품이 많아, 수술비는 약관의 종수·지급액을 확인해야 합니다. 다초점·난시교정(토릭) 렌즈를 고르면 급여 인공수정체와의 차액이 비급여로 잡혀 실손에서 자기부담률(4세대 30%·5세대 비중증 50%)만큼 빠집니다. 당일 수술을 입원으로 처리한 건은 입원 필요성이 다툼이 되고, 검사·렌즈 선택 과정의 비용이 실손 보장 항목인지도 상품별로 갈립니다.',
      docs: ['수술확인서(수정체유화술·렌즈 종류)', '진단서(H25)', '진료비 영수증·세부내역서(급여·비급여 구분)', '입퇴원확인서(입원 처리 시)', '가입 약관(수술분류·실손 특약)'],
      say: '백내장 수술비는 3종으로 잡히는 상품이 많고, 다초점 렌즈는 차액이 비급여로 빠집니다. 세부내역서에서 급여와 비급여를 나눠 실제로 얼마 돌려받는지 계산해 드릴게요.',
      keys: 'H25 H26 백내장 다초점 난시 토릭 렌즈 인공수정체 비급여 3종 수술비 입원 필요성 실손'
    },
    {
      id: 'traffic', cat: 'surg', tag: '교통사고 · 산재',
      title: '자동차보험·산재로 치료한 상해 — 상해 담보는 따로 청구한다',
      lead: '자보로 끝났다고 상해진단비·입원일당을 놓치는 경우가 흔합니다.',
      trap: '교통사고·산재로 치료하면 자동차보험(대인)이나 근로복지공단이 먼저 보상하고 실손은 자기부담금만 청구됩니다. 하지만 상해진단비·상해입원일당·후유장해 같은 정액 담보는 자보 보상과 별개로 청구할 수 있는 경우가 많습니다. 다만 자동차보험에서 보상받은 부분을 빼는 조항이 있는 상품, 산재 승인 건을 상해 담보에서 면책하는 상품도 있어 약관 확인이 필요합니다.',
      docs: ['교통사고 사실확인원', '자동차보험 접수번호·보상 내역', '진단서(상해 코드)', '산재 승인서(해당 시)', '진료비 영수증·세부내역서'],
      say: '자동차보험으로 치료받으셨으면 실손은 자기부담금만 되지만, 상해진단비나 입원일당은 따로 청구할 수 있는지 확인해 볼게요. 사고 접수번호와 진단서를 보내 주세요.',
      keys: '교통사고 자동차보험 자보 산재 상해 상해진단비 입원일당 후유장해 자기부담금 면책'
    },
    {
      id: 'dental', cat: 'surg', tag: 'K02 · K05 · K08',
      title: '충치·임플란트·보철 — 치아 담보 없으면 실손만 남는다',
      lead: '치아는 질병수술비 대상이 아니고, 임플란트·보철은 실손에서도 빠지는 경우가 많습니다.',
      trap: '충치(K02), 치주염(K05), 치아 상실(K08)은 치아 치료 담보(보철·임플란트·충전)가 따로 있어야 정액 지급됩니다. 치아 담보가 없으면 실손의료비만 남는데, 임플란트·보철·교정은 실손에서도 보장 제외인 상품이 대부분입니다(틀니·크라운 일부만 보장하는 상품이 있음). 치아 치료는 질병수술비·N대 수술비 대상이 아니므로 수술비로 넣으면 거절되고, 발치·신경치료만 한 경우도 같습니다.',
      docs: ['치과 진단서(치식번호 기재)', '치과 치료 확인서·진료비 세부내역서', '가입 증권의 치아 담보 확인', '파노라마 X-ray'],
      say: '치아는 일반 수술비로는 청구가 안 되고, 치아 담보가 따로 있어야 합니다. 증권에서 치아 담보부터 확인하고, 없으면 실손으로 가능한 항목만 골라 드릴게요.',
      keys: '치아 충치 K02 K05 K08 임플란트 보철 크라운 교정 발치 신경치료 치주염 치아상실'
    }
  ];

  let pfCat = 'all';
  let pfAuto = false;
  const pfOpen = {};

  function pfHay(p) {
    return [p.tag, p.title, p.lead, p.trap, p.say, (p.docs || []).join(' '), p.keys].join(' ').toLowerCase();
  }

  function pfSyncAll() {
    const cards = $$('#pfList .pf-card');
    const allOpen = cards.length > 0 && cards.every((c) => c.classList.contains('open'));
    $('#pfAll').textContent = allOpen ? '모두 접기' : '모두 펼치기';
  }

  function renderPf() {
    const q = String($('#pfQ').value || '').trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    const rows = PITFALLS.filter((p) => {
      if (pfCat !== 'all' && p.cat !== pfCat) return false;
      if (!words.length) return true;
      const hay = pfHay(p);
      return words.every((w) => hay.indexOf(w) >= 0);
    });

    $('#pfList').innerHTML = rows.map((p) => {
      const open = (pfAuto && !!q) || !!pfOpen[p.id];
      return '<article class="pf-card' + (open ? ' open' : '') + '" data-id="' + p.id + '" data-cat="' + p.cat + '">' +
        '<button type="button" class="pf-head" aria-expanded="' + (open ? 'true' : 'false') + '">' +
          '<span class="pf-tag">' + esc(p.tag) + '</span>' +
          '<span class="pf-headtext"><b>' + esc(p.title) + '</b><em>' + esc(p.lead) + '</em></span>' +
          '<span class="pf-cat ' + p.cat + '">' + PF_CATS[p.cat] + '</span>' +
          '<span class="pf-chev" aria-hidden="true"></span>' +
        '</button>' +
        '<div class="pf-body">' +
          '<div class="pf-row trap"><span class="pf-k">함정·분쟁 포인트</span><p>' + esc(p.trap) + '</p></div>' +
          '<div class="pf-row docs"><span class="pf-k">확인해야 할 서류</span><ul>' + p.docs.map((d) => '<li>' + esc(d) + '</li>').join('') + '</ul></div>' +
          '<div class="pf-row say"><span class="pf-k">상담 시 주의 멘트</span><p>' + esc(p.say) + '</p></div>' +
        '</div>' +
      '</article>';
    }).join('');

    $('#pfCount').textContent = rows.length + ' / ' + PITFALLS.length + '종';
    $('#pfEmpty').hidden = rows.length > 0;
    pfSyncAll();
  }

  function initPitfall() {
    const input = $('#pfQ');
    input.addEventListener('input', () => { pfAuto = true; renderPf(); });
    $('#pfClear').addEventListener('click', () => { input.value = ''; pfAuto = false; renderPf(); input.focus(); });
    $('#pfReset').addEventListener('click', () => {
      pfCat = 'all';
      input.value = '';
      pfAuto = false;
      $$('#pfChips button').forEach((b) => b.classList.toggle('on', b.dataset.cat === 'all'));
      renderPf();
    });
    $$('#pfChips button').forEach((b) => b.addEventListener('click', () => {
      pfCat = b.dataset.cat;
      pfAuto = false;
      $$('#pfChips button').forEach((x) => x.classList.toggle('on', x === b));
      renderPf();
    }));
    $('#pfAll').addEventListener('click', () => {
      const expand = $('#pfAll').textContent === '모두 펼치기';
      pfAuto = false;
      PITFALLS.forEach((p) => { pfOpen[p.id] = expand; });
      renderPf();
    });
    $('#pfList').addEventListener('click', (e) => {
      const head = e.target.closest('.pf-head');
      if (!head) return;
      const card = head.closest('.pf-card');
      const on = card.classList.toggle('open');
      head.setAttribute('aria-expanded', on ? 'true' : 'false');
      pfOpen[card.dataset.id] = on;
      pfAuto = false;
      pfSyncAll();
    });
    renderPf();
  }

  /* ══════════════════ 4) 1~5종 수술분류표 (참고용) ══════════════════ */
  /* 표준 생명보험 1~5종 수술분류표 기준.
     회사·가입시기마다 종수가 바뀌는 수술은 w:true → ⚠️ 배지.
     k:'x' 는 약관상 수술에서 빠지는 처치(면책). */
  const SG_CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

  function sgFlat(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[\s.\-_()\/·,~]/g, '');
  }
  function sgCho(s) {
    const t = String(s || '');
    let out = '';
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) out += SG_CHO[Math.floor((c - 0xAC00) / 588)];
      else out += t.charAt(i).toLowerCase();
    }
    return sgFlat(out);
  }
  const sgIsJamo = (s) => /^[ㄱ-ㅎ]+$/.test(s);

  /* 데이터는 js/surgery-data.js 의 window.SURGERY_DATA.
     life = 생보 표준 별표(Ⅰ 1~88항 · Ⅱ 악성신생물 · Ⅲ 근치 방사선), nonlife = 손보 주요 5개사 공통 기준. */
  const SGS = window.SURGERY_DATA || { life: [], nonlife: [] };
  const SG_META = {
    life: {
      hint: '생보 표준 별표 Ⅰ 1~88항 · Ⅱ · Ⅲ',
      legend: '<b>생명보험</b>은 표준 별표 짜임이 회사 간 거의 같아 종수를 단정해도 되는 항목이 많습니다. <b>⚠️</b>가 붙은 항목만 예외·개정 이력이 있으니 메모를 보세요.',
      note: '종별 지급액은 상품마다 다릅니다(예: 삼성생명 1~5종 2·3·20·50·100%, DB 2·3·10·100·100%, 한화 20·30·100·300·500만원). 증권의 특약 이름과 지급표를 함께 보세요.'
    },
    nonlife: {
      hint: '삼성·현대·DB·KB·메리츠 공통 기준',
      legend: '<b>손해보험</b>은 회사·가입시기마다 항목 번호(86·87·88·89항)와 1↔2종 배치가 다릅니다. <b>⚠️</b>가 붙은 항목은 메모에 회사별 차이를 적었습니다.',
      note: '같은 손보라도 <b>N대 질병수술비</b>와 <b>1~7종(수술코드·ADRG)</b> 특약은 표 자체가 달라 종수가 다릅니다. 증권의 특약 이름부터 확인하세요.'
    }
  };

  function sgIndex(it) {
    it._hay = sgFlat([it.n, it.k + '종', it.a || '', it.m, it.t, it.g, it.r].join(' '));
    const key = it.n + ' ' + (it.a || '') + ' ' + it.t;
    it._j = sgCho(key);
    it._jw = String(key).split(/[\s,·()\/\-]+/).filter(Boolean).map((w) => sgCho(w));
  }
  SGS.life.forEach(sgIndex);
  SGS.nonlife.forEach(sgIndex);

  let sgKind = 'life';
  try { if (localStorage.getItem('portal.sgKind') === 'nonlife') sgKind = 'nonlife'; } catch (e) {}
  let sgK = 'all';
  const sgRows = () => SGS[sgKind] || [];

  /* 배지 문구 — 종수 범위면 ‘회사·가입시기별 … 상이’, 면책이면 ‘… (약관 확인)’ */
  function sgWarnText(it) {
    const a = it.a || '';
    if (!a) return '회사·가입시기별 종수 상이 (약관 확인)';
    return /^[1-5](\s*[~\-–]\s*[1-5])?종$/.test(a) ? '회사·가입시기별 ' + a + ' 상이 (약관 확인)' : a + ' (약관 확인)';
  }

  function sgHit(it, w) {
    return it._hay.indexOf(sgFlat(w)) >= 0;
  }

  /* 초성은 낱말 첫소리로 먼저 좁히고, 없을 때만 글자 속 초성까지 봅니다 (ㅅㅅ → 수술·쇄석) */
  function sgJamoPick(rows, jw) {
    const strict = rows.filter((it) => jw.every((w) => it._jw.some((x) => x.indexOf(w) === 0)));
    if (strict.length) return strict;
    return rows.filter((it) => jw.every((w) => it._j.indexOf(w) >= 0));
  }

  /* 이름에서 먼저 맞은 수술을 위로 — 메모에만 걸린 건 뒤로 */
  function sgScore(it, words) {
    const nj = sgCho(it.n), nf = sgFlat(it.n);
    let s = 0;
    words.forEach((w) => {
      const at = sgIsJamo(w) ? nj.indexOf(w) : nf.indexOf(sgFlat(w));
      s += at < 0 ? 2 : (at === 0 ? 0 : 1);
    });
    return s;
  }

  function renderSg() {
    const all = sgRows();
    const words = String($('#sgQ').value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const jw = words.filter(sgIsJamo);
    const pw = words.filter((w) => !sgIsJamo(w));
    let rows = all.filter((it) => {
      if (sgK === 'warn') { if (!it.w) return false; }
      else if (sgK !== 'all' && it.k !== sgK) return false;
      return pw.every((w) => sgHit(it, w));
    });
    if (jw.length) rows = sgJamoPick(rows, jw);
    rows = rows.map((it, i) => ({ it: it, i: i, s: words.length ? sgScore(it, words) : 0 }))
      .sort((a, b) => (a.s - b.s) || (a.i - b.i))
      .map((r) => r.it);

    $('#sgList').innerHTML = rows.map((it) =>
      '<article class="sg-item k' + it.k + '">' +
        '<div class="sg-top">' +
          '<span class="sg-k">' + (it.k === 'x' ? '면책' : it.k + '종') + '</span>' +
          '<div class="sg-head">' +
            '<b class="sg-name">' + esc(it.n) + '</b>' +
            '<span class="sg-meta">' + esc(it.g) + ' · ' + esc(it.r) + '</span>' +
          '</div>' +
        '</div>' +
        (it.w ? '<span class="sg-warn">⚠️ ' + esc(sgWarnText(it)) + '</span>' : '') +
        '<p class="sg-memo">' + esc(it.m) + '</p>' +
      '</article>'
    ).join('');

    $('#sgCount').textContent = rows.length + ' / ' + all.length + '종';
    $('#sgCount').title = SG_META[sgKind].hint;
    $('#sgEmpty').hidden = rows.length > 0;
    $('#sgModeHint').textContent = SG_META[sgKind].hint;
    $('#sgLegend').innerHTML = SG_META[sgKind].legend;
    $('#sgModeNote').innerHTML = SG_META[sgKind].note;
  }

  function sgSetKind(kind, silent) {
    sgKind = (kind === 'nonlife') ? 'nonlife' : 'life';
    $$('#sgKind button').forEach((b) => {
      const on = b.dataset.kind === sgKind;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    try { localStorage.setItem('portal.sgKind', sgKind); } catch (e) {}
    if (!silent) renderSg();
  }

  function initSurgery() {
    const input = $('#sgQ');
    input.addEventListener('input', renderSg);
    $('#sgClear').addEventListener('click', () => { input.value = ''; renderSg(); input.focus(); });
    $$('#sgChips button').forEach((b) => b.addEventListener('click', () => {
      sgK = b.dataset.k;
      $$('#sgChips button').forEach((x) => {
        const on = x === b;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      renderSg();
    }));
    $$('#sgKind button').forEach((b) => b.addEventListener('click', () => sgSetKind(b.dataset.kind)));
    $('#sgLifeN').textContent = SGS.life.length;
    $('#sgNonN').textContent = SGS.nonlife.length;
    sgSetKind(sgKind, true);
    renderSg();
  }

  /* ══════════════════ 5) 약관 PDF 키워드 검색 ══════════════════
     올린 PDF 는 서버로 보내지 않고 브라우저 안에서만 엽니다(PDF.js 로컬 번들).
     웹(GitHub Pages)에서는 워커로, file://·카톡용 단일 파일에서는 메인 스레드로 글자를 읽습니다. */
  const PDF_CHIPS = ['수술분류표', '용종', '제자리암', '경계성종양', '고등급', '면책', '지급하지', '진단확정'];
  const PDF_HIT_CAP = 150;

  const P = {
    lib: null, mainWorker: null, workerMode: '', doc: null, name: '', total: 0, chars: 0, scan: false,
    texts: [], idx: [], ready: 0, token: 0, seq: 0,
    busy: false, q: '', view: 0, zoom: 1, rt: null
  };

  function pdfGetLib() {
    if (P.lib) return P.lib;
    const lib = window.pdfjsLib;
    if (!lib) return null;
    P.lib = lib;
    /* 단일 파일·file:// 을 위해 미리 읽어 둔 워커 사본 (없을 수도 있음) */
    P.mainWorker = window.pdfjsWorker || null;
    return lib;
  }

  /* vendor 워커 파일이 실제로 있는지 먼저 확인해 워커 방식과 메인 스레드 방식을 고릅니다.
     (카톡용 단일 파일은 워커 파일이 없으므로 처음부터 메인 스레드로 갑니다 —
      한 번 실패한 PDF.js 가 그 실패를 기억해 다시 시도하지 않기 때문입니다.) */
  async function pdfPickWorker(lib) {
    if (P.workerMode) return P.workerMode;
    const url = 'vendor/pdf.worker.min.js?v=20261211d';
    let ok = false;
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      try {
        const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
        ok = !!(r && r.ok);
      } catch (e) { ok = false; }
    }
    if (ok) {
      try { lib.GlobalWorkerOptions.workerSrc = url; } catch (e) {}
      /* 메인 스레드 사본이 있으면 PDF.js 가 워커를 아예 만들지 않으므로 잠시 감춥니다 */
      try { delete window.pdfjsWorker; } catch (e) {}
      P.workerMode = 'worker';
    } else {
      P.workerMode = 'main';
    }
    return P.workerMode;
  }

  /* 워커를 못 띄운 환경(오프라인·단일 파일을 웹에서 연 경우) — 메인 스레드로 되돌립니다 */
  function pdfFakeWorker(lib) {
    if (P.mainWorker) { try { window.pdfjsWorker = P.mainWorker; } catch (e) {} }
    try { if (lib.PDFWorkerUtil) lib.PDFWorkerUtil.isWorkerDisabled = true; } catch (e) {}
  }

  function pdfStat(txt) { $('#pdfStat').textContent = txt; }
  function pdfCond(txt) { $('#pdfCond').textContent = txt; }

  function pdfProg(pct, txt) {
    $('#pdfProg').hidden = false;
    $('#pdfBarIn').style.width = Math.max(0, Math.min(100, pct)) + '%';
    $('#pdfProgTxt').textContent = txt;
  }

  function pdfSize(n) {
    if (n >= 1048576) return (n / 1048576).toFixed(1) + 'MB';
    return Math.max(1, Math.round(n / 1024)) + 'KB';
  }

  function pdfRead(file) {
    return new Promise((res, rej) => {
      if (file.arrayBuffer) { file.arrayBuffer().then(res, rej); return; }
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => rej(fr.error || new Error('read error'));
      fr.readAsArrayBuffer(file);
    });
  }

  function pdfOpenDoc(lib, buf) {
    return lib.getDocument({
      data: new Uint8Array(buf.slice(0)),
      useSystemFonts: true
    }).promise;
  }

  /* PDF 글자 조각을 사람이 읽는 순서로 이어 붙입니다 (줄바꿈·띄어쓰기 복원) */
  function pdfJoinItems(items) {
    let out = '';
    let right = null, y = null, size = 10;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it) continue;
      const str = it.str || '';
      if (!str) { if (it.hasEOL) out += '\n'; continue; }
      const tr = it.transform || [1, 0, 0, 1, 0, 0];
      const x = tr[4], cy = tr[5];
      const h = Math.abs(tr[3]) || it.height || size;
      const w = it.width || 0;
      if (right !== null && y !== null) {
        if (Math.abs(cy - y) > h * 0.6) out += '\n';
        else if (x - right > h * 0.22) out += ' ';
      }
      out += str;
      right = x + w; y = cy; size = h;
      if (it.hasEOL) { out += '\n'; right = null; y = null; }
    }
    return out;
  }

  /* 띄어쓰기 무시 색인 — '수술 분류표' 로 인쇄된 약관도 '수술분류표' 로 찾습니다 */
  function pdfIndex(pageNo) {
    if (P.idx[pageNo]) return P.idx[pageNo];
    const t = P.texts[pageNo - 1] || '';
    const low = t.toLowerCase();
    const src = low.length === t.length ? low : t;
    let m = '';
    const pos = [];
    for (let i = 0; i < src.length; i++) {
      const c = src.charAt(i);
      if (c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\u00a0' || c === '\u3000') continue;
      m += c; pos.push(i);
    }
    P.idx[pageNo] = { m: m, pos: pos };
    return P.idx[pageNo];
  }

  function pdfNorm(s) {
    const low = String(s || '').toLowerCase();
    return (low.length === s.length ? low : s).replace(/[\s\u00a0\u3000]+/g, '');
  }

  /* 쪽별로 needle 이 나온 자리(원문 좌표)를 모읍니다. requireAll 이 있으면 그 말이 모두 있는 쪽만. */
  function pdfScrape(needle, requireAll) {
    let total = 0;
    const items = [];
    if (!needle) return { total: 0, items: items };
    for (let p = 1; p <= P.total; p++) {
      if (!P.texts[p - 1]) continue;
      const ix = pdfIndex(p);
      if (!ix.m) continue;
      if (requireAll) {
        let ok = true;
        for (let j = 0; j < requireAll.length; j++) {
          if (ix.m.indexOf(requireAll[j]) < 0) { ok = false; break; }
        }
        if (!ok) continue;
      }
      let k = 0, from = 0;
      while (true) {
        const at = ix.m.indexOf(needle, from);
        if (at < 0) break;
        k++;
        if (items.length < PDF_HIT_CAP) {
          items.push({ page: p, s: ix.pos[at], e: ix.pos[at + needle.length - 1] + 1, k: k });
        }
        from = at + needle.length;
      }
      total += k;
    }
    return { total: total, items: items };
  }

  function pdfSnippet(text, s, e) {
    const before = 36, after = 62;
    let a = Math.max(0, s - before);
    let b = Math.min(text.length, e + after);
    let guard = 0;
    while (a > 0 && guard++ < 24 && s - a < before + 12 && !/\s/.test(text.charAt(a - 1))) a--;
    guard = 0;
    while (b < text.length && guard++ < 24 && b - e < after + 12 && !/\s/.test(text.charAt(b))) b++;
    const clean = (x) => esc(x).replace(/\s+/g, ' ');
    return (a > 0 ? '…' : '') + clean(text.slice(a, s)) +
      '<mark>' + clean(text.slice(s, e)) + '</mark>' +
      clean(text.slice(e, b)) + (b < text.length ? '…' : '');
  }

  function pdfClearResults(msg) {
    $('#pdfResults').innerHTML = '';
    $('#pdfPages').hidden = true;
    $('#pdfPages').innerHTML = '';
    $('#pdfCount').textContent = '0건';
    const empty = $('#pdfEmpty');
    empty.hidden = false;
    empty.textContent = msg || '약관 PDF를 올리면 찾은 곳이 여기에 나옵니다.';
  }

  function pdfSearch() {
    const raw = ($('#pdfQ').value || '').trim();
    P.q = raw;
    const empty = $('#pdfEmpty');
    const box = $('#pdfResults');

    if (!P.doc) { pdfClearResults('PDF를 먼저 올려 주세요. 위에서 약관 PDF를 고르면 바로 찾을 수 있습니다.'); return; }
    if (!raw) { pdfClearResults('키워드를 넣거나 위 추천 키워드를 눌러 주세요.'); return; }

    const terms = raw.split(/\s+/).filter(Boolean);
    const phrase = pdfNorm(terms.join(''));
    let total = 0, items = [];

    const whole = pdfScrape(phrase, null);
    if (whole.total) { total = whole.total; items = whole.items; }
    else if (terms.length > 1) {
      /* 띄어 쓴 여러 단어 — 그 말이 모두 들어 있는 쪽에서 각각 찾습니다 */
      const tn = terms.map(pdfNorm).filter(Boolean);
      tn.forEach((term) => {
        const r = pdfScrape(term, tn);
        total += r.total;
        for (let i = 0; i < r.items.length; i++) items.push(r.items[i]);
      });
      items.sort((x, y2) => (x.page - y2.page) || (x.s - y2.s));
      if (items.length > PDF_HIT_CAP) items = items.slice(0, PDF_HIT_CAP);
    }

    $('#pdfCount').textContent = total ? total + '건' : '0건';

    if (P.ready < P.total) pdfCond(P.ready + ' / ' + P.total + '쪽 분석 중 — 지금까지 찾은 곳');
    else if (P.scan) pdfCond('글자 없음(스캔 PDF)');
    else pdfCond(P.total + '쪽 · 검색 준비 완료');

    if (!total) {
      box.innerHTML = '';
      $('#pdfPages').hidden = true;
      empty.hidden = false;
      empty.textContent = '「' + raw + '」이(가) 나온 곳이 없습니다. 다른 말로 찾아보거나, PDF를 와플에게 보내 직접 분석을 맡겨 주세요.';
      return;
    }

    empty.hidden = true;

    /* 쪽 목록 */
    const pages = [];
    for (let i = 0; i < items.length; i++) if (pages.indexOf(items[i].page) < 0) pages.push(items[i].page);
    pages.sort((a, b) => a - b);
    const chips = pages.slice(0, 40).map((p) =>
      '<button type="button" class="pdf-pchip" data-page="' + p + '">p.' + p + '</button>'
    ).join('') + (pages.length > 40 ? '<span class="pdf-pmore">외 ' + (pages.length - 40) + '쪽</span>' : '');
    $('#pdfPages').innerHTML = '<span class="pdf-pages-l">나온 쪽 ' + pages.length + '곳</span>' + chips;
    $('#pdfPages').hidden = false;

    box.innerHTML = items.map((it) =>
      '<button type="button" class="pdf-hit" data-page="' + it.page + '">' +
        '<span class="pdf-hit-top"><span class="pdf-hb">p.' + it.page + '</span>' +
        (it.k > 1 ? '<span class="pdf-hn">이 쪽 ' + it.k + '번째</span>' : '') +
        '<span class="pdf-hit-go">화면으로 보기 →</span></span>' +
        '<span class="pdf-hit-snip">' + pdfSnippet(P.texts[it.page - 1] || '', it.s, it.e) + '</span>' +
      '</button>'
    ).join('') + (total > items.length
      ? '<p class="pdf-more">' + total + '건 중 앞 ' + items.length + '건만 보여 줍니다 — 검색어를 더 좁혀 보세요.</p>'
      : '');

    /* 결과 카드에서 이미 보고 있는 쪽 표시 */
    if (P.view) {
      $$('#pdfResults .pdf-hit').forEach((b) => b.classList.toggle('on', +b.dataset.page === P.view));
    }
  }

  async function pdfRender(n) {
    if (!P.doc) return;
    if (n < 1) n = 1;
    if (n > P.total) n = P.total;
    if (P.rt) { try { P.rt.cancel(); } catch (e) {} P.rt = null; }
    const seq = ++P.seq;
    let page;
    try { page = await P.doc.getPage(n); } catch (e) { return; }
    if (seq !== P.seq) return;

    const stage = $('#pdfStage');
    const canvas = $('#pdfCanvas');
    const base = page.getViewport({ scale: 1 });
    const avail = Math.max(180, (stage.clientWidth || 320) - 18);
    const fit = Math.min(avail / base.width, 2.4);
    const scale = Math.max(0.15, fit * P.zoom);
    const vp = page.getViewport({ scale: scale });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.max(1, Math.floor(vp.width * dpr));
    canvas.height = Math.max(1, Math.floor(vp.height * dpr));
    canvas.style.width = Math.round(vp.width) + 'px';
    canvas.style.height = Math.round(vp.height) + 'px';

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const task = page.render({ canvasContext: ctx, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null });
    P.rt = task;
    try { await task.promise; } catch (e) { return; }
    if (P.rt === task) P.rt = null;
    if (seq !== P.seq) return;

    P.view = n;
    $('#pdfPgNum').textContent = n + ' / ' + P.total;
    $('#pdfViewTitle').textContent = '페이지 보기 · p.' + n;
    $('#pdfPrev').disabled = n <= 1;
    $('#pdfNext').disabled = n >= P.total;
    $$('#pdfResults .pdf-hit').forEach((b) => b.classList.toggle('on', +b.dataset.page === n));
  }

  function pdfOpenPage(n) {
    if (!P.doc) return;
    const v = $('#pdfView');
    const wasHidden = v.hidden;
    v.hidden = false;
    P.zoom = wasHidden || P.view !== n ? 1 : P.zoom;
    pdfRender(n);
    v.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function pdfResetDoc() {
    P.seq++;
    if (P.rt) { try { P.rt.cancel(); } catch (e) {} P.rt = null; }
    if (P.doc) { try { P.doc.destroy(); } catch (e) {} }
    P.doc = null; P.name = ''; P.total = 0; P.chars = 0; P.scan = false;
    P.texts = []; P.idx = []; P.ready = 0; P.view = 0; P.zoom = 1;
    $('#pdfView').hidden = true;
    $('#pdfCanvas').width = 1; $('#pdfCanvas').height = 1;
    $('#pdfPgNum').textContent = '- / -';
    $('#pdfFileInfo').hidden = true;
    $('#pdfScan').hidden = true;
  }

  async function pdfExtract(doc, token) {
    for (let n = 1; n <= P.total; n++) {
      if (token !== P.token) return;
      let text = '';
      try {
        const page = await doc.getPage(n);
        const tc = await page.getTextContent();
        text = pdfJoinItems(tc.items);
        try { page.cleanup(); } catch (e) {}
      } catch (e) { text = ''; }
      P.texts[n - 1] = text;
      P.ready = n;
      if (n % 4 === 0 || n === P.total) {
        const pct = Math.round((n / P.total) * 100);
        pdfProg(pct, n + ' / ' + P.total + '쪽 글자 읽는 중…');
        pdfCond(n + ' / ' + P.total + '쪽 분석 중');
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    if (token !== P.token) return;

    let chars = 0;
    for (let i = 0; i < P.total; i++) chars += pdfNorm(P.texts[i] || '').length;
    P.chars = chars;

    const scan = P.total > 1 && chars < P.total * 10;
    P.scan = scan;
    $('#pdfScan').hidden = !scan;
    $('#pdfFileInfo').innerHTML = '<b>' + esc(P.name) + '</b> · ' + P.total + '쪽 · ' +
      (scan ? '글자 없음(이미지)' : '글자 ' + chars.toLocaleString('ko-KR') + '자') +
      ' · 브라우저 안에서만 열림';
    $('#pdfFileInfo').hidden = false;
    pdfStat(P.total + '쪽');
    $('#pdfProg').hidden = true;
    pdfCond(scan ? '글자 없음(스캔 PDF)' : P.total + '쪽 · 검색 준비 완료');
    P.busy = false;

    if (($('#pdfQ').value || '').trim()) pdfSearch();
    else pdfClearResults(scan
      ? '글자가 없는 스캔 PDF입니다. 페이지 화면은 볼 수 있지만 키워드 검색은 되지 않습니다.'
      : '키워드를 넣거나 위 추천 키워드를 눌러 주세요.');
  }

  async function pdfLoad(file) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      if (window.PORTAL_TOAST) window.PORTAL_TOAST('PDF 파일이 아닙니다', file.name + ' — 약관 PDF를 골라 주세요');
      return;
    }
    const lib = pdfGetLib();
    if (!lib) {
      if (window.PORTAL_TOAST) window.PORTAL_TOAST('PDF 엔진을 불러오지 못했습니다', '인터넷 연결을 확인한 뒤 새로고침해 주세요');
      pdfStat('PDF 엔진 없음');
      return;
    }

    await pdfPickWorker(lib);
    const token = ++P.token;
    pdfResetDoc();
    P.busy = true;
    pdfStat('여는 중…');
    $('#pdfScan').hidden = true;
    $('#pdfProg').hidden = false;
    pdfProg(2, file.name + ' 여는 중…');
    pdfCond('0 / … 쪽 분석 중');
    pdfClearResults('글자를 읽는 중입니다…');

    let buf;
    try { buf = await pdfRead(file); }
    catch (e) {
      pdfStat('PDF 없음');
      pdfProg(0, '파일을 읽지 못했습니다');
      if (window.PORTAL_TOAST) window.PORTAL_TOAST('파일을 읽지 못했습니다', file.name);
      P.busy = false;
      return;
    }
    if (token !== P.token) return;

    let doc = null, lastErr = null;
    try { doc = await pdfOpenDoc(lib, buf); }
    catch (e) {
      lastErr = e;
      const nm = (e && e.name) || '';
      if (nm !== 'PasswordException' && nm !== 'InvalidPDFException') {
        /* 워커를 못 띄운 환경(오프라인·단일 파일을 웹에서 연 경우) — 메인 스레드로 다시 시도 */
        pdfFakeWorker(lib);
        try { doc = await pdfOpenDoc(lib, buf); } catch (e3) { lastErr = e3; }
      }
    }
    if (token !== P.token) { if (doc) { try { doc.destroy(); } catch (e) {} } return; }

    if (!doc) {
      const nm = (lastErr && lastErr.name) || '';
      const msg = nm === 'PasswordException'
        ? '암호가 걸린 PDF입니다. 암호를 풀어서 다시 올려 주세요.'
        : 'PDF를 열지 못했습니다. 파일이 깨졌거나 PDF가 아닐 수 있습니다.';
      pdfStat('PDF 없음');
      pdfCond('열지 못했습니다');
      pdfProg(0, msg);
      pdfClearResults(msg);
      P.busy = false;
      if (window.PORTAL_TOAST) window.PORTAL_TOAST('PDF를 열지 못했습니다', msg);
      return;
    }

    P.doc = doc;
    P.name = file.name;
    P.total = doc.numPages;
    P.texts = new Array(P.total);
    P.idx = new Array(P.total);
    P.ready = 0;
    P.view = 0;
    P.zoom = 1;
    pdfStat(P.total + '쪽');
    pdfCond('0 / ' + P.total + '쪽 분석 중');
    pdfProg(3, P.total + '쪽 · ' + pdfSize(file.size) + ' — 글자 읽는 중…');
    await pdfExtract(doc, token);
  }

  function initPdf() {
    const chips = $('#pdfChips');
    chips.innerHTML = PDF_CHIPS.map((k) =>
      '<button type="button" data-k="' + esc(k) + '">' + esc(k) + '</button>'
    ).join('');

    const input = $('#pdfQ');
    let tmr = null;

    chips.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-k]');
      if (!b) return;
      input.value = b.dataset.k;
      $$('#pdfChips button').forEach((x) => x.classList.toggle('on', x === b));
      pdfSearch();
    });

    input.addEventListener('input', () => {
      if (tmr) clearTimeout(tmr);
      tmr = setTimeout(() => {
        const v = input.value.trim();
        $$('#pdfChips button').forEach((x) => x.classList.toggle('on', x.dataset.k === v));
        if (v) pdfSearch();
        else if (P.doc) pdfClearResults('키워드를 넣거나 위 추천 키워드를 눌러 주세요.');
      }, 200);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (tmr) clearTimeout(tmr); pdfSearch(); }
    });
    $('#pdfGo').addEventListener('click', () => { if (tmr) clearTimeout(tmr); pdfSearch(); });
    $('#pdfClear').addEventListener('click', () => {
      if (tmr) clearTimeout(tmr);
      input.value = '';
      $$('#pdfChips button').forEach((x) => x.classList.remove('on'));
      pdfClearResults(P.doc ? '키워드를 넣거나 위 추천 키워드를 눌러 주세요.' : '약관 PDF를 올리면 찾은 곳이 여기에 나옵니다.');
      input.focus();
    });

    /* 파일 고르기 · 끌어다 놓기 */
    $('#pdfFile').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) pdfLoad(f);
    });
    const drop = $('#pdfDrop');
    const over = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.dataTransfer) { try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {} }
      drop.classList.add('over');
    };
    drop.addEventListener('dragenter', over);
    drop.addEventListener('dragover', over);
    drop.addEventListener('dragleave', (e) => {
      e.preventDefault(); e.stopPropagation();
      drop.classList.remove('over');
    });
    drop.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation();
      drop.classList.remove('over');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) pdfLoad(f);
    });
    /* 창 밖에 떨어뜨렸을 때 브라우저가 PDF로 넘어가지 않게 */
    window.addEventListener('dragover', (e) => {
      if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0) e.preventDefault();
    });
    window.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) e.preventDefault();
    });

    /* 결과 카드 · 쪽 배지 → 그 페이지 화면 */
    $('#pdfResults').addEventListener('click', (e) => {
      const b = e.target.closest('.pdf-hit');
      if (b) pdfOpenPage(+b.dataset.page);
    });
    $('#pdfPages').addEventListener('click', (e) => {
      const b = e.target.closest('.pdf-pchip');
      if (b) pdfOpenPage(+b.dataset.page);
    });

    /* 페이지 보기 조작 */
    $('#pdfPrev').addEventListener('click', () => { if (P.doc && P.view > 1) pdfRender(P.view - 1); });
    $('#pdfNext').addEventListener('click', () => { if (P.doc && P.view < P.total) pdfRender(P.view + 1); });
    $('#pdfZoomIn').addEventListener('click', () => {
      P.zoom = Math.min(3, Math.round(P.zoom * 1.25 * 100) / 100);
      if (P.doc && P.view) pdfRender(P.view);
    });
    $('#pdfZoomOut').addEventListener('click', () => {
      P.zoom = Math.max(1, Math.round((P.zoom / 1.25) * 100) / 100);
      if (P.doc && P.view) pdfRender(P.view);
    });
    $('#pdfClose').addEventListener('click', () => {
      if (P.rt) { try { P.rt.cancel(); } catch (e) {} P.rt = null; }
      $('#pdfView').hidden = true;
      $$('#pdfResults .pdf-hit').forEach((b) => b.classList.remove('on'));
    });

    let rz = null;
    window.addEventListener('resize', () => {
      if ($('#pdfView').hidden || !P.doc || !P.view) return;
      if (rz) clearTimeout(rz);
      rz = setTimeout(() => { if (!$('#pdfView').hidden) pdfRender(P.view); }, 220);
    });

    pdfClearResults('약관 PDF를 올리면 찾은 곳이 여기에 나옵니다.');
  }

  /* ══════════════════ 6) 카톡 멘트 (2026-12-29 개편: 카드 + 원클릭 복사) ══════════════════ */
  const MSGS = [
    {
      id: 'admit', icon: '🏥', title: '입원·수술 청구', when: '퇴원 후', cat: 'claim',
      sum: '진단서·영수증·통장 사본을 사진으로 받아 제가 접수',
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
      id: 'visit', icon: '💊', title: '단순 통원 실손', when: '외래·약국', cat: 'claim',
      sum: '통원은 영수증·세부내역서·약국 영수증 3가지',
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
      id: 'fracture', icon: '🦴', title: '골절 청구', when: '상해', cat: 'claim',
      sum: '진단서 골절 코드와 X-ray 판독지까지 챙기기',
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
      id: 'cancer', icon: '🎗️', title: '암·조직검사 청구', when: '진단 후', cat: 'claim',
      sum: '조직검사 결과지를 먼저 받아 청구 담보를 계산',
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
      id: 'daily', icon: '🚗', title: '일배책 사고 접수', when: '사고 당일', cat: 'claim',
      sum: '일배책은 사고 당일 접수하고 접수번호부터 받기',
      text:
        '안녕하세요, 고객님. 일상생활배상책임(일배책) 사고 접수 안내드립니다.\n\n' +
        '사고는 시간이 지날수록 처리가 어려워지니 오늘 안에 접수를 해 두시는 게 좋습니다.\n' +
        '- 사고 경위서 (언제, 어디서, 어떻게 다치게 하셨는지)\n' +
        '- 상대방 피해를 확인할 수 있는 서류 (진단서·견적서·영수증 등)\n' +
        '- 현장 사진이나 블랙박스 영상\n\n' +
        '먼저 보험사 콜센터에 사고 접수를 해 주시고, 접수번호를 저에게 알려 주세요. 그 뒤 처리는 제가 맡겠습니다.'
    },
    {
      id: 'exclusion', icon: '⚠️', title: '면책·감액 안내', when: '청구 전', cat: 'claim',
      sum: '면책·감액 가능성은 심사 전에 미리 안내',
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
      id: 'history', icon: '📄', title: '과거 병력·건보공단 내역 요청', when: '가입 심사', cat: 'claim',
      sum: '건보공단 진료내역·진료기록부를 요청',
      text:
        '안녕하세요, 고객님. 가입 심사 때 확인이 필요한 서류가 있어 연락드렸습니다.\n\n' +
        '최근 진료 이력을 확인해야 해서 아래 두 가지를 부탁드립니다.\n' +
        '- 국민건강보험공단 진료 내역 (정부24 또는 The건강보험 앱에서 발급)\n' +
        '- 해당 병원 진료기록부나 진단서\n\n' +
        '건강보험공단 내역은 본인만 발급받으실 수 있어서 직접 하셔야 합니다.\n' +
        '발급이 어려우시면 방법을 하나씩 알려드릴 테니 편하게 말씀해 주세요.'
    },
    {
      id: 'delegate', icon: '✍️', title: '청구 위임·신분증 요청', when: '대리 청구', cat: 'claim',
      sum: '신분증 사본과 위임장 서명만 받으면 대리 청구',
      text:
        '안녕하세요, 고객님. 제가 대신 청구를 진행하려면 아래 두 가지가 필요합니다.\n\n' +
        '- 신분증 사본 (주민등록증 또는 운전면허증)\n' +
        '- 보험금 청구 위임장 (제가 보내 드리는 양식에 서명해 주시면 됩니다)\n\n' +
        '위임장은 카톡으로 보내 드릴게요. 서명해서 사진으로 회신해 주시면 접수부터 지급까지 제가 맡아서 진행하겠습니다.'
    },
    {
      id: 'minor', icon: '🧒', title: '미성년자 자녀 청구', when: '자녀 청구', cat: 'claim',
      sum: '법정대리인 서명·가족관계 증명서·부모 통장',
      text:
        '안녕하세요, 고객님. 자녀 보험금 청구라서 준비하실 게 조금 있어요.\n\n' +
        '미성년 자녀는 부모님이 법정대리인으로 대신 청구하시면 됩니다.\n' +
        '- 진단서 또는 입퇴원확인서, 진료비 영수증·세부내역서\n' +
        '- 가족관계증명서(또는 주민등록등본)\n' +
        '- 부모님(법정대리인) 신분증 사본\n' +
        '- 부모님 명의 통장 사본\n\n' +
        '청구서의 법정대리인(친권자) 칸에 부모님 성명과 서명을 해 주셔야 해요.\n' +
        '서류는 사진으로 보내 주시면 제가 확인해서 청구까지 진행하겠습니다.'
    },
    {
      id: 'papers', icon: '📎', title: '보완서류 요청', when: '서류 보완 요청 시', cat: 'claim',
      sum: '필요한 서류 한 가지와 발급처를 안내',
      text:
        '고객님, 접수하신 청구 건에 보험사에서 보완서류 요청이 왔어요.\n\n' +
        '추가로 필요한 서류는 [서류명] 하나예요. 발급처는 [병원 원무과 / 정부24 등]이고, 발급이 어려우시면 제가 방법부터 알려 드릴게요.\n\n' +
        '서류를 사진으로 찍어 보내 주시면 제가 확인해서 바로 접수하겠습니다.'
    },
    {
      id: 'disclose', icon: '⚖️', title: '고지의무 안내', when: '청약 전', cat: 'care',
      sum: '3개월·1년·5년 문항을 질문표 그대로 함께 확인',
      text:
        '고객님, 청약 전에 꼭 확인해 주실 게 있어서 알려드려요.\n\n' +
        '청약서 질문표에 적힌 기간 안의 진찰·검사·입원·수술·투약은 사실대로 알려 주셔야 해요. 기억나지 않는 병원 방문이 있으면 건보 진료내역으로 같이 확인해 드릴게요.\n\n' +
        '- 3개월 이내 진찰·검사·치료·투약\n' +
        '- 1년 이내 추가검사(재검사) 소견\n' +
        '- 5년 이내 입원·수술, 7일 이상 치료·30일 이상 투약\n' +
        '- 5년 이내 암 등 중대질병\n\n' +
        '상품 유형(일반 / 간편)에 따라 기간이 달라요. 빠뜨리고 가입하면 나중에 계약이 해지되거나 보장이 줄어들 수 있으니, 질문표 그대로 하나씩 같이 확인해요.'
    },
    {
      id: 'age', icon: '🎂', title: '상령일·보험나이 상승 안내', when: '상령일 6개월 전', cat: 'care',
      sum: '상령일(생일 6개월 전)에 보험나이 한 살 올라가요',
      text:
        '고객님, 다가오는 상령일 미리 알려드려요.\n\n' +
        '보험나이는 생일이 아니라 상령일(생일 6개월 전)에 한 살 올라가요. 같은 보장이라도 상령일 전에 가입하면 지금 나이로 계산됩니다.\n\n' +
        '새로 챙기실 보장이 있거나 정리하고 싶은 보험이 있으면 상령일 전에 보험료 비교해 드릴게요. 서두르지 않으셔도 되니 편하게 말씀 주세요.'
    },
    {
      id: 'car', icon: '🚙', title: '자동차보험 갱신 안내', when: '만기 1개월 전', cat: 'care',
      sum: '운전자 범위·주행거리·할인할증까지 함께 비교',
      text:
        '고객님, 자동차보험 갱신 시기가 다가와서 연락드렸어요.\n\n' +
        '갱신할 때는 보험료만 보지 말고 운전자 범위, 주행거리, 블랙박스·안전운전 할인, 할인할증 등급까지 같이 봐야 해요. 조건에 따라 차이가 꽤 납니다.\n\n' +
        '갱신 안내문이나 지금 증권 사진을 보내 주시면, 지금 조건 그대로 비교해서 알려 드릴게요. 만기 전에 여유 있게 확인해 보세요.'
    },
    {
      id: 'silson-renew', icon: '💧', title: '실손보험 갱신 안내', when: '갱신 1개월 전', cat: 'care',
      sum: '갱신 안내문의 보험료·자기부담·한도 변화 확인',
      text:
        '고객님, 실손보험 갱신 시기가 다가와서 알려드려요.\n\n' +
        '실손은 갱신할 때 보험료가 오르기도 하고, 자기부담금이나 보장 한도가 바뀌기도 해요. 갱신 안내문에 찍힌 조건을 꼭 확인해 보시는 게 좋아요.\n\n' +
        '갱신 안내문 사진을 보내 주시면 지금 조건 그대로인지, 바뀌는 부분이 있는지 정리해서 알려 드릴게요. 다른 보험으로 갈아타기보다 지금 계약을 유지하는 게 나은 경우도 많으니 서두르지 않아도 됩니다.'
    },
    {
      id: 'ny-greet', icon: '🎍', title: '새해 인사', when: '1월 초', cat: 'season',
      sum: '새해 인사와 함께 연말 병원비 청구 안내',
      text:
        '안녕하세요, 고객님. 새해 인사드리려고 연락드렸어요.\n\n' +
        '작년 한 해 잘 마무리하셨는지요. 올해는 병원 갈 일 없이 편안하게 지내시면 좋겠습니다.\n\n' +
        '연말에 다니신 병원이 있거나 청구할 게 남아 있으면 언제든 말씀 주세요. 제가 챙겨 드릴게요.\n\n' +
        '올해도 잘 부탁드립니다.'
    },
    {
      id: 'ny-check', icon: '🔎', title: '새해 보장점검 제안', when: '1월', cat: 'care',
      sum: '증권 사진 한 장으로 보장·보험료 정리표',
      text:
        '고객님, 새해 복 많이 받으세요.\n\n' +
        '새해에 보장 한 번 정리해 드리면 좋을 것 같아 연락드렸어요. 작년에 다니신 병원, 새로 태어난 가족, 바뀐 직장 같은 게 있으면 지금 보장이랑 맞는지 같이 봐 드리고 싶어서요.\n\n' +
        '증권 사진만 보내 주시면 제가 담보랑 보험료 정리해서 표로 보내 드릴게요. 한 30분이면 정리돼요.\n\n' +
        '바쁘시면 편하실 때 보내 주셔도 됩니다.'
    },
    {
      id: 'ny-silson', icon: '💧', title: '실손 5세대 전환 할인 안내', when: '~2027.5.22', cat: 'care',
      sum: '5세대 전환 5/22까지 3년 반값 — 보장 축소와 비교',
      text:
        '고객님, 실손보험 5세대 전환 할인 이야기가 있어서 연락드렸어요.\n\n' +
        '2013년 3월 전에 실손 드셨고 재가입 조건이 없으면, 5월 22일까지 5세대로 바꿨을 때 3년 동안 보험료를 반값으로 내요.\n\n' +
        '대신 도수치료나 비급여 주사처럼 자주 쓰시는 보장은 줄어듭니다. 그래서 무조건 바꾸는 게 아니라, 지금 어떻게 쓰고 계신지 보고 비교해 드리는 게 맞아요.\n\n' +
        '증권 있으시면 사진 한 장만 보내 주세요. 나이랑 지금 보험료 보고 얼마 차이 나는지 계산해 드릴게요.'
    },
    {
      id: 'ny-tax', icon: '🧾', title: '연말정산 보장성보험료 안내', when: '1~2월', cat: 'season',
      sum: '보장성보험료 100만원까지 12% 세액공제 안내',
      text:
        '고객님, 연말정산 때 보장성보험료 100만원까지 12% 돌려받는 거 아시죠?\n\n' +
        '실손보험료랑 자동차보험료도 같은 100만원에 합쳐 계산돼서, 많이들 그걸로 한도를 다 채우세요.\n\n' +
        '혹시 놓치신 것 같거나 납입증명서가 필요하시면 말씀 주세요. 발급 방법부터 알려 드릴게요.'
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

  /* 복사 결과를 버튼 글자와 토스트로 함께 알립니다 */
  function copyFlash(btn, ok, doneLabel, resetLabel, mainMsg, subMsg) {
    if (!ok) {
      if (window.PORTAL_TOAST) window.PORTAL_TOAST('복사하지 못했습니다', '문구를 길게 눌러 직접 복사해 주세요');
      return;
    }
    if (window.PORTAL_TOAST) window.PORTAL_TOAST(mainMsg || '복사했습니다', subMsg || '카톡에 붙여넣어 보내세요');
    if (!btn) return;
    btn.classList.add('done');
    btn.textContent = doneLabel || '복사됨 ✓';
    setTimeout(() => { btn.classList.remove('done'); btn.textContent = resetLabel || '문구 복사'; }, 1800);
  }

  const MSG_CATS = [
    ['all', '전체'],
    ['claim', '청구·서류'],
    ['care', '가입·갱신'],
    ['season', '시즌 인사']
  ];
  let msgCat = 'all';

  function msgCardHtml(m) {
    return '<div class="msg-item" data-id="' + m.id + '" data-cat="' + m.cat + '">' +
      '<div class="msg-top"><h3>' + m.icon + ' ' + esc(m.title) + '</h3><span class="msg-when">' + esc(m.when) + '</span></div>' +
      '<p class="msg-sum">' + esc(m.sum) + '</p>' +
      '<div class="msg-foot">' +
        '<button type="button" class="msg-copy">복사하기</button>' +
        '<button type="button" class="msg-open" aria-expanded="false">문구 보기</button>' +
      '</div>' +
      '<div class="msg-body" hidden>' +
        '<textarea rows="6" aria-label="' + esc(m.title) + ' 멘트">' + esc(stored(m.id) || m.text) + '</textarea>' +
        '<div class="msg-body-foot">' +
          '<span class="msg-edit-note">고치면 이 브라우저에만 저장됩니다</span>' +
          '<button type="button" class="msg-reset" title="처음 문구로 되돌리기">되돌리기</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderMsgs() {
    $('#msgList').innerHTML = MSGS.map(msgCardHtml).join('');
  }

  function applyMsgFilter() {
    $$('#msgList .msg-item').forEach((el) => {
      el.hidden = !(msgCat === 'all' || el.dataset.cat === msgCat);
    });
    $$('#msgChips button').forEach((b) => {
      const on = b.dataset.mcat === msgCat;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function initMsgs() {
    const cnt = $('#msgCount');
    if (cnt) cnt.textContent = MSGS.length + '종';
    const chips = $('#msgChips');
    if (chips) {
      chips.innerHTML = MSG_CATS.map((c) => {
        const n = MSGS.filter((m) => c[0] === 'all' || m.cat === c[0]).length;
        return '<button type="button" data-mcat="' + c[0] + '" class="' + (c[0] === msgCat ? 'on' : '') + '" aria-pressed="' + (c[0] === msgCat ? 'true' : 'false') + '">' +
          esc(c[1]) + '<em>' + n + '</em></button>';
      }).join('');
      chips.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-mcat]');
        if (!b) return;
        msgCat = b.dataset.mcat;
        applyMsgFilter();
      });
    }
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
      if (!def) return;
      if (ta.value === def.text) { try { localStorage.removeItem(MSG_KEY(id)); } catch (err) {} }
      else store(id, ta.value);
    });

    box.addEventListener('click', (e) => {
      const item = e.target.closest('.msg-item');
      if (!item) return;
      const id = item.dataset.id;
      const def = MSGS.filter((m) => m.id === id)[0];
      if (!def) return;
      const ta = item.querySelector('textarea');

      const btn = e.target.closest('.msg-copy');
      if (btn) {
        copyText(ta.value).then((ok) => copyFlash(btn, ok, '복사됨 ✓', '복사하기', '카톡 멘트를 복사했습니다', def.title));
        return;
      }
      const openBtn = e.target.closest('.msg-open');
      if (openBtn) {
        const body = item.querySelector('.msg-body');
        const show = body.hidden;
        body.hidden = !show;
        openBtn.setAttribute('aria-expanded', show ? 'true' : 'false');
        openBtn.textContent = show ? '접기' : '문구 보기';
        item.classList.toggle('open', show);
        if (show) autosize(ta);
        return;
      }
      const rst = e.target.closest('.msg-reset');
      if (rst) {
        ta.value = def.text;
        autosize(ta);
        try { localStorage.removeItem(MSG_KEY(id)); } catch (err) {}
        if (window.PORTAL_TOAST) window.PORTAL_TOAST('처음 문구로 되돌렸습니다', def.title);
      }
    });
    applyMsgFilter();
  }

  /* ══════════════════ 7) 12월 마감·한시 체크 ══════════════════
     2026년 12월 GA 소식지(손해 12개사 · 생명 16개사, 12-15 정리)에서
     12/31 마감·한시 특판·1월 개정 항목만 골랐습니다. */
  const YE_ITEMS = [
    /* ── 손해보험 ── */
    { id: 'meritz-surg', co: '메리츠화재', g: '손해', date: '2026-12-31', kind: '마감', tag: '한도 상향 종료',
      title: '1~5종 수술비 체증형 한도 상향 종료',
      body: '12월 한정으로 2종 50만·3종 300만(최대 2종 100만·3종 600만)까지 상향 운영 중입니다. 1월부터는 원래 한도로 돌아갑니다.',
      tip: '12월 31일까지 1~5종 수술비 체증형 한도가 올라가 있고, 1월부터는 원래 한도로 돌아갑니다. 지금 조건으로 비교해 보시겠어요?' },
    { id: 'hana-gogo', co: '하나손보', g: '손해', date: '2026-12-31', kind: '한시', tag: '한도 상향',
      title: '5N5 1640 고고당 한도 상향 (12월)',
      body: '40세까지 300만·30세까지 500만으로 한도가 상향 운영 중이며 12월 31일 종료됩니다. 같은 날 하나손보 판매종료 4종도 함께 끝납니다.',
      tip: '이번 달엔 5N5 고고당 한도가 40세까지 300만·30세까지 500만까지 열려 있고, 12월 31일까지 적용됩니다.' },
    { id: 'hana-noex', co: '하나손보', g: '손해', date: '', by: '2026-12-31', when: '12월 한시', kind: '한시', tag: '한시 운영',
      title: '무고지 운전자보험 한시 운영',
      body: '12월 한시로 무고지 운전자보험을 운영 중입니다. 정확한 종료일은 공지 원문을 확인하세요.',
      tip: '무고지 운전자보험은 12월 한시로 운영 중입니다.' },
    { id: 'nhfire-2', co: '농협손보', g: '손해', date: '2026-12-31', kind: '마감', tag: '판매종료·할인 삭제',
      title: '상품 2종 종료(27.1.1) + 매월 5% 할인·5만 프리패스·고액할인 삭제',
      body: '12월 31일 마감 후 2027년 1월 1일 상품 2종이 종료되고 매월 5% 할인·5만 프리패스·고액할인이 삭제됩니다. 간편실손 보험료는 40,200원→54,872원 인상이 확정됐습니다.',
      tip: '12월 31일 이후 상품 2종이 종료되고 할인 특약도 없어집니다. 간편실손 보험료 인상도 확정된 상태라 지금 조건을 확인해 보시는 게 좋습니다.' },
    { id: 'heungkuk-0545', co: '흥국화재', g: '손해', date: '2026-12-31', kind: '한시', tag: '조건 개정 예고',
      title: '0545 납입면제 조건 1월 개정 · 더플러스 최저P 1만 연장',
      body: '12월 31일까지 더플러스 최저 보험료 1만 원 연장이 적용되고, 0545 납입면제 조건은 1월에 개정됩니다.',
      tip: '더플러스 최저 보험료 1만 원 연장은 12월 31일까지이고, 0545 납입면제 조건은 1월부터 바뀝니다.' },
    { id: 'lina-325', co: '라이나손보', g: '손해', date: '2026-12-31', kind: '한시', tag: '한시 판매',
      title: "3.2.5 '5년 내 암만 고지' 마지막 달",
      body: '라이나손보 3.2.5 유병자 상품의 5년 내 암만 고지하는 조건이 12월까지 운영됩니다.',
      tip: '5년 내 암만 고지하는 3.2.5 조건은 12월이 마지막입니다. 해당되시면 청약 전 인수 조건을 확인해 보세요.' },
    { id: 'heungkuk-silson', co: '흥국화재', g: '손해', date: '2026-12-21', kind: '마감', tag: '보험료 조정',
      title: '단독실손 보험료 조정 (12/21~ · 폭 미정)',
      body: '12월 21일부터 단독실손 보험료가 조정됩니다(폭 미정). 계약전환·단체전환·개인재개·재매입·유병자실손은 제외입니다.',
      tip: '12월 21일부터 단독실손 보험료가 조정됩니다. 대상 계약인지 미리 확인해 보세요.' },
    { id: 'hyundai-2q', co: '현대해상', g: '손해', date: '', by: '2026-12-31', when: '12월 중(미정)', kind: '한시', tag: '한시 종료',
      title: '간편 2Q-PASS 간병인사용일당 20만 종료',
      body: '12월 중 종료 예정이며 정확한 종료일은 아직 정해지지 않았습니다. 12월 안에 조건 확인이 필요합니다.',
      tip: '간편 2Q-PASS 간병인사용일당 20만 조건이 12월 중 종료됩니다. 정확한 날짜가 정해지지 않아 미리 확인해 두시는 게 좋습니다.' },
    /* ── 생명보험 ── */
    { id: 'kbcard', co: 'KB라이프', g: '생명', date: '2026-12-31', kind: '한시', tag: '카드 프로모션',
      title: 'KB카드 자동납부 프로모션 — 24개월 월 최대 18,000원',
      body: '12월 1일~31일 신청분 대상. KB카드 자동납부 시 24개월 동안 월 최대 18,000원 할인.',
      tip: 'KB카드 자동납부로 24개월 월 최대 18,000원 할인이 되고, 12월 31일까지입니다.' },
    { id: 'mirae-fc', co: '미래에셋생명', g: '생명', date: '2026-12-26', kind: '마감', tag: '신청 마감',
      title: 'FC 본인·가족계약 마감 (건강보험군 예외)',
      body: '12월 26일 마감. 건강보험군은 예외입니다.',
      tip: 'FC 본인·가족계약 마감이 12월 26일입니다(건강보험군 예외).' },
    { id: 'kblife-cancer', co: 'KB라이프', g: '생명', date: '2026-12-31', kind: '마감', tag: '판매 종료',
      kw: '암주치 암주요치료 암주요치료특약',
      title: '하이클래스 암주요치료 특약 판매 종료',
      body: '비급여에 더해 급여 전액본인부담금까지 연 2,000만×10년=최대 2억, 40세 남 7,880원. 12월 31일 판매 종료.',
      tip: '하이클래스 암주요치료 특약이 12월 31일 판매 종료됩니다. 급여 전액본인부담금까지 담는 구조예요.' },
    { id: 'samsunglife-cancer', co: '삼성생명', g: '생명', date: '2026-12-31', kind: '마감', tag: '12월 한정 판매',
      title: '「10년 암치료비」·프리미엄 암치료비플랜 판매 종료',
      body: '진단 후 10년을 보장하는 구조. 프리미엄 플랜은 8대 항암 각 2,000만, 최고 16억. 12월 한정입니다.',
      tip: '10년 암치료비와 프리미엄 암치료비플랜은 12월이 마지막 판매입니다.' },
    { id: 'linalife-end', co: '라이나생명', g: '생명', date: '2026-12-31', kind: '마감', tag: '판매 종료',
      title: '1-5종 2,000만 앙코르·레켐비 3,500만·수술특약 등 판매 종료',
      body: '1-5종 2,000만 앙코르, 레켐비 3,500만, 수술특약·3.2.5 어무디·5·10·5 수술특약이 12월 31일 판매 종료됩니다. THE채우는 유병자 UW 완화도 종료됩니다.',
      tip: '1-5종 앙코르·레켐비 3,500만·수술특약이 12월 31일 판매 종료되고 유병자 UW 완화도 끝납니다.' },
    { id: 'mirae-uw', co: '미래에셋생명', g: '생명', date: '2026-12-31', kind: '한시', tag: '인수 한도 상향',
      title: '인수한도 상향 — 항암방사선 7,000만·간병 합산 20만·대상포진 100만',
      body: '12월 31일까지 인수 한도가 상향 운영됩니다.',
      tip: '미래에셋생명 인수한도가 12월 31일까지 상향 운영됩니다.' },
    { id: 'heungkuklife-disc', co: '흥국생명', g: '생명', date: '2026-12-31', kind: '한시', tag: '할인 연장',
      title: '고액할인제도 특별 연장 + 전 상품 고객할인',
      body: '건강체 8만·유병자 10만 초과분 50%, 최대 5,000원/월. 전 상품 고객할인도 12월까지입니다.',
      tip: '고액할인 특별 연장과 전 상품 고객할인은 12월 31일까지입니다.' },
    { id: 'hanhwalife-end', co: '한화생명', g: '생명', date: '2026-12-31', kind: '마감', tag: '판매중지',
      title: '치매담은간병플러스·밸류플러스 2.0 판매중지 · 보장통장 3종 종료',
      body: '12월 31일 판매중지. 2027년 1월 가입분부터 1~5등급 복합재가급여가 월 82만→20만 원 수준으로 줄어듭니다.',
      tip: '치매담은간병플러스는 12월 31일 판매중지되고, 1월부터 복합재가급여가 월 20만 원 수준으로 줄어듭니다.' },
    { id: 'nhlife-close', co: '농협생명', g: '생명', date: '2026-12-31', kind: '마감', tag: '신계약 마감',
      title: '신계약 마감 21:00 (전자청약 즉시출금 23:00)',
      body: '12월 31일은 오후 9시까지 신계약 청약을 받고, 전자청약 즉시출금은 밤 11시까지입니다.',
      tip: '농협생명 신계약 마감은 12월 31일 21시, 전자청약 즉시출금은 23시까지입니다.' },
    /* ── 2027.1.1 예고 ── */
    { id: 'hyundai-jan', co: '현대해상', g: '손해', date: '2027-01-01', kind: '예고', tag: '1월 개정',
      title: '내삶엔N 개정·보장한도 축소',
      body: '2027년 1월 1일부터 내삶엔N이 개정되고 보장한도가 축소됩니다.',
      tip: '1월부터 내삶엔N 조건이 바뀌니, 새 계약 전에 현재 조건을 확인해 두세요.' },
    { id: 'commission-4y', co: '하나손보·롯데손보', g: '손해', date: '2027-01-01', kind: '예고', tag: '수수료 분급',
      title: '수수료 4년 분급 시작 (하나 2027.1 · 롯데 27.1)',
      body: '하나손보와 롯데손보가 2027년 1월 접수분부터 수수료 4년 분급을 시작합니다. 롯데는 2029년 1월부터 7년 분급 예정입니다.',
      tip: '2027년 1월부터 새로 맺는 계약은 보험사 수수료 기준이 바뀌어요. 고객님 보험료에 어떻게 반영되는지는 회사 공지가 나오면 정리해서 알려드릴게요.' },
    { id: 'linalife-jan', co: '라이나생명', g: '생명', date: '2027-01-01', kind: '예고', tag: '1월 개정',
      title: '보험료 인상·판매종료·저해지 환급률 인하',
      body: '2027년 1월 1일부터 라이나생명 일부 상품의 보험료 인상·판매종료·저해지 환급률 인하가 적용됩니다.',
      tip: '2027년 1월부터 라이나생명 일부 상품의 보험료가 오르거나 판매가 종료되고, 저해지 환급률도 인하돼요. 가입 예정이시면 12월 안에 지금 조건을 확인해 보세요.' },
    { id: 'hanhwa-jan', co: '한화생명', g: '생명', date: '2027-01-01', kind: '예고', tag: '1월 개정',
      title: '뇌심 진단비 20% 이상·무관디·관절질환치료 약 15% 인상 · 하나로H종신 10년 환급률 40%대',
      body: '2027년 1월 1일부터 뇌심 진단비 인상 등이 적용됩니다.',
      tip: '2027년 1월부터 한화생명 뇌심 진단비 보험료가 20% 넘게 오르고, 관절질환 치료 담보도 15% 안팎 올라요. 가입 예정이시면 미리 확인해 보세요.' },
    { id: 'shinhan-bike', co: '신한라이프', g: '생명', date: '2027-01-01', kind: '예고', tag: '1월 개정',
      title: '이륜차 부담보 특약 도입 — 12월에 운행 여부 확인',
      body: '2027년 1월 1일부터 이륜차 부담보 특약이 도입됩니다. 12월에 이륜차 운행 여부를 확인해 두세요.',
      tip: '2027년 1월부터 신한라이프에 이륜차 부담보 특약이 생겨요. 이륜차 운행 중이시면 미리 확인해 두시면 좋아요.' }
  ];

  const YE_CATS = [
    ['all', '전체'], ['mak', '12월 마감'], ['han', '한시·프로모션'], ['ye', '1월 예고'],
    ['손해', '손해보험'], ['생명', '생명보험']
  ];

  function yeCatOk(it, c) {
    if (c === 'all') return true;
    if (c === 'mak') return it.kind === '마감';
    if (c === 'han') return it.kind === '한시';
    if (c === 'ye') return it.kind === '예고';
    return it.g === c;
  }

  function yeDday(it) {
    /* 날짜가 없는 항목도 by(기간 말일)가 있으면 그 날을 기준으로 만료를 판단합니다.
       예: '12월 한시'는 2026-12-31 이 지나면 종료로 표시 */
    const endV = it.date || it.by || '';
    if (!endV) return { cls: '', text: it.when || '일정 미정', over: false };
    const d = parseDate(endV);
    if (!d) return { cls: '', text: it.when || '일정 미정', over: false };
    const days = Math.round((d - today0()) / 86400000);
    if (days < 0) {
      /* 1월 예고처럼 '시행일'인 항목은 지난 뒤에 '종료'가 아니라 '적용'입니다 */
      if (it.kind === '예고') return { cls: 'over', text: '적용', over: false };
      return { cls: 'over', text: '종료', over: true };
    }
    if (days === 0) return { cls: 'hot', text: 'D-DAY', over: false };
    if (days <= 7) return { cls: 'hot', text: 'D-' + days, over: false };
    if (days <= 14) return { cls: 'soon', text: 'D-' + days, over: false };
    return { cls: '', text: 'D-' + days, over: false };
  }

  function yeCard(it) {
    const dd = yeDday(it);
    const md = it.date ? (+it.date.slice(5, 7)) + '.' + (+it.date.slice(8, 10)) : (it.when || '일정 미정');
    const kindCls = it.kind === '마감' ? 'k-mak' : (it.kind === '한시' ? 'k-han' : 'k-ye');
    return '<article class="ye-card ' + kindCls + (dd.over ? ' ended' : '') + '" data-id="' + esc(it.id) + '">' +
      '<div class="ye-card-top">' +
        '<span class="ye-date">' + esc(md) + '</span>' +
        '<span class="ye-dday ' + dd.cls + '">' + esc(dd.text) + '</span>' +
        '<span class="ye-g g-' + esc(it.g) + '">' + esc(it.g) + '</span>' +
        '<span class="ye-tag">' + esc(it.tag) + '</span>' +
      '</div>' +
      '<span class="ye-co">' + esc(it.co) + '</span>' +
      '<h3 class="ye-title">' + esc(it.title) + '</h3>' +
      '<p class="ye-body">' + esc(it.body) + '</p>' +
      (it.tip ? '<div class="ye-tip"><span class="ye-tip-lb">고객 안내 한 줄</span><p>' + esc(it.tip) + '</p>' +
        '<div class="ye-tip-acts">' +
          '<button type="button" class="ye-copy" data-id="' + esc(it.id) + '" data-kind="line">문구 복사</button>' +
          '<button type="button" class="ye-copy kakao" data-id="' + esc(it.id) + '" data-kind="kakao">카톡 문구 복사</button>' +
        '</div></div>' : '') +
    '</article>';
  }

  /* 고객에게 바로 붙여넣어 보내는 카톡 안내 문구 */
  function yeKakaoMsg(it) {
    if (!it.tip) return '';
    const head = it.kind === '마감' ? '고객님, 연말에 마감되는 보험 조건이 있어서 미리 알려드려요.'
      : (it.kind === '한시' ? '고객님, 이번 달까지 열려 있는 보험 조건이 있어서 미리 알려드려요.'
      : '고객님, 새해부터 바뀌는 보험 조건이 있어서 미리 알려드려요.');
    return head + '\n\n' + it.tip + '\n\n' +
      '가입이나 변경 생각하고 계시면 편하게 말씀 주세요. 지금 조건이 맞는지 확인해서 알려드릴게요.';
  }

  function yeSummaryMsg(rows) {
    const list = rows.filter((it) => it.tip && !yeDday(it).over);
    if (!list.length) return '';
    const shown = list.slice(0, 6);
    let s = '고객님, 연말에 챙겨두시면 좋은 보험 조건만 추려서 알려드려요.\n\n';
    s += shown.map((it) => '• ' + it.co + ' — ' + it.tip).join('\n');
    if (list.length > shown.length) s += '\n• 외 ' + (list.length - shown.length) + '건은 고객님께 맞는 것만 골라서 알려드릴게요.';
    s += '\n\n궁금하신 점 있으시면 편하게 말씀 주세요.';
    return s;
  }

  function initYearend() {
    const box = $('#yeList');
    if (!box) return;
    const chips = $('#yeChips'), qEl = $('#yeQ');
    const hideEl = $('#yeHideEnded'), statEl = $('#yeStat');
    let cat = 'all';
    let hideEnded = false;
    let lastRows = [];

    /* 2026년 12월 소식지 기준 자료라, 12/31이 지나면 그 사실을 화면에 알립니다 */
    const ARCHIVED = today0() > parseDate('2026-12-31');

    function render() {
      const q = (qEl.value || '').trim().toLowerCase();
      let rows = YE_ITEMS.filter((it) => {
        if (!yeCatOk(it, cat)) return false;
        if (!q) return true;
        return (it.co + ' ' + it.title + ' ' + it.body + ' ' + it.tag + ' ' + it.g + ' ' + (it.kw || '')).toLowerCase().indexOf(q) >= 0;
      });
      rows.sort((a, b) => {
        const ao = yeDday(a).over ? 1 : 0, bo = yeDday(b).over ? 1 : 0;
        if (ao !== bo) return ao - bo;
        const ad = a.date || a.by || '9999-12-31', bd = b.date || b.by || '9999-12-31';
        if (ad !== bd) return ad < bd ? -1 : 1;
        return a.co.localeCompare(b.co, 'ko');
      });
      const endedAll = rows.filter((it) => yeDday(it).over).length;
      if (hideEnded) rows = rows.filter((it) => !yeDday(it).over);
      lastRows = rows;
      box.innerHTML = rows.map(yeCard).join('');
      const empty = $('#yeEmpty');
      if (empty) empty.hidden = rows.length > 0;
      const cnt = $('#yeCount');
      if (cnt) cnt.textContent = rows.length + '건';
      if (statEl) {
        const total = YE_ITEMS.filter((it) => yeCatOk(it, cat)).length;
        statEl.className = 'ye-stat' + (ARCHIVED ? ' is-archived' : '');
        statEl.textContent = ARCHIVED
          ? '2026년 12월 소식지 기준 · 기간이 지나 ' + endedAll + '건이 종료로 표시됩니다. 2027년 1월 소식지로 새로 정리해 올립니다.'
          : '이 화면 ' + total + '건 · 진행 ' + (total - endedAll) + '건 · 종료 ' + endedAll + '건';
      }
      if (chips) {
        chips.innerHTML = YE_CATS.map((c) => {
          const n = YE_ITEMS.filter((it) => yeCatOk(it, c[0])).length;
          return '<button type="button" data-cat="' + esc(c[0]) + '" class="' + (c[0] === cat ? 'on' : '') + '">' +
            esc(c[1]) + '<em>' + n + '</em></button>';
        }).join('');
      }
    }

    if (hideEl) hideEl.addEventListener('change', () => { hideEnded = hideEl.checked; render(); });

    if (chips) chips.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-cat]');
      if (!b) return;
      cat = b.dataset.cat;
      render();
    });
    if (qEl) qEl.addEventListener('input', render);
    const clr = $('#yeClear');
    if (clr) clr.addEventListener('click', () => { qEl.value = ''; render(); qEl.focus(); });
    const rst = $('#yeReset');
    if (rst) rst.addEventListener('click', () => { cat = 'all'; if (qEl) qEl.value = ''; render(); });

    box.addEventListener('click', (e) => {
      const btn = e.target.closest('.ye-copy');
      if (!btn) return;
      const it = YE_ITEMS.filter((x) => x.id === btn.dataset.id)[0];
      if (!it || !it.tip) return;
      const isKakao = btn.dataset.kind === 'kakao';
      copyText(isKakao ? yeKakaoMsg(it) : it.tip).then((ok) => {
        copyFlash(btn, ok, '복사됨 ✓', isKakao ? '카톡 문구 복사' : '문구 복사',
          isKakao ? '카톡 안내 문구를 복사했습니다' : '고객 안내 한 줄을 복사했습니다', '카톡에 붙여넣어 보내세요');
      });
    });

    const sumBtn = $('#yeSummaryCopy');
    if (sumBtn) sumBtn.addEventListener('click', () => {
      const txt = yeSummaryMsg(lastRows);
      if (!txt) { if (window.PORTAL_TOAST) window.PORTAL_TOAST('복사할 항목이 없습니다', '종료되지 않은 항목이 있을 때 쓸 수 있어요'); return; }
      copyText(txt).then((ok) => copyFlash(sumBtn, ok, '요약 복사됨 ✓', '보이는 항목 요약 카톡 복사', '보이는 항목 요약을 복사했습니다', '카톡에 붙여넣어 보내세요'));
    });

    render();
  }

  /* ══════════════════ 8) 2027년 새해 변경점 ══════════════════
     2026.12.31 기준 공개 자료(금융위·금감원·생손보협회 보도자료, 한국소비자원 피해예방주의보, 2026.12.2 국회 통과 법률안, 재정경제부 보도참고자료)만 담았습니다.
     확정 / 예정 / 미확정 / 시행 중을 구분해, 확정되지 않은 숫자를 사실처럼 안내하지 않게 했습니다. */
  const NY_ITEMS = [
    { id: 'car-8wk', g: '자동차', when: '2026.9.10 사고부터', date: '2026-09-10', status: '시행 중', org: '국토교통부',
      title: '경상환자 8주 넘게 치료하면 자배원 심사 (8주룰)',
      body: '상해 12~14급 염좌·단순 타박상 환자가 8주를 넘겨 치료하려면 자동차손해배상진흥원의 치료 필요성 검토를 받아야 합니다. 사고일부터 7주 안에 보험사에 서류를 내고, 진흥원이 7일 안에 결과를 알려 줍니다. 영유아·임산부는 원칙적으로 심사 대상이 아니고, 골절 등 1~11급은 대상이 아닙니다.',
      tip: '사고 나고 8주 넘게 치료받으실 땐 진흥원 심사를 먼저 받으셔야 해요. 서류 준비는 제가 도와드릴게요.',
      src: '자동차손해배상 보장법 시행령 개정 · 2026.9.10 이후 사고부터',
      url: 'https://www.fsc.go.kr/po010103' },
    { id: 'car-future', g: '자동차', when: '2027년 갱신 계약 대부분', date: '2026-10-25', status: '시행 중', org: '금융감독원',
      title: '경상환자 향후치료비는 원칙적으로 지급하지 않음',
      body: '2026.9.10 이후 개정 약관으로 맺고 10.25 이후 보험기간이 시작되는 계약부터 적용됩니다. 향후치료비는 1~11급 중상환자 가운데 장래 치료 필요성이 객관적으로 인정되는 경우에만 지급하고, 염좌·타박상 경상환자(12~14급)에게는 실제 발생한 치료비만 보상합니다. 자동차보험은 1년마다 갱신되므로 2027년 갱신 계약은 대부분 새 기준입니다.',
      tip: '2027년에 자동차보험 갱신하시면 경상환자 향후치료비 기준이 새로 적용돼요. 사고 났을 때 치료비 청구 방식이 달라집니다.',
      src: '자동차보험 표준약관 개정 · 2026.10.25 이후 보험기간 개시 계약',
      url: 'https://www.fsc.go.kr/po010103' },
    { id: 'fee-cap', g: '보험 제도', when: '2027.1.1 계약부터', date: '2027-01-01', status: '확정', org: '금융위·금감원',
      title: '판매수수료 지급한도 상한 — 계약체결비용·표준해약공제액 중 적은 금액',
      body: '2027년 1월 1일 이후 체결되는 계약부터 행정지도가 적용됩니다. 선지급수수료와 유지관리수수료를 각각 계약체결비용 이내에서, 계약체결비용과 표준해약공제액(종신사망보험은 1.4배) 중 적은 금액을 넘지 않게 지급합니다. 계약체결비용 공시 확대는 2027년 2월 1일 이후 체결 계약부터입니다.',
      tip: '2027년 1월부터 새로 맺는 계약은 수수료 기준이 바뀌어요. 보험료에 어떻게 반영되는지 회사 공지 나오면 정리해서 알려 드릴게요.',
      src: '금융위·금감원 보도자료 2026.11.26',
      url: 'https://www.fsc.go.kr/po010103/88236' },
    { id: 'fee-split', g: '보험 제도', when: '2027.1.1 계약부터', date: '2027-01-01', status: '확정', org: '금융위원회',
      title: '보험 판매수수료 분급제 — 2027~2028년 계약은 최대 4년, 2029년부터 최대 7년 분급',
      body: '2027년 1월 1일 이후 체결하는 보장성 보험계약(일반손해보험·자동차보험 제외)부터 보험설계사에게 지급하는 판매수수료가 선지급수수료와 유지관리수수료(매월 분급)로 나뉩니다. 2027~2028년 계약은 최대 4년간 유지관리수수료를 매월 계약체결비용의 1.5% 이내, 공통비를 0.4% 이내로 지급하고, 2029년 1월 이후 계약은 최대 7년간 유지관리수수료 0.8% 이내, 공통비 0.4% 이내에 5~7년 차 장기유지관리수수료 0.4% 이내를 더할 수 있습니다. 수수료 총액을 줄이는 것이 아니라 지급 시기를 나누는 제도이고, 이미 가입한 계약의 보장 내용은 달라지지 않습니다. GA 소속 설계사에 대한 1,200%룰은 2026년 7월 1일부터 적용 중이며, 1차연도 수수료 외에 정착지원금·시책 수수료까지 포괄해 한도를 산정합니다. 상품별 수수료율은 보험사가 GA와 협의해 확정합니다. 업계 보도에 따르면 금융위는 2026년 12월 29~30일 주요 생·손보사의 준비 상황을 최종 점검했고, GA에 새 기준을 보낸 원수사가 3~4곳에 그쳐 새 수수료율은 2027년 1월 초에 확인될 전망입니다.',
      tip: '2027년 1월부터 새로 가입하는 보장성 보험은 설계사 수수료를 나눠 지급하는 분급제로 바뀌어요. 이미 가입하신 보험의 보장 내용은 그대로이고, 계약을 오래 유지할수록 관리 서비스가 이어지도록 하는 제도예요.',
      src: '금융위 보도자료 2026.12.30 · 2026.1.14(1,200%룰) · 아주경제 2026.12.29(준비 점검)',
      url: 'https://www.fsc.go.kr/no010101/88497' },
    { id: 'car-none', g: '자동차', when: '2027.1.1', date: '2027-01-01', status: '확정', org: '국토부·금감원',
      title: '2027년 1월 1일 새로 시행되는 자동차보험 제도는 없음',
      body: '2027년 1월 1일에 맞춰 새로 시행된다고 발표된 자동차보험 제도는 없습니다. 다만 2027년에 갱신하는 계약은 대부분 2026년에 바뀐 보상 기준(향후치료비·8주룰)으로 다시 맺어집니다. 2027년 자동차보험료 인상·동결도 아직 협의 중입니다.',
      tip: '자동차보험은 1월에 새로 바뀌는 건 없어요. 갱신 시기가 오면 달라진 보상 기준으로 비교해 드릴게요.',
      src: '국토교통부·금융감독원 발표(2026.11 기준)',
      url: 'https://www.fsc.go.kr/po010103' },
    { id: 'tax-dep', g: '연말정산', when: '2027년 소득분부터', date: '2027-01-01', status: '확정', org: '소득세법 개정',
      title: '부양가족 소득요건 완화 — 100만원 → 300만원 (총급여 500만 → 750만원)',
      body: '2027년 소득분부터 기본공제대상자 소득요건이 소득금액 100만원에서 300만원으로, 근로소득만 있으면 총급여 500만원에서 750만원으로 올라갑니다. 보장성보험료 공제는 기본공제대상자를 피보험자로 해야 하므로, 피보험자로 인정되는 가족 범위가 넓어질 수 있습니다. 2026년 12월 2일 국회를 통과했고 공포 전입니다.',
      tip: '2027년 소득분부터 부양가족 소득 기준이 올라가요. 소득 있는 자녀 보험이 공제 대상이 되는지 그때 확인해 보시면 좋아요.',
      src: '소득세법 일부개정법률안(대안) 2026.12.2 국회 의결',
      url: 'https://nabo.go.kr/board/file/down.do?fid=33319791' },
    { id: 'tax-card', g: '연말정산', when: '2027년 사용분부터', date: '2027-01-01', status: '확정', org: '조세특례제한법 개정',
      title: '카드 소득공제 개편 — 대중교통 40% 우대 폐지, 신용 15% · 체크·현금 30%',
      body: '2027년에 쓴 금액부터 적용됩니다. 대중교통 40% 우대가 없어지고 신용카드 15%, 체크카드·현금영수증 30%로 바뀝니다. 2027년 1~2월에 하는 2026년 사용분 연말정산은 현행 기준 그대로입니다.',
      tip: '카드 공제는 2027년에 쓰는 것부터 바뀌어요. 2027년 초 연말정산(2026년 사용분)은 지금 기준 그대로입니다.',
      src: '조세특례제한법 일부개정법률안(대안) 2026.12.2 국회 의결',
      url: 'https://nabo.go.kr/board/file/down.do?fid=33319791' },
    { id: 'tax-rent', g: '연말정산', when: '2027년 지급분부터', date: '2027-01-01', status: '확정', org: '조세특례제한법 개정',
      title: '월세 세액공제 한도 1,000만원 → 1,400만원',
      body: '2027년에 지급하는 월세부터 공제 대상 월세 한도가 연 1,400만원으로 올라갑니다. 무주택 청년은 2029년까지 17% 공제율이 적용됩니다(종합소득 4,500만원 초과 7,000만원 이하).',
      tip: '2027년부터 월세 공제 한도가 1,400만원으로 올라요. 월세 내시는 분께 알려 드리면 좋겠네요.',
      src: '조세특례제한법 개정 · 재정경제부 보도참고자료 2026.12.3',
      url: 'https://www.mofe.go.kr/nw/nes/detailNesDtaView.do?menuNo=4010100&searchBbsId1=MOSFBBS_000000000028&searchNttId1=MOSF_000000000080140' },
    { id: 'inh-trust', g: '상속·증여', when: '2027.1.1 증여분부터', date: '2027-01-01', status: '확정', org: '상속세 및 증여세법 개정',
      title: '장애인신탁 증여세 불산입 한도 5억원 → 10억원',
      body: '장애인이 증여받은 재산을 신탁했을 때 증여세 과세가액에 넣지 않는 한도가 5억원에서 10억원으로 올라갑니다. 같은 날부터 국세청이 상속·증여세를 조사할 때 가상자산사업자에게도 자료를 일괄 조회하고 질문·조사할 수 있게 됩니다.',
      tip: '장애인 자녀 신탁은 2027년부터 10억까지 증여세를 매기지 않아요. 준비하고 계셨으면 시기를 맞춰 보세요.',
      src: '상속세 및 증여세법 개정 · 2027.1.1 이후 증여분',
      url: 'https://nabo.go.kr/board/file/down.do?fid=33319791' },
    { id: 'tax-ins', g: '연말정산', when: '2027년 1~2월 연말정산', date: '2027-02-01', status: '확정', org: '국세청·소득세법',
      title: '보장성보험료 세액공제 — 연 100만원 12% 그대로',
      body: '2027년 1~2월에 하는 2026년 귀속 연말정산도 지금 기준 그대로입니다. 일반 보장성보험료는 연 100만원까지 12%, 장애인전용은 따로 연 100만원까지 15%를 세액공제합니다. 자동차보험료·실손보험료도 같은 100만원 한도에 합쳐 계산합니다. 2026년 세법개정안에는 보험료 공제를 바꾸는 조항이 없었습니다.',
      tip: '연말정산 때 보장성보험료 100만원까지 12% 돌려받는 건 그대로예요. 실손이랑 자동차보험료도 합쳐서 계산됩니다.',
      src: '소득세법 제59조의4 · 2026년 세제개편안에 변경 없음',
      url: 'https://www.mofe.go.kr/nw/nes/detailNesDtaView.do?menuNo=4010100&searchBbsId1=MOSFBBS_000000000028&searchNttId1=MOSF_000000000080140' },
    { id: 'med-advisory', g: '보험 제도', when: '2027년 3월 시행 예정', date: '2027-03-01', status: '예정', org: '금감원·생손보협회',
      title: '의료자문 기준 개정 — 상급종합병원 진단은 원칙적으로 자문 제한, 자문기관은 소비자와 협의',
      body: '금융감독원은 생명·손해보험협회와 함께 「의료자문 표준내부통제기준」을 2026년 12월 28일 개정했습니다. 보험사 내규 개정과 전산시스템 정비 준비기간을 거쳐 2027년 3월부터 전면 시행 예정입니다. 상급종합병원(2026년 12월 기준 47곳)의 진단·수술·입원치료 등에 대한 의료자문은 원칙적으로 제한하고, 객관적인 필요성이 있을 때만 소비자보호 임원 등이 참여하는 의료자문관리위원회의 사전심의를 거쳐 실시합니다. 자체 의료자문 때에도 복수의 의료기관을 소비자에게 제시해 협의로 자문기관을 정하고, 주치의 소견을 포함한 보유 의료자료 일체를 자문의에게 제공하며, 구체적인 질의 내용은 소비자에게 미리 안내해 동의를 받아야 합니다. 요청 시 자문의 성명·면허번호를 비식별 처리한 자문회신서 원문 제공이 의무화되고, 질의서·회신서는 표준양식으로 통일됩니다. 보험금 부지급을 유발할 우려가 있는 성과평가지표(KPI)는 폐지되고, 의료자문 중개업체의 위·변조 방지체계와 개인정보 관리 실태는 연 1회 이상 현장 점검합니다. 대한의사협회 시범사업은 2027년 6월 말까지 연장되어 제3의료자문에서 자체 의료자문까지 확대됩니다(뇌질환·심혈관·후유장해(정형외과), 2026년 6~11월 594건). 한국소비자원은 2025년 보험 관련 피해구제 신청 930건 중 798건(85.8%)이 보험금 지급 거절 때문이고, 그중 538건(67.4%)이 주치의 진단·치료 불인정 사례였다고 밝혔습니다(2026.6.15 피해예방주의보). 상급종합병원 진단이라도 약관과 심사 결과에 따라 지급 여부가 정해지는 것은 같습니다.',
      tip: '2027년 3월부터 보험사가 상급종합병원 진단에 대해 의료자문을 하는 것이 원칙적으로 제한돼요. 자체 의료자문을 할 때도 여러 의료기관을 제시하고 고객님과 협의해 정하며, 질의 내용은 미리 동의를 받고 요청하면 자문회신서 원문도 받을 수 있어요.',
      src: '금감원 보도자료 2026.12.29 · 한국소비자원 피해예방주의보 2026.6.15',
      url: 'https://www.fss.or.kr/fss/bbs/B0000188/view.do?nttId=250695&menuNo=200218' },
    { id: 'law-enf', g: '보험 제도', when: '2027.3.9 시행 예정', date: '2027-03-09', status: '예정', org: '금융위원회',
      title: '보험업법 시행령 — 보험사기 등 위반자는 보험 모집 못 함',
      body: '모집종사자 결격사유 기준에 보험사기방지법 등이 더해지고, 대리점 업무정지에 갈음하는 과징금도 들어갑니다. 2026년 11월 25일부터 2027년 1월 4일까지 입법예고 중이고, 2027년 3월 9일 시행 예정입니다.',
      tip: '2027년 3월부터 보험사기 등으로 처벌받은 사람은 보험을 모집할 수 없게 돼요. 모집 질서를 위한 제도 개선이에요.',
      src: '금융위 보도자료 2026.11.24 · 입법예고',
      url: 'https://www.fsc.go.kr/po010103' },
    { id: 'terms', g: '보험 제도', when: '2027년 2분기 예정', date: '2027-04-01', status: '예정', org: '금융감독원',
      title: '표준약관 개선 — 가입한 특약만 담은 약관, 지급 기준 명확화',
      body: '생명·질병상해·실손·자동차 표준약관을 2027년 2분기에 개정할 예정입니다(보험업감독업무시행세칙 개정, 일정은 바뀔 수 있음). 가입한 특약만 담은 맞춤형 약관, 보험기간이 끝난 뒤 장해가 된 경우 지급 대상임을 명확히, 제3자 의료자문 전 사전 통지, 뇌혈관질환 검사에 MRA 명시, 자동차보험 휴대품(스마트워치 등) 보상과 견인비 기준 정리가 담겼습니다.',
      tip: '2027년 2분기부터는 약관이 가입한 특약만 담아서 나와요. 어려운 말도 쉬워지니 그때 다시 한 번 확인해 드릴게요.',
      src: '금감원 보도자료 2026.12.7',
      url: 'https://www.yna.co.kr/view/AKR20261207080400002' },
    { id: 'desc', g: '보험 제도', when: '2027.4부터 예정', date: '2027-04-01', status: '예정', org: '금융감독원',
      title: '상품설명서 첫 장에 보험료·보장·해약환급금 요약표',
      body: '2027년 4월부터 상품설명서 첫 장에 계약 요약표가 들어갑니다. 내용이 겹치던 약관요약서는 없어지고, 가입한 뒤에도 상품설명서를 조회할 수 있습니다. 자동차보험·실손의료보험은 이번 개편에서 제외됩니다.',
      tip: '4월부터 가입하면 설명서 첫 장에서 보험료랑 해약환급금을 한눈에 보실 수 있어요. 실손·자동차는 그대로입니다.',
      src: '금감원 보도자료 2026.12.14',
      url: 'https://www.fss.or.kr/fss/bbs/B0000188/view.do?nttId=250493&menuNo=200218' },
    { id: 'silson-switch', g: '실손', when: '2027.5.22 신청 마감', date: '2027-05-22', status: '확정', org: '금융위원회',
      title: '1·2세대 실손 5세대 전환 할인 — 3년 50%, 5월 22일까지',
      body: '2013년 3월 이전에 가입했고 약관 변경(재가입) 조건이 없는 실손은 5세대로 전환하면 3년 동안 5세대 보험료의 50%를 할인받습니다. 신청 기간은 2026년 11월 23일~2027년 5월 22일이고 연장 여부는 정해지지 않았습니다. 전환은 별도 심사 없이 되고, 보험금을 받지 않았다면 6개월 안에 청약을 철회할 수 있습니다.',
      tip: '2013년 3월 전에 실손 드셨으면 5월 22일까지 바꾸면 3년 반값이에요. 대신 도수·비급여 주사 같은 보장은 줄어드니 증권 보고 비교해 드릴게요.',
      src: '금융위 보도자료 2026.11.19 · 계약전환 할인제도',
      url: 'https://www.fsc.go.kr/po010103/88173' },
    { id: 'inh-biz', g: '상속·증여', when: '2027.7.1 상속개시분부터', date: '2027-07-01', status: '확정', org: '상증세법·조특법 개정',
      title: '가업상속공제 — 경영 20년 이상, 한도 경영연수×20억(최대 1,000억)',
      body: '피상속인이 20년 이상 경영해야 공제 대상이 되고, 한도는 경영연수×20억원(최대 1,000억원)입니다. 사후관리기간은 10년 이상으로 늘고, 일정 규모 이상은 이행상황을 매년 공시해야 합니다. 가업승계 증여세 과세특례도 2027년 7월 1일 증여분부터 같은 방향으로 바뀝니다.',
      tip: '가업 승계 상담하시는 분들은 7월 1일 전후로 요건이 달라져요. 상속·증여 일정 있으시면 미리 확인해 드릴게요.',
      src: '상속세 및 증여세법·조세특례제한법 개정 · 2027.7.1 시행',
      url: 'https://www.bkl.co.kr/law/insight/newsletter/6892' },
    { id: 'inh-pbr', g: '상속·증여', when: '2028.1.1 상속·증여분부터', date: '2028-01-01', status: '예정', org: '상증세법 개정',
      title: '저PBR 상장주식 평가 특례 — 시가보다 높게 평가될 수 있음',
      body: '최대주주 등이 보유한 PBR 0.8배 미만 상장주식은 보충적 평가방법으로 평가합니다. 국회 심의에서 적용 시기가 2027년 4월 1일에서 2028년 1월 1일 이후 상속·증여분으로 미뤄졌습니다. 세부 기준은 시행령으로 정합니다.',
      tip: '2028년부터 최대주주 등이 가진 저PBR 상장주식은 시가보다 높게 평가될 수 있어요. 상속·증여 준비하시는 분들은 일정 확인해 보시면 좋아요.',
      src: '상속세 및 증여세법 개정 · 2028.1.1 시행',
      url: 'https://www.bkl.co.kr/law/insight/newsletter/6892' },
    { id: 'silson24', g: '실손', when: '2027년 1분기 중', date: '', by: '2027-03-31', status: '예정', org: '금융위원회',
      title: "실손24 '미청구 보험금 찾기' — 최근 3년 안 받은 실손보험금 안내",
      body: '2027년 1분기 중 시작합니다. 앱에서 금융마이데이터 조회에 동의하면 카드 결제정보로 확인한 방문일자를 보험금 청구·지급정보와 비교해, 청구하지 않은 실손보험금을 알려 줍니다. 병원이 실손24에 연계돼 있으면 앱에서 바로 청구할 수 있습니다.',
      tip: '2027년 초부터 실손24에서 3년치 못 받은 실손보험금을 찾아준대요. 나오면 한 번 조회해 보세요.',
      src: '금융위 보도자료 2026.11.19',
      url: 'https://www.fsc.go.kr/po010103/88173' },
    { id: 'silson-rate', g: '실손', when: '2026.12.20 보도 · 이번 주 발표 예정', date: '', status: '미확정', org: '보험업계·금융당국',
      title: '2027년 실손보험료 인상폭 — 전 세대 평균 8~9% 전망, 최종 확정 전',
      body: '2026년 12월 20일 보도 기준, 보험사가 희망 인상률을 보험개발원에 제출해 요율 검증이 막바지이고 전 세대 평균 8~9% 인상이 전망됩니다. 최종 인상률은 생·손보협회 협의를 거쳐 이르면 이번 주 발표 예정이라 아직 확정 전입니다. 앞서 업계 건의안으로 1·2세대 4~6%, 3세대 15% 안팎, 4세대 18~20% 수준이 거론됐습니다. 1월 1일에 일괄 적용되는 게 아니라 각자 증권의 갱신일부터 반영되고, 세대·상품·보험사별 실제 인상률은 따로 정해집니다.',
      tip: '2027년 실손보험료는 전 세대 평균 8~9% 오를 전망이에요. 아직 확정 전이고 이르면 이번 주 발표 예정이에요. 1월 1일에 한꺼번에 오르는 게 아니라 고객님 증권의 갱신일부터 적용돼요.',
      src: '연합뉴스 2026.12.20 · 보험업계·금융당국 협의 중(확정 아님)',
      url: 'https://www.yna.co.kr/view/AKR20261219036100002' },
    { id: 'telemed', g: '의료·건강', when: '2026.12.24 시행', date: '2026-12-24', status: '확정', org: '보건복지부',
      title: '비대면진료 정식 시행 — 초진 7일·연 1회 30일, 같은 의원 월 2회 건보',
      body: '2025년 12월 개정 의료법이 2026년 12월 24일 시행됩니다. 최근 6개월 이내 같은 의료기관에서 같은 증상으로 대면진료를 받은 적이 있으면(일반) 지역·처방일수 제한이 없고, 대면 이력이 없으면(초진) 주소지와 같은 시·도 의원에서만 받을 수 있으며 처방은 7일 이내가 원칙입니다. 진료·처방 이력이 확인되고 기존 치료를 이어가야 하면 환자당 연 1회 30일 이내로 처방받을 수 있습니다. 같은 의료기관에서 월 2회까지 건강보험이 적용되고 그 밖에는 전액 본인부담입니다. 피부·안질환처럼 시각 정보가 필수인 질환은 화상진료, 그 외는 전화 등 음성진료도 가능합니다. 마약·향정신성의약품, 비만치료제, 사후피임약은 처방되지 않고, 진단서 등 증명서는 대면진료로 받아야 합니다. 시행 초기 6개월은 계도기간입니다.',
      tip: '24일부터 비대면진료가 정식 시행돼요. 최근 6개월 안에 같은 병원에서 같은 증상으로 진료받은 적이 있으면 지역·처방일수 제한 없이 받을 수 있고, 처음 받는 진료면 같은 시·도 의원에서 7일 이내 처방이 원칙이에요. 같은 병원에서 한 달에 2회까지 건강보험이 돼요.',
      src: '보건복지부 2026.12.20 발표 · 의료법 개정(2026.12.24 시행)',
      url: 'https://www.yna.co.kr/view/AKR20261217185700530' }
  ];

  const NY_CATS = [
    ['all', '전체'], ['보험 제도', '보험 제도'], ['실손', '실손'], ['자동차', '자동차'],
    ['의료·건강', '의료·건강'], ['연말정산', '연말정산·세법'], ['상속·증여', '상속·증여']
  ];

  const NY_ST_CLS = { '확정': 's-fix', '예정': 's-plan', '미확정': 's-und', '시행 중': 's-live' };

  function nyDday(it) {
    const endV = it.date || it.by || '';
    if (!endV) return null;
    const d = parseDate(endV);
    if (!d) return null;
    return Math.round((d - today0()) / 86400000);
  }

  function nyCard(it) {
    const dd = nyDday(it);
    const showDday = dd !== null && dd >= 0 && dd <= 120;
    const left = showDday ? (dd === 0 ? 'D-DAY' : 'D-' + dd) : '';
    return '<article class="ye-card ny-card ' + (NY_ST_CLS[it.status] || '') + '" data-id="' + esc(it.id) + '">' +
      '<div class="ye-card-top">' +
        '<span class="ye-date">' + esc(it.when) + '</span>' +
        '<span class="ny-st ' + (NY_ST_CLS[it.status] || '') + '">' + esc(it.status) + '</span>' +
        (left ? '<span class="ye-dday">' + esc(left) + '</span>' : '') +
        '<span class="ye-g">' + esc(it.g) + '</span>' +
        '<span class="ye-tag">' + esc(it.org) + '</span>' +
      '</div>' +
      '<h3 class="ye-title">' + esc(it.title) + '</h3>' +
      '<p class="ye-body">' + esc(it.body) + '</p>' +
      (it.tip ? '<div class="ye-tip"><span class="ye-tip-lb">고객 안내 한 줄</span><p>' + esc(it.tip) + '</p>' +
        '<div class="ye-tip-acts">' +
          '<button type="button" class="ye-copy ny-copy" data-id="' + esc(it.id) + '" data-kind="line">문구 복사</button>' +
          '<button type="button" class="ye-copy ny-copy kakao" data-id="' + esc(it.id) + '" data-kind="kakao">카톡 문구 복사</button>' +
        '</div></div>' : '') +
      '<p class="ny-src">' + (it.url ? '<a href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">근거 · ' + esc(it.src) + ' ↗</a>' : '근거 · ' + esc(it.src)) + '</p>' +
    '</article>';
  }

  function nyKakaoMsg(it) {
    if (!it.tip) return '';
    const head = it.status === '시행 중'
      ? '고객님, 최근 달라진 보험·자동차보험 기준이 있어서 알려드려요.'
      : '고객님, 새해부터 달라지는 내용 중에 알려드릴 게 있어서 연락드렸어요.';
    return head + '\n\n' + it.tip + '\n\n' +
      '고객님께 해당되는지 궁금하시면 편하게 말씀 주세요. 제가 확인해서 알려드릴게요.';
  }

  function nySummaryMsg(rows) {
    const list = rows.filter((it) => it.tip);
    if (!list.length) return '';
    const shown = list.slice(0, 6);
    let s = '고객님, 새해부터 달라지는 보험·세법 내용 중에 알아두시면 좋은 것만 추려서 알려드려요.\n\n';
    s += shown.map((it) => '• [' + it.g + '] ' + it.tip).join('\n');
    if (list.length > shown.length) s += '\n• 외 ' + (list.length - shown.length) + '건은 고객님께 해당되는 것만 골라서 알려드릴게요.';
    s += '\n\n고객님께 해당되는지 궁금하시면 편하게 말씀 주세요.';
    return s;
  }

  function initNewyear() {
    const box = $('#nyList');
    if (!box) return;
    const chips = $('#nyChips');
    let cat = 'all';
    let lastRows = [];

    function render() {
      let rows = NY_ITEMS.filter((it) => cat === 'all' || it.g === cat);
      rows.sort((a, b) => {
        const ad = a.date || a.by || '9999-12-31', bd = b.date || b.by || '9999-12-31';
        if (ad !== bd) return ad < bd ? -1 : 1;
        return 0;
      });
      lastRows = rows;
      box.innerHTML = rows.map(nyCard).join('');
      const empty = $('#nyEmpty');
      if (empty) empty.hidden = rows.length > 0;
      const cnt = $('#nyCount');
      if (cnt) cnt.textContent = rows.length + '건';
      if (chips) {
        chips.innerHTML = NY_CATS.map((c) => {
          const n = NY_ITEMS.filter((it) => c[0] === 'all' || it.g === c[0]).length;
          return '<button type="button" data-cat="' + esc(c[0]) + '" class="' + (c[0] === cat ? 'on' : '') + '">' +
            esc(c[1]) + '<em>' + n + '</em></button>';
        }).join('');
      }
    }

    if (chips) chips.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-cat]');
      if (!b) return;
      cat = b.dataset.cat;
      render();
    });
    const rst = $('#nyReset');
    if (rst) rst.addEventListener('click', () => { cat = 'all'; render(); });

    box.addEventListener('click', (e) => {
      const btn = e.target.closest('.ny-copy');
      if (!btn) return;
      const it = NY_ITEMS.filter((x) => x.id === btn.dataset.id)[0];
      if (!it || !it.tip) return;
      const isKakao = btn.dataset.kind === 'kakao';
      copyText(isKakao ? nyKakaoMsg(it) : it.tip).then((ok) => {
        copyFlash(btn, ok, '복사됨 ✓', isKakao ? '카톡 문구 복사' : '문구 복사',
          isKakao ? '카톡 안내 문구를 복사했습니다' : '고객 안내 한 줄을 복사했습니다', '카톡에 붙여넣어 보내세요');
      });
    });

    const sumBtn = $('#nySummaryCopy');
    if (sumBtn) sumBtn.addEventListener('click', () => {
      const txt = nySummaryMsg(lastRows);
      if (!txt) { if (window.PORTAL_TOAST) window.PORTAL_TOAST('복사할 항목이 없습니다', '안내 문구가 있는 항목이 없어요'); return; }
      copyText(txt).then((ok) => copyFlash(sumBtn, ok, '요약 복사됨 ✓', '보이는 항목 요약 카톡 복사', '보이는 항목 요약을 복사했습니다', '카톡에 붙여넣어 보내세요'));
    });

    const goIssue = $('#nyGoIssue');
    if (goIssue) goIssue.addEventListener('click', () => showPanel('issue'));

    render();
  }

  /* ══════════════════ 9) 실손 인상·비대면진료 (2026-12-21) ══════════════════
     2026.12.20 보도(연합뉴스·보건복지부 발표) 기준. 인상률은 확정 전이므로 '전망'으로만 안내합니다. */
  const ISSUE_MSGS = {
    silson:
      '고객님, 내년 실손보험료 인상 소식이 있어서 미리 알려드려요.\n\n' +
      '2027년 실손보험료는 전 세대 평균 8~9% 오를 것으로 전망되고 있어요. 아직 최종 확정은 아니고, 이르면 이번 주에 발표될 예정이에요.\n\n' +
      '1월 1일에 한꺼번에 오르는 게 아니라, 고객님 증권에 적힌 갱신일부터 적용돼요. 지난 인상률은 2024년 1.5%, 2025년 7.5%, 2026년 7.8%였어요.\n\n' +
      '갱신 안내문 받아 보시고 궁금한 점 있으시면 편하게 말씀 주세요.',
    switch:
      '고객님, 실손보험 5세대 전환 제도 아시나요?\n\n' +
      '2013년 3월 전에 가입하셨고 재가입 조건이 없는 1·2세대 실손이면, 5세대로 바꿀 때 3년 동안 보험료를 50% 할인받아요. 신청 기간은 2027년 5월 22일까지예요.\n\n' +
      '대신 급여·비급여 자기부담이 생기고, 도수치료·체외충격파·비급여 주사 같은 보장은 줄어들어요. 그래서 무조건 바꾸는 게 아니라 지난 병원비를 보고 비교하는 게 먼저예요.\n\n' +
      '전환 신청 전 6개월 안에 실손 말고 다른 보장을 해지하면 할인을 못 받으니 그것도 주의하셔야 해요.\n\n' +
      '증권 사진 한 장만 보내 주시면 세대랑 바꿨을 때 달라지는 점을 정리해서 알려드릴게요.',
    tele:
      '고객님, 12월 24일부터 비대면진료가 정식으로 시행돼요. 알아두시면 좋을 것만 간단히 정리해 드릴게요.\n\n' +
      '① 최근 6개월 안에 같은 병원에서 같은 증상으로 직접 진료받은 적이 있으면 지역이나 처방일수 제한 없이 비대면진료를 받을 수 있어요.\n' +
      '② 직접 진료받은 적이 없으면 주소지와 같은 시·도의 의원에서만 받을 수 있고, 약은 7일 이내로 처방돼요. 기존 치료를 이어가야 하면 1년에 한 번 30일 이내로 받을 수 있어요.\n' +
      '③ 피부·안질환처럼 시각 정보가 필요한 질환은 화상통화로만 하고, 그 외에는 전화로도 가능해요.\n' +
      '④ 같은 병원에서 한 달에 2회까지 건강보험이 적용되고, 그 횟수를 넘기면 진료비 전액을 본인이 부담해요.\n' +
      '⑤ 마약·향정신성의약품, 비만치료제, 사후피임약은 비대면으로 처방받을 수 없어요.\n' +
      '⑥ 약은 약국에서 받는 게 원칙이고, 진단서 같은 증명서는 대면진료로 발급받아야 해요.\n\n' +
      '비대면으로 진료받으셔도 영수증과 세부내역서를 챙겨 두시면 실손 청구할 때 쓰실 수 있어요. 궁금하신 점 있으시면 말씀 주세요.'
  };

  function initIssue() {
    const chip = $('#isTeleDday');
    if (chip) {
      const d = parseDate('2026-12-24');
      const dd = d ? Math.round((d - today0()) / 86400000) : -1;
      chip.textContent = dd > 0 ? 'D-' + dd + ' · 2026.12.24 시행' : (dd === 0 ? 'D-DAY · 2026.12.24 시행' : '2026.12.24 시행');
    }
    const wire = (sel, text, mainMsg) => {
      const btn = $(sel);
      if (!btn) return;
      const label = btn.textContent;
      btn.addEventListener('click', () => {
        copyText(text).then((ok) => copyFlash(btn, ok, '복사됨 ✓', label, mainMsg, '카톡에 붙여넣어 보내세요'));
      });
    };
    wire('#isCopySilson', ISSUE_MSGS.silson, '실손 인상 안내 문구를 복사했습니다');
    wire('#isCopyTele', ISSUE_MSGS.tele, '비대면진료 안내 문구를 복사했습니다');
    wire('#isCopyAll', ISSUE_MSGS.silson + '\n\n' + ISSUE_MSGS.tele, '두 내용을 한 번에 복사했습니다');
    wire('#isSilsonCopy1', ISSUE_MSGS.silson, '실손 인상 안내 문구를 복사했습니다');
    wire('#isSilsonCopy2', ISSUE_MSGS.switch, '5세대 전환 체크 문구를 복사했습니다');
    wire('#isTeleCopy', ISSUE_MSGS.tele, '비대면진료 안내 문구를 복사했습니다');
  }

  /* ══════════════════ 10) 고객 단골 질문 Q&A (2026-12-21 → 2026-12-31 16문항) ══════════════════
     2026~2027 실전 상담에서 고객이 가장 많이 묻는 질문 16건.
     각 항목 = ① 고객에게 바로 보내는 카톡 답변(수정·원클릭 복사) + ② 설계사 체크포인트(분쟁·고지의무). */
  const QA_CATS = [
    ['all', '전체'], ['실손', '실손'], ['고지·가입', '고지·가입'], ['암·치료', '암·치료'],
    ['가족·간병', '어린이·간병'], ['자동차', '자동차'], ['수술·청구', '수술·청구'], ['절세·연말정산', '연말정산']
  ];

  const QA_ITEMS = [
    {
      id: 'silson45', cat: '실손',
      q: '실손 4세대인데 5세대로 바꿔야 하나요?',
      sub: '5세대 전환 할인은 2013년 3월 전 1·2세대만 대상',
      kakao: `고객님, 실손보험 5세대 전환 문의 주셔서 이해하기 쉽게 정리해 드릴게요.

결론부터 말씀드리면, 지금 4세대이시면 '전환 할인' 대상은 아니에요. 3년 동안 보험료 50% 할인받는 제도는 2013년 3월 전에 가입한 1·2세대 중 재가입 조건이 없는 계약만 해당돼요.

4세대에서 5세대로 바꾸는 건 새로 가입하는 거라서, 급여 20% 자기부담은 그대로지만 비급여가 중증(자기부담 30%)과 비중증(50%)으로 나뉘고 도수치료·체외충격파·비급여 주사는 비중증에서 빠져요. 4세대는 가입 후 5년마다 재가입 주기가 있어서 안내문을 받으실 때도 달라지는 내용을 확인하셔야 해요.

그래서 도수치료나 비급여 주사를 자주 받으시면 오히려 보장이 줄 수 있어요. 최근 3년 병원비 내역이랑 지금 증권을 보고 비교해 드리는 게 먼저예요. 증권 사진 한 장 보내 주시면 달라지는 부분만 정리해서 알려드릴게요.`,
      checks: [
        ['할인 대상 아님', '계약전환 할인(3년 50%)은 2013년 3월 이전 가입·재가입 조건이 없는 1·2세대 한정(신청 2026.11.23~2027.5.22). 4세대는 대상이 아님을 먼저 분명히 안내.'],
        ['보장 축소', '5세대 비중증 특약(자기부담 50%)에서 근골격계 물리치료·체외충격파·비급여 주사제가 빠짐. 도수 이용 고객은 전환 후 본인 부담이 커질 수 있음.'],
        ['부당승환 주의', '전환 청약일 전 6개월 내 또는 전환 후 3년 내 실손 외 기존 보장을 해지(감액 포함)하면 할인 상실. 해지를 조건으로 전환을 권유하지 않기.'],
        ['숙려·철회', '보장개시일부터 2영업일 숙려기간, 숙려기간 종료 후 6개월 이내 청약철회(계약자별 1회). 3개월이 지나면 보험사고 없을 때만 철회 가능.']
      ],
      src: '금융위 5세대 실손 보도자료(2026.5.6) · 계약전환 할인제도(2026.11.19). 2027년 인상률은 확정 전 전망.'
    },
    {
      id: 'silson-nonpay', cat: '실손',
      q: '도수치료·비급여 주사, 실손으로 얼마까지 받나요?',
      sub: '4세대 30% · 5세대 비중증 특약에서는 빠짐',
      kakao: `고객님, 도수치료·체외충격파·비급여 주사는 세대마다 계산 방식이 달라서 증권 확인이 먼저예요.

4세대는 비급여 자기부담률이 30%이고, 통원할 때는 3만원과 30% 중 큰 금액을 공제한 뒤 보장해요. 실손보험료에 비급여 할증이 붙어 있어서 많이 쓰신 해에는 갱신 때 보험료가 오를 수도 있어요.

5세대는 비중증 특약에서 도수치료·체외충격파·비급여 주사제가 보장에서 빠졌어요. 중증 특약으로 가입하셔야 의료비가 큰 비급여를 30% 자기부담으로 보장받아요.

1~3세대는 가입 시기·특약에 따라 자기부담률과 연간 한도가 달라요. 지금 받으시는 치료 이름과 금액을 알려 주시면, 증권에서 해당 특약이 있는지랑 한도를 같이 확인해 드릴게요.`,
      checks: [
        ['세대·특약별 상이', '4세대 비급여 30%(통원 최소 3만원), 5세대 비중증 특약은 도수·체외충격파·비급여 주사 제외, 중증 특약 30%(통원 Max[30%, 3만원]). 1~3세대는 약관별 자기부담·한도 확인.'],
        ['한도 단정 금지', '연간 횟수·금액 한도는 상품·가입 시기별로 달라 “얼마까지 받는다”고 단정하지 말고 증권의 특약 한도를 직접 확인.'],
        ['청구 서류', '진료비 계산서·영수증 + 세부내역서(급여·비급여 구분). 도수치료는 처방(의사 소견)·치료 기록, 비급여 주사는 처방전·투약 내역 확인.'],
        ['면책·할증', '질병치료 목적이 아닌 예방·미용·건강증진 목적은 면책. 4세대 비급여 이용량에 따른 할인·할증과 재가입 주기(5년) 안내.']
      ],
      src: '금융위 5세대 실손 보도자료(2026.5.6) · 실손 세대별 표준약관. 한도·자기부담은 개별 약관 기준.'
    },
    {
      id: 'silson-dual', cat: '실손',
      q: '실손보험이 두 개인데 중복으로 받을 수 있나요?',
      sub: '실제 부담한 의료비 한도 안에서 비례보상',
      kakao: `고객님, 실손보험이 두 개여도 같은 병원비를 두 번 받지는 못해요.

실손은 실제로 본인이 부담한 의료비 한도 안에서 보장하는 보험이라, 여러 개면 각 보험사가 약관에 정한 비례분담액으로 나눠서 지급해요. 그래서 회사별로 청구하셔도 받는 금액 합계는 실제 부담한 금액을 넘지 않아요.

회사에서 들어 주는 단체 실손이랑 개인 실손이 겹쳐도 똑같이 비례보상돼요. 진단비·수술비·입원일당처럼 정해진 금액을 주는 담보는 이 계산에 안 들어가고요.

증권 두 장을 사진으로 보내 주시면, 어느 쪽으로 청구하는 게 유리한지랑 지금 보험료가 두 번 나가는 건 아닌지 같이 정리해 드릴게요.`,
      checks: [
        ['실손 중복 = 비례보상', '실손의료보험 표준약관 제37조(다수보험). 각 계약의 보장책임액 비율로 분담하고, 합계는 실제 부담한 의료비를 넘지 않음. 단체 실손·제3보험 실손도 포함.'],
        ['가입 시기 계산식 차이', '2016.1.1 이후 체결 계약은 “보장대상의료비 최고액 − 공제금액 최소액” 기준(2015.11.30 개정). 그 전 계약은 가입 당시 약관 확인.'],
        ['정액 담보는 별개', '진단비·수술비·입원일당 등 정액형 담보는 비례보상 대상이 아니고 각 약관대로 지급.'],
        ['가입 전 확인', '실손 가입 시 기존 실손 가입 여부를 신용정보집중기관으로 확인. 기존 계약을 임의로 해지하고 새로 가입시키지 않기(부당승환).']
      ],
      src: '실손의료보험 표준약관 제37조(다수보험의 처리) · 보험업감독업무시행세칙.'
    },
    {
      id: 'silson-rate', cat: '실손',
      q: '2027년 실손보험료는 얼마나 오르나요?',
      sub: '평균 8~9% 전망 · 확정 전 · 갱신일부터 적용',
      kakao: `고객님, 내년 실손보험료 인상 소식이 있어서 미리 알려드려요.

2027년 실손보험료는 전 세대 평균 8~9% 오를 것으로 전망되고 있어요. 아직 최종 확정은 아니고, 이르면 이번 주에 발표될 예정이에요.

1월 1일에 한꺼번에 오르는 게 아니라, 고객님 증권에 적힌 갱신일부터 적용돼요. 세대랑 보험사에 따라서도 오르는 폭이 달라요.

갱신 안내문 받아 보시고 금액이 궁금하시면 말씀 주세요. 지금 세대에서 줄일 수 있는 방법도 같이 비교해 드릴게요.`,
      checks: [
        ['확정 전 숫자', '8~9%는 2026.12.20 보도 기준 전망. 최종 인상률은 생·손보협회 협의 후 발표 예정 — “확정”으로 안내 금지.'],
        ['일괄 인상 아님', '1월 1일 일괄이 아니라 각 계약 증권의 갱신일부터 적용. 세대·상품·보험사별 실제 인상률은 따로 정해짐.'],
        ['부당승환 주의', '인상률을 이유로 해지·전환을 부추기지 않기. 전환·선택형 할인은 손익 비교 설명 후 고객 판단으로.'],
        ['선택형 할인특약', '기존 계약을 유지하면서 도수·MRI·비급여 주사 등 특정 보장을 빼고 보험료를 할인하는 제도(청약철회·해지 1회 제한, 재가입 불가).']
      ],
      src: '연합뉴스 2026.12.20 보도 · 금융위 계약전환·선택형 할인제도(2026.11.19). 인상률은 확정 전.'
    },
    {
      id: 'disclose325', cat: '고지·가입',
      q: '유병자보험 고지의무 3·2·5가 뭔가요?',
      sub: '간편심사 질문표 기준 — 상품마다 기간·문항이 다름',
      kakao: `고객님, 유병자보험(간편심사) 고지의무 말씀하시는 거죠? 3·2·5는 질문표를 짧게 줄여서 부르는 말이에요.

3은 최근 3개월 안에 병원에서 진찰·검사를 받고 추가 검사나 치료가 필요하다는 말을 들었는지, 2는 최근 2년 안에 입원하거나 수술을 받았는지, 5는 최근 5년 안에 암·뇌출혈·급성심근경색 같은 중대질병으로 진단·입원·수술을 받았는지를 묻는 거예요.

중요한 건 질문표에 실제로 적힌 문항에만 답하면 된다는 거예요. 통원이나 약 먹은 건 안 묻는 경우가 많아요. 다만 적힌 내용을 사실대로 답하지 않으면 나중에 보험금이 안 나오거나 계약이 해지될 수 있으니, 병원 기록이 기억 안 나시면 국민건강보험공단 진료 내역부터 확인해 보시는 게 안전해요.

생각나는 병력 있으시면 말씀 주세요. 어떤 상품이 가능한지 같이 확인해 드릴게요.`,
      checks: [
        ['문항 기준', '간편심사 표준형 3·2·5 = 3개월(진찰·검사 소견), 2년(입원·수술), 5년(중대질병). 3·3·5·3·5·5·3·10·5 등 상품별 기간·질병 목록이 다름 — 청약서 질문표가 기준.'],
        ['고지의무 위반', '상법 제651조·표준약관. 고의 또는 중대한 과실로 질문표에 거짓 기재·누락 시 회사가 계약 해지·보험금 감액 가능. 해지권은 위반 사실을 안 날부터 3년(중과실 1년), 계약 체결 후 5년 내 행사.'],
        ['통원·투약 문항 없음', '간편심사는 통원·투약을 묻지 않음. 표준체(3·1·5)와 혼동하지 말고 고객이 가입할 상품의 질문표를 직접 확인.'],
        ['기록 확인', '병력이 기억나지 않으면 국민건강보험공단 진료 내역·병원 진단서로 확인 후 답변. “괜찮겠지”로 넘기지 않기.']
      ],
      src: '상법 제651조 · 금융감독원 표준사업방법서(2025.4.1 시행) 간편심사 질문표.'
    },
    {
      id: 'switch', cat: '고지·가입',
      q: '보험을 해지하고 새로 갈아타는 게 좋을까요?',
      sub: '해지는 되돌릴 수 없음 — 감액완납·특약 조정 먼저',
      kakao: `고객님, 보험 갈아타기 고민되실 때는 해지부터 하지 마시고 비교부터 해 보셔야 해요.

해지는 한 번 하면 되돌릴 수 없고, 나이가 들거나 그사이 건강 상태가 바뀌면 예전과 같은 조건으로 다시 가입하기 어려울 수 있어요. 새로 가입하면 면책기간이나 감액기간도 처음부터 다시 시작돼요.

그리고 기존 보험을 해지하시는 걸 조건으로 새 보험을 권하는 건 부당승환이라서 저는 그렇게 안내드리지 않아요. 지금 보험료를 줄이고 싶으시면 감액완납, 불필요한 특약 정리, 납입방식 변경 같은 방법도 있어요.

증권 사진 보내 주시면 보장이 겹치는 부분이랑 중복 보험료가 나가는 부분부터 정리해 드릴게요. 새 보험은 가입이 승인되는 걸 확인한 뒤에 해지를 결정하셔도 늦지 않아요.`,
      checks: [
        ['부당승환 금지', '기존 계약의 해지·양도·철회를 조건(또는 전제)으로 새 계약을 모집하는 부당승환 금지(보험업법·금융소비자보호법). 비교 설명과 고객 요청이 확인되게 진행.'],
        ['해지 전 확인', '새 계약은 인수 심사를 다시 받고 면책기간·감액기간·재가입 주기가 새로 시작. 해약환급금과 경과기간을 설명하고, 해지 시점은 새 계약 승인 후로 안내.'],
        ['대안 제시', '감액완납(보험료 납입 중지·보험금 감액), 특약 해지·감액 등을 먼저 검토. 고객의 목적(보험료 절감·보장 보강·만기)을 먼저 묻기.'],
        ['실손 전환 주의', '실손 5세대 전환 청약 전 6개월 내 또는 전환 후 3년 내 실손 외 기존 보장을 해지하면 할인 상실.'],
        ['설명 의무', '주요 내용 설명 의무(금소법) — 보장 변경·해지에 따른 불이익을 서면·녹음 등으로 설명하고 고객 확인 남기기.']
      ],
      src: '보험업법·금융소비자보호법 모집질서 · 실손 계약전환 할인제도(2026.11.19).'
    },
    {
      id: 'withdrawal', cat: '고지·가입',
      q: '계약하고 나서 마음이 바뀌면 취소할 수 있나요?',
      sub: '보험증권 받은 날부터 15일과 청약일부터 30일 중 먼저 오는 기간',
      kakao: `고객님, 계약하시고 마음이 바뀌면 청약을 철회하실 수 있어요.

일반 보험은 보험증권을 받은 날부터 15일과 청약한 날부터 30일 중 먼저 오는 날까지 철회할 수 있어요. 이 기간 안에 서면이나 보험사 앱·고객센터로 철회 의사를 밝히시면 낸 보험료를 돌려받으세요.

실손보험 5세대 전환은 조금 달라요. 보장 시작일부터 2영업일은 숙려기간이고, 숙려기간이 끝난 뒤 6개월 안에도 한 번은 철회하실 수 있어요. 다만 3개월이 지나면 보험금을 받은 건이 없을 때만 가능하고, 철회 이력이 있으면 전환 할인 재신청이 제한될 수 있어요.

이미 보험금을 받은 경우에는 일반 청약철회가 안 될 수 있으니, 취소하고 싶은 보험이랑 시기를 알려 주시면 방법을 안내해 드릴게요.`,
      checks: [
        ['일반 청약철회', '금융소비자보호법 제46조 — 보장성 상품은 보험증권을 받은 날부터 15일과 청약한 날부터 30일 중 먼저 도래하는 기간. 이미 보험금 지급사유가 발생한 경우 철회 불가(알면서 철회한 경우 제외).'],
        ['실손 전환', '계약전환 할인은 보장개시일부터 2영업일 숙려기간, 숙려기간 종료 후 6개월 이내 청약철회(계약자별 최초 1회). 숙려 후 3개월이 지나면 보험사고 없을 때만, 철회 시 할인 재청약 제한.'],
        ['환급·비용', '청약 철회 시 보험사는 접수일부터 3영업일 이내 납입 보험료 반환(금소법 제46조). 철회·해지 권리를 단축하는 특약은 무효임을 안내.'],
        ['약관 확인', '상품별로 청약철회 기간을 늘리거나 별도 규정이 있을 수 있어 약관·상품설명서 확인.']
      ],
      src: '금융소비자보호법 제46조(청약의 철회) · 금융위 계약전환 할인 안내(2026.11.23).'
    },
    {
      id: 'targeted', cat: '암·치료',
      q: '표적항암제·면역항암제는 보험으로 보장되나요?',
      sub: '암진단비와 별개 — 암치료비·항암치료비 특약·실손 확인',
      kakao: `고객님, 표적항암·면역항암은 기본 암진단비로는 치료비를 못 받고, 따로 가입한 특약을 봐야 해요.

보통 암치료비(항암약물치료비)랑 표적항암치료비·면역항암치료비 특약이 있는지, 어떤 약이랑 치료가 들어가는지가 중요해요. 특약마다 대상이 되는 항암제 범위가 달라서 회사랑 가입 시기에 따라 다를 수 있어요.

또 표적항암제는 비급여인 경우가 많아서 실손으로 청구하면 4세대는 비급여 30% 자기부담, 5세대는 중증·비중증 분류에 따라 자기부담률이 달라져요.

증권이랑 병원에서 받은 진단서·처방 내역을 사진으로 보내 주시면, 어떤 담보로 얼마나 청구할 수 있는지 정리해서 알려드릴게요.`,
      checks: [
        ['담보별 구분', '암진단비(최초 진단 1회) vs 암수술비 vs 암치료비(항암·방사선·약물) 특약. 표적항암·면역항암 포함 여부와 대상 약제는 약관별로 다름 — 반드시 약관 원문 확인.'],
        ['비급여 실손', '비급여 항암제는 4세대 30% 자기부담, 5세대 중증 30%·비중증 50% 및 연간 한도(비중증 1,000만원) 확인. 급여로 등재된 약제는 급여 자기부담률 적용.'],
        ['재발·전이', '암진단비는 약관상 최초 1회 지급이 일반적 — 재발·전이·다른 부위 암 지급 조건과 면책기간(90일 등)을 확인.'],
        ['과장 금지', '“표적항암 다 보장” 같은 단정 금지. 치료 필요성·처방·실제 영수증 확인 후 안내하고, 허가·급여 여부는 기준일 확인.'],
        ['청구 서류', '진단서(암 코드·상세병명), 병리조직검사 결과지, 처방전·투약 내역, 진료비 영수증·세부내역서.']
      ],
      src: '질병·상해보험 표준약관 · 금융위 5세대 실손 보도자료(2026.5.6). 약제 허가·급여 여부는 심평원·약관 확인.'
    },
    {
      id: 'cancer-dm', cat: '암·치료',
      q: '암보험은 암진단비만 있으면 충분한가요?',
      sub: '진단비 · 수술비 · 치료비 · 입원일당 역할이 각각 다름',
      kakao: `고객님, 암보험은 암진단비만으로도 큰 힘이 되지만, 진단비는 첫 진단 때 한 번 나오는 돈이라 치료 과정 전체를 덮지는 못해요.

치료할 때는 암수술비, 항암방사선치료비나 표적항암치료비 같은 치료비 특약, 입원일당이 같이 있으면 좋아요. 어느 병원에서 어떤 치료를 받는지에 따라 실제로 쓸 돈이 많이 달라져요.

또 유사암(제자리암·경계성종양)이나 소액암은 일반암이랑 지급률이 다른 경우가 많아요. 가입하신 시기에 따라서도 갑상선암 같은 소액암 지급률이 달라서 증권의 '일반암·소액암·유사암' 지급률을 보면 정확해요.

증권 사진 보내 주시면 지금 담보 중 빠진 게 뭔지, 실제로 받을 수 있는 항목이 뭔지 표로 정리해 드릴게요.`,
      checks: [
        ['담보 역할 설명', '진단비(최초 진단 1회) · 수술비·치료비 특약(치료 행위별) · 입원일당(입원 일수) · 실손(실제 부담 의료비). “진단비 하나로 충분” 또는 과도한 특약 권유 금지.'],
        ['유사암·소액암', '제자리암(D05)·경계성종양(D37~D48)은 유사암으로 일반암의 10~20% 수준. 갑상선암 등 소액암은 가입 시기·상품별 지급률 확인.'],
        ['약관 확인', '면책기간(보통 90일, 재가입·유사암은 별도), 지급 횟수, 암 진단 기준(병리조직검사상 악성 신생물). 회사·상품별 지급 사유가 다름.'],
        ['과장·절판', '특정 상품명·가입 시기 강조(절판 마케팅) 금지. 보장 비교는 같은 기준(보험료·지급률·대상 암)으로 공시자료 근거.']
      ],
      src: '질병·상해보험 표준약관 · 생명·손해보험협회 상품비교공시.'
    },
    {
      id: 'child', cat: '가족·간병',
      q: '어린이보험은 성인보험을 아이 이름으로 가입하는 것과 어떻게 다른가요?',
      sub: '어린이 특화 담보(소아 질환·상해·태아) 유무 차이',
      kakao: `고객님, 어린이보험은 성인 보험을 아이 이름으로 바꿔서 넣는 것과 담보 구성이 달라요.

어린이보험은 태아 때부터 가입할 수 있고, 선천이상이나 소아 특유 질환(수족구·독감·장염·중이염 같은), 골절·화상 같은 어린이 상해, 장기적으로는 후유장해를 두텁게 담아요. 성인용 보험을 아이 이름으로 가입하면 이런 소아 특화 담보가 빠질 수 있어요.

반대로 성인병이나 암 같은 보장은 어느 시점부터 필요할지 생각해서 나중에 보강하실 수도 있어요. 무조건 한 상품으로 다 담기보다는 아이 나이, 가족력, 지금 들어놓은 보험을 보고 견적을 비교하는 게 좋아요.

아이 나이랑 지금 가입된 보험이 있으면 말씀 주세요. 가족 보험료 예산에 맞춰서 정리해 드릴게요.`,
      checks: [
        ['태아 가입', '태아보험이면 출생 후 선천이상 알릴 의무·입원·수술 제한(면책) 기간이 상품별로 다름. 청약서 질문표·약관 확인.'],
        ['법정대리인', '피보험자가 미성년자면 계약은 법정대리인(친권자)이 체결하고 동의. 계약자 변경(성년 후)·소유권 확인.'],
        ['과장·중복', '“어린이보험 하나면 끝” 과장 금지. 실손·학교보험·부모 보험 특약 등 기존 보장과 중복 확인.'],
        ['보험료·납입', '납입면제·만기환급 여부는 보험료와 직결 — 가계 예산과 납입 기간을 함께 안내하고 부모 고지의무 확인.']
      ],
      src: '질병·상해보험 표준약관 · 보험업감독규정. 태아·어린이 특약은 상품별 약관 기준.'
    },
    {
      id: 'dementia', cat: '가족·간병',
      q: '치매·간병은 어떤 보험으로 대비하나요?',
      sub: '공적 장기요양 + 민간 치매진단비·간병인보험 구분',
      kakao: `고객님, 치매랑 간병은 국가 제도랑 민간 보험을 같이 봐야 해요.

먼저 노인장기요양보험은 65세 이상이거나 65세 미만이라도 노인성 질병이 있으면 신청해서 등급(1~5등급·인지지원등급)을 받고, 재가·시설 급여를 지원받아요. 이용하려면 등급 판정을 받아야 하고 본인부담도 있어요.

민간 보험은 치매진단비(중증·경증)랑 간병인보험·간병인사용일당 같은 담보를 따로 챙겨요. 간병인보험은 방문·시설·요양원마다 지급 조건과 한도가 달라서 실제 어떤 형태로 간병을 받을지에 맞춰 보는 게 좋아요.

부모님이나 본인 나이, 현재 건강 상태에 따라 가입 가능한 상품이 달라지니 증권이나 나이를 알려 주시면 확인해 드릴게요.`,
      checks: [
        ['공적 제도 안내', '노인장기요양보험은 65세 이상 또는 65세 미만 노인성 질병(치매·뇌혈관·파킨슨 등) 대상, 공단 등급 판정 후 재가·시설 급여. 민간보험과 역할이 다름을 구분 안내.'],
        ['치매 진단 기준', '치매진단비는 약관상 중증·경증 분류와 진단 확정 조건 확인. 면책기간·보장개시 후 90일 등 상품별.'],
        ['간병인보험 조건', '재가(방문)·시설·요양원별 지급 요건, 이용 일수·한도, 영수증 확인. 실제 간병인 사용 확인서류 요건을 약관에서 확인.'],
        ['고지의무', '과거 병력(치매 가족력은 고지 대상 아님). 65세 이상 고령 가입 시 인수 제한·할증 가능. 가족력만으로 가입 거절을 단정하지 않기.'],
        ['과장 금지', '“간병비 다 준다” 식 표현 금지. 지급 한도·자기부담·조건부 지급을 약관 기준으로 설명.']
      ],
      src: '노인장기요양보험법 · 질병·상해보험 표준약관. 등급 기준은 국민건강보험공단.'
    },
    {
      id: 'auto-driver', cat: '자동차',
      q: '자동차보험 운전자 범위는 어떻게 정해야 하나요?',
      sub: '기명 1인 · 부부·가족 한정 · 누구나 — 한정 시 자차 보장 제한',
      kakao: `고객님, 자동차보험 운전자 범위는 실제로 그 차를 몰고 계신 분들 기준으로 정하시면 돼요.

기본은 '기명피보험자 1인'이나 '부부한정'이고, 부모·배우자·자녀처럼 가족이 더 운전하시면 '가족운전자 한정'으로 넓혀요. 자주 타지 않는 사람까지 '누구나 운전'으로 하시면 보험료가 올라가요.

반대로 한정 범위 밖의 사람이 운전하다 사고가 나면, 상대방 차나 사람을 다치게 한 대인·대물은 대부분 보장되지만, 내 차 수리비(자차)나 내 몸의 상해는 보장이 안 될 수 있어요. 그래서 자녀가 운전하거나 부모님이 가끔 타시면 꼭 범위에 넣어 두시는 게 좋아요.

운전하시는 분이랑 연령대 알려 주시면, 한정 범위랑 연령특약 비교해서 보험료 차이를 계산해 드릴게요.`,
      checks: [
        ['특약 위반 시', '운전자한정특약에서 한정된 운전자 외가 운전한 사고는 자기차량손해(자차)·자기신체사고(자손) 보장 제한. 대인·대물은 보장되는 경우가 많으나 약관 확인.'],
        ['범위 정의', '기명피보험자 1인·부부한정·가족운전자 한정·누구나 운전. ‘가족’의 범위(배우자·부모·자녀 등)와 연령특약(만 26세·30세·35세 등)을 약관에서 확인.'],
        ['연령특약', '연령 한정 특약을 위반하면 같은 방식으로 자차·자손 보장 제한. 자녀 면허 취득 시 추가 여부 확인.'],
        ['갱신·제도 안내', '2026.9.10 이후 사고부터 경상환자 8주룰, 2026.10.25 이후 책임개시 계약부터 향후치료비 기준 변경 — 2027년 갱신분 대부분 적용.']
      ],
      src: '자동차보험 표준약관 · 자동차손해배상 보장법 시행령 제11조의2.'
    },
    {
      id: 'auto-silson', cat: '자동차',
      q: '자동차 사고 나면 자동차보험과 실손 중 어디로 청구하나요?',
      sub: '자동차보험 우선 — 자기부담분만 실손 청구 가능',
      kakao: `고객님, 자동차 사고로 다치셨으면 자동차보험으로 먼저 치료비를 보상받으세요.

상대 차 때문에 다치셨으면 상대의 대인배상(책임보험·대인Ⅱ)에서, 내가 사고를 냈거나 단독 사고면 내 차의 자기신체사고(자손)에서 치료비를 받아요.

그렇게 받고 남은 본인 부담금이 있으면 실손보험에 청구할 수 있어요. 다만 자동차보험에서 받은 금액은 실손에서 또 주지 않아요. 실제로 내 주머니에서 나간 돈만 실손으로 돌려받는 구조예요.

사고 나면 시간이 지날수록 서류가 복잡해지니 사고 접수번호부터 챙겨 두시고요. 경상환자는 8주가 넘는 치료는 심사를 받아야 하니 치료가 길어질 것 같으면 미리 알려 주세요. 사고 경위랑 진단서 보내 주시면 청구 순서대로 도와드릴게요.`,
      checks: [
        ['자동차보험 우선', '자동차 사고는 자동차손해배상보장법·자동차보험 약관에 따른 대인배상·자기신체사고가 우선. 실손 표준약관은 자동차보험·산재 등에서 보상받은 의료비를 실손에서 보상하지 않음 — 자기부담분만.'],
        ['경상환자 기준', '2026.9.10 이후 사고부터 상해 12~14급 경상환자가 8주를 넘겨 치료하려면 자동차손해배상진흥원 심사(사고일부터 7주 내 서류 제출). 영유아·임산부 원칙 제외, 1~11급 중상 제외.'],
        ['향후치료비', '2026.10.25 이후 책임개시 계약부터 경상환자 향후치료비 원칙 미지급, 실제 발생한 치료비만 보상. 2027년 갱신 계약 대부분 적용.'],
        ['청구 서류', '사고접수번호, 진단서·진료비 영수증·세부내역서, 자동차보험 지급 내역서(중복 지급 확인용), 위임장·신분증.']
      ],
      src: '자동차손해배상 보장법 시행령 제11조의2 · 자동차보험 표준약관 개정(2026.10.25) · 실손 표준약관.'
    },
    {
      id: 'surgery15', cat: '수술·청구',
      q: '수술비(1~5종)랑 실손보험은 같은 수술로 둘 다 받을 수 있나요?',
      sub: '담보가 달라 가능 — 종수는 수술 이름·방법으로 정해짐',
      kakao: `고객님, 네, 둘 다 받으실 수 있어요. 담보가 서로 달라요.

수술비(1~5종)는 약관 분류표에 맞는 수술을 받았을 때 정해진 금액을 드리는 정액 보험이고, 실손은 실제로 본인이 부담한 병원비 안에서 공제하고 남은 돈을 돌려드리는 거예요. 그래서 같은 수술이라도 각각 청구하실 수 있어요.

다만 수술 종수는 수술 이름만 보는 게 아니라 약관 분류표의 항목이랑 실제 수술 방법(절개·내시경·카테터)에 따라 달라져요. 같은 어깨 수술도 절개했는지 관절경으로 했는지에 따라 종수가 달라질 수 있어요.

수술확인서·진단서·영수증·세부내역서 챙겨서 보내 주시면, 어떤 수술에 몇 종으로 청구되는지 확인해서 진행해 드릴게요.`,
      checks: [
        ['종수 산정', '수술 종수는 수술 이름이 아니라 약관 분류표 항목·방법(관혈·내시경·카테터)으로 결정(예: 회전근개 봉합 관혈 1종 ↔ 관절경 2종). 표에 없는 시술(지방종·피지낭종 등)은 미지급.'],
        ['약관별 상이', '생보 표준 별표 Ⅰ 1~88항·손보 143항목. 회사·가입 시기별로 갈리는 항목은 약관 확인 필요 — 이 사이트 「1~5종 수술분류표」 탭 참고.'],
        ['청구 서류', '수술확인서(수술명·방법·일자), 진단서, 진료비 영수증·세부내역서, 통장 사본. 실손은 세대별 자기부담·한도 적용.'],
        ['한도·횟수', '수술비는 수술 1회당 지급, 같은 날 여러 수술·좌우 구분은 약관 기준. 입원·통원 한도는 실손 약관 확인.']
      ],
      src: '생명보험 표준약관 별표 Ⅰ~Ⅲ · 손해보험 수술분류표. 회사·가입 시기별 약관 확인.'
    },
    {
      id: 'medical-advisory', cat: '수술·청구',
      q: '보험사가 의료자문 받자고 하면 무조건 따라가야 하나요?',
      sub: '2027년 3월 개정 기준 — 상급종합병원 진단은 원칙적으로 제한, 자문기관은 협의 선택',
      kakao: `고객님, 보험금 심사 때 보험사가 의료자문을 받자고 하면 꼭 따라야 하는지 물어보시는 분이 많아서 정리해 드릴게요.

의료자문은 보험사가 보험금 지급심사를 하면서 의학적 판단이 필요할 때 의사에게 소견을 묻는 절차예요. 동의 여부는 고객님 선택이고, 무조건 따라가야 하는 건 아니에요. 다만 동의하지 않으면 심사가 멈추거나 나중에 지급 여부로 다툼이 생길 수 있어서, 무엇을 왜 묻는지 먼저 확인하시는 게 좋아요.

2027년 3월부터는 이렇게 바뀌어요.
① 상급종합병원(전국 47곳)의 진단·수술·입원치료에 대한 의료자문은 원칙적으로 제한돼요. 정말 필요하다고 인정될 때만 보험사 안의 의료자문관리위원회 심의를 거쳐요.
② 회사가 자체적으로 의료자문을 할 때도 여러 의료기관을 제시하고 고객님과 협의해서 자문기관을 정해요.
③ 주치의 소견을 포함한 의료자료를 모두 자문의에게 넘기고, 어떤 내용을 질문하는지 미리 알려드리고 동의를 받아요.
④ 요청하시면 자문의 이름과 면허번호만 가린 자문회신서 원문을 받을 수 있어요.
⑤ 보험금 지급을 거절하도록 유도하는 성과평가는 없어져요.

이 기준은 2027년 3월부터 시행이라 그 전에 진행 중인 심사에는 지금 기준이 적용돼요. 그리고 상급종합병원 진단을 받았다고 보험금이 다 나오는 건 아니고, 약관에서 정한 보장 조건을 채워야 해요.

보험사에서 의료자문을 받자고 연락이 오면 어떤 내용을 왜 묻는지 꼭 확인하시고, 혼자 대응하기 어려우시면 말씀 주세요. 같이 정리해 드릴게요.`,
      checks: [
        ['시행 시기', '금감원·생·손보험협회가 「의료자문 표준내부통제기준」을 2026.12.28 개정. 보험사 내규 개정·전산 정비를 거쳐 2027년 3월부터 전면 시행 예정. 시행 전 진행 중인 심사에는 현행 기준이 적용됨을 함께 안내.'],
        ['상급종합병원 진단', '상급종합병원(2026.12 기준 47곳)의 진단·수술·입원치료 등에 대한 의료자문은 원칙적으로 제한. 객관적 필요성이 있을 때만 소비자보호 임원 등이 참여하는 의료자문관리위원회 사전심의를 거쳐 실시.'],
        ['소비자 선택·동의', '자체 의료자문도 복수 의료기관을 소비자에게 제시해 협의로 선정, 주치의 소견 포함 보유 의료자료 일체 제공, 구체적 질의 내용 사전 안내·동의 의무. 표준 질의서·회신서 사용 의무화.'],
        ['회신서 원문', '피보험자·보험금 청구권자가 요청하면 자문회신서 원문 제공 의무(자문의 성명·면허번호는 비식별). 요청권자는 피보험자와 보험금 청구권자로 제한.'],
        ['KPI·중개업체', '보험금 부지급을 유발할 우려가 있는 성과평가지표(KPI) 폐지, 심사 적정성·소비자 보호 중심 평가. 중개업체 위·변조 방지체계·개인정보 관리 실태 연 1회 이상 현장 점검. 의사협회 시범사업 2027년 6월 말까지 연장, 자체 의료자문까지 확대.'],
        ['과장 금지', '“상급종합병원 진단이면 무조건 지급”이 아님 — 지급 여부는 약관·심사 결과 기준. “의료자문은 무조건 거부하라”는 식으로 권유하지 않고, 동의 전 질의 내용·이유를 확인하도록 안내.']
      ],
      src: '금감원 보도자료 2026.12.29 · 「의료자문 표준내부통제기준」 개정(2026.12.28) · 한국소비자원 피해예방주의보 2026.6.15. 2027년 3월 시행 예정.'
    },
    {
      id: 'yeartax', cat: '절세·연말정산',
      q: '연말정산 때 보장성보험료 세액공제는 어떻게 받나요?',
      sub: '연 100만원 한도 12% — 실손·자동차보험료도 합산',
      kakao: `고객님, 연말정산 때 보장성보험료 내신 건 세액공제 받고 계시죠?

일반 보장성보험료는 연 100만원까지 낸 금액의 12%를 세액공제 받으세요. 장애인전용 보장성보험은 따로 연 100만원까지 15%예요. 실손보험료랑 자동차보험료도 같은 100만원 한도에 합쳐서 계산돼요.

보장성보험료는 기본공제 대상자를 피보험자로 둔 것만 공제돼요. 부모님이나 자녀 명의 보험도 내가 기본공제에 올린 사람이면 공제받을 수 있어요.

보험사 앱이나 홈페이지에서 납입증명서를 받아 회사에 내시면 되는데, 발급 방법이 헷갈리시면 말씀 주세요. 2026년에 낸 건 12월 31일까지 반영되니 12월 보험료 밀리지 않게 확인해 보세요.`,
      checks: [
        ['공제 한도·율', '소득세법 제59조의4 — 보장성보험료 연 100만원 12%(장애인전용 별도 100만원 15%). 실손·자동차보험료 포함, 2026년 귀속 연말정산도 현행 기준.'],
        ['기본공제 대상', '보장성보험료 공제는 기본공제 대상자를 피보험자로 한 보험만 가능(나이·소득 요건). 2027년 소득분부터 부양가족 소득요건 완화(소득금액 300만원·총급여 750만원, 2026.12.2 국회 통과·공포 전).'],
        ['납입증명서', '보험사 앱·홈페이지·고객센터에서 연말정산용 납입증명서 발급. 12월 31일까지 낸 보험료와 12월분 보험료 반영 시점 확인.'],
        ['과장 금지', '“보험료 전액 돌려받는다” 식 안내 금지. 절세는 세액공제 한도 안에서 결정된다는 점을 정확히 설명.']
      ],
      src: '소득세법 제59조의4 · 기획재정부 2026년 세제개편안(2026.12.2 국회 통과).'
    }
  ];

  const QA_KEY = (id) => 'tool.qa.' + id;
  const qaStored = (id) => { try { return localStorage.getItem(QA_KEY(id)); } catch (e) { return null; } };
  const qaStore = (id, v) => { try { localStorage.setItem(QA_KEY(id), v); } catch (e) {} };
  const qaVal = (it) => { const s = qaStored(it.id); return s == null ? it.kakao : s; };

  function qaHay(it) {
    return [it.q, it.sub, it.cat, it.kakao, it.src].concat((it.checks || []).map((c) => c[0] + ' ' + c[1])).join(' ').toLowerCase();
  }

  function qaCardHtml(it, idx) {
    const n = String(idx + 1).padStart(2, '0');
    const checks = (it.checks || []).map((c) => '<li><b>' + esc(c[0]) + '</b>' + esc(c[1]) + '</li>').join('');
    return '<article class="qa-card" data-id="' + esc(it.id) + '" data-cat="' + esc(it.cat) + '" data-hay="' + esc(qaHay(it)) + '">' +
      '<button type="button" class="qa-q" aria-expanded="false" aria-controls="qa-' + esc(it.id) + '-p">' +
        '<span class="qa-no">' + n + '</span>' +
        '<span class="qa-tag">' + esc(it.cat) + '</span>' +
        '<span class="qa-text"><b>Q. ' + esc(it.q) + '</b><em>' + esc(it.sub) + '</em></span>' +
        '<span class="qa-x" aria-hidden="true"></span>' +
      '</button>' +
      '<div class="qa-p" id="qa-' + esc(it.id) + '-p" hidden>' +
        '<div class="qa-ans">' +
          '<div class="qa-bt"><i>1</i>고객에게 보내는 카톡 답변<span class="qa-edit-note">고치면 이 브라우저에 저장됩니다</span></div>' +
          '<textarea class="qa-kakao" rows="8" aria-label="' + esc(it.q) + ' 카톡 답변">' + esc(qaVal(it)) + '</textarea>' +
          '<div class="qa-foot">' +
            '<button type="button" class="qa-copy msg-copy">카톡 답변 복사</button>' +
            '<button type="button" class="qa-reset msg-reset" title="처음 문구로 되돌리기">되돌리기</button>' +
          '</div>' +
        '</div>' +
        '<div class="qa-chk">' +
          '<div class="qa-bt"><i>2</i>설계사 체크포인트 — 분쟁 · 고지의무 주의사항</div>' +
          '<ul>' + checks + '</ul>' +
          (it.src ? '<p class="qa-src">근거 · ' + esc(it.src) + '</p>' : '') +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function autosizeQa() {
    $$('#qaList .qa-card.on .qa-kakao').forEach(autosize);
  }

  function initQa() {
    const box = $('#qaList');
    if (!box) return;
    const chips = $('#qaChips');
    const input = $('#qaSearch');
    const cnt = $('#qaCount');
    const empty = $('#qaEmpty');
    const firstId = QA_ITEMS.length ? QA_ITEMS[0].id : null;
    let cat = 'all';
    let needle = '';
    let open = firstId ? [firstId] : [];

    box.innerHTML = QA_ITEMS.map(qaCardHtml).join('');

    function setCard(card, on) {
      if (!card) return;
      card.classList.toggle('on', on);
      const btn = $('.qa-q', card);
      const panel = $('.qa-p', card);
      if (btn) btn.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (panel) panel.hidden = !on;
      const id = card.dataset.id;
      if (on) {
        if (open.indexOf(id) < 0) open.push(id);
        autosize($('.qa-kakao', card));
      } else {
        open = open.filter((x) => x !== id);
      }
    }

    function renderChips() {
      if (!chips) return;
      chips.innerHTML = QA_CATS.map((c) => {
        const n = QA_ITEMS.filter((it) => c[0] === 'all' || it.cat === c[0]).length;
        return '<button type="button" data-qa-cat="' + esc(c[0]) + '" class="' + (c[0] === cat ? 'on' : '') + '">' +
          esc(c[1]) + '<em>' + n + '</em></button>';
      }).join('');
    }

    function apply() {
      let shown = 0;
      $$('.qa-card', box).forEach((card) => {
        const okCat = cat === 'all' || card.dataset.cat === cat;
        const okQ = !needle || (card.dataset.hay || '').indexOf(needle) >= 0;
        const ok = okCat && okQ;
        card.hidden = !ok;
        if (ok) shown += 1;
      });
      if (empty) empty.hidden = shown > 0;
      if (cnt) cnt.textContent = (cat === 'all' && !needle) ? QA_ITEMS.length + '문항' : shown + ' / ' + QA_ITEMS.length + '문항';
      const tb = $('#qaToggleAll');
      if (tb) {
        const vis = $$('.qa-card', box).filter((c) => !c.hidden);
        tb.textContent = (vis.length > 0 && vis.every((c) => c.classList.contains('on'))) ? '전체 접기' : '전체 펼치기';
      }
    }

    renderChips();
    apply();
    if (firstId) setCard($('.qa-card[data-id="' + firstId + '"]', box), true);
    apply();

    if (chips) chips.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-qa-cat]');
      if (!b) return;
      cat = b.dataset.qaCat;
      renderChips();
      apply();
    });
    if (input) {
      let t = null;
      input.addEventListener('input', () => {
        clearTimeout(t);
        t = setTimeout(() => { needle = input.value.trim().toLowerCase(); apply(); }, 150);
      });
    }
    const reset = $('#qaReset');
    if (reset) reset.addEventListener('click', () => {
      cat = 'all'; needle = '';
      if (input) input.value = '';
      renderChips(); apply();
    });
    const tb = $('#qaToggleAll');
    if (tb) tb.addEventListener('click', () => {
      const cards = $$('.qa-card', box).filter((c) => !c.hidden);
      const allOn = cards.length > 0 && cards.every((c) => c.classList.contains('on'));
      cards.forEach((c) => setCard(c, !allOn));
      apply();
    });

    box.addEventListener('click', (e) => {
      const qBtn = e.target.closest('.qa-q');
      if (qBtn) {
        const card = qBtn.closest('.qa-card');
        setCard(card, !card.classList.contains('on'));
        apply();
        return;
      }
      const card = e.target.closest('.qa-card');
      if (!card) return;
      const it = QA_ITEMS.filter((x) => x.id === card.dataset.id)[0];
      if (!it) return;
      const copyBtn = e.target.closest('.qa-copy');
      if (copyBtn) {
        const ta = $('.qa-kakao', card);
        copyText(ta.value).then((ok) => copyFlash(copyBtn, ok, '복사됨 ✓', '카톡 답변 복사', '카톡 답변을 복사했습니다', '카톡에 붙여넣어 보내세요'));
        return;
      }
      const rst = e.target.closest('.qa-reset');
      if (rst) {
        const ta = $('.qa-kakao', card);
        ta.value = it.kakao;
        autosize(ta);
        try { localStorage.removeItem(QA_KEY(it.id)); } catch (err) {}
        const cb = $('.qa-copy', card);
        if (cb) { cb.classList.remove('done'); cb.textContent = '카톡 답변 복사'; }
        if (window.PORTAL_TOAST) window.PORTAL_TOAST('처음 문구로 되돌렸습니다', it.q);
      }
    });

    box.addEventListener('input', (e) => {
      const ta = e.target.closest('textarea.qa-kakao');
      if (!ta) return;
      autosize(ta);
      const card = ta.closest('.qa-card');
      const it = QA_ITEMS.filter((x) => x.id === card.dataset.id)[0];
      if (!it) return;
      if (ta.value === it.kakao) { try { localStorage.removeItem(QA_KEY(it.id)); } catch (err) {} }
      else qaStore(it.id, ta.value);
    });

    const copyOpen = $('#qaCopyOpen');
    if (copyOpen) copyOpen.addEventListener('click', () => {
      const cards = $$('.qa-card.on', box).filter((c) => !c.hidden);
      if (!cards.length) {
        if (window.PORTAL_TOAST) window.PORTAL_TOAST('펼친 질문이 없습니다', '질문을 눌러 펼친 뒤 복사해 주세요');
        return;
      }
      const txt = cards.map((c) => {
        const it = QA_ITEMS.filter((x) => x.id === c.dataset.id)[0];
        const ta = $('.qa-kakao', c);
        return (it ? 'Q. ' + it.q : '') + '\n\n' + (ta ? ta.value : '');
      }).join('\n\n──────────\n\n');
      copyText(txt).then((ok) => copyFlash(copyOpen, ok, '복사됨 ✓', '펼친 질문 카톡 답변 복사', cards.length + '개 질문의 카톡 답변을 복사했습니다', '카톡에 붙여넣어 보내세요'));
    });

    window.addEventListener('resize', () => { if (!$('#tool-qa').hidden) autosizeQa(); });
  }

  /* ══════════════════ 12) 고지 체크리스트 ══════════════════
     청약서 질문표(표준사업방법서·간편심사 표준형)를 상담 자리에서
     빠뜨리지 않고 하나씩 확인하기 위한 체크리스트. */
  const DC_KEY = 'tool.dcheck.v1';
  const DC_TYPES = [
    { id: 'std', label: '일반 3·1·5' },
    { id: 's325', label: '간편 3·2·5' },
    { id: 's335', label: '간편 3·3·5' },
    { id: 's355', label: '간편 3·5·5' },
    { id: 's3105', label: '간편 3·10·5' }
  ];
  const DC_ITEMS = [
    { id: 'exam', name: '진찰·검사·치료·투약', sub: '병원에서 진찰·검사를 받았거나 진단·치료·투약을 받은 경우',
      per: { std: '3개월 이내', simple: '3개월 이내' } },
    { id: 'reexam', name: '추가검사(재검사) 소견', sub: '재검사·정밀검사가 필요하다는 소견을 들은 경우',
      per: { std: '1년 이내', simple: '3개월 이내' } },
    { id: 'admit', name: '입원·수술', sub: '같은 질환·상해로 입원했거나 수술을 받은 경우',
      per: { std: '5년 이내', s325: '2년 이내', s335: '3년 이내', s355: '5년 이내', s3105: '10년 이내' } },
    { id: 'treat', name: '계속 7일 이상 치료 · 30일 이상 투약', sub: '같은 질환으로 계속 통원 치료·처방약을 받은 경우',
      per: { std: '5년 이내', simple: null } },
    { id: 'major', name: '10대 중대질병 진단', sub: '암·백혈병·고혈압·협심증·심근경색·심장판막증·간경화·뇌졸중·당뇨·HIV',
      per: { std: '5년 이내', simple: '5년 이내' } }
  ];

  function dcLoad() {
    try {
      const v = JSON.parse(localStorage.getItem(DC_KEY) || '{}');
      return {
        type: DC_TYPES.some((t) => t.id === v.type) ? v.type : 'std',
        checked: Array.isArray(v.checked) ? v.checked : []
      };
    } catch (e) { return { type: 'std', checked: [] }; }
  }
  function dcSave(st) { try { localStorage.setItem(DC_KEY, JSON.stringify(st)); } catch (e) {} }
  function dcPeriod(item, type) {
    const p = item.per;
    if (type === 'std') return p.std;
    if (p[type] !== undefined) return p[type];
    return p.simple !== undefined ? p.simple : p.std;
  }

  function initDcheck() {
    const list = $('#dcList');
    if (!list) return;
    const state = dcLoad();
    const typesEl = $('#dcTypes');
    const cnt = $('#dcCount');
    const today = fmtDot(today0());

    function renderTypes() {
      typesEl.innerHTML = DC_TYPES.map((t) =>
        '<button type="button" data-dct="' + t.id + '" class="' + (t.id === state.type ? 'on' : '') + '" aria-pressed="' + (t.id === state.type ? 'true' : 'false') + '">' + esc(t.label) + '</button>'
      ).join('');
    }

    function renderList() {
      list.innerHTML = DC_ITEMS.map((it) => {
        const per = dcPeriod(it, state.type);
        const none = per == null;
        const on = !none && state.checked.indexOf(it.id) >= 0;
        return '<label class="dc-item' + (on ? ' on' : '') + (none ? ' off' : '') + '" data-id="' + it.id + '">' +
          '<input type="checkbox" class="dc-chk"' + (on ? ' checked' : '') + (none ? ' disabled' : '') + ' aria-label="' + esc(it.name) + ' 해당">' +
          '<span class="dc-box" aria-hidden="true"></span>' +
          '<span class="dc-tx">' +
            '<span class="dc-tt"><b>' + esc(it.name) + '</b>' +
            '<em class="dc-per' + (none ? ' none' : '') + '">' + (none ? '간편심사 질문 없음' : esc(per)) + '</em></span>' +
            '<span class="dc-sub">' + esc(it.sub) + '</span>' +
          '</span>' +
        '</label>';
      }).join('');
      const avail = DC_ITEMS.filter((it) => dcPeriod(it, state.type) != null);
      const hits = avail.filter((it) => state.checked.indexOf(it.id) >= 0).length;
      if (cnt) cnt.textContent = hits ? '해당 ' + hits + '건' : '해당 없음';
    }

    function summary() {
      const ty = DC_TYPES.filter((t) => t.id === state.type)[0] || DC_TYPES[0];
      const avail = DC_ITEMS.filter((it) => dcPeriod(it, state.type) != null);
      const lines = avail.map((it) => {
        const on = state.checked.indexOf(it.id) >= 0;
        return '• ' + it.name + ' (' + dcPeriod(it, state.type) + '): ' + (on ? '해당' : '해당 없음');
      });
      const hits = avail.filter((it) => state.checked.indexOf(it.id) >= 0);
      return '[고지 체크 결과] ' + today + '\n' +
        '상품 유형: ' + ty.label + '\n\n' +
        lines.join('\n') + '\n\n' +
        (hits.length ? '→ 고지 필요 ' + hits.length + '건: ' + hits.map((it) => it.name).join(', ') : '→ 체크된 항목 없음 (모두 해당 없음으로 확인)') + '\n' +
        '※ 상품 유형에 따라 세부 기간은 청약서 질문표를 최종 확인하세요.';
    }

    renderTypes();
    renderList();

    typesEl.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-dct]');
      if (!b) return;
      state.type = b.dataset.dct;
      dcSave(state);
      renderTypes();
      renderList();
    });

    list.addEventListener('change', (e) => {
      const cb = e.target.closest('.dc-chk');
      if (!cb) return;
      const item = cb.closest('.dc-item');
      const id = item.dataset.id;
      state.checked = state.checked.filter((x) => x !== id);
      if (cb.checked) state.checked.push(id);
      dcSave(state);
      renderList();
      const again = list.querySelector('.dc-item[data-id="' + id + '"] .dc-chk');
      if (again) again.focus({ preventScroll: true });
    });

    $('#dcReset').addEventListener('click', () => {
      state.checked = [];
      dcSave(state);
      renderList();
      if (window.PORTAL_TOAST) window.PORTAL_TOAST('체크를 모두 지웠습니다', '상품 유형은 그대로 두었어요');
    });

    $('#dcCopy').addEventListener('click', () => {
      copyText(summary()).then((ok) => copyFlash($('#dcCopy'), ok, '복사됨 ✓', '체크 결과 요약 복사', '고지 체크 요약을 복사했습니다', '카톡에 붙여넣어 보세요'));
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
    initInsage();
    initSilson();
    initPitfall();
    initSurgery();
    initPdf();
    initMsgs();
    initYearend();
    initNewyear();
    initIssue();
    initQa();
    initDcheck();
    showPanel('disclose');
  }

  window.PORTAL_TOOLS = { show: showPanel };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
