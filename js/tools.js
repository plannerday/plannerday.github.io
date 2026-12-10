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
    ['disclose', 'silson', 'pitfall', 'surgery', 'pdf', 'kakao'].forEach((k) => {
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

  const SURG = [
    /* ── 1종 ── */
    {
      n: '피부·피하 양성종양 적출술', k: '1', alt: '1~2종', w: true,
      memo: '지방종·피지낭종·섬유종. 크기가 크거나 얼굴·손 부위면 2종으로 올리는 상품이 있습니다.',
      keys: '지방종 피지낭종 섬유종 낭종 양성종양 적출 피부 종양'
    },
    {
      n: '하지정맥류 경화요법(주입요법)', k: '1', alt: '면책~1종', w: true,
      memo: '혈관경화요법을 수술에서 빼는 약관이 있어 가입시기 확인. 정맥 발거(스트리핑)는 2종인 상품이 많습니다.',
      keys: '하지정맥류 정맥류 경화요법 스클레로테라피 스트리핑 발거'
    },
    {
      n: '자궁경부 원추절제술(원추생검)', k: '1', alt: '1~2종', w: true,
      memo: 'LEEP·레이저 원추절제는 1종, Cold knife 원추절제를 2종으로 보는 약관이 있습니다.',
      keys: '자궁경부 원추절제 원추생검 LEEP 레이저 원추'
    },
    {
      n: '피부 이물 제거·소파술', k: '1', alt: '1~2종', w: true,
      memo: '유리·쇳조각 등 이물 제거는 1종이 일반적. 단순 처치로 보고 수술비를 주지 않는 약관도 있습니다.',
      keys: '이물 제거 소파 피부 표재 이물질'
    },
    {
      n: '항문 주위 농양 절개·배농술', k: '1', alt: '', w: false,
      memo: '치루(항문누공) 절제는 2~3종으로 올라갑니다. 같은 날 배농과 치핵 수술을 함께 했을 때 합산 여부 확인.',
      keys: '항문 농양 절개 배농 치루 누공 치루절제'
    },
    {
      n: '단순 열창 봉합술', k: '1', alt: '면책 가능', w: true,
      memo: '‘수술의 정의’에서 단순 봉합을 빼는 약관이 많습니다. 상해 진단·치료비와 실손으로 보는 편이 안전합니다.',
      keys: '열창 봉합 창상 봉합술 단순 봉합상처'
    },

    /* ── 2종 ── */
    {
      n: '대장 내시경 용종절제술(폴립절제·EMR·ESD)', k: '2', alt: '1~2종', w: true,
      memo: '손해보험사 일부가 2종→1종으로 낮췄습니다. ESD(점막하박리)는 3종으로 보는 약관도 있고, 생검만 했으면 수술이 아닙니다.',
      keys: '대장 용종 폴립 절제 EMR ESD 내시경 점막절제 점막하박리 선종'
    },
    {
      n: '위 내시경 용종절제술(폴립절제·EMR·ESD)', k: '2', alt: '1~2종', w: true,
      memo: '대장과 같은 기준입니다. 위·대장을 같은 날 함께 절제했을 때 1회만 지급하는지 확인.',
      keys: '위 용종 폴립 절제 EMR ESD 내시경 선종'
    },
    {
      n: '치핵 수술(치핵절제·PPH)', k: '2', alt: '1~2종', w: true,
      memo: '고무밴드 결찰·레이저 소작은 수술에서 빼는 약관이 흔합니다. PPH(원형문합)는 2~3종으로 보기도 합니다.',
      keys: '치핵 치질 항문 수술 PPH 원형문합 고무밴드 결찰'
    },
    {
      n: '제왕절개 만출술', k: '2', alt: '1~2종', w: true,
      memo: '1종으로 낮춘 상품이 있습니다. 자연분만은 수술이 아닙니다. 수술비와 입원일당은 따로 봅니다.',
      keys: '제왕절개 만출 분만 출산 제왕'
    },
    {
      n: '충수(맹장) 절제술', k: '2', alt: '', w: false,
      memo: '개복·복강경 모두 2종이 일반적. 천공·복막염이 동반되면 3종으로 보는 약관이 있습니다.',
      keys: '충수 맹장 충수돌기 절제 복강경'
    },
    {
      n: '체외충격파쇄석술(ESWL)', k: '2', alt: '1~2종', w: true,
      memo: '요로결석. 1회만 지급, 연 3회 한도 같은 횟수 제한이 흔합니다. 내시경 쇄석(URS)은 3종.',
      keys: '체외충격파 쇄석 ESWL 요로결석 신장 결석 결석'
    },
    {
      n: '편도·아데노이드 절제술', k: '2', alt: '', w: false,
      memo: '편도 단독·아데노이드 동시 모두 2종이 일반적. 3종으로 보는 상품도 있습니다.',
      keys: '편도 아데노이드 절제 구개편도'
    },
    {
      n: '서혜부 탈장 봉합술', k: '2', alt: '', w: false,
      memo: '복강경(TAPP·TEP)도 2종. 재발 재수술은 1회만 지급하는 약관이 있어 확인.',
      keys: '탈장 서혜부 복강경 TAPP TEP 허니아'
    },
    {
      n: '방광경하 방광종양 절제술(TUR-B)', k: '2', alt: '2~3종', w: true,
      memo: '표재성 방광암. 종양 크기·근층 침윤에 따라 3종으로 올라가는 약관이 있습니다.',
      keys: '방광 종양 TUR-B 절제 방광경 방광암'
    },

    /* ── 3종 ── */
    {
      n: '백내장 수정체 수술(수정체유화·적출)', k: '3', alt: '1~3종', w: true,
      memo: '3종이 가장 흔하지만 1~2종으로 보는 약관도 있습니다. 다초점·토릭 렌즈 차액은 비급여(실손). 양안을 같은 날 수술하면 1회 지급인지 확인.',
      keys: '백내장 수정체 인공수정체 수정체유화 다초점 토릭 난시 렌즈'
    },
    {
      n: '담낭 절제술', k: '3', alt: '', w: false,
      memo: '복강경·개복 모두 3종. 담낭염 응급수술도 같습니다.',
      keys: '담낭 담석 절제 복강경 담낭염'
    },
    {
      n: '자궁근종 절제술', k: '3', alt: '', w: false,
      memo: '복강경·개복 3종. 하이푸·자궁동맥색전술은 수술로 보지 않는 약관이 있습니다.',
      keys: '자궁근종 절제 복강경 하이푸 색전 근종'
    },
    {
      n: '자궁적출술(전자궁·질식)', k: '3', alt: '3~4종', w: true,
      memo: '전적출을 4종으로 보는 약관이 있습니다. 암이면 근치수술(4종)로 따로 봅니다.',
      keys: '자궁적출 전적출 질식 자궁절제'
    },
    {
      n: '추간판(디스크) 내시경·현미경 수술', k: '3', alt: '2~3종', w: true,
      memo: '내시경(MED)·현미경 미세감압은 2종, 광범위 감압이나 후방고정을 더하면 3종 이상.',
      keys: '디스크 추간판 내시경 MED 현미경 감압 신경근 협착'
    },
    {
      n: '인공심박동기 삽입술', k: '3', alt: '', w: false,
      memo: '영구 심박동기 이식이 3종. 일시적(체외) 페이싱은 그보다 낮게 봅니다.',
      keys: '심박조율기 페이스메이커 인공심박동기 이식'
    },
    {
      n: '경피적 관상동맥 스텐트 삽입술(PCI)', k: '3', alt: '2~3종', w: true,
      memo: '혈관성형만이면 2종, 스텐트 삽입·복수 혈관은 3종으로 보는 약관이 있습니다.',
      keys: '스텐트 관상동맥 PCI 협심증 혈관성형 중재'
    },
    {
      n: '갑상선 절제술(엽·전절제)', k: '3', alt: '2~3종', w: true,
      memo: '엽절제 2종, 전절제·림프절 곽청 동반 3종으로 보는 약관이 많습니다. 갑상선암 진단비와는 별개.',
      keys: '갑상선 절제 엽절제 전절제 곽청 갑상선암'
    },
    {
      n: '요로결석 내시경 쇄석술(URS)', k: '3', alt: '', w: false,
      memo: '체외충격파로 안 되면 3종. 결석 제거와 스텐트 삽입을 함께 해도 1회로 봅니다.',
      keys: '요로결석 내시경 쇄석 URS 스텐트 결석'
    },
    {
      n: '전립선 절제술(TURP)', k: '3', alt: '', w: false,
      memo: '경요도 전립선 절제가 3종. 개복·로봇 전립선 적출은 4종입니다.',
      keys: '전립선 TURP 절제 경요도 전립선비대'
    },

    /* ── 4종 ── */
    {
      n: '인공관절 전치환술(무릎·고관절)', k: '4', alt: '3~4종', w: true,
      memo: '전치환 4종, 부분·반치환은 3종인 상품이 있습니다. 골절 뒤 인공관절도 같은 기준.',
      keys: '인공관절 전치환 무릎 고관절 슬관절 견관절 치환'
    },
    {
      n: '척추 유합·고정술', k: '4', alt: '', w: false,
      memo: '나사 고정(PLIF·TLIF·ALIF) 4종. 추간판 제거만 했으면 3종 이하입니다.',
      keys: '척추 유합 고정 나사 PLIF TLIF ALIF 척추관협착'
    },
    {
      n: '암 관혈적 근치수술(위·대장·폐·간)', k: '4', alt: '4~5종', w: true,
      memo: '복강경·로봇 근치술도 4종으로 인정하는 약관이 많습니다. 내시경 절제(ESD)는 2~3종. 식도·췌장 절제는 5종으로 보는 상품이 있습니다.',
      keys: '암 근치 수술 위암 대장암 폐암 간암 절제 로봇 위절제 대장절제'
    },
    {
      n: '심장 판막 수술(치환·성형)', k: '4', alt: '4~5종', w: true,
      memo: '판막 치환·성형 4종, 개흉을 포함한 대수술은 5종으로 보는 약관이 있습니다.',
      keys: '심장 판막 치환 성형 승모판 대동맥판 삼첨판'
    },
    {
      n: '관상동맥 우회술(CABG)', k: '4', alt: '4~5종', w: true,
      memo: '개흉 우회술 4종, 5종으로 보는 상품도 있습니다. 스텐트(2~3종)와 구분하세요.',
      keys: '관상동맥 우회 CABG 바이패스 우회술'
    },
    {
      n: '대동맥 스텐트 인조혈관 삽입(스텐트그라프트)', k: '4', alt: '4~5종', w: true,
      memo: '대동맥류·박리의 스텐트그라프트는 4종, 개복·개흉 인조혈관 치환은 5종.',
      keys: '대동맥류 스텐트그라프트 인조혈관 박리 EVAR 대동맥'
    },

    /* ── 5종 ── */
    {
      n: '개두술(뇌종양·뇌출혈·뇌동맥류)', k: '5', alt: '', w: false,
      memo: '두개골을 열고 하는 수술이 5종. 코일 색전술(중재적 시술)은 4종 이하로 보는 약관이 있습니다.',
      keys: '개두 개두술 뇌종양 뇌출혈 뇌동맥류 클립 두개골'
    },
    {
      n: '개흉술(심장·폐·식도 관혈 수술)', k: '5', alt: '', w: false,
      memo: '흉강을 열면 5종. 흉강경(VATS) 폐엽절제는 4종으로 보는 약관이 있습니다.',
      keys: '개흉 폐엽절제 식도 흉강경 VATS 폐암'
    },
    {
      n: '장기이식술(간·신장·심장·폐)', k: '5', alt: '', w: false,
      memo: '5종이 일반적이나 신장이식은 4종으로 보는 상품이 있습니다. 조혈모세포 이식은 별도 기준.',
      keys: '장기이식 간이식 신장이식 심장이식 폐이식 조혈모세포'
    },
    {
      n: '사지 절단술', k: '5', alt: '', w: false,
      memo: '팔·다리 절단이 5종. 손가락·발가락(수지) 절단은 2~3종입니다.',
      keys: '절단 사지 수지 손가락 발가락'
    },
    {
      n: '대동맥류 관혈적 인조혈관 치환술', k: '5', alt: '', w: false,
      memo: '개복·개흉 인조혈관 치환이 5종. 스텐트그라프트는 4종입니다.',
      keys: '대동맥류 인조혈관 치환 개복 개흉'
    },

    /* ── 면책·수술 아님 (별도 안내) ── */
    {
      n: '단순 조직생검(Biopsy)', k: 'x', alt: '수술 제외', w: true,
      memo: '내시경 생검·침생검은 수술이 아닙니다. 절제(폴립절제·EMR)를 했는지 수술기록으로 확인하세요.',
      keys: '생검 조직검사 바이옵시 biopsy 침생검'
    },
    {
      n: '흡인·천자·배농', k: 'x', alt: '수술 제외', w: true,
      memo: '복수·관절 천자, 농양 배농, 주사기 흡인은 약관상 수술에서 빠집니다.',
      keys: '흡인 천자 배농 주사기 관절 복수'
    },
    {
      n: '신경차단술(경막외·말초)', k: 'x', alt: '수술 제외', w: true,
      memo: '통증 치료 목적의 신경차단·주사는 수술이 아닙니다. 통증시술 특약이 따로 있는지 확인.',
      keys: '신경차단 경막외 말초 차단 주사 통증'
    },
    {
      n: '도수치료·물리치료', k: 'x', alt: '수술 제외', w: true,
      memo: '도수·물리치료는 수술이 아닙니다. 실손에서도 5세대 비중증 특약은 보장하지 않습니다.',
      keys: '도수 물리 치료 재활 충격파'
    },
    {
      n: '티눈·사마귀 냉동·레이저·소작', k: 'x', alt: '수술 제외', w: true,
      memo: '절제 없이 냉동·레이저·소작만 하면 수술비가 거절되는 경우가 많습니다. 가입시기 약관과 실제 처치명 확인.',
      keys: '티눈 사마귀 냉동 레이저 소작 L84 B07'
    },
    {
      n: '맘모톰(진공보조 유방병변 절제)', k: 'x', alt: '면책~2종', w: true,
      memo: '진공보조 생검으로 보아 수술에서 빼는 약관이 많습니다. 시술명·마취·조직 제거 범위를 확인하세요.',
      keys: '맘모톰 진공보조 유방 섬유선종 D24 생검'
    },
    {
      n: '하이푸·고주파·초음파 시술', k: 'x', alt: '수술 제외', w: true,
      memo: '자궁근종 하이푸, 고주파 절제 등은 수술로 보지 않는 약관이 대부분. 절개 여부가 기준입니다.',
      keys: '하이푸 고주파 초음파 시술 자궁근종 색전'
    }
  ];

  /* 검색용 색인 — 이름·종수·변동범위·메모·동의어, 초성은 이름·동의어만 */
  SURG.forEach((it) => {
    it._hay = sgFlat(it.n + ' ' + it.k + '종 ' + it.alt + ' ' + it.memo + ' ' + it.keys);
    it._j = sgCho(it.n + ' ' + it.alt + ' ' + it.keys);
    it._jw = String(it.n + ' ' + it.alt + ' ' + it.keys).split(/[\s,·()\/\-]+/)
      .filter(Boolean).map((w) => sgCho(w));
  });

  let sgK = 'all';

  /* 배지 문구 — 종수 범위면 ‘회사·가입시기별 … 상이’, 면책이면 ‘… (약관 확인)’ */
  function sgWarnText(it) {
    const a = it.alt || '';
    if (!a) return '회사·가입시기별 종수 상이 (약관 확인)';
    return a.indexOf('종') >= 0 ? '회사·가입시기별 ' + a + ' 상이 (약관 확인)' : a + ' (약관 확인)';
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
    const words = String($('#sgQ').value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const jw = words.filter(sgIsJamo);
    const pw = words.filter((w) => !sgIsJamo(w));
    let rows = SURG.filter((it) => {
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
          '<b class="sg-name">' + esc(it.n) + '</b>' +
        '</div>' +
        (it.w ? '<span class="sg-warn">⚠️ ' + esc(sgWarnText(it)) + '</span>' : '') +
        '<p class="sg-memo">' + esc(it.memo) + '</p>' +
      '</article>'
    ).join('');

    $('#sgCount').textContent = rows.length + ' / ' + SURG.length + '종';
    $('#sgEmpty').hidden = rows.length > 0;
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

  /* ══════════════════ 6) 카톡 안내 멘트 ══════════════════ */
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
    initPitfall();
    initSurgery();
    initPdf();
    initMsgs();
    showPanel('disclose');
  }

  window.PORTAL_TOOLS = { show: showPanel };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
