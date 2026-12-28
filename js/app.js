/* 보험설계사 업무 포털 — 탭 이동 · 전산 바로가기(로고 타일 + 상세 시트) · 청구서 연결
   서버 없음, localStorage 만 사용 */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));

  const LS = { favs: 'ip.favs.v1' };
  const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  let FORMS = [];
  const byId = {};
  let current = null;               /* 지금 열린 상세 시트의 보험사 */

  /* ---------------- 탭 ---------------- */
  function showTab(tab) {
    if (tab !== 'portal' && tab !== 'claim' && tab !== 'coverage' && tab !== 'tools') tab = 'portal';
    $$('.nav-link').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
    $('#view-claim').hidden = tab !== 'claim';
    $('#view-portal').hidden = tab !== 'portal';
    const cov = $('#view-coverage');
    if (cov) cov.hidden = tab !== 'coverage';
    const tools = $('#view-tools');
    if (tools) tools.hidden = tab !== 'tools';
    document.documentElement.setAttribute('data-tab', tab);
    if (tab === 'portal') renderPortal();
    if (tab === 'coverage' && window.PORTAL_COVERAGE) window.PORTAL_COVERAGE.refresh();
    if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function initTabs() {
    /* 주의: 선택자를 '[data-tab]' 로 넓히면 <html data-tab="claim"> 까지 걸려서
       페이지 어디를 눌러도 root 핸들러가 preventDefault() 를 실행해
       전산/홈페이지/청구 안내 링크가 전부 무반응이 됩니다. 상단 메뉴 링크만 겁니다. */
    $$('.nav-link[data-tab], .brand[data-tab]').forEach((a) => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        showTab(a.dataset.tab);
      });
    });
    const start = (location.hash || '').replace('#', '');
    /* 첫 화면 = 전산 바로가기. #claim · #coverage · #tools 로 바로 들어올 수는 있습니다 */
    showTab(start === 'claim' ? 'claim' : (start === 'coverage' ? 'coverage' : (start === 'tools' ? 'tools' : 'portal')));
  }

  /* ---------------- 전산 바로가기: 공식 로고 타일 ---------------- */
  const GROUPS = ['손해보험', '생명보험', '기타'];
  const logoOf = (f) => f.logo || ('assets/logos/' + f.id + '.png');

  /* 가나다순: 한글 → 영문 → 숫자 (청구서 작성 탭과 같은 규칙) */
  function rankOf(ch) {
    if (!ch) return 9;
    if (/[\uAC00-\uD7A3]/.test(ch)) return 0;
    if (/[A-Za-z]/.test(ch)) return 1;
    if (/[0-9]/.test(ch)) return 2;
    return 3;
  }
  function sortKo(a, b) {
    const ra = rankOf(a.name.charAt(0)), rb = rankOf(b.name.charAt(0));
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name, 'ko');
  }

  /* 초성 추출 — 'ㅎㄷ' 로 '현대해상' 찾기 (청구서 탭 검색과 같은 규칙) */
  const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  function choOf(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) out += CHO[Math.floor((c - 0xAC00) / 588)];
    }
    return out;
  }

  const PHONE_SVG = '<svg class="ltile-tel-ic" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M6.6 3.5c.5 0 1 .3 1.2.8l1.5 3.2c.2.5.1 1-.3 1.4L7.7 10c1 2.2 2.5 3.7 4.7 4.7l1.1-1.3c.4-.4.9-.5 1.4-.3l3.2 1.5c.5.2.8.7.8 1.2v2.4c0 .9-.7 1.6-1.6 1.6C10.6 19.8 4.2 13.4 4.2 6.6c0-.9.7-1.6 1.6-1.6h.8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

  /* 대표 고객센터 번호에서 전화 토막만 뽑아 tel: 링크 값으로 씁니다 */
  function telOf(f) {
    const tok = numToken(f && f.tel);
    const num = digits(tok);
    return num.length >= 8 ? { tok: tok, num: num } : null;
  }
  function toggleFav(id) {
    const cur = load(LS.favs, []);
    const has = cur.indexOf(id) >= 0;
    save(LS.favs, has ? cur.filter((x) => x !== id) : cur.concat(id));
    return !has;
  }

  function buildTile(f, favs) {
    const on = favs.indexOf(f.id) >= 0;
    const tel = telOf(f);
    const tile = document.createElement('article');
    tile.className = 'ltile' + (on ? ' star' : '') + (tel ? '' : ' notel');
    tile.dataset.id = f.id;
    tile.tabIndex = 0;
    tile.setAttribute('role', 'button');
    tile.setAttribute('aria-label', f.name + ' 상세 열기');
    tile.innerHTML =
      '<button class="ltile-star' + (on ? ' on' : '') + '" type="button" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc(f.name) + ' 즐겨찾기" title="즐겨찾기">★</button>' +
      '<span class="ltile-logo"><img src="' + esc(logoOf(f)) + '" alt="' + esc(f.name) + ' 로고" loading="lazy" decoding="async"></span>' +
      '<span class="ltile-name">' + esc(f.short || f.name) + '</span>' +
      (tel ? '<a class="ltile-tel" href="tel:' + tel.num + '" data-copy="' + esc(tel.tok) + '" aria-label="' + esc(f.name) + ' 고객센터 ' + esc(tel.tok) + '로 전화">' + PHONE_SVG + esc(tel.tok) + '</a>' : '') +
      '<span class="ltile-go" aria-hidden="true">전산 ↗</span>';

    const open = () => openSheet(f);
    tile.addEventListener('click', (e) => {
      if (e.target.closest('.ltile-star, .ltile-tel')) return;
      open();
    });
    tile.addEventListener('keydown', (e) => {
      if (e.target.closest('.ltile-star, .ltile-tel')) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });

    const star = tile.querySelector('.ltile-star');
    star.addEventListener('click', (e) => {
      e.stopPropagation();
      const added = toggleFav(f.id);
      renderPortal();
      toast(added ? '즐겨찾기 추가' : '즐겨찾기 해제', f.name + (added ? ' · 목록 맨 위에 고정했어요' : ''));
    });
    const img = tile.querySelector('img');
    /* 로고 파일을 못 읽으면 회사 이름만 깔끔하게 남깁니다 */
    img.addEventListener('error', () => { tile.classList.add('noimg'); img.remove(); });
    return tile;
  }

  function renderPortal() {
    const q = ($('#portalSearch').value || '').trim().toLowerCase();
    const favOnly = $('#favOnly').getAttribute('aria-pressed') === 'true';
    const favs = load(LS.favs, []);
    const grid = $('#portalGrid');
    grid.innerHTML = '';
    const choQ = /^[ㄱ-ㅎ]+$/.test(q) ? q : '';
    const hit = (f) => (!q || (f.name + ' ' + f.short + ' ' + f.id).toLowerCase().indexOf(q) >= 0 ||
      (choQ && choOf(f.name).indexOf(choQ) >= 0)) &&
      (!favOnly || favs.indexOf(f.id) >= 0);
    const isFav = (f) => favs.indexOf(f.id) >= 0;
    let total = 0;
    const addGroup = (group, list, favGroup) => {
      total += list.length;
      const sec = document.createElement('section');
      sec.className = 'pgroup' + (favGroup ? ' pgroup-fav' : '');
      sec.setAttribute('data-group', group);
      sec.innerHTML = '<div class="pgroup-head"><h3>' + (favGroup ? '<span class="fav-star" aria-hidden="true">★</span>' : '') + esc(group) + '</h3><span class="cnt">' + list.length + '개사</span><i></i></div>';
      const inner = document.createElement('div');
      inner.className = 'logogrid';
      list.forEach((f) => inner.appendChild(buildTile(f, favs)));
      sec.appendChild(inner);
      grid.appendChild(sec);
    };
    /* ⭐ 즐겨찾기는 있을 때만 맨 위에 모아 보여 주고, 아래 분류 목록에서는 뺍니다 */
    const favList = FORMS.filter((f) => isFav(f) && hit(f)).sort(sortKo);
    if (favList.length) addGroup('즐겨찾기', favList, true);
    if (!favOnly) {
      GROUPS.forEach((group) => {
        const list = FORMS.filter((f) => (f.group || '손해보험') === group && !isFav(f) && hit(f)).sort(sortKo);
        if (!list.length) return;      /* 검색·즐겨찾기로 비면 그 묶음은 숨김 */
        addGroup(group, list, false);
      });
    }
    if (!total) grid.innerHTML = '<p class="muted small portal-empty">' + (favOnly && !favs.length ? '아직 즐겨찾기한 보험사가 없어요. 타일 오른쪽 ☆ 를 누르면 여기에 모입니다.' : '해당하는 보험사가 없습니다.') + '</p>';
    const tot = $('#portalTotal');
    if (tot) tot.textContent = (q || favOnly ? total + '개 표시' : FORMS.length + '개사');
  }

  /* ---------------- 보험사 상세 시트 ---------------- */
  const MEMO_KEY = (id) => 'ip.memo.' + id;

  /* '1588-2288 → 9→3→2번(가상팩스)' 처럼 설명이 섞인 값에서도 전화번호 토막만 뽑아 냅니다 */
  function numToken(v) {
    const s = String(v == null ? '' : v);
    const m = s.match(/\d{2,4}(?:-\d{3,4}){1,2}/);
    if (m) return m[0];
    return /^[\d\-\s()+]+$/.test(s) ? s.trim() : '';
  }

  function rowHtml(label, value) {
    if (value == null) return '';
    const v = String(value).trim();
    if (!v || v === '-') return '';                 /* 값 없는 항목은 깔끔히 숨김 */
    const tok = numToken(v);
    const num = digits(tok);
    const plain = /^[\d\-\s()+]+$/.test(v);
    return '<li class="srow">' +
      '<span class="slabel">' + esc(label) + '</span>' +
      '<span class="sval' + (plain ? '' : ' note') + '">' + esc(v) + '</span>' +
      (num && num.length >= 8
        ? '<span class="sacts">' +
            '<a class="sbtel" href="tel:' + num + '" data-copy="' + esc(tok) + '">전화</a>' +
            '<button class="scopy" type="button" data-copy="' + esc(tok) + '">복사</button>' +
          '</span>'
        : '') +
      '</li>';
  }

  function openSheet(f) {
    const dlg = $('#insSheet');
    current = f;
    $('#sheetName').textContent = f.name;
    const badge = $('#sheetBadge');
    badge.textContent = f.group || '손해보험';
    badge.setAttribute('data-g', f.group || '손해보험');

    const lg = $('#sheetLogo');
    lg.src = logoOf(f);
    lg.alt = f.name + ' 로고';

    const sstar = $('#sheetStar');
    if (sstar) {
      const on = load(LS.favs, []).indexOf(f.id) >= 0;
      sstar.classList.toggle('on', on);
      sstar.setAttribute('aria-pressed', on ? 'true' : 'false');
      sstar.setAttribute('aria-label', f.name + ' 즐겨찾기');
    }

    const portal = $('#sheetPortal');
    if (f.portal) {
      portal.href = f.portal;
      portal.classList.remove('off');
      portal.removeAttribute('aria-disabled');
      portal.innerHTML = '<span>보험회사 전산</span><em aria-hidden="true">↗</em>';
    } else {
      portal.href = f.home || '#';
      portal.innerHTML = '<span>공식 홈페이지</span><em aria-hidden="true">↗</em>';
    }

    $('#sheetRows').innerHTML =
      rowHtml('고객센터', f.tel) +
      rowHtml('인콜 모니터링', f.incall) +
      rowHtml('전산 헬프데스크', f.help) +
      rowHtml('보험금 청구팩스', f.fax);

    $('#sheetFoot').innerHTML =
      '<a href="' + esc(f.terms) + '" target="_blank" rel="noopener">약관 확인</a>' +
      '<a href="' + esc(f.claim) + '" target="_blank" rel="noopener">공식 청구안내</a>' +
      '<a href="' + esc(f.home) + '" target="_blank" rel="noopener">홈페이지</a>';

    const memo = load(MEMO_KEY(f.id), { login: '', note: '' });
    $('#memoLogin').value = memo.login || '';
    $('#memoNote').value = memo.note || '';
    $('#memoMsg').textContent = '';
    const det = $('.sheet-memo');
    if (det) det.open = false;

    if (!dlg.open) dlg.showModal();
    const box = dlg.querySelector('.sheet-in');
    if (box) box.scrollTop = 0;
  }

  function closeSheet() {
    const dlg = $('#insSheet');
    if (dlg && dlg.open) dlg.close();
  }

  /* 청구서 작성 탭으로 넘어가서 그 보험사 서식을 골라 줍니다
     (분류 탭·검색어 초기화와 active 표시는 claim-engine 의 selectInsurer 가 맡습니다) */
  function jumpToClaim(id) {
    closeSheet();
    const nav = document.querySelector('.nav-link[data-tab="claim"]');
    if (nav) nav.click();
    const f = byId[id];
    const ok = !!(window.PORTAL_CLAIM && window.PORTAL_CLAIM.select(id));
    if (ok) {
      toast((f ? f.name : '') + ' 청구서', '청구서 작성 탭으로 이동했습니다');
    } else {
      const pill = document.querySelector('#claim-insPills button[data-id="' + id + '"]');
      if (pill) { pill.click(); toast((f ? f.name : '') + ' 청구서', '청구서 작성 탭으로 이동했습니다'); }
      else toast('청구서 준비 중', (f ? f.name : '') + ' 서식은 아직 등록되지 않았습니다');
    }
    const root = document.getElementById('view-claim');
    if (root && window.matchMedia('(max-width: 999px)').matches) {
      root.setAttribute('data-view', 'form');
      $$('.claim-tabs button').forEach((x) => x.classList.toggle('on', x.getAttribute('data-view') === 'form'));
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ---------------- 도구 ---------------- */
  let toastEl = null;
  let toastTimer = 0;
  function toast(main, sub) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'link-toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.innerHTML = '<b>' + esc(main) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '');
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
  }

  function digits(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function copyText(text, btn) {
    const done = () => { if (btn) { const t = btn.textContent; btn.textContent = '복사됨'; setTimeout(() => (btn.textContent = t), 1200); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta); done();
  }

  /* ---------------- 시작 ---------------- */
  function boot() {
    FORMS = window.PORTAL_INSURERS || [];
    FORMS.forEach((f) => { byId[f.id] = f; });

    $('#todayChip').textContent = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }) + ' 작성일 자동';
    $('#portalSearch').addEventListener('input', renderPortal);
    $('#favOnly').addEventListener('click', (e) => {
      const on = e.currentTarget.getAttribute('aria-pressed') === 'true';
      e.currentTarget.setAttribute('aria-pressed', on ? 'false' : 'true');
      renderPortal();
    });

    /* 연말 마감·한시 배너 → 상담 도구의 12월 마감·한시 패널 */
    const yeBanner = $('#yeBanner');
    if (yeBanner) yeBanner.addEventListener('click', (e) => {
      e.preventDefault();
      showTab('tools');
      if (window.PORTAL_TOOLS) window.PORTAL_TOOLS.show('yearend');
    });

    /* 타일의 고객센터 번호 — 휴대폰은 tel: 로 바로 연결, PC 는 번호 복사 */
    const gridEl = $('#portalGrid');
    if (gridEl) gridEl.addEventListener('click', (e) => {
      const tel = e.target.closest('.ltile-tel');
      if (!tel) return;
      if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
        e.preventDefault();
        copyText(String(tel.dataset.copy || '').trim(), null);
        toast('번호를 복사했습니다', '붙여넣기 해서 걸어 주세요');
      }
    });

    const sstar = $('#sheetStar');
    if (sstar) sstar.addEventListener('click', () => {
      if (!current) return;
      const on = toggleFav(current.id);
      sstar.classList.toggle('on', on);
      sstar.setAttribute('aria-pressed', on ? 'true' : 'false');
      renderPortal();
      toast(on ? '즐겨찾기 추가' : '즐겨찾기 해제', current.name + (on ? ' · 전산 목록 맨 위에 고정돼요' : ''));
    });

    const dlg = $('#insSheet');
    $('#sheetClose').addEventListener('click', closeSheet);
    /* 바깥(어두운 배경)을 눌러도 닫힙니다. ESC 는 <dialog> 기본 동작 */
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeSheet(); });

    $('#sheetClaim').addEventListener('click', () => { if (current) jumpToClaim(current.id); });

    $('#sheetRows').addEventListener('click', (e) => {
      const cp = e.target.closest('.scopy');
      if (cp) { copyText(String(cp.dataset.copy || '').trim(), cp); return; }
      const tel = e.target.closest('a[href^="tel:"]');
      /* PC(마우스)에서는 전화 앱이 없으니 번호 복사로 대신합니다 */
      if (tel && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
        e.preventDefault();
        copyText(String(tel.dataset.copy || tel.getAttribute('href').replace('tel:', '')).trim(), null);
        toast('번호를 복사했습니다', '붙여넣기 해서 걸어 주세요');
      }
    });

    $('#sheetFoot').addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!a || !current) return;
      toast(current.name + ' ' + a.textContent.trim(), '새 탭에서 엽니다 · 안 보이면 브라우저 팝업 차단을 확인하세요');
    });
    $('#sheetPortal').addEventListener('click', () => {
      if (!current) return;
      toast(current.name + ' 전산', '새 탭에서 엽니다 · 안 보이면 브라우저 팝업 차단을 확인하세요');
    });

    $('#memoSave').addEventListener('click', () => {
      if (!current) return;
      save(MEMO_KEY(current.id), { login: $('#memoLogin').value.trim(), note: $('#memoNote').value.trim() });
      $('#memoMsg').textContent = '저장했습니다.';
      setTimeout(() => { $('#memoMsg').textContent = ''; }, 1500);
    });

    initTabs();
  }

  /* 다른 파일(coverage.js)이 탭 이동·안내 문구를 쓸 수 있게 열어 둡니다 */
  window.PORTAL_TABS = { show: showTab };
  window.PORTAL_TOAST = toast;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
