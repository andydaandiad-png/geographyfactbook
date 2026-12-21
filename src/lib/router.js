// Page addresses. Every page has a key ("home", "country-fr", "study"). Places people search for have a
// real address (/country/france/, see scripts/places.mjs); every other page keeps "/#key".
// Old "#country-fr" links still work and are switched to the real address.
// Listen for the "lg:nav" event to know when the page changes.
const PLACES = __PLACES__;
const byPath = Object.fromEntries(Object.entries(PLACES).map(([k, v]) => [v.p, k]));
const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };
const keyOfPath = p => byPath[p.replace(/index\.html$/, '').replace(/\/*$/, '/')];

export const page = () => decode(location.hash.slice(1)) || keyOfPath(location.pathname) || 'home';
export const pathFor = key => PLACES[key]?.p || '/#' + key;

let last = page();
function settle() {
  const key = page(), want = pathFor(key);
  if (location.pathname + location.hash !== want) history.replaceState(null, '', want);
  document.title = PLACES[key]?.t || 'geographyfactbook';
  document.querySelector('link[rel=canonical]')?.setAttribute('href', 'https://geographyfactbook.com' + (PLACES[key]?.p || '/'));
  return key;
}
function sync() { const key = settle(); if (key !== last) { last = key; dispatchEvent(new Event('lg:nav')); } }
export function nav(key, { replace = false } = {}) {
  if (key !== page()) history[replace ? 'replaceState' : 'pushState'](null, '', pathFor(key));
  sync();
}

settle();
addEventListener('popstate', sync);
addEventListener('hashchange', sync);

// Give links their real address, so they can be crawled, copied and opened in a new tab.
const fix = a => { const h = a.getAttribute('href'); if (h && h[0] === '#' && PLACES[h.slice(1)]) a.setAttribute('href', PLACES[h.slice(1)].p); };
const fixAll = n => { if (n.nodeType !== 1) return; if (n.matches('a[href^="#"]')) fix(n); n.querySelectorAll('a[href^="#"]').forEach(fix); };
fixAll(document.body);
new MutationObserver(ms => { for (const m of ms) m.type === 'attributes' ? m.target.tagName === 'A' && fix(m.target) : m.addedNodes.forEach(fixAll); })
  .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });

// Clicking one of those links changes page inside the app instead of reloading.
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href]'); if (!a || a.target === '_blank' || a.hasAttribute('download') || a.origin !== location.origin) return;
  if (a.closest('#static')) return; // the app isn't ready yet: let the browser open the page
  const key = !a.hash && keyOfPath(a.pathname); if (!key) return;
  e.preventDefault(); nav(key);
});

window.__nav = { page, nav };
