const BASE = import.meta.env.BASE_URL + 'legacy/';
const V = __BUILD_ID__;
let started = false;

function addScript(name) {
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = `${BASE}${name}?v=${V}`;
    s.onload = ok; s.onerror = () => fail(new Error('Could not load ' + name));
    document.body.appendChild(s);
  });
}

export async function loadLegacy() {
  if (started) return; started = true;
  window.__lgBuild = V;
  const css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = `${BASE}style.css?v=${V}`;
  document.head.appendChild(css);
  for (const f of ['continents.js', 'glossary.js', 'app.js', 'fx.js', 'mobile.js']) await addScript(f);
}
