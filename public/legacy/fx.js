// Shared interaction effects: scroll reveal, count-up numbers, magnetic buttons, cursor glow on cards.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SEL = '.card,.ld-card,.ld-strip>div,.ld-steps>div,.ccard,.fact,.deep .item,.ifact,.sources li,.qa,.list a';
  let io = null;
  if (!reduce && 'IntersectionObserver' in window) {
    io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('rv-in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -6% 0px' });
  }
  const scan = () => {
    if (io) document.querySelectorAll(SEL).forEach((el, i) => {
      if (el.dataset.rv) return; el.dataset.rv = 1;
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) { el.classList.add('rv-in'); return; }
      el.classList.add('rv'); el.style.setProperty('--rvd', (i % 6) * 45 + 'ms'); io.observe(el);
    });
    document.querySelectorAll('[data-count]:not([data-counted])').forEach(el => {
      el.dataset.counted = 1; const end = +el.dataset.count, suf = el.dataset.suffix || '';
      if (reduce || !end) { el.textContent = end.toLocaleString('en-US') + suf; return; }
      const t0 = performance.now(), dur = 1200;
      const step = t => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(end * e).toLocaleString('en-US') + suf; if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  };
  let pend = 0;
  new MutationObserver(() => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; scan(); }); }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('load', scan);
  if (reduce) return;
})();
