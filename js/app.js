/* 보험설계사 업무 포털 — 탭 이동 · 전산 바로가기 · 보험사 상세정보 (서버 없음, localStorage) */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));

  const LS = { favs: 'ip.favs.v1' };
  const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  let FORMS = [];
  const byId = {};

  /* ---------------- 탭 ---------------- */
  function showTab(tab) {
    $$('.nav-link').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
    $('#view-claim').hidden = tab !== 'claim';
    $('#view-portal').hidden = tab !== 'portal';
    document.documentElement.setAttribute('data-tab', tab);
    if (tab === 'portal') renderPortal();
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
    showTab(start === 'claim' ? 'claim' : 'portal');   /* 첫 화면 = 전산 바로가기 */
  }

  /* ---------------- 전산 바로가기 (손해보험 / 생명보험 / 기타 구분) ---------------- */
  const GROUPS = ['손해보험', '생명보험', '기타'];

  function buildCard(f, favs) {
    const card = document.createElement('article');
    card.className = 'pcard' + (favs.includes(f.id) ? ' star' : '');
    card.innerHTML =
      '<div class="top"><h3>' + esc(f.name) + '</h3>' +
      '<button class="info-btn" type="button" title="상세정보" aria-label="' + esc(f.name) + ' 상세정보">!</button>' +
      '<button class="star-btn' + (favs.includes(f.id) ? ' on' : '') + '" type="button" title="즐겨찾기">★</button></div>' +
      '<dl><dt>고객센터</dt><dd><a href="tel:' + digits(f.tel) + '">' + esc(f.tel) + '</a></dd>' +
      '<dt>청구 팩스</dt><dd>' + esc(f.fax) + '</dd>' +
      (f.help && f.help !== '-' ? '<dt>전산 헬프데스크</dt><dd>' + esc(f.help) + '</dd>' : '') + '</dl>' +
      '<div class="links">' +
      (f.portal ? '<a class="primary" href="' + esc(f.portal) + '" target="_blank" rel="noopener">전산 ↗</a>'
                : '<a class="off" title="전산 주소 미확인">전산 미확인</a>') +
      '<a href="' + esc(f.home) + '" target="_blank" rel="noopener">홈페이지 ↗</a>' +
      '<a href="' + esc(f.claim) + '" target="_blank" rel="noopener">청구안내 ↗</a></div>';
    card.querySelector('.info-btn').addEventListener('click', () => openInsDialog(f));
    /* 링크를 누르면 바로 반응이 보이도록 안내를 띄웁니다.
       (전산 사이트가 늦게 뜨거나 보안 프로그램 설치가 필요해도 '무반응'으로 보이지 않게) */
    $$('.links a[href]', card).forEach((a) => {
      a.addEventListener('click', () => {
        const kind = a.textContent.replace('↗', '').trim();
        toast(f.name + ' ' + kind, '새 탭에서 엽니다 · 안 보이면 브라우저 팝업 차단을 확인하세요');
      });
    });
    const star = card.querySelector('.star-btn');
    star.addEventListener('click', () => {
      const cur = load(LS.favs, []);
      const has = cur.includes(f.id);
      save(LS.favs, has ? cur.filter((x) => x !== f.id) : cur.concat(f.id));
      renderPortal();
    });
    return card;
  }

  function renderPortal() {
    const q = ($('#portalSearch').value || '').trim().toLowerCase();
    const favOnly = $('#favOnly').getAttribute('aria-pressed') === 'true';
    const favs = load(LS.favs, []);
    const grid = $('#portalGrid');
    grid.innerHTML = '';
    const hit = (f) => (!q || (f.name + ' ' + f.short + ' ' + f.id).toLowerCase().includes(q)) &&
      (!favOnly || favs.includes(f.id));
    let total = 0;
    GROUPS.forEach((group) => {
      const list = FORMS.filter((f) => (f.group || '손해보험') === group && hit(f));
      if (!list.length) return;      /* 검색·즐겨찾기로 비면 그 묶음은 숨김 */
      total += list.length;
      const sec = document.createElement('section');
      sec.className = 'pgroup';
      sec.setAttribute('data-group', group);
      const head = document.createElement('div');
      head.className = 'pgroup-head';
      const h = document.createElement('h3');
      h.textContent = group;
      const cnt = document.createElement('span');
      cnt.className = 'cnt';
      cnt.textContent = list.length + '개사';
      head.appendChild(h);
      head.appendChild(cnt);
      sec.appendChild(head);
      const inner = document.createElement('div');
      inner.className = 'portal-grid';
      list.forEach((f) => inner.appendChild(buildCard(f, favs)));
      sec.appendChild(inner);
      grid.appendChild(sec);
    });
    if (!total) grid.innerHTML = '<p class="muted small portal-empty">해당하는 보험사가 없습니다.</p>';
  }

  /* ---------------- 보험사 상세정보 (! 버튼) ---------------- */
  const MEMO_KEY = (id) => 'ip.memo.' + id;

  function numRow(label, num) {
    if (!num || num === '-') return '';
    /* '1588-2288 → 9→3→2번(가상팩스)'처럼 설명이 섞인 값은 숫자만 모으면 엉뚱한 번호가 되므로
       전화번호 모양(숫자·하이픈·괄호·공백)일 때만 tel: 링크를 겁니다. */
    const plain = /^[\d\-\s()+]+$/.test(String(num));
    const d = plain ? digits(num) : '';
    return '<div class="num-row"><span class="lb">' + esc(label) + '</span>' +
      '<span class="nm">' + (d ? '<a href="tel:' + d + '">' + esc(num) + '</a>' : esc(num)) + '</span>' +
      (d ? '<button class="copy" type="button" data-copy="' + esc(num) + '">복사</button>' : '') + '</div>';
  }

  function openInsDialog(f) {
    const dlg = $('#insDialog');
    $('#insDlgTitle').textContent = f.name + ' 상세정보';
    const memo = load(MEMO_KEY(f.id), { login: '', note: '' });
    const portalLink = f.portal
      ? '<a class="primary" href="' + esc(f.portal) + '" target="_blank" rel="noopener">설계사 전산 접속 ↗</a>'
      : '<a class="disabled" title="전산 주소 미확인">설계사 전산 주소 미확인</a>';
    $('#insDlgBody').innerHTML =
      '<div class="dlg-top"><h3>' + esc(f.name) + '</h3><span class="grp">' + esc(f.group) + '</span></div>' +
      '<p class="biz-note">권장 브라우저: <b>Edge / Chrome</b> · 전산은 각 사 설계사 계정으로 로그인합니다.</p>' +
      '<div class="dlg-sec"><h4>접속</h4><div class="dlg-links">' + portalLink +
        '<a href="' + esc(f.home) + '" target="_blank" rel="noopener">공식 홈페이지 ↗</a>' +
        '<a href="' + esc(f.claim) + '" target="_blank" rel="noopener">청구안내 ↗</a></div></div>' +
      '<div class="dlg-sec"><h4>연락처</h4>' +
        numRow('고객센터', f.tel) + numRow('인콜 모니터링', f.incall) +
        numRow('전산 헬프데스크', f.help) + numRow('보험금 청구 팩스', f.fax) +
      '</div>' +
      '<div class="dlg-sec"><h4>바로가기</h4><div class="dlg-links">' +
        '<a href="' + esc(f.terms) + '" target="_blank" rel="noopener">상품 약관 ↗</a></div></div>' +
      '<div class="dlg-sec"><h4>내 계정 메모</h4>' +
        '<div class="memo-grid">' +
          '<input id="memoLogin" placeholder="전산 아이디 / 사번" value="' + esc(memo.login) + '">' +
          '<textarea id="memoNote" rows="3" placeholder="예: 담당 지점, 자주 쓰는 메뉴, 갱신일 등">' + esc(memo.note) + '</textarea>' +
        '</div>' +
        '<div class="memo-save"><button class="btn sm" id="memoSave" type="button">메모 저장</button>' +
        '<span class="muted small" id="memoMsg"></span></div>' +
        '<p class="memo-note">이 브라우저에만 저장됩니다. 비밀번호는 저장하지 마세요.</p></div>';

    $$('#insDlgBody .copy').forEach((b) => b.addEventListener('click', () => {
      copyText(digits(b.dataset.copy), b);
    }));
    $$('#insDlgBody .dlg-links a[href]').forEach((a) => {
      a.addEventListener('click', () => {
        toast(f.name + ' ' + a.textContent.replace('↗', '').trim(), '새 탭에서 엽니다 · 안 보이면 브라우저 팝업 차단을 확인하세요');
      });
    });
    $('#memoSave').addEventListener('click', () => {
      save(MEMO_KEY(f.id), { login: $('#memoLogin').value.trim(), note: $('#memoNote').value.trim() });
      $('#memoMsg').textContent = '저장했습니다.';
      setTimeout(() => ($('#memoMsg').textContent = ''), 1500);
    });
    if (!dlg.open) dlg.showModal();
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
    $('#closeInsDialog').addEventListener('click', () => $('#insDialog').close());
    $('#insDialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
    $('#portalSearch').addEventListener('input', renderPortal);
    $('#favOnly').addEventListener('click', (e) => {
      const on = e.currentTarget.getAttribute('aria-pressed') === 'true';
      e.currentTarget.setAttribute('aria-pressed', on ? 'false' : 'true');
      renderPortal();
    });

    initTabs();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
