// Phone-only behaviour: search button, long lists that open in steps, and fact topics that fold.
(() => {
  const phone = matchMedia('(max-width:760px)'), top = document.querySelector('.top'), btn = document.getElementById('srchBtn'), q = document.getElementById('q');
  const find = on => { top.classList.toggle('finding', on); btn.setAttribute('aria-expanded', on); if (on) q.focus(); else q.blur(); };
  btn.onclick = () => find(!top.classList.contains('finding'));
  addEventListener('lg:nav', () => find(false));
  document.addEventListener('pointerdown', e => { if (top.classList.contains('finding') && !e.target.closest('.top')) find(false); });
  q.addEventListener('keydown', e => { if (e.key === 'Escape') find(false); });

  const LISTS = '#pg,#app .cgrid,#pmore .list,.cardlist', STEP = 20;
  const keyOf = el => el.id || el.closest('section[id]')?.id || 'list' + [...document.querySelectorAll(LISTS)].indexOf(el);
  const openSec = (s, on = true) => { s.classList.toggle('op', on); window.__open[on ? 'add' : 'delete'](s.id); s.querySelector('.isec-h').setAttribute('aria-expanded', on); };
  function tidy() {
    if (!phone.matches) return;
    document.querySelectorAll(LISTS).forEach(el => {
      if (el.querySelector(':scope>.mm-btn') || window.__open.has(keyOf(el)) || el.children.length <= STEP + 4) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'mm-btn'; b.textContent = 'Show all ' + el.children.length;
      b.onclick = () => { window.__open.add(keyOf(el)); el.classList.remove('mm-cut'); b.remove(); };
      el.classList.add('mm-cut'); el.append(b);
    });
    const searching = !!document.getElementById('isrch')?.value.trim();
    document.querySelectorAll('.isec:not([data-mm])').forEach(s => {
      s.dataset.mm = 1; const h = s.querySelector('.isec-h'), n = s.querySelectorAll('.ifact').length;
      h.insertAdjacentHTML('beforeend', `<small>${n}</small>`); h.setAttribute('role', 'button'); h.tabIndex = 0;
      const on = searching || window.__open.has(s.id); s.classList.toggle('op', on); h.setAttribute('aria-expanded', on);
      h.onclick = () => openSec(s, !s.classList.contains('op'));
      h.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); h.click(); } };
    });
  }
  let pend = 0;
  new MutationObserver(() => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; tidy(); }); }).observe(document.getElementById('app'), { childList: true, subtree: true });
  tidy(); phone.addEventListener('change', tidy);
})();
