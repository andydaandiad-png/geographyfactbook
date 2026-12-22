{
'use strict';
/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const geoc = ([la, lo]) => `${Math.abs(la).toFixed(2)}° ${la >= 0 ? 'N' : 'S'}  ${Math.abs(lo).toFixed(2)}° ${lo >= 0 ? 'E' : 'W'}`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
const fmt = n => n == null ? '—' : Number(n).toLocaleString('en-US');
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a, n) => shuffle(a).slice(0, n);
const app = $('#app');
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayNum = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5);
const store = {
  get(k, d) { try { const v = localStorage.getItem('lg.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lg.' + k, JSON.stringify(v)); } catch {} }
};
let toastT;
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); };
const km = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

const CONT = window.CONTINENTS;
const contById = Object.fromEntries(CONT.map(c => [c.id, c]));
const contByName = Object.fromEntries(CONT.map(c => [c.name, c]));
const cslug = n => n.toLowerCase().replace(/\s+/g, '-');

/* ================= data ================= */
const D = { list: [], cc: {}, c3: {}, n3: {}, deep: {}, deepP: {}, flagUrl: {}, w110: null, w50: null, f110: [], f50: [], f50cc: {}, oceans: null };

async function getJSON(url, onProg) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  if (!onProg || !r.body) return r.json();
  const rd = r.body.getReader(); const parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProg(got); }
  return JSON.parse(new TextDecoder().decode(await new Blob(parts).arrayBuffer()));
}
function loadDeep(cont) {
  const f = cslug(cont);
  if (!D.deepP[f]) D.deepP[f] = getJSON(`/data/deep-${f}.json`).then(d => { Object.assign(D.deep, d); return d; });
  return D.deepP[f];
}
const loadAllDeep = () => Promise.all(CONT.map(c => loadDeep(c.name)));
let w50P;
function load50() {
  if (!w50P) w50P = getJSON('/data/world-50m.json').then(w => {
    D.w50 = w; D.f50 = topojson.feature(w, w.objects.countries).features;
    for (const f of D.f50) { const c = D.n3[String(f.id).padStart(3, '0')]; if (c) { f.cc = c.cc; D.f50cc[c.cc] = f; } }
    return D.f50;
  });
  return w50P;
}
let oceanP;
const loadOceans = () => oceanP || (oceanP = getJSON('/data/oceans.json').then(o => (D.oceans = o)));

function flag(cc, w = 40, h = 30, cls = 'fl') {
  const c = D.cc[cc];
  return `<img class="${cls}" data-fl="${esc(cc)}" src="${D.flagUrl[cc] || BLANK}" width="${w}" height="${h}" alt="Flag of ${esc(c ? c.name : cc)}" loading="lazy">`;
}
async function loadFlags() {
  try {
    const f = await getJSON('/data/flags.json');
    for (const [k, svg] of Object.entries(f)) D.flagUrl[k] = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    $$('img[data-fl]').forEach(i => { const u = D.flagUrl[i.dataset.fl]; if (u) i.src = u; });
  } catch (e) { console.warn('flags', e); }
}
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) n.querySelectorAll?.('img[data-fl]').forEach(i => { const u = D.flagUrl[i.dataset.fl]; if (u && i.src !== u) i.src = u; }); }).observe(app, { childList: true, subtree: true });

/* ================= maps ================= */
let cleanups = [];
const onClean = f => cleanups.push(f);
function mapBox(el, cfg) {
  // cfg: feats, proj(W,H), fill(f), hl:Set, onClick(cc), dots:[[lat,lon,label]], zoom, ocean
  const svg = d3.select(el).append('svg').attr('role', 'img').attr('aria-label', cfg.label || 'Map');
  let g, zoomK = 1;
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
    svg.attr('viewBox', `0 0 ${W} ${H}`).selectAll('*').remove();
    const proj = cfg.proj(W, H), path = d3.geoPath(proj);
    g = svg.append('g');
    g.append('path').datum({ type: 'Sphere' }).attr('d', path).attr('fill', cfg.ocean || 'var(--sea-soft)').attr('stroke', 'none');
    g.append('path').datum(d3.geoGraticule10()).attr('class', 'graticule').attr('d', path);
    g.selectAll('path.country').data(cfg.feats).join('path').attr('class', f => 'country' + (cfg.hl && cfg.hl.has(f.cc) ? ' hl' : ''))
      .attr('d', path).style('fill', f => cfg.hl && cfg.hl.has(f.cc) ? null : (cfg.fill ? cfg.fill(f) : null))
      .attr('stroke-width', .5 / zoomK)
      .on('click', (ev, f) => { if (f.cc && cfg.onClick) cfg.onClick(f.cc, ev); })
      .append('title').text(f => cfg.title ? cfg.title(f) : (D.cc[f.cc]?.name || f.properties.name));
    if (cfg.rings) for (const cc of cfg.rings) {
      const f = cfg.feats.find(x => x.cc === cc); if (!f) continue;
      const b = path.bounds(f); if ((b[1][0] - b[0][0]) < 14) { const c = path.centroid(f); if (isFinite(c[0])) g.append('circle').attr('cx', c[0]).attr('cy', c[1]).attr('r', 11).attr('fill', 'none').attr('stroke', 'var(--coral)').attr('stroke-width', 2.5); }
    }
    for (const d of cfg.dots || []) {
      const p = proj([d[1], d[0]]); if (!p || !isFinite(p[0])) continue;
      g.append('circle').attr('cx', p[0]).attr('cy', p[1]).attr('r', 7).attr('fill', 'var(--coral)').attr('stroke', '#fff').attr('stroke-width', 2.5);
      if (d[2]) g.append('text').attr('x', p[0] + 11).attr('y', p[1] + 4).text(d[2]).attr('font-size', 13).attr('font-weight', 700).attr('fill', 'var(--ink)').attr('paint-order', 'stroke').attr('stroke', 'var(--paper)').attr('stroke-width', 4);
    }
    if (cfg.zoom) svg.call(zb.transform, d3.zoomIdentity);
  };
  // On a touch screen one finger scrolls the page and two fingers move the map. Once zoomed in, one finger moves it too.
  const zb = d3.zoom().scaleExtent([1, 24]).filter(ev => ev.type === 'touchstart' ? ev.touches.length > 1 || zoomK > 1.05 : (!ev.ctrlKey || ev.type === 'wheel') && !ev.button).on('zoom', ev => { zoomK = ev.transform.k; svg.style('touch-action', zoomK > 1.05 ? 'none' : 'pan-x pan-y'); g && g.attr('transform', ev.transform); g && g.selectAll('path.country').attr('stroke-width', .5 / zoomK); });
  if (cfg.zoom) svg.call(zb).style('touch-action', 'pan-x pan-y');
  const ro = new ResizeObserver(draw); ro.observe(el); onClean(() => ro.disconnect());
  return { zoomBy: k => svg.transition().duration(300).call(zb.scaleBy, k), reset: () => svg.transition().duration(300).call(zb.transform, d3.zoomIdentity), redraw: draw, set(c) { Object.assign(cfg, c); draw(); } };
}
const worldProj = (W, H) => d3.geoNaturalEarth1().fitExtent([[6, 6], [W - 6, H - 6]], { type: 'Sphere' });
function mainland(f) {
  if (!f || f.geometry.type !== 'MultiPolygon') return f;
  const polys = f.geometry.coordinates.map(c => ({ c, a: d3.geoArea({ type: 'Polygon', coordinates: c }) }));
  const mx = Math.max(...polys.map(p => p.a));
  return { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: polys.filter(p => p.a >= mx * .15).map(p => p.c) } };
}
function focusProj(target, center, pad = 26, maxK = 14, minK = .42) {
  return (W, H) => {
    const p = d3.geoOrthographic().rotate([-center[0], -center[1]]).clipAngle(90).precision(.4);
    p.fitExtent([[pad, pad], [W - pad, H - pad]], target);
    const s = Math.min(W, H);
    if (p.scale() > s * maxK || p.scale() < s * minK) p.scale(Math.max(s * minK, Math.min(s * maxK, p.scale()))).translate([W / 2, H / 2]);
    return p;
  };
}
function ccFocus(ccs) { // projection fitting a set of countries by their center points
  const pts = ccs.map(cc => D.cc[cc]).filter(Boolean).map(c => [c.ll[1], c.ll[0]]);
  if (!pts.length) return worldProj;
  const ctr = d3.geoCentroid({ type: 'MultiPoint', coordinates: pts });
  if (pts.length === 1) { const f = D.f50cc[ccs[0]] || D.f110.find(x => x.cc === ccs[0]); return focusProj(f ? mainland(f) : { type: 'Point', coordinates: pts[0] }, f ? d3.geoCentroid(mainland(f)) : pts[0], 30); }
  return focusProj({ type: 'MultiPoint', coordinates: pts }, ctr, 46, 8, .45);
}
const contFill = () => null;

/* ================= router ================= */
const S = { session: null, free: null, ask: [] };
const routes = [
  [/^home$/, viewHome], [/^explore$/, viewExplore], [/^continent-([a-z-]+)$/, viewContinent], [/^country-([a-z]{2})$/, viewCountry],
  [/^state-([a-z]{2})-(\d+)$/, viewState], [/^city-([a-z]{2})-(\d+)$/, viewCity], [/^oceans$/, viewOceans], [/^ocean-([a-z]+)$/, viewOcean],
  [/^info-([a-z]{2})$/, viewInfo], [/^study$/, viewCapitals], [/^study-custom$/, viewStudy], [/^session$/, viewSession], [/^cards$/, viewCards], [/^deck-([a-z0-9]+)$/, viewDeck], [/^learn-([a-z]{2})$/, viewLearnCountry], [/^learnc-([a-z-]+)$/, viewLearnCont], [/^locker$/, viewLocker], [/^check$/, viewCheck], [/^daily$/, viewDaily], [/^quizzes$/, viewQuizzes], [/^quiz-([a-z]+)-([a-z-]+)$/, viewQuiz]
];
let navTok = 0;
function route() {
  const h = __nav.page();
  cleanups.forEach(f => { try { f(); } catch {} }); cleanups = [];
  const tok = ++navTok; const live = () => tok === navTok;
  if (/^(account|ask|admin(-.+)?)$/.test(h)) { setNav(h); return; } // React pages (src/pages)
  for (const [re, fn] of routes) { const m = h.match(re); if (m) { setNav(h); window.scrollTo(0, 0); fn(...m.slice(1), live); return; } }
  __nav.nav('home', { replace: true });
}
function setNav(h) {
  const top = h.startsWith('admin') ? 'admin' : h === 'ask' ? 'ask' : h === 'account' || h === 'locker' ? '' : h.startsWith('study') || h === 'session' ? 'study' : h.startsWith('cards') || h.startsWith('deck') ? 'cards' : h === 'home' ? 'home' : h.startsWith('quiz') || h === 'daily' ? 'quizzes' : 'explore';
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === top));
}
const go = h => { if (__nav.page() === h) route(); else __nav.nav(h); };

/* ================= search ================= */
let IDX = null, idxP = null;
function buildIndex() {
  if (idxP) return idxP;
  const base = [];
  for (const c of CONT) base.push({ t: c.name, k: 'Continent', h: 'continent-' + c.id, dot: c.color, ty: 'place' });
  for (const o of ['Pacific', 'Atlantic', 'Indian', 'Southern', 'Arctic']) base.push({ t: o + ' Ocean', k: 'Ocean', h: 'ocean-' + o.toLowerCase(), ty: 'place' });
  for (const c of D.list) {
    base.push({ t: c.name, k: c.sub, h: 'country-' + c.cc.toLowerCase(), cc: c.cc, w: 3, ty: 'country' });
    if (c.official !== c.name) base.push({ t: c.official, k: 'Country', h: 'country-' + c.cc.toLowerCase(), cc: c.cc, w: 1, ty: 'country' });
    for (const cap of c.cap) base.push({ t: cap, k: 'Capital of ' + c.name, h: 'country-' + c.cc.toLowerCase(), cc: c.cc, w: 2, ty: 'city' });
  }
  IDX = base.map(x => (x.n = norm(x.t), x));
  idxP = loadAllDeep().then(() => {
    const more = [];
    for (const [cc, d] of Object.entries(D.deep)) {
      const cn = D.cc[cc]?.name || cc;
      d.states.forEach((s, i) => more.push({ t: s[0], k: 'State/region · ' + cn, h: `state-${cc.toLowerCase()}-${i}`, cc, w: 1, ty: 'state' }));
      d.cities.forEach((s, i) => more.push({ t: s[0], k: 'City · ' + cn, h: `city-${cc.toLowerCase()}-${i}`, cc, w: s[1] > 1e6 ? 1.5 : s[1] > 2e5 ? .8 : .3, pop: s[1], ty: 'city' }));
    }
    IDX = IDX.concat(more.map(x => (x.n = norm(x.t), x)));
  });
  return idxP;
}
function searchIdx(q, n = 12, ty = 'all') {
  const qq = norm(q.trim()); if (!qq || !IDX) return [];
  const out = [];
  for (const x of IDX) {
    if (ty !== 'all' && x.ty !== ty) continue;
    let s = 0;
    if (x.n === qq) s = 100; else if (x.n.startsWith(qq)) s = 60; else if (x.n.includes(' ' + qq)) s = 35; else if (qq.length > 2 && x.n.includes(qq)) s = 20; else continue;
    out.push([s + (x.w || 1) * 4 - x.n.length * .05, x]);
  }
  out.sort((a, b) => b[0] - a[0]);
  const seen = new Set(), res = [];
  for (const [, x] of out) { const key = x.h + x.t; if (seen.has(key)) continue; seen.add(key); res.push(x); if (res.length >= n) break; }
  return res;
}
{
  const q = $('#q'), box = $('#sres'); let sel = -1, items = [], ty = 'all';
  const FILTERS = [['all', 'All'], ['country', 'Countries'], ['state', 'States'], ['city', 'Cities']];
  const render = () => {
    const v = q.value.trim(); if (!v) { box.classList.remove('show'); return; }
    items = searchIdx(v, ty === 'all' ? 12 : 30, ty);
    const chips = `<div class="sfilt" role="group" aria-label="Search in">${FILTERS.map(([k, n]) => `<button type="button" data-ty="${k}" class="${k === ty ? 'on' : ''}" aria-pressed="${k === ty}">${n}</button>`).join('')}</div>`;
    box.innerHTML = chips + items.map((x, i) => `<a href="#${esc(x.h)}" data-i="${i}" class="${i === sel ? 'sel' : ''}" role="option">${x.cc ? flag(x.cc, 28, 21) : x.dot ? `<span class="dot" style="background:${x.dot}"></span>` : '<span class="dot" style="background:var(--sea)"></span>'}<span>${esc(x.t)}</span><small>${esc(x.k)}</small></a>`).join('');
    if (!items.length) box.innerHTML = chips + `<p class="mute small" style="padding:12px 14px;margin:0">No ${ty === 'all' ? 'places' : FILTERS.find(f => f[0] === ty)[1].toLowerCase()} match “${esc(v)}”${IDX && IDX.length < 2000 ? ' yet – still loading states and cities' : ''}</p>`;
    box.classList.add('show');
  };
  q.addEventListener('focus', () => { buildIndex().then(() => { if (q.value) render(); }); if (q.value) render(); });
  q.addEventListener('input', () => { sel = -1; render(); });
  q.addEventListener('keydown', e => {
    if (!box.classList.contains('show')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; render(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(items[Math.max(sel, 0)]); }
    else if (e.key === 'Escape') { box.classList.remove('show'); q.blur(); }
  });
  box.addEventListener('mousedown', e => { if (e.target.closest('[data-ty]')) e.preventDefault(); });
  box.addEventListener('click', e => { const f = e.target.closest('[data-ty]'); if (f) { e.preventDefault(); e.stopPropagation(); ty = f.dataset.ty; sel = -1; buildIndex().then(render); render(); q.focus(); return; } const a = e.target.closest('a'); if (!a) return; e.preventDefault(); choose(items[+a.dataset.i]); });
  document.addEventListener('click', e => { if (e.target.isConnected && !e.target.closest('.srch')) box.classList.remove('show'); });
  function choose(x) { if (!x) return; box.classList.remove('show'); q.value = ''; q.blur(); go(x.h); }
}

/* ================= shared UI ================= */
const factBox = (label, val) => `<div class="fact"><span>${esc(label)}</span><b>${val}</b></div>`;
function deepItems(items) {
  return `<div class="deep">${items.map(([label, txt]) => {
    const long = txt.length > 700;
    return `<div class="item"><h3>${esc(label)}</h3><div class="md" data-full="${long ? 1 : 0}">${md(long ? txt.slice(0, 600).replace(/\s\S*$/, '') + '…' : txt)}</div>${long ? `<button class="more" data-more="${esc(txt)}">Read more</button>` : ''}</div>`;
  }).join('')}</div>`;
}
app.addEventListener('click', e => {
  const b = e.target.closest('[data-more]'); if (!b) return;
  const box = b.previousElementSibling; box.innerHTML = md(b.dataset.more); delete box.dataset.gl; b.remove(); linkTerms(app, box.dataset.place || PLACE);
});
function sections(el, list) { // like tabs(), but every part is shown at once
  el.innerHTML = list.map(([n]) => `<section class="wk"><h2>${esc(n)}</h2><div class="sec-b"></div></section>`).join('');
  $$('.sec-b', el).forEach((b, i) => list[i][1](b));
}
function tabs(el, list) { // list: [[name, renderFn]]
  el.innerHTML = `<div class="tabs" role="tablist">${list.map(([n], i) => `<button role="tab" data-t="${i}" class="${i ? '' : 'on'}">${esc(n)}</button>`).join('')}</div><div class="tabc"></div>`;
  const show = i => { $$('.tabs button', el).forEach(b => b.classList.toggle('on', +b.dataset.t === i)); const c = $('.tabc', el); c.innerHTML = ''; list[i][1](c); };
  el.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(+b.dataset.t); });
  show(0);
}
/* ================= WIKIPEDIA: history and photos =================
   Loaded live in the visitor's browser from Wikipedia's public API.
   Text is CC BY-SA 4.0 (credited under each block); photos link to their
   Wikimedia Commons pages, where each photo's author and license are listed. */
const WIKI = 'https://en.wikipedia.org';
const wikiCache = new Map();
const wikiGet = url => { if (!wikiCache.has(url)) wikiCache.set(url, fetch(url).then(r => r.ok ? r.json() : Promise.reject(r.status)).catch(e => { wikiCache.delete(url); throw e; })); return wikiCache.get(url); };
async function wikiTitle(q, exact) {
  if (exact) {
    const j = await wikiGet(`${WIKI}/w/api.php?action=query&titles=${encodeURIComponent(exact)}&redirects=1&format=json&origin=*`);
    const p = Object.values(j.query?.pages || {})[0];
    if (p && !('missing' in p) && !/disambiguation/i.test(p.title)) return p.title;
  }
  const j = await wikiGet(`${WIKI}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=1&format=json&origin=*`);
  return j.query?.search?.[0]?.title || null;
}
async function wikiArticle(title) {
  const j = await wikiGet(`${WIKI}/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&titles=${encodeURIComponent(title)}&format=json&origin=*`);
  const text = Object.values(j.query?.pages || {})[0]?.extract || '';
  const out = { lead: [], secs: [] }; let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim(); if (!line) continue;
    const h = line.match(/^(={2,5})\s*(.+?)\s*\1$/);
    if (h) { cur = { level: h[1].length, title: h[2], paras: [] }; out.secs.push(cur); continue; }
    (cur ? cur.paras : out.lead).push(line);
  }
  return out;
}
// The History section and every subsection under it (Etymology too when present)
function wikiHistory(a) {
  const pick = []; let on = 0;
  for (const sec of a.secs) {
    if (sec.level === 2) on = /^(history|etymology|name|toponymy|historical background)$/i.test(sec.title) || /^history\b/i.test(sec.title);
    if (on && sec.paras.length) pick.push(sec);
  }
  return pick;
}
async function wikiPhotos(title, max = 40) {
  const t = encodeURIComponent(title.replace(/ /g, '_'));
  const [j, sj] = await Promise.all([
    wikiGet(`${WIKI}/api/rest_v1/page/media-list/${t}`),
    wikiGet(`${WIKI}/w/api.php?action=parse&page=${t}&prop=sections&redirects=1&format=json&origin=*`).catch(() => null)]);
  // section index -> [its own title, its top-level section title]
  const secs = { 0: ['', ''] }; let top = '';
  for (const x of sj?.parse?.sections || []) { if (x.toclevel === 1) top = x.line; secs[x.index] = [x.line.replace(/<[^>]+>/g, ''), top.replace(/<[^>]+>/g, '')]; }
  const bad = /flag|coat_of_arms|coat of arms|\bmap\b|_map|map_|locator|location|logo|icon|seal|emblem|symbol|chart|graph|diagram|signature|banknote|coin|stamp|anthem|\.svg$|\.gif$|\.ogg$|\.webm$/i;
  return (j.items || []).filter(it => it.type === 'image' && it.srcset?.length && !bad.test(it.title))
    .slice(0, max).map(it => ({ src: 'https:' + it.srcset[0].src, big: 'https:' + it.srcset[it.srcset.length - 1].src, caption: it.caption?.text || '', file: `${WIKI}/wiki/${encodeURIComponent(it.title.replace(/ /g, '_'))}`, sec: (secs[it.section_id] || ['', ''])[0], top: (secs[it.section_id] || ['', ''])[1] }));
}
// Which "All facts" (CIA Factbook) section a Wikipedia section's photos belong next to
const PHOTO_TOPIC = [[/geograph|climate|environment|biodiversity|wildlife|flora|fauna|landscape|nature|region|topograph/i, /geograph|environment/i],
  [/demograph|culture|religion|language|education|health|sport|cuisine|music|art|architecture|literature|cinema|people|ethnic|society|media|festiv/i, /people|society/i],
  [/politic|government|administrative|foreign|law|subdivision|military|defen/i, /government|military/i],
  [/econom|touris|agricultur|industr|science|technolog|trade|mining|energy|infrastructure|transport/i, /economy|energy|transport/i]];
let PAGE_PICS = null; // { pics, take(topicRegex) } for the current page
const photoFig = (p, i, cls = '') => `<button class="wk-ph ${cls}" data-pi="${i}" aria-label="${esc(p.caption || 'Photo')}"><img src="${p.src}" alt="${esc(p.caption)}" loading="lazy" decoding="async">${p.caption ? `<span class="wk-cap">${esc(p.caption.length > 110 ? p.caption.slice(0, 105).replace(/\s\S*$/, '') + '…' : p.caption)}</span>` : ''}</button>`;
const photoRow = (list, all) => list.length ? `<div class="wk-row n${Math.min(list.length, 3)}">${list.map(p => photoFig(p, all.indexOf(p))).join('')}</div>` : '';
function openPhoto(pics, i, label) {
  const show = () => { const p = pics[i]; return `<figure class="wk-lb"><img src="${p.big}" alt="${esc(p.caption)}"><figcaption>${esc(p.caption || label)}<br><a href="${p.file}" target="_blank" rel="noopener">Photo source, author and license</a></figcaption><div class="row" style="justify-content:space-between;margin-top:12px"><button class="btn" data-nav="-1">Previous</button><span class="mute small">${i + 1} / ${pics.length}</span><button class="btn" data-nav="1">Next →</button></div></figure>`; };
  modal(show(), () => { const box = $('#modalc'); box.classList.add('wide'); box.onclick = ev => { const n = ev.target.closest('[data-nav]'); if (!n) return; i = (i + +n.dataset.nav + pics.length) % pics.length; box.querySelector('.wk-lb').outerHTML = show(); }; });
}
// Puts the page's remaining photos next to the matching "All facts" sections.
function placeFactPhotos(root) {
  if (!PAGE_PICS || !root) return;
  $$('.isec', root).forEach(sec => {
    if (sec.querySelector('.wk-row')) return;
    const h = sec.querySelector('.isec-h')?.textContent || '';
    const want = PHOTO_TOPIC.find(([, f]) => f.test(h)); if (!want) return;
    const keep = PAGE_PICS.fact || (PAGE_PICS.fact = {});
    const got = keep[h] || (keep[h] = PAGE_PICS.take(want[0], 3)); if (!got.length) return;
    sec.querySelector('.isec-h').insertAdjacentHTML('afterend', photoRow(got, PAGE_PICS.pics));
  });
}
document.addEventListener('click', e => { const b = e.target.closest('.wk-ph[data-pi]'); if (!b || !PAGE_PICS) return; openPhoto(PAGE_PICS.pics, +b.dataset.pi, PAGE_PICS.label); });

// Renders an overview and the full history for a place into el, with photos placed in the sections they belong to.
async function wikiBlock(el, { query, exact, label }, live) {
  if (!el) return;
  PAGE_PICS = null;
  el.innerHTML = `<section class="wk"><div class="wk-hero sk"></div></section>`;
  let title;
  try { title = await wikiTitle(query, exact); } catch { title = null; }
  if (!live()) return;
  if (!title) { el.innerHTML = ''; return; }
  const [art, pics] = await Promise.all([wikiArticle(title).catch(() => null), wikiPhotos(title).catch(() => [])]);
  if (!live()) return;
  const used = new Set();
  const take = (test, n) => { const out = []; for (const p of pics) { if (out.length >= n) break; if (!used.has(p) && test(p)) { used.add(p); out.push(p); } } return out; };
  PAGE_PICS = { pics, label, take: (re, n) => take(p => re.test(p.top) || re.test(p.sec), n) };
  const hist = art ? wikiHistory(art) : [];
  const para = p => `<p>${esc(p)}</p>`;
  const link = `<a href="${WIKI}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}" target="_blank" rel="noopener">Wikipedia</a>`;
  const credit = `<p class="wk-credit">Text from ${link}, available under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Photos from Wikimedia Commons – tap one for its author and license.</p>`;
  const hero = take(p => !p.sec, 1)[0] || take(() => true, 1)[0];
  const leadPics = take(p => !p.sec, 2);
  // history: each subsection gets the photos from its own Wikipedia section
  const histHTML = hist.map((h, i) => {
    const mine = take(p => p.sec === h.title, 2);
    const hh = h.level > 2 || i ? `<h${Math.min(h.level + 1, 5)} id="wkh${i}">${esc(h.title)}</h${Math.min(h.level + 1, 5)}>` : `<span id="wkh${i}"></span>`;
    return hh + (h.paras[0] ? para(h.paras[0]) : '') + photoRow(mine, pics) + h.paras.slice(1).map(para).join('');
  }).join('');
  // any history photos that weren't matched to a subsection go at the end of the history
  const histLeft = take(p => /histor|etymolog/i.test(p.top), 3);
  el.innerHTML = `
    ${art?.lead.length ? `<section class="wk" id="wk-about"><h2>About ${esc(label)}</h2>
      ${hero ? `<div class="wk-hero">${photoFig(hero, pics.indexOf(hero), 'big')}</div>` : ''}
      <div class="wk-text">${art.lead.map(para).join('')}</div>${photoRow(leadPics, pics)}</section>` : ''}
    ${hist.length ? `<section class="wk" id="wk-history"><h2>History of ${esc(label)}</h2>${hist.length > 3 ? `<nav class="wk-toc">${hist.filter(h => h.level <= 3).map(h => `<a href="#" data-h="${hist.indexOf(h)}">${esc(h.title)}</a>`).join('')}</nav>` : ''}
      <div class="wk-text">${histHTML}</div>${photoRow(histLeft, pics)}${credit}</section>` : art?.lead.length ? credit : ''}
    <div id="wk-more"></div>`;
  el.onclick = e => { const t = e.target.closest('[data-h]'); if (t) { e.preventDefault(); document.getElementById('wkh' + t.dataset.h)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
  // photos for the fact sections are placed as those render; whatever is left shows after a short wait
  placeFactPhotos($('#ibody'));
  setTimeout(() => {
    if (!live()) return;
    placeFactPhotos($('#ibody'));
    const left = take(() => true, 12);
    const more = el.querySelector('#wk-more');
    if (more && left.length) more.innerHTML = `<section class="wk" id="wk-photos"><h2>More photos of ${esc(label)}</h2><div class="wk-gal">${left.map(p => photoFig(p, pics.indexOf(p))).join('')}</div></section>`;
  }, 2500);
}
// Short Wikipedia explanation for one fact ("Military and security forces" + "France").
const wikiQueue = []; let wikiActive = 0;
const wikiLimit = fn => new Promise((ok, no) => { wikiQueue.push([fn, ok, no]); wikiPump(); });
function wikiPump() { while (wikiActive < 4 && wikiQueue.length) { const [fn, ok, no] = wikiQueue.shift(); wikiActive++; fn().then(ok, no).finally(() => { wikiActive--; wikiPump(); }); } }
async function wikiExplain(q) {
  const j = await wikiGet(`${WIKI}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=1&prop=extracts&exintro=1&explaintext=1&exsentences=8&format=json&origin=*`);
  const p = Object.values(j.query?.pages || {})[0];
  return p?.extract ? { title: p.title, paras: p.extract.split('\n').map(x => x.trim()).filter(Boolean) } : null;
}
// Fills every .ifx[data-q] inside root with an explanation as it scrolls into view.
function explainFacts(root, place, live) {
  const seen = new Map();
  const io = new IntersectionObserver(ents => ents.forEach(en => {
    if (!en.isIntersecting) return; io.unobserve(en.target);
    const el = en.target, q = el.dataset.q;
    wikiLimit(() => wikiExplain(q)).then(r => {
      if (!live() || !el.isConnected) return;
      if (!r || !r.paras.length) { el.remove(); return; }
      if (seen.has(r.title) && seen.get(r.title) !== el) { el.innerHTML = `<p class="ifx-same">More background: see “${esc(r.title)}” above.</p>`; return; }
      seen.set(r.title, el);
      el.innerHTML = `<div class="ifx-h">In detail · ${esc(r.title)}</div>${r.paras.map(p => `<p>${esc(p)}</p>`).join('')}<p class="wk-credit">From <a href="${WIKI}/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}" target="_blank" rel="noopener">Wikipedia</a>, CC BY-SA 4.0</p>`;
    }).catch(() => el.remove());
  }), { rootMargin: '400px 0px' });
  $$('.ifx[data-q]', root).forEach(x => io.observe(x));
  return io;
}
// A plain-English opening line for a Factbook fact.
function factLead(place, label, value) {
  const l = label.replace(/\s*\(.*?\)\s*/g, ' ').trim(), lc = l.charAt(0).toLowerCase() + l.slice(1);
  let first = String(value).split('\n')[0].replace(/\*\*/g, '').trim().replace(/^[^:]{2,60}:\s*(?=\S)/, m => /\d|est\./.test(value) ? '' : m);
  if (!first || first.length > 150) return '';
  const verb = /s$/i.test(l) && !/ss$|ous$|is$/i.test(l) ? 'are' : 'is';
  return `<p class="ifact-lead">In <b>${esc(place)}</b>, the ${esc(lc)} ${verb} ${esc(first.replace(/;\s*/g, ', ').replace(/[.]$/, ''))}.</p>`;
}

function askBox() { /* removed: no AI on the site */ }
function aiGuide() { /* removed: no AI on the site */ }

/* ================= HOME ================= */
function viewHome(live) {
  const c0 = D.list.filter(c => c.ind && c.pop);
  const potd = c0[dayNum() % c0.length];
  const prog = progress();
  app.innerHTML = `
  <section class="dash"><div id="homeday"></div>
    <div class="quick five">
      <a class="card qa tilt" href="#quizzes"><span class="qi">${ICON.spark}</span><b>Quizzes</b><small>Flags, capitals and shapes for every continent</small></a>
      <a class="card qa tilt" href="#explore"><span class="qi">${ICON.map}</span><b>Explore the map</b><small>Every country, state and city</small></a>
      <a class="card qa tilt" href="#study"><span class="qi">${ICON.book}</span><b>Study</b><small>Quizzes, map games and lessons</small></a>
      <a class="card qa tilt" href="#cards"><span class="qi">${ICON.cards}</span><b>Flashcards</b><small>${prog.reviewed ? `${prog.due} due · ${prog.streak} day streak` : '100 ready-made decks'}</small></a>
      ${levelCard()}
    </div>
  </section>
  <section class="sec"><div class="row"><h2>Place of the day</h2></div>
    <a class="card potd tilt" href="#country-${potd.cc.toLowerCase()}" style="text-decoration:none;color:inherit">${flag(potd.cc, 120, 90)}<div><h3 style="font-size:24px">${esc(potd.name)}</h3><div class="mute">${esc(potd.sub)} · capital ${esc(potd.cap[0] || '—')} · ${fmt(potd.pop)} people</div><div class="small" id="potdfact" style="margin-top:8px"></div></div><span class="btn sea">Open guide</span></a>
  </section>
  <section class="sec"><div class="row"><h2>Continents</h2><a class="more" href="#explore">World map</a></div>
    <div class="grid">${CONT.map(c => `<a class="card cont-card tilt" href="#continent-${c.id}"><div class="sw" data-cont="${c.id}" style="background:var(--sea-soft)"></div><div class="t"><h3>${esc(c.name)}</h3><div class="mute small">${esc(c.stats.Countries)} · ${esc(c.stats.Area)}</div></div></a>`).join('')}</div>
  </section>
  <section class="sec"><div class="row"><h2>Oceans</h2><a class="more" href="#oceans">All oceans</a></div>
    <div class="row">${['Pacific', 'Atlantic', 'Indian', 'Southern', 'Arctic'].map(o => `<a class="chip" href="#ocean-${o.toLowerCase()}">${o} Ocean</a>`).join('')}</div>
  </section>`;
  mountDaily($('#homeday'), live);
  loadDeep(potd.cont).then(() => { if (!live()) return; const d = D.deep[potd.cc]; const t = d?.info?.[1]?.[1]?.find(x => x[0] === 'Terrain')?.[1] || d?.info?.[0]?.[1]?.[0]?.[1] || ''; $('#potdfact').innerHTML = md(t.split('\n')[0].slice(0, 220)); });
  for (const el of $$('.sw[data-cont]')) {
    const c = contById[el.dataset.cont];
    mapBox(el, { feats: D.f110, proj: (W, H) => d3.geoOrthographic().rotate(c.rot).fitExtent([[10, 8], [W - 10, H - 8]], { type: 'Sphere' }).clipAngle(90), fill: f => D.cc[f.cc]?.cont === c.name ? c.color + '99' : null, label: c.name });
  }
}
const BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><svg class="lucide lucide-arrow-left" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" > <path d="m12 19-7-7 7-7"/> <path d="M19 12H5"/></svg>';
const ICON = {
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><svg class="lucide lucide-map" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" > <path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/> <path d="M15 5.764v15"/> <path d="M9 3.236v15"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><svg class="lucide lucide-book-open" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" > <path d="M12 5v16"/> <path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z"/></svg>',
  cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><svg class="lucide lucide-layers" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" > <path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/> <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/> <path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></svg>',
  guide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><svg class="lucide lucide-compass" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" > <circle cx="12" cy="12" r="10"/> <path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><svg class="lucide lucide-map-pin" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" > <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/> <circle cx="12" cy="10" r="3"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><svg class="lucide lucide-lightbulb" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" > <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/> <path d="M9 18h6"/> <path d="M10 22h4"/></svg>'
};
function globe(el, live) {
  const svg = d3.select(el).append('svg').attr('aria-label', 'Spinning globe');
  const tip = $('#gtip', el);
  let rot = [-10, -20, 0], spin = true, proj, path, W, H;
  const size = () => { W = el.clientWidth; H = el.clientHeight; svg.attr('viewBox', `0 0 ${W} ${H}`); proj = d3.geoOrthographic().fitExtent([[10, 10], [W - 10, H - 10]], { type: 'Sphere' }).rotate(rot).clipAngle(90).precision(.6); path = d3.geoPath(proj); build(); };
  let sea, grat, land;
  const build = () => {
    svg.selectAll('*').remove();
    const defs = svg.append('defs');
    const rg = defs.append('radialGradient').attr('id', 'gsea').attr('cx', '38%').attr('cy', '32%');
    rg.append('stop').attr('offset', '0').style('stop-color', 'var(--globe-hi)'); rg.append('stop').attr('offset', '1').style('stop-color', 'var(--globe-lo)');
    sea = svg.append('path').datum({ type: 'Sphere' }).attr('fill', 'url(#gsea)');
    grat = svg.append('path').datum(d3.geoGraticule10()).attr('fill', 'none').attr('stroke', 'rgb(20 60 35/.06)').attr('stroke-width', .6);
    land = svg.append('g').selectAll('path').data(D.f110).join('path').attr('class', 'country').style('fill', 'var(--globe-land)').attr('stroke', 'var(--land-line)').attr('stroke-width', .6)
      .on('click', (e, f) => f.cc && go('country-' + f.cc.toLowerCase()))
      .on('pointermove', (e, f) => { const r = el.getBoundingClientRect(); tip.style.display = 'block'; tip.style.left = (e.clientX - r.left) + 'px'; tip.style.top = (e.clientY - r.top) + 'px'; tip.textContent = D.cc[f.cc]?.name || f.properties.name; })
      .on('pointerleave', () => tip.style.display = 'none');
    svg.append('path').datum({ type: 'Sphere' }).attr('fill', 'none').attr('stroke', 'var(--line)').attr('stroke-width', 1.2);
    paint();
  };
  const paint = () => { proj.rotate(rot); sea.attr('d', path); grat.attr('d', path); land.attr('d', path); };
  svg.call(d3.drag().on('start', () => { spin = false; }).on('drag', e => { const k = 75 / proj.scale(); rot = [rot[0] + e.dx * k * 3, Math.max(-80, Math.min(80, rot[1] - e.dy * k * 3)), 0]; paint(); }).on('end', () => setTimeout(() => spin = true, 2500))).style('touch-action', 'pan-y');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lean = 0; const t = d3.timer(() => { if (!proj || reduce) return; const m = window.__m || [0, 0]; const target = m[1] * -18; lean += (target - lean) * .05; if (spin) rot[0] += .18 + m[0] * .25; const r1 = rot[1]; rot[1] = Math.max(-80, Math.min(80, r1 + (lean - (rot._l || 0)))); rot._l = lean; paint(); });
  const ro = new ResizeObserver(size); ro.observe(el);
  onClean(() => { t.stop(); ro.disconnect(); });
}

/* ================= EXPLORE ================= */
function viewExplore(live) {
  app.innerHTML = `<h1>Explore the world</h1><p class="mute" style="font-size:18px">${matchMedia('(pointer:coarse)').matches ? 'Tap any country on the map, or pick a continent. Pinch to zoom.' : 'Click any country on the map, or pick a continent. Scroll or pinch to zoom.'}</p>
  <div class="legend">${CONT.map(c => `<a href="#continent-${c.id}"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</a>`).join('')}</div>
  <div class="fig explore-map" id="emap"><div class="zoomctl"><button aria-label="Zoom in" id="zin">+</button><button aria-label="Zoom out" id="zout">−</button><button aria-label="Reset zoom" id="zr"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4"/></svg></button></div></div>
  <section class="sec"><h2 style="margin-bottom:16px">Continents &amp; oceans</h2><div class="row">${CONT.map(c => `<a class="chip" href="#continent-${c.id}"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</a>`).join('')}<a class="chip" href="#oceans">Oceans</a></div></section>
  <section class="sec"><div class="row"><h2>All countries &amp; territories</h2><span class="mute small" id="ccount"></span></div>
    <div class="row" style="margin-bottom:12px"><input type="search" id="cf" placeholder="Filter countries" style="max-width:340px" aria-label="Filter countries"><div class="row" id="cchips"><button class="chip on" data-c="">All</button>${CONT.map(c => `<button class="chip" data-c="${esc(c.name)}">${esc(c.name)}</button>`).join('')}</div></div>
    <div class="cgrid" id="clist"></div></section>`;
  const m = mapBox($('#emap'), { feats: D.f110, proj: worldProj, fill: contFill, onClick: cc => go('country-' + cc.toLowerCase()), zoom: true, label: 'World map' });
  $('#zin').onclick = () => m.zoomBy(1.6); $('#zout').onclick = () => m.zoomBy(1 / 1.6); $('#zr').onclick = () => m.reset();
  load50().then(() => { if (live()) m.set({ feats: D.f50 }); });
  let cf = '', cc = '';
  const list = () => {
    const q = norm(cf);
    const L = D.list.filter(c => (!cc || c.cont === cc) && (!q || norm(c.name).includes(q) || c.cap.some(x => norm(x).includes(q))));
    $('#ccount').textContent = L.length + ' shown';
    $('#clist').innerHTML = L.map(c => `<a class="ccard" href="#country-${c.cc.toLowerCase()}">${flag(c.cc)}<div><b>${esc(c.name)}</b><small>${esc(c.cap[0] || '—')}</small></div></a>`).join('') || '<div class="empty">No matches.</div>';
  };
  $('#cf').oninput = e => { cf = e.target.value; list(); };
  $('#cchips').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; cc = b.dataset.c; $$('#cchips .chip').forEach(x => x.classList.toggle('on', x === b)); list(); };
  list();
}

/* ================= CONTINENT ================= */
function viewContinent(id, live) {
  const c = contById[id]; if (!c) return go('explore');
  PLACE = c.name;
  const ctry = D.list.filter(x => x.cont === c.name);
  const subs = [...new Set(ctry.map(x => x.sub))].sort();
  app.innerHTML = `<div class="crumbs"><a href="#explore">Explore</a> › ${esc(c.name)}</div>
  <div class="phead"><div class="ptitle"><span class="dot" style="width:18px;height:18px;background:${c.color}"></span><h1>${esc(c.name)}</h1><p style="font-size:18px">${esc(c.intro)}</p>
    <div class="row"><a class="btn pri" href="#learnc-${c.id}">Learn in sections</a><button class="btn" id="studyc">Study ${esc(c.name)}</button><a class="btn" href="#explore">World map</a></div></div>
    <div class="fig" id="cmap"></div></div>
  <div class="facts">${Object.entries(c.stats).map(([k, v]) => factBox(k, esc(v))).join('')}</div>
  <div id="cwiki"></div><div id="ctabs"></div><div id="cask"></div>${sourcesFor('continent', c)}`;
  const fitList = ctry.filter(x => x.cc !== 'RU' || c.id !== 'europe').map(x => x.cc);
  mapBox($('#cmap'), { feats: D.f110, proj: c.id === 'antarctica' ? focusProj({ type: 'Sphere' }, [0, -90], 10, 3, .2) : ccFocus(fitList), fill: f => D.cc[f.cc]?.cont === c.name ? c.color : null, onClick: cc => go('country-' + cc.toLowerCase()), label: 'Map of ' + c.name });
  $('#studyc').onclick = () => { store.set('sel', { ccs: ctry.filter(x => x.ind || x.un).map(x => x.cc) }); go('study-custom'); };
  wikiBlock($('#cwiki'), { query: c.name + ' continent', exact: c.name === 'Oceania' ? 'Oceania' : c.name, label: c.name }, live);
  sections($('#ctabs'), [
    ...c.info.map(([t, items]) => [t, el => el.innerHTML = deepItems(items)]),
    [`Countries (${ctry.length})`, el => el.innerHTML = subs.map(s => `<h3 style="margin:20px 0 10px">${esc(s)}</h3><div class="cgrid">${ctry.filter(x => x.sub === s).map(x => `<a class="ccard" href="#country-${x.cc.toLowerCase()}">${flag(x.cc)}<div><b>${esc(x.name)}</b><small>${esc(x.cap[0] || '—')}${x.ind ? '' : ' · territory'}</small></div></a>`).join('')}</div>`).join('')],
    ['Rankings', el => {
      const top = (k, f, n = 8) => ctry.filter(x => x[k]).sort((a, b) => b[k] - a[k]).slice(0, n).map((x, i) => `<a href="#country-${x.cc.toLowerCase()}"><span>${i + 1}. ${esc(x.name)}</span><small>${f(x[k])}</small></a>`).join('');
      el.innerHTML = `<div class="grid"><div><h3 style="margin-bottom:12px">Largest by area</h3><div class="list" style="grid-template-columns:1fr">${top('area', v => fmt(Math.round(v)) + ' km²')}</div></div><div><h3 style="margin-bottom:12px">Most people</h3><div class="list" style="grid-template-columns:1fr">${top('pop', fmt)}</div></div></div>`;
    }]
  ]);
  askBox($('#cask'), c.name, c.intro, live);
}

/* ================= COUNTRY ================= */
async function viewCountry(code, live) {
  const c = D.cc[code.toUpperCase()]; if (!c) return go('explore');
  const cont = contByName[c.cont]; PLACE = c.name;
  app.innerHTML = `<div class="crumbs"><a href="#explore">Explore</a> › <a href="#continent-${cont.id}">${esc(c.cont)}</a> › ${esc(c.sub)} › ${esc(c.name)}</div>
  <div class="phead"><div class="ptitle">${flag(c.cc, 150, 112)}<h1>${esc(c.name)}</h1><div class="sub">${esc(c.official !== c.name ? c.official : c.sub)}${c.ind ? '' : ' · territory'}</div>${c.capll ? `<div class="coord" title="${esc(c.cap[0] || '')}">${geoc(c.capll)}${c.cap[0] ? ` · ${esc(c.cap[0])}` : ''}</div>` : ''}
    <div class="row"><a class="btn pri" href="#learn-${c.cc.toLowerCase()}">Learn in sections</a><button class="btn" id="learnc">Flashcard tour</button><button class="btn ghost" id="deckc">Add to a deck</button></div></div>
    <div class="fig" id="pmap"></div></div>
  <div class="facts">
    ${factBox('Capital', esc(c.cap.join(', ') || '—'))}${factBox('Population', fmt(c.pop))}${factBox('Area', c.area ? fmt(Math.round(c.area)) + ' km²' : '—')}
    ${factBox('Continent · region', esc(c.cont + ' · ' + c.sub))}${factBox('Languages', esc(c.lang.join(', ') || '—'))}${factBox('Currency', esc(c.cur.join(', ') || '—'))}
    ${factBox('Highest point', esc(c.hi || '—'))}${factBox('Lowest point', esc(c.lo || '—'))}${factBox('People are called', esc(c.dem || '—'))}
    ${factBox('Landlocked', c.land ? 'Yes' : 'No')}${factBox('Calling code', esc(c.call || '—'))}${factBox('Internet domain', esc(c.tld || '—'))}
  </div>
  <nav class="pjump" id="pjump"><a href="#" data-j="wk-about">Overview</a><a href="#" data-j="wk-history">History</a><a href="#" data-j="pinfo">All facts</a><a href="#" data-j="pdiv">States &amp; regions</a><a href="#" data-j="pcity">Cities</a></nav>
  <div id="pwiki"></div>
  <section id="pinfo" class="wk"><h2>All facts about ${esc(c.name)}</h2><div id="pinfob"><div class="card row"><span class="spin"></span> Loading…</div></div></section>
  <div id="pmore"></div>
  <div id="pask"></div>${sourcesFor('country', c)}`;
  $('#learnc').onclick = () => startSession('learn', [c.cc], ['cap', 'flag', 'map'], null);
  $('#deckc').onclick = () => addToDeckModal([c.cc]);
  const pm = mapBox($('#pmap'), { feats: D.f110, proj: ccFocus([c.cc]), hl: new Set([c.cc]), rings: [c.cc], onClick: cc => go('country-' + cc.toLowerCase()), label: 'Map of ' + c.name, dots: c.capll ? [[c.capll[0], c.capll[1], c.cap[0]]] : [] });
  load50().then(() => { if (live()) pm.set({ feats: D.f50, proj: ccFocus([c.cc]) }); });
  $('#pjump').onclick = e => { const a = e.target.closest('[data-j]'); if (!a) return; e.preventDefault(); document.getElementById(a.dataset.j)?.scrollIntoView({ behavior: 'smooth' }); };
  wikiBlock($('#pwiki'), { query: c.name + ' country', exact: c.name, label: c.name }, live);
  infoBlock($('#pinfob'), c, live);
  await loadDeep(c.cont); if (!live()) return;
  const d = D.deep[c.cc] || { info: [], states: [], cities: [] };
  const T = [];
  if (d.states.length) T.push([`States & regions (${d.states.length})`, el => { el.innerHTML = `<p class="mute">First-level divisions of ${esc(c.name)} (states, provinces, regions, counties…). Open one for a deep guide.</p><div class="list">${d.states.map((s, i) => `<a href="#state-${c.cc.toLowerCase()}-${i}"><span>${esc(s[0])}</span><small>${esc(s[1])}</small></a>`).join('')}</div>`; }]);
  if (d.cities.length) T.push([`Cities (${d.cities.length})`, el => { el.innerHTML = `<p class="mute">Cities and towns with 15,000+ people, biggest first. For smaller towns, use search.</p><div class="list">${d.cities.slice(0, 400).map((s, i) => `<a href="#city-${c.cc.toLowerCase()}-${i}"><span>${esc(s[0])}</span><small>${fmt(s[1])}</small></a>`).join('')}</div>${d.cities.length > 400 ? `<p class="mute small">Showing the 400 largest. Search to find any of the others.</p>` : ''}`; }]);
  if (c.borders.length) T.push([`Neighbors (${c.borders.length})`, el => el.innerHTML = `<div class="cgrid">${c.borders.map(b => D.c3[b]).filter(Boolean).map(x => `<a class="ccard" href="#country-${x.cc.toLowerCase()}">${flag(x.cc)}<div><b>${esc(x.name)}</b><small>${esc(x.cap[0] || '')}</small></div></a>`).join('')}</div>`]);
  const ids = { 'States': 'pdiv', 'Cities': 'pcity', 'Neighbors': 'pnb' };
  $('#pmore').innerHTML = T.map(([n], i) => `<section class="wk" id="${ids[n.split(' ')[0]] || 'pm' + i}"><h2>${esc(n)}</h2><div class="pm-body"></div></section>`).join('');
  T.forEach(([, fn], i) => fn($$('#pmore .pm-body')[i]));
  if (!d.states.length) $('#pjump [data-j=pdiv]')?.remove();
  if (!d.cities.length) $('#pjump [data-j=pcity]')?.remove();
  askBox($('#pask'), c.name, `${c.name} is in ${c.sub}, ${c.cont}. Capital: ${c.cap.join(', ')}. Population about ${fmt(c.pop)}.`, live);
}

/* ================= STATE / CITY / FREE ================= */
function nearCities(ll, n = 10, maxKm = 250) {
  const out = [];
  for (const [cc, d] of Object.entries(D.deep)) d.cities.forEach((s, i) => { if (s[1] < 50000 && out.length > 30) return; const k = km(ll, [s[2], s[3]]); if (k < maxKm) out.push([k, cc, i, s]); });
  return out.sort((a, b) => b[3][1] - a[3][1]).slice(0, n);
}
async function placeShell({ crumbs, title, sub, cc, ll, facts, kind, aiName, aiCtx, nearLL, live, zoomK = 2.4, nearKm = 250 }) {
  app.innerHTML = `<div class="crumbs">${crumbs}</div>
  <div class="phead"><div class="ptitle">${cc ? flag(cc, 90, 68) : ''}<h1>${esc(title)}</h1><div class="sub">${esc(sub)}</div></div><div class="fig" id="pmap"></div></div>
  <div class="facts">${facts}</div><div id="pwiki"></div><div id="near"></div><div id="pask"></div>${sourcesFor('place', { name: title, ctx: aiCtx, cc })}`;
  PLACE = title;
  const opts = { feats: D.f50.length ? D.f50 : D.f110, hl: cc ? new Set([cc]) : new Set(), dots: ll ? [[ll[0], ll[1], title]] : [], onClick: x => go('country-' + x.toLowerCase()), label: 'Map of ' + title };
  opts.proj = ll ? focusProj({ type: 'Point', coordinates: [ll[1], ll[0]] }, [ll[1], ll[0]], 20, zoomK, zoomK) : cc ? ccFocus([cc]) : worldProj;
  const pm = mapBox($('#pmap'), opts);
  load50().then(() => { if (live()) pm.set({ feats: D.f50 }); });
  if (nearLL) { await loadAllDeep(); if (!live()) return; const ns = nearCities(nearLL, 10, nearKm).filter(x => x[3][0] !== title); if (ns.length) $('#near').innerHTML = `<h3 style="margin:24px 0 10px">Major cities nearby</h3><div class="list">${ns.map(([k, ncc, i, s]) => `<a href="#city-${ncc.toLowerCase()}-${i}"><span>${esc(s[0])}</span><small>${fmt(s[1])} · ${Math.round(k)} km</small></a>`).join('')}</div>`; }
  wikiBlock($('#pwiki'), { query: `${aiName} ${aiCtx || ''}`.trim(), label: title }, live);
  askBox($('#pask'), title, `${title}${aiCtx ? ', ' + aiCtx : ''}`, live);
}
async function viewState(code, i, live) {
  const c = D.cc[code.toUpperCase()]; if (!c) return go('explore');
  await loadDeep(c.cont); if (!live()) return;
  const s = D.deep[c.cc]?.states[+i]; if (!s) return go('country-' + code);
  const ll = s[2] || s[3] ? [s[2], s[3]] : null;
  placeShell({ crumbs: `<a href="#explore">Explore</a> › <a href="#country-${code}">${esc(c.name)}</a> › States &amp; regions`, title: s[0], sub: `First-level division of ${c.name}`, cc: c.cc, ll,
    facts: factBox('Country', `<a href="#country-${code}">${esc(c.name)}</a>`) + factBox('Code', esc(c.cc + '-' + s[1])) + (ll ? factBox('Center', `${ll[0].toFixed(2)}°, ${ll[1].toFixed(2)}°`) : '') + factBox('Continent', esc(c.cont)),
    kind: 'state, province or region', aiName: s[0], aiCtx: c.name, nearLL: ll, live, zoomK: 1.8, nearKm: 450 });
}
async function viewCity(code, i, live) {
  const c = D.cc[code.toUpperCase()]; if (!c) return go('explore');
  await loadDeep(c.cont); if (!live()) return;
  const s = D.deep[c.cc]?.cities[+i]; if (!s) return go('country-' + code);
  const isCap = c.cap.some(x => norm(x) === norm(s[0]));
  placeShell({ crumbs: `<a href="#explore">Explore</a> › <a href="#country-${code}">${esc(c.name)}</a> › Cities`, title: s[0], sub: (isCap ? 'Capital city of ' : 'City in ') + c.name, cc: c.cc, ll: [s[2], s[3]],
    facts: factBox('Country', `<a href="#country-${code}">${esc(c.name)}</a>`) + factBox('Population', fmt(s[1])) + factBox('Rank in country', '#' + (+i + 1)) + factBox('Coordinates', `${s[2].toFixed(2)}°, ${s[3].toFixed(2)}°`) + (isCap ? factBox('Status', 'National capital') : ''),
    kind: 'city or town', aiName: s[0], aiCtx: c.name, nearLL: [s[2], s[3]], live, zoomK: 5, nearKm: 200 });
}

/* ================= OCEANS ================= */
const OCEAN_CTR = { pacific: [-160, 0], atlantic: [-30, 10], indian: [78, -18], southern: [20, -75], arctic: [0, 88] };
async function viewOceans(live) {
  app.innerHTML = `<div class="crumbs"><a href="#explore">Explore</a> › Oceans</div><h1>The five oceans</h1><p class="mute" style="font-size:18px">One connected world ocean covers about 71% of Earth. Geographers divide it into five.</p><div class="grid" id="ogrid"></div>`;
  $('#ogrid').innerHTML = Object.keys(OCEAN_CTR).map(o => `<a class="card cont-card" href="#ocean-${o}"><div class="sw" data-o="${o}"></div><div class="t"><h3>${o[0].toUpperCase() + o.slice(1)} Ocean</h3></div></a>`).join('');
  for (const el of $$('[data-o]')) { const c = OCEAN_CTR[el.dataset.o]; mapBox(el, { feats: D.f110, proj: (W, H) => d3.geoOrthographic().rotate([-c[0], -c[1]]).fitExtent([[10, 8], [W - 10, H - 8]], { type: 'Sphere' }).clipAngle(90), ocean: 'var(--sea-soft)' }); }
}
async function viewOcean(id, live) {
  const name = id[0].toUpperCase() + id.slice(1) + ' Ocean', c = OCEAN_CTR[id]; if (!c) return go('oceans');
  app.innerHTML = `<div class="crumbs"><a href="#explore">Explore</a> › <a href="#oceans">Oceans</a> › ${esc(name)}</div>
  <div class="phead"><div class="ptitle"><h1>${esc(name)}</h1><div class="sub">Part of the world ocean</div><div class="row"><a class="btn" href="#oceans">All oceans</a></div></div><div class="fig" id="pmap"></div></div><div id="owiki"></div><div id="otabs"><div class="spin"></div></div><div id="pask"></div>${sourcesFor('ocean', { name })}`;
  PLACE = 'the ' + name;
  mapBox($('#pmap'), { feats: D.f110, proj: (W, H) => d3.geoOrthographic().rotate([-c[0], -c[1]]).fitExtent([[12, 12], [W - 12, H - 12]], { type: 'Sphere' }).clipAngle(90), ocean: 'var(--sea-soft)', onClick: x => go('country-' + x.toLowerCase()) });
  wikiBlock($('#owiki'), { query: name, exact: name, label: 'the ' + name }, live);
  await loadOceans(); if (!live()) return;
  const o = D.oceans.find(x => x.name === name);
  sections($('#otabs'), (o?.info || []).map(([t, items]) => [t, el => el.innerHTML = deepItems(items)]));
  askBox($('#pask'), name, name, live);
}

/* ================= CARDS / SRS ================= */
const KINDS = [
  ['cap', 'Capital', 'What is the capital of France?'],
  ['capr', 'Capital to country', 'Paris is the capital of…?'],
  ['flag', 'Flag', 'Whose flag is this?'],
  ['map', 'Location on the map', 'Which country is highlighted?'],
  ['region', 'World region', 'Which part of the world is Peru in?'],
  ['cur', 'Currency', 'What money does Japan use?'],
  ['lang', 'Languages', 'What is spoken in Brazil?'],
  ['hi', 'Highest point', 'Highest mountain of Nepal?'],
  ['border', 'Neighbors', 'Who borders Switzerland?']
];
const RKINDS = [
  ['rloc', 'Where is it?', 'Name the region marked on the map'],
  ['rcountry', 'Which country?', 'Bavaria is in which country?']
];
const kindName = Object.fromEntries([...KINDS, ...RKINDS, ['state', 'State to country']].map(k => [k[0], k[1]]));
const MODES = [
  ['mc', 'Multiple choice', 'Pick from 4 answers'],
  ['write', 'Write it out', 'Type the answer'],
  ['click', 'Click on the map', 'Find it on a real map'],
  ['flag', 'Flag mode', 'Name the country from its flag'],
  ['tf', 'True or false', 'Is the statement right?']
];
const stripParen = s => String(s).replace(/\s*\(.*?\)\s*/g, ' ').trim();
const regRec = id => { const [cc, code] = id.split(':'); const s = D.deep[cc]?.states.find(x => x[1] === code); return s ? { cc, name: s[0], code, ll: s[2] || s[3] ? [s[2], s[3]] : null } : null; };
function genCards(ccs, kinds, regs = []) {
  const out = [];
  for (const cc of ccs) {
    const c = D.cc[cc]; if (!c) continue; const n = c.name, cn = [n, c.official];
    for (const k of kinds) {
      if (k === 'cap' && c.cap.length) out.push({ id: 'cap:' + cc, kind: k, cc, q: `What is the capital of ${n}?`, a: c.cap.join(' / '), alts: c.cap, fr: { t: 'text', lab: 'Capital' } });
      if (k === 'capr' && c.cap.length) out.push({ id: 'capr:' + cc, kind: k, cc, q: `${c.cap[0]} is the capital of…`, a: n, alts: cn, fr: { t: 'text', lab: 'Which country?' } });
      if (k === 'flag') out.push({ id: 'flag:' + cc, kind: k, cc, q: 'Whose flag is this?', a: n, alts: cn, fr: { t: 'flag', lab: 'Flag' } });
      if (k === 'map' && (D.f50cc[cc] || D.f110.some(f => f.cc === cc))) out.push({ id: 'map:' + cc, kind: k, cc, q: 'Which country is highlighted?', a: n, alts: cn, fr: { t: 'map', lab: 'Map' } });
      if (k === 'region') out.push({ id: 'reg:' + cc, kind: k, cc, q: `Which part of the world is ${n} in?`, a: c.sub, alts: [c.sub], fr: { t: 'text', lab: 'World region' } });
      if (k === 'cur' && c.cur.length) out.push({ id: 'cur:' + cc, kind: k, cc, q: `What currency is used in ${n}?`, a: c.cur.join(', '), alts: c.cur.map(stripParen), fr: { t: 'text', lab: 'Currency' } });
      if (k === 'lang' && c.lang.length) out.push({ id: 'lang:' + cc, kind: k, cc, q: `What language(s) are spoken in ${n}?`, a: c.lang.join(', '), alts: c.lang, multi: true, fr: { t: 'text', lab: 'Languages' } });
      if (k === 'hi' && c.hi) { const h = c.hi.replace(/\s*-?[\d,.]+\s*m.*$/, '').replace(/\s*\(.*\)$/, ''); out.push({ id: 'hi:' + cc, kind: k, cc, q: `What is the highest point in ${n}?`, a: h, alts: [h], fr: { t: 'text', lab: 'Highest point' } }); }
      if (k === 'border' && c.borders.length) { const b = c.borders.map(x => D.c3[x]?.name).filter(Boolean); out.push({ id: 'bor:' + cc, kind: k, cc, q: `Which countries border ${n}?`, a: b.join(', '), alts: b, multi: true, fr: { t: 'text', lab: 'Neighbors' } }); }
      if (k === 'state' && D.deep[cc]) D.deep[cc].states.slice(0, 60).forEach(s => out.push({ id: 'st:' + cc + ':' + s[1], kind: 'rcountry', cc, q: `${s[0]} is a state/region of which country?`, a: n, alts: cn, fr: { t: 'text', lab: 'State / region' } }));
    }
  }
  for (const id of regs) {
    const r = regRec(id); if (!r) continue; const c = D.cc[r.cc];
    if (kinds.includes('rloc') && r.ll) out.push({ id: 'rl:' + id, kind: 'rloc', cc: r.cc, rg: r, q: `Which region of ${c.name} is marked?`, a: r.name, alts: [r.name], fr: { t: 'rmap', lab: 'Region' } });
    if (kinds.includes('rcountry')) out.push({ id: 'rc:' + id, kind: 'rcountry', cc: r.cc, rg: r, q: `${r.name} is in which country?`, a: c.name, alts: [c.name, c.official], fr: { t: 'text', lab: 'Region' } });
  }
  return out;
}
const INTERVAL = [0, 1, 3, 7, 16, 35, 80];
const srsAll = () => store.get('srs', {});
function srsRate(id, r) {
  const all = srsAll(), s = all[id] || { b: 0, d: 0 };
  s.b = r === 0 ? 0 : r === 1 ? Math.max(1, s.b) : Math.min(6, s.b + (r === 3 ? 2 : 1));
  s.d = dayNum() + INTERVAL[s.b]; s.l = dayNum(); all[id] = s; store.set('srs', all);
  const log = store.get('log', {}); log[today()] = (log[today()] || 0) + 1; store.set('log', log);
}
function progress() {
  const all = srsAll(), ids = Object.keys(all), t = dayNum();
  const log = store.get('log', {}); let streak = 0; const d = new Date();
  for (;;) { const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; if (log[k]) { streak++; d.setDate(d.getDate() - 1); } else if (streak === 0 && k === today()) { d.setDate(d.getDate() - 1); } else break; }
  return { reviewed: ids.length, mastered: ids.filter(i => all[i].b >= 4).length, due: ids.filter(i => all[i].d <= t).length, streak };
}
function deckStats(cards) {
  const all = srsAll(), t = dayNum();
  return { total: cards.length, mastered: cards.filter(c => (all[c.id]?.b || 0) >= 4).length, due: cards.filter(c => !all[c.id] || all[c.id].d <= t).length, fresh: cards.filter(c => !all[c.id]).length };
}

/* ================= STUDY BUILDER ================= */
const defCfg = { mode: 'game', gm: ['mc', 'click'], n: 20, t: 0 };
const studyTabs = on => `<div class="study-top"><h1 class="page-h">Study</h1><nav class="study-tabs" aria-label="Study modes"><a href="#study" class="${on === 'map' ? 'on' : ''}" ${on === 'map' ? 'aria-current="page"' : ''}>Capitals map</a><a href="#study-custom" class="${on === 'custom' ? 'on' : ''}" ${on === 'custom' ? 'aria-current="page"' : ''}>Build your own</a></nav></div>`;
let capP = null;
function viewCapitals(live) {
  app.innerHTML = `${studyTabs('map')}<div id="wcap" class="wcap"><p class="mute">Loading…</p></div>`;
  capP = capP || new Promise((ok, no) => { const s = document.createElement('script'); s.src = `/legacy/capitals.js?v=${window.__lgBuild || ''}`; s.onload = ok; s.onerror = () => { capP = null; no(); }; document.body.appendChild(s); });
  capP.then(() => {
    if (!live()) return;
    const host = $('#wcap'); host.innerHTML = '';
    window.mountCapitals(host, { xp: (n, why) => addXP(n, why) });
  }, () => { if (live()) $('#wcap').innerHTML = '<p class="mute">The capitals map did not load. Check your connection and refresh.</p>'; });
}
function viewStudy(live) {
  const sel = store.get('sel', { ccs: [] });
  const chosen = new Set(sel.ccs || []), regs = new Set(sel.regs || []);
  const kinds = new Set(store.get('kinds', ['cap', 'flag', 'map', 'rloc']));
  const cfg = { ...defCfg, ...store.get('cfg', {}) };
  let terr = store.get('terr', false);
  const visible = c => terr || c.ind || c.un;
  const editing = store.get('editDeck', null) && decks().some(d => d.id === store.get('editDeck'));
  app.innerHTML = `${studyTabs('custom')}<p class="mute" style="font-size:18px">Choose places, pick what to learn, then how you want to be tested</p>
  <div class="steps">
    <div class="card step"><h3><i>1</i>Choose places</h3>
      <div class="pick-search"><input type="search" id="ps" placeholder="Add a place" aria-label="Search places to add"><div id="psr" class="psr"></div></div>
      <div class="row" style="margin:12px 0"><button class="chip" id="all">Whole world</button><button class="chip" id="none">Clear all</button><label class="chip"><input type="checkbox" id="terr" ${terr ? 'checked' : ''}> Include territories</label><span class="mute small" id="selsum"></span></div>
      <div class="tree" id="tree"></div></div>
    <div class="card step"><h3><i>2</i>What to learn</h3>
      <p class="mute small" style="margin:0 0 8px">About countries</p><div class="kinds" id="kinds">${KINDS.map(([k, n, ex]) => `<label><input type="checkbox" value="${k}" ${kinds.has(k) ? 'checked' : ''}><span><b>${esc(n)}</b><small>${esc(ex)}</small></span></label>`).join('')}</div>
      <p class="mute small" style="margin:16px 0 8px">About regions (states, provinces…) you picked</p><div class="kinds" id="rkinds">${RKINDS.map(([k, n, ex]) => `<label><input type="checkbox" value="${k}" ${kinds.has(k) ? 'checked' : ''}><span><b>${esc(n)}</b><small>${esc(ex)}</small></span></label>`).join('')}</div></div>
    <div class="card step"><h3><i>3</i>How to study</h3>
      <div class="seg" id="mode">${[['game', 'Game', 'Get quizzed and scored'], ['flash', 'Flashcards', 'Flip cards, spaced repetition'], ['learn', 'Learn', 'Read a fact page for each country']].map(([v, n, ex]) => `<button class="${cfg.mode === v ? 'on' : ''}" data-v="${v}"><b>${n}</b><small>${ex}</small></button>`).join('')}</div>
      <div id="gameopts">
        <p class="f" style="margin-top:20px">Game modes <span class="mute small">(pick as many as you like – they mix together)</span></p>
        <div class="row" id="gm">${MODES.map(([v, n, ex]) => `<button class="chip ${cfg.gm.includes(v) ? 'on' : ''}" data-v="${v}" title="${esc(ex)}">${esc(n)}</button>`).join('')}</div>
        <div class="grid2">
          <div><p class="f">Number of questions</p><div class="row" id="qn">${[10, 20, 50, 0].map(v => `<button class="chip ${cfg.n === v ? 'on' : ''}" data-v="${v}">${v || 'All'}</button>`).join('')}<input type="number" id="qnc" min="1" max="999" placeholder="Custom" class="numin" value="${[10, 20, 50, 0].includes(cfg.n) ? '' : cfg.n}" aria-label="Custom number of questions"></div></div>
          <div><p class="f">Time per question</p><div class="row" id="qt">${[[0, 'No limit'], [10, '10 s'], [20, '20 s'], [30, '30 s'], [60, '1 min']].map(([v, l]) => `<button class="chip ${cfg.t === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}<input type="number" id="qtc" min="3" max="600" placeholder="Seconds" class="numin" value="${[0, 10, 20, 30, 60].includes(cfg.t) ? '' : cfg.t}" aria-label="Custom seconds per question"></div></div>
        </div>
      </div>
    </div>
  </div>
  <div class="sumbar"><div><b id="sumn">0</b> <span id="sumt">questions</span></div><div class="row" style="margin-left:auto">${editing ? '<button class="btn" id="mSave">Update deck</button>' : ''}<button class="btn pri" id="go">Start</button></div></div>`;
  const tree = $('#tree');
  const regCount = cc => [...regs].filter(r => r.startsWith(cc + ':')).length;
  const renderTree = () => {
    const open = new Set($$('details[open]', tree).map(d => d.dataset.k));
    tree.innerHTML = CONT.map(ct => {
      const L = D.list.filter(c => c.cont === ct.name && visible(c)); if (!L.length) return '';
      const subs = [...new Set(L.map(c => c.sub))].sort(); const on = L.filter(c => chosen.has(c.cc)).length;
      return `<details data-k="${esc(ct.name)}" ${open.has(ct.name) ? 'open' : ''}><summary><input type="checkbox" data-grp="cont" data-v="${esc(ct.name)}" ${on === L.length ? 'checked' : ''} aria-label="All of ${esc(ct.name)}"><span class="dot" style="background:${ct.color}"></span><b>${esc(ct.name)}</b><span class="cnt">${on}/${L.length}</span></summary>
      ${subs.map(s => { const SL = L.filter(c => c.sub === s); const so = SL.filter(c => chosen.has(c.cc)).length; return `<div class="subh"><label><input type="checkbox" data-grp="sub" data-v="${esc(s)}" ${so === SL.length ? 'checked' : ''}><b>${esc(s)}</b> <span class="mute small">(${so}/${SL.length})</span></label></div><div class="ctry">${SL.map(c => `<div class="crow"><label><input type="checkbox" data-cc="${c.cc}" ${chosen.has(c.cc) ? 'checked' : ''}>${flag(c.cc, 24, 18)}<span>${esc(c.name)}</span></label>${c.ns ? `<button class="rbtn" data-regs="${c.cc}" aria-expanded="${open.has('R' + c.cc)}">Regions${regCount(c.cc) ? ` · ${regCount(c.cc)}` : ''}</button>` : ''}</div>${open.has('R' + c.cc) ? regPanel(c.cc) : ''}`).join('')}</div>`; }).join('')}</details>`;
    }).join('');
    $$('input[data-grp]', tree).forEach(i => { const L = groupList(i); const on = L.filter(c => chosen.has(c.cc)).length; i.indeterminate = on > 0 && on < L.length; });
  };
  const regPanel = cc => { const st = D.deep[cc]?.states; if (!st) return `<div class="rpanel" data-k="R${cc}"><span class="spin"></span></div>`; const all = st.every(s => regs.has(cc + ':' + s[1])); return `<div class="rpanel" data-k="R${cc}"><label class="rall"><input type="checkbox" data-rall="${cc}" ${all ? 'checked' : ''}><b>All ${st.length} regions of ${esc(D.cc[cc].name)}</b></label><div class="rlist">${st.map(s => `<label><input type="checkbox" data-reg="${cc}:${esc(s[1])}" ${regs.has(cc + ':' + s[1]) ? 'checked' : ''}><span>${esc(s[0])}</span></label>`).join('')}</div></div>`; };
  const openRegs = new Set();
  const groupList = i => D.list.filter(c => visible(c) && (i.dataset.grp === 'cont' ? c.cont === i.dataset.v : c.sub === i.dataset.v));
  const rerender = () => { const o = new Set($$('details[open]', tree).map(d => d.dataset.k)); renderTreeKeep(o); summary(); };
  const renderTreeKeep = o => { renderTree(); $$('details', tree).forEach(d => { if (o.has(d.dataset.k)) d.open = true; }); };
  // regions expansion uses a fake "open" key list
  const _rt = renderTree;
  function renderTreeWith() { _rt(); }
  tree.addEventListener('click', async e => {
    if (e.target.matches('summary input')) { e.stopPropagation(); return; }
    const b = e.target.closest('[data-regs]'); if (!b) return;
    e.preventDefault(); const cc = b.dataset.regs;
    if (openRegs.has(cc)) { openRegs.delete(cc); b.setAttribute('aria-expanded', 'false'); b.closest('.crow').nextElementSibling?.classList.contains('rpanel') && b.closest('.crow').nextElementSibling.remove(); return; }
    openRegs.add(cc); b.setAttribute('aria-expanded', 'true');
    b.closest('.crow').insertAdjacentHTML('afterend', regPanel(cc));
    if (!D.deep[cc]) { await loadDeep(D.cc[cc].cont); if (!live()) return; const p = tree.querySelector(`.rpanel[data-k="R${cc}"]`); if (p) p.outerHTML = regPanel(cc); }
  }, true);
  tree.addEventListener('change', e => {
    const i = e.target;
    if (i.dataset.cc) { i.checked ? chosen.add(i.dataset.cc) : chosen.delete(i.dataset.cc); refreshCounts(); }
    else if (i.dataset.grp) { groupList(i).forEach(c => i.checked ? chosen.add(c.cc) : chosen.delete(c.cc)); refreshAll(); }
    else if (i.dataset.reg) { i.checked ? regs.add(i.dataset.reg) : regs.delete(i.dataset.reg); refreshCounts(); }
    else if (i.dataset.rall) { const cc = i.dataset.rall; D.deep[cc].states.forEach(s => i.checked ? regs.add(cc + ':' + s[1]) : regs.delete(cc + ':' + s[1])); $$(`input[data-reg^="${cc}:"]`, tree).forEach(x => x.checked = i.checked); refreshCounts(); }
  });
  const refreshAll = () => { const o = new Set($$('details[open]', tree).map(d => d.dataset.k)); renderTree(); $$('details', tree).forEach(d => { if (o.has(d.dataset.k)) d.open = true; }); for (const cc of openRegs) { const b = tree.querySelector(`[data-regs="${cc}"]`); if (b) { b.setAttribute('aria-expanded', 'true'); b.closest('.crow').insertAdjacentHTML('afterend', regPanel(cc)); } } summary(); };
  const refreshCounts = () => {
    $$('input[data-cc]', tree).forEach(i => i.checked = chosen.has(i.dataset.cc));
    $$('input[data-grp]', tree).forEach(i => { const L = groupList(i); const on = L.filter(c => chosen.has(c.cc)).length; i.checked = on === L.length && on > 0; i.indeterminate = on > 0 && on < L.length; const cnt = i.closest('summary')?.querySelector('.cnt'); if (cnt) cnt.textContent = `${on}/${L.length}`; });
    $$('[data-regs]', tree).forEach(b => { const n = regCount(b.dataset.regs); b.textContent = 'Regions' + (n ? ` · ${n}` : ''); });
    summary();
  };
  // search to add
  const ps = $('#ps'), psr = $('#psr');
  const doSearch = () => {
    const q = norm(ps.value.trim()); if (!q) { psr.innerHTML = ''; return; }
    const res = [];
    for (const c of D.list) if (norm(c.name).includes(q)) res.push({ t: c.name, k: c.sub, cc: c.cc, id: c.cc, type: 'c', s: norm(c.name).startsWith(q) ? 2 : 1 });
    for (const [cc, d] of Object.entries(D.deep)) d.states.forEach(s => { if (norm(s[0]).includes(q)) res.push({ t: s[0], k: 'Region of ' + D.cc[cc].name, cc, id: cc + ':' + s[1], type: 'r', s: norm(s[0]).startsWith(q) ? 1.5 : .5 }); });
    res.sort((a, b) => b.s - a.s);
    psr.innerHTML = res.slice(0, 10).map(r => { const on = r.type === 'c' ? chosen.has(r.id) : regs.has(r.id); return `<button class="psi ${on ? 'on' : ''}" data-type="${r.type}" data-id="${esc(r.id)}">${flag(r.cc, 24, 18)}<span>${esc(r.t)}</span><small>${esc(r.k)}</small><b>${on ? 'Added' : 'Add'}</b></button>`; }).join('') || `<p class="mute small" style="padding:8px">No matches yet${Object.keys(D.deep).length < 200 ? ' – loading regions…' : ''}.</p>`;
  };
  ps.addEventListener('focus', () => { if (!D.allDeep) loadAllDeep().then(() => { D.allDeep = true; if (live() && ps.value) doSearch(); }); });
  ps.addEventListener('input', doSearch);
  psr.addEventListener('click', e => { const b = e.target.closest('.psi'); if (!b) return; const set = b.dataset.type === 'c' ? chosen : regs; set.has(b.dataset.id) ? set.delete(b.dataset.id) : set.add(b.dataset.id); doSearch(); refreshAll(); });
  $('#all').onclick = () => { D.list.filter(visible).forEach(c => chosen.add(c.cc)); refreshAll(); };
  $('#none').onclick = () => { chosen.clear(); regs.clear(); refreshAll(); };
  $('#terr').onchange = e => { terr = e.target.checked; store.set('terr', terr); if (!terr) D.list.forEach(c => { if (!visible(c)) chosen.delete(c.cc); }); refreshAll(); };
  const kchange = e => { e.target.checked ? kinds.add(e.target.value) : kinds.delete(e.target.value); store.set('kinds', [...kinds]); summary(); };
  $('#kinds').onchange = kchange; $('#rkinds').onchange = kchange;
  const saveCfg = () => { store.set('cfg', cfg); $('#gameopts').hidden = cfg.mode !== 'game'; summary(); };
  $('#mode').onclick = e => { const b = e.target.closest('button'); if (!b) return; cfg.mode = b.dataset.v; $$('#mode button').forEach(x => x.classList.toggle('on', x === b)); saveCfg(); };
  $('#gm').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; const v = b.dataset.v; if (cfg.gm.includes(v)) { if (cfg.gm.length > 1) cfg.gm = cfg.gm.filter(x => x !== v); else return toast('Keep at least one game mode'); } else cfg.gm = [...cfg.gm, v]; b.classList.toggle('on', cfg.gm.includes(v)); saveCfg(); };
  $('#qn').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; cfg.n = +b.dataset.v; $('#qnc').value = ''; $$('#qn .chip').forEach(x => x.classList.toggle('on', x === b)); saveCfg(); };
  $('#qnc').oninput = e => { const v = Math.max(1, Math.min(999, +e.target.value || 0)); if (v) { cfg.n = v; $$('#qn .chip').forEach(x => x.classList.remove('on')); saveCfg(); } };
  $('#qt').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; cfg.t = +b.dataset.v; $('#qtc').value = ''; $$('#qt .chip').forEach(x => x.classList.toggle('on', x === b)); saveCfg(); };
  $('#qtc').oninput = e => { const v = Math.max(3, Math.min(600, +e.target.value || 0)); if (+e.target.value) { cfg.t = v; $$('#qt .chip').forEach(x => x.classList.remove('on')); saveCfg(); } };
  let sumTok = 0;
  async function summary() {
    const ccs = [...chosen], rg = [...regs]; store.set('sel', { ccs, regs: rg });
    $('#selsum').textContent = `${ccs.length} countr${ccs.length === 1 ? 'y' : 'ies'}${rg.length ? ` · ${rg.length} region${rg.length === 1 ? '' : 's'}` : ''} selected`;
    const t = ++sumTok;
    const conts = new Set([...ccs.filter(() => kinds.has('state')), ...rg.map(r => r.split(':')[0])].map(cc => D.cc[cc]?.cont).filter(Boolean));
    await Promise.all([...conts].map(loadDeep));
    if (kinds.has('map') || cfg.gm.includes('click')) await load50();
    if (t !== sumTok || !live()) return;
    const n = cfg.mode === 'learn' ? ccs.length : genCards(ccs, [...kinds], rg).length;
    const shown = cfg.mode === 'game' && cfg.n ? Math.min(cfg.n, n) : n;
    $('#sumn').textContent = fmt(shown); $('#sumt').textContent = cfg.mode === 'learn' ? `place${n === 1 ? '' : 's'} to learn` : cfg.mode === 'game' ? `question${shown === 1 ? '' : 's'}${cfg.t ? ` · ${cfg.t}s each` : ' · no time limit'}` : `card${n === 1 ? '' : 's'}`;
    $('#go').disabled = !n; if ($('#mSave')) $('#mSave').disabled = !genCards(ccs, [...kinds], rg).length;
  }
  $('#go').onclick = () => startSession(cfg.mode, [...chosen], [...kinds], null, cfg.mode === 'game' ? cfg.n : 20, { regs: [...regs], gm: cfg.gm, t: cfg.t });
  if ($('#mSave')) $('#mSave').onclick = () => saveDeckModal([...chosen], [...kinds], [...regs]);
  renderTree(); saveCfg();
}
async function startSession(mode, ccs, kinds, deck, len = 20, ex = {}) {
  if (mode === 'quiz') mode = 'game';
  const cfg = { ...defCfg, ...store.get('cfg', {}) };
  const regs = ex.regs || deck?.regs || [];
  const gm = ex.gm || cfg.gm, tpq = ex.t ?? cfg.t;
  if (kinds.includes('map') || mode === 'learn' || gm.includes('click')) await load50();
  const conts = new Set([...ccs.map(cc => D.cc[cc]?.cont), ...regs.map(r => D.cc[r.split(':')[0]]?.cont)].filter(Boolean));
  if (kinds.includes('state') || regs.length || mode === 'learn') await Promise.all([...conts].map(loadDeep));
  let cards;
  if (mode === 'learn') cards = ccs.map(cc => ({ cc }));
  else {
    cards = deck && deck.type === 'custom' ? deck.cards.map(c => ({ id: 'u:' + deck.id + ':' + c.id, kind: 'custom', q: c.f, a: c.b, alts: [c.b], fr: { t: 'text', lab: deck.name } })) : genCards(ccs, kinds, regs);
    if (mode === 'flash') { const all = srsAll(), t = dayNum(); cards = shuffle(cards).sort((a, b) => ((all[a.id]?.d ?? t - .5) - (all[b.id]?.d ?? t - .5))); }
    else cards = shuffle(cards);
  }
  if (len && mode !== 'learn') cards = cards.slice(0, len);
  if (!cards.length) return toast('Nothing to study yet – pick some places and things to learn.');
  S.session = { mode, cards, i: 0, right: 0, missed: [], ccs, regs, kinds, deck, gm, tpq, t0: Date.now(), streak: 0, best: 0, pool: deck && deck.type === 'custom' ? deck.cards.map(c => c.b) : null };
  go('session');
}

/* ================= SESSION ================= */
function viewSession(live) {
  const s = S.session; if (!s) return go('study-custom');
  if (s.i >= s.cards.length) return sessionEnd(s);
  const pct = Math.round(s.i / s.cards.length * 100);
  app.innerHTML = `<div class="sess"><div class="sess-top"><button class="btn sm" id="quit"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg> Quit</button><div class="prog"><i style="width:${pct}%"></i></div><b class="small">${s.i + 1}/${s.cards.length}</b>${s.mode === 'game' ? `<span class="score">${s.right} correct</span>` : ''}</div><div id="sbody"></div></div>`;
  $('#quit').onclick = () => go(s.deck ? 'deck-' + s.deck.id : 'study-custom');
  ({ learn: learnCard, flash: flashCard, game: gameCard })[s.mode]($('#sbody'), s, live);
}
const nextCard = s => { s.i++; route(); };
function frontHTML(card, mapId) {
  if (card.fr.t === 'flag') return `<span class="lab">${esc(card.fr.lab)}</span>${flag(card.cc, 260, 195)}<div class="q" style="font-size:20px">${esc(card.q)}</div>`;
  if (card.fr.t === 'map' || card.fr.t === 'rmap') return `<span class="lab">${esc(card.fr.lab)}</span><div class="mini" id="${mapId}"></div><div class="q" style="font-size:20px">${esc(card.q)}</div>`;
  return `<span class="lab">${esc(card.fr.lab)}</span><div class="q">${esc(card.q)}</div>`;
}
function paintFront(card, mapId) { const el = document.getElementById(mapId); if (!el) return; if (card.fr.t === 'map') miniMap(el, card.cc); else if (card.fr.t === 'rmap') regionMap(el, card.cc, [card.rg], card.rg.code); }
function miniMap(el, cc) {
  const c = D.cc[cc]; const near = D.list.filter(x => x.cont === c.cont && x.cc !== 'RU').map(x => x.cc);
  const nearest = near.map(x => [km(D.cc[x].ll, c.ll), x]).sort((a, b) => a[0] - b[0]).slice(0, 12).map(x => x[1]);
  mapBox(el, { feats: D.f50.length ? D.f50 : D.f110, proj: ccFocus(nearest.length > 1 ? nearest : [cc]), hl: new Set([cc]), rings: [cc] });
}
function regionMap(el, cc, list, mark, onPick) {
  // map of one country with region dots; mark = code to highlight; onPick(code) for click mode
  const pts = list.filter(r => r && r.ll);
  const f = D.f50cc[cc];
  const proj = f ? focusProj(mainland(f), d3.geoCentroid(mainland(f)), 22) : ccFocus([cc]);
  const m = mapBox(el, { feats: D.f50.length ? D.f50 : D.f110, proj, fill: x => x.cc === cc ? 'var(--paper)' : null, label: 'Map of ' + (D.cc[cc]?.name || '') });
  const svg = d3.select(el).select('svg');
  const drawDots = () => {
    svg.selectAll('g.rdots').remove();
    const W = el.clientWidth, H = el.clientHeight; if (!W) return;
    const p = proj(W, H); const g = svg.append('g').attr('class', 'rdots');
    for (const r of pts) {
      const xy = p([r.ll[1], r.ll[0]]); if (!xy) continue;
      const on = r.code === mark && !onPick;
      const dot = g.append('circle').attr('cx', xy[0]).attr('cy', xy[1]).attr('r', on ? 9 : onPick ? 8 : 4).attr('fill', on ? 'var(--coral)' : onPick ? 'var(--paper)' : 'var(--mute)').attr('stroke', on ? '#fff' : 'var(--sea)').attr('stroke-width', on ? 3 : 2).attr('data-code', r.code).style('cursor', onPick ? 'pointer' : null);
      if (onPick) dot.on('click', () => onPick(r.code, dot));
    }
  };
  const ro2 = new ResizeObserver(() => requestAnimationFrame(drawDots)); ro2.observe(el); onClean(() => ro2.disconnect());
  return m;
}

function learnCard(el, s, live) {
  const c = D.cc[s.cards[s.i].cc], d = D.deep[c.cc];
  const get = (sec, lab) => d?.info?.find(x => x[0] === sec)?.[1]?.find(x => x[0] === lab)?.[1] || '';
  const first = t => t.split('\n').find(l => l.trim() && !l.startsWith('**note')) || '';
  const bits = [['Where it is', first(get('Overview', 'Location'))], ['The land', first(get('Physical geography', 'Terrain'))], ['Climate', first(get('Physical geography', 'Climate'))], ['A bit of history', (get('Overview', 'History & background').match(/^.{0,420}[.!?]/s) || [''])[0]]].filter(b => b[1]);
  el.innerHTML = `<div class="learn"><div class="lc"><div class="lh">${flag(c.cc, 110, 82)}<div><h2>${esc(c.name)}</h2><div class="mute">${esc(c.sub)} · ${esc(c.cont)}</div></div></div>
  <div class="lb"><div class="fig" id="lmap" style="min-height:220px;border-radius:12px;overflow:hidden"></div>
  <div class="kv">${factBox('Capital', esc(c.cap.join(', ') || '—'))}${factBox('Population', fmt(c.pop))}${factBox('Languages', esc(c.lang.slice(0, 3).join(', ') || '—'))}${factBox('Currency', esc(c.cur[0] || '—'))}${factBox('Highest point', esc((c.hi || '—').replace(/\s*\(.*\)$/, '')))}${factBox('Neighbors', esc(c.borders.length ? c.borders.map(b => D.c3[b]?.name).filter(Boolean).slice(0, 5).join(', ') : 'None (island or coast)'))}</div>
  ${bits.map(b => `<div><h3 style="font-size:16px;margin-bottom:4px">${esc(b[0])}</h3><div class="md">${md(b[1])}</div></div>`).join('')}
  <a href="#country-${c.cc.toLowerCase()}">Open the full guide to ${esc(c.name)}</a></div></div>
  <div class="row" style="justify-content:space-between;margin-top:16px"><button class="btn" id="prev" ${s.i ? '' : 'disabled'}>Previous</button><button class="btn pri" id="next">${s.i + 1 < s.cards.length ? 'Next →' : 'Finish'}</button></div>
  ${s.kinds.length && s.cards.length > 1 ? '' : ''}</div>`;
  miniMap($('#lmap'), c.cc);
  $('#prev').onclick = () => { s.i--; route(); };
  $('#next').onclick = () => nextCard(s);
  const key = e => { if (e.target.closest('input,textarea')) return; if (e.key === 'ArrowRight') nextCard(s); if (e.key === 'ArrowLeft' && s.i) { s.i--; route(); } };
  document.addEventListener('keydown', key); onClean(() => document.removeEventListener('keydown', key));
}
function flashCard(el, s, live) {
  const card = s.cards[s.i]; const st = srsAll()[card.id];
  const lbl = b => b === 0 ? 'again soon' : INTERVAL[b] + (INTERVAL[b] === 1 ? ' day' : ' days');
  const b = st?.b || 0, nb = r => r === 0 ? 0 : r === 1 ? Math.max(1, b) : Math.min(6, b + (r === 3 ? 2 : 1));
  el.innerHTML = `<div class="flip" id="fc" tabindex="0" role="button" aria-label="Flip card"><div class="in"><div class="face">${frontHTML(card, 'fmap')}<span class="mute small">Click or press Space to flip</span></div>
  <div class="face back"><span class="lab">Answer</span><div class="q">${esc(card.a)}</div>${card.cc ? `<div class="row" style="justify-content:center">${flag(card.cc, 48, 36)}<b>${esc(D.cc[card.cc].name)}</b></div><a href="#country-${card.cc.toLowerCase()}" class="small">Read more about ${esc(D.cc[card.cc].name)}</a>` : ''}</div></div></div>
  <div class="rate" id="rate" style="visibility:hidden">${['Again', 'Hard', 'Good', 'Easy'].map((t, i) => `<button class="btn" data-r="${i}">${t}<small>${lbl(nb(i))}</small></button>`).join('')}</div>
  <p class="mute small keys">Keys: <kbd>Space</kbd> flip, <kbd>1</kbd> again, <kbd>2</kbd> hard, <kbd>3</kbd> good, <kbd>4</kbd> easy</p>`;
  paintFront(card, 'fmap');
  const fc = $('#fc');
  const flip = () => { fc.classList.toggle('on'); $('#rate').style.visibility = 'visible'; };
  fc.onclick = e => { if (!e.target.closest('a')) flip(); };
  const rate = r => { srsRate(card.id, r); if (r === 0) s.cards.splice(Math.min(s.cards.length, s.i + 4), 0, card); else s.right++; nextCard(s); };
  $('#rate').onclick = e => { const bt = e.target.closest('[data-r]'); if (bt) rate(+bt.dataset.r); };
  const key = e => { if (e.target.closest('input,textarea')) return; if (e.key === ' ') { e.preventDefault(); flip(); } else if (/^[1-4]$/.test(e.key) && fc.classList.contains('on')) rate(+e.key - 1); };
  document.addEventListener('keydown', key); onClean(() => document.removeEventListener('keydown', key));
}
/* ================= GAME ================= */
function lev(a, b) { const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 9; const d = Array.from({ length: m + 1 }, (_, i) => [i]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; }
const canon = s => norm(stripParen(s)).replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
function checkTyped(input, card) {
  const v = canon(input); if (!v) return false;
  const alts = (card.alts || [card.a]).map(canon).filter(Boolean);
  return alts.some(a => a === v || (a.length >= 5 && lev(a, v) <= (a.length >= 9 ? 2 : 1)) || (card.kind === 'cur' && a.split(' ').some(w => w.length > 3 && w === v)));
}
function poolFor(s, card) {
  if (s.pool) return [...new Set(s.pool)];
  let same = s.cards.filter(c => c.kind === card.kind).map(c => c.a);
  if (card.kind === 'rloc') { const st = D.deep[card.cc]?.states.map(x => x[0]) || []; same = same.concat(st); }
  if (new Set(same).size < 4 && card.cc) {
    const near = D.list.filter(c => c.cont === D.cc[card.cc].cont).map(c => c.cc);
    same = same.concat(genCards(near, [card.kind === 'rcountry' ? 'capr' : card.kind === 'rloc' ? 'capr' : card.kind]).map(c => c.a));
  }
  if (new Set(same).size < 4) same = same.concat(genCards(D.list.map(c => c.cc), ['capr']).map(c => c.a));
  return [...new Set(same)];
}
function modesFor(card, gm) {
  const ok = [];
  for (const m of gm) {
    if (m === 'mc' || m === 'tf') ok.push(m);
    if (m === 'write' && !card.multi && card.kind !== 'border') ok.push(m);
    if (m === 'click' && ((['map', 'flag', 'capr', 'rcountry'].includes(card.kind) && D.f50cc[card.cc]) || (card.kind === 'rloc' && card.rg?.ll))) ok.push(m);
    if (m === 'flag' && card.cc && card.kind !== 'rloc' && D.flagUrl[card.cc] !== undefined) ok.push(m);
  }
  return ok.length ? ok : ['mc'];
}
function tfStatement(card, x) {
  const n = card.cc ? D.cc[card.cc].name : '';
  return ({ cap: `The capital of ${n} is ${x}.`, capr: `${card.q.replace(' is the capital of…', '')} is the capital of ${x}.`, flag: `This is the flag of ${x}.`, map: `The highlighted country is ${x}.`, region: `${n} is in ${x}.`, cur: `${n} uses: ${x}.`, lang: `People in ${n} speak: ${x}.`, hi: `The highest point in ${n} is ${x}.`, border: `${n} borders: ${x}.`, rloc: `The marked region is ${x}.`, rcountry: `${card.rg?.name || card.q.split(' is ')[0]} is in ${x}.` })[card.kind] || `${card.q} → ${x}`;
}
function gameCard(el, s, live) {
  const card = s.cards[s.i];
  if (!card.mode) card.mode = pick(modesFor(card, s.gm), 1)[0];
  const mode = card.mode;
  let done = false, timer;
  const finish = (ok, how) => {
    if (done) return; done = true; clearInterval(timer);
    if (ok) { s.right++; s.streak++; s.best = Math.max(s.best, s.streak); s.xp = (s.xp || 0) + 3; } else { s.missed.push(card); s.streak = 0; }
    if (card.id) srsRate(card.id, ok ? 2 : 0);
    const fb = $('#fb'); fb.className = 'fb ' + (ok ? 'ok' : 'no');
    fb.innerHTML = ok ? `Correct!${s.streak > 2 ? ` <span class="streak">${s.streak} in a row</span>` : ''}` : `${how === 'time' ? 'Out of time. ' : ''}The answer is <b>${esc(card.a)}</b>`;
    $$('#gbody input, #gbody button.opt').forEach(x => x.disabled = true);
    $('#qnext').hidden = false; $('#qnext').focus();
    $('.score') && ($('.score').textContent = s.right + ' correct');
    if (ok) { const t = setTimeout(() => nextCard(s), 1000); onClean(() => clearTimeout(t)); }
  };
  const label = { mc: 'Multiple choice', write: 'Write it out', click: 'Click on the map', flag: 'Flag mode', tf: 'True or false' }[mode];
  el.innerHTML = `<div class="qcard"><div class="qhead"><span class="ai-badge">${label}</span>${s.tpq ? `<div class="tbar" aria-label="Time left"><i id="tb"></i></div><b class="tnum" id="tn">${s.tpq}s</b>` : ''}</div><div id="gbody"></div><div class="fb" id="fb" aria-live="polite"></div><button class="btn pri" id="qnext" hidden>Next →</button></div>`;
  const body = $('#gbody');
  const pool = poolFor(s, card);
  const name = card.cc ? D.cc[card.cc].name : '';
  if (mode === 'mc' || mode === 'flag') {
    let q = card, ans = card.a, opts;
    if (mode === 'flag') { const ccPool = [...new Set([...(s.ccs.length >= 4 ? s.ccs : []), ...D.list.filter(c => c.cont === D.cc[card.cc].cont).map(c => c.cc)])].filter(x => x !== card.cc); ans = name; opts = shuffle([name, ...pick(ccPool, 3).map(x => D.cc[x].name)]); body.innerHTML = `<span class="lab">Which country has this flag?</span>${flag(card.cc, 260, 195, 'fl bigflag')}`; }
    else { opts = shuffle([ans, ...pick(pool.filter(x => x !== ans), 3)]); body.innerHTML = frontHTML(card, 'gmap'); paintFront(card, 'gmap'); }
    body.insertAdjacentHTML('beforeend', `<div class="opts">${opts.map((o, i) => `<button class="opt" data-i="${i}"><span class="kbd">${i + 1}</span><span>${esc(o)}</span></button>`).join('')}</div>`);
    body.querySelector('.opts').onclick = e => { const b = e.target.closest('.opt'); if (!b || done) return; const ok = opts[+b.dataset.i] === ans; $$('.opt', body).forEach((x, i) => { if (opts[i] === ans) x.classList.add('ok'); }); if (!ok) b.classList.add('no'); finish(ok); };
    const key = e => { if (/^[1-4]$/.test(e.key) && !e.target.closest('input')) $$('.opt', body)[+e.key - 1]?.click(); };
    document.addEventListener('keydown', key); onClean(() => document.removeEventListener('keydown', key));
  } else if (mode === 'write') {
    body.innerHTML = frontHTML(card, 'gmap') + `<form class="wform" id="wf"><input type="text" id="wa" autocomplete="off" spellcheck="false" placeholder="Your answer" aria-label="Your answer"><button class="btn pri">Check</button></form><button class="more" id="skip" type="button">I don't know</button>`;
    paintFront(card, 'gmap'); setTimeout(() => $('#wa')?.focus(), 50);
    $('#wf').onsubmit = e => { e.preventDefault(); if (done) return; const v = $('#wa').value; if (!v.trim()) return; const ok = checkTyped(v, card); $('#wa').classList.add(ok ? 'ok' : 'no'); finish(ok); };
    $('#skip').onclick = () => finish(false);
  } else if (mode === 'tf') {
    const truth = Math.random() < .5; const wrong = pick(pool.filter(x => x !== card.a), 1)[0] || card.a;
    const st = tfStatement(card, truth ? card.a : wrong); const isTrue = truth || wrong === card.a;
    body.innerHTML = (card.fr.t === 'text' ? '' : frontHTML({ ...card, q: '' }, 'gmap')) + `<div class="q tfq">${esc(st)}</div><div class="opts tf"><button class="opt" data-v="1"><span class="kbd">1</span><span>True</span></button><button class="opt" data-v="0"><span class="kbd">2</span><span>False</span></button></div>`;
    paintFront(card, 'gmap');
    body.querySelector('.tf').onclick = e => { const b = e.target.closest('.opt'); if (!b || done) return; const ok = (b.dataset.v === '1') === isTrue; $$('.opt', body).forEach(x => { if ((x.dataset.v === '1') === isTrue) x.classList.add('ok'); }); if (!ok) b.classList.add('no'); finish(ok); };
    const key = e => { if ((e.key === '1' || e.key === '2') && !e.target.closest('input')) $$('.opt', body)[+e.key - 1]?.click(); };
    document.addEventListener('keydown', key); onClean(() => document.removeEventListener('keydown', key));
  } else if (mode === 'click') {
    if (card.kind === 'rloc') {
      const list = (s.regs.filter(r => r.startsWith(card.cc + ':')).map(regRec).filter(Boolean));
      const all = list.length >= 4 ? list : (D.deep[card.cc]?.states || []).map(x => ({ cc: card.cc, name: x[0], code: x[1], ll: x[2] || x[3] ? [x[2], x[3]] : null }));
      body.innerHTML = `<h2 class="clickq">Click on <span>${esc(card.rg.name)}</span></h2><p class="mute small">Each dot is a region of ${esc(name)}.</p><div class="fig qmap" id="qm"></div>`;
      regionMap($('#qm'), card.cc, all, card.rg.code, (code, dot) => { if (done) return; const ok = code === card.rg.code; d3.select('#qm').selectAll('circle[data-code]').filter(function () { return this.dataset.code === card.rg.code; }).attr('fill', 'var(--good)').attr('r', 10); if (!ok) dot.attr('fill', 'var(--bad)'); finish(ok); });
    } else {
      const c = D.cc[card.cc];
      const prompt = card.kind === 'flag' ? `Click on the country with this flag` : card.kind === 'capr' ? `Click on the country whose capital is <span>${esc(c.cap[0])}</span>` : `Click on <span>${esc(c.name)}</span>`;
      body.innerHTML = `${card.kind === 'flag' ? flag(c.cc, 120, 90, 'fl smallflag') : ''}<h2 class="clickq">${prompt}</h2><div class="fig qmap" id="qm"></div>`;
      const inC = D.list.filter(x => x.cont === c.cont && x.cc !== 'RU').map(x => x.cc); const selC = s.ccs.filter(x => D.cc[x]?.cont === c.cont && x !== 'RU');
      const focus = c.cont === 'Antarctica' ? [c.cc] : c.cc === 'RU' ? ['RU', 'FI', 'KZ', 'MN', 'UA'] : (selC.length >= 3 ? selC : inC);
      const m = mapBox($('#qm'), { feats: D.f50, proj: ccFocus(focus), zoom: true, title: () => '', onClick: cc => { if (done) return; const ok = cc === c.cc; m.set({ hl: new Set([c.cc]), rings: [c.cc], fill: f => f.cc === cc && !ok ? 'var(--bad)' : null }); finish(ok); } });
    }
  }
  if (s.tpq) {
    const end = Date.now() + s.tpq * 1000;
    timer = setInterval(() => { const left = Math.max(0, end - Date.now()); const tb = $('#tb'), tn = $('#tn'); if (tb) tb.style.width = (left / (s.tpq * 1000) * 100) + '%'; if (tn) tn.textContent = Math.ceil(left / 1000) + 's'; if (tb && left < 4000) tb.classList.add('low'); if (!left) finish(false, 'time'); }, 100);
    onClean(() => clearInterval(timer));
  }
  $('#qnext').onclick = () => nextCard(s);
}
function sessionEnd(s) {
  if (s.xp && !s.xpPaid) { s.xpPaid = 1; addXP(s.xp, 'Study game'); }
  const n = s.cards.length, secs = Math.round((Date.now() - s.t0) / 1000);
  const pct = s.mode === 'game' ? Math.round(s.right / n * 100) : 100;
  const msg = s.mode === 'learn' ? `You went through ${n} place${n === 1 ? '' : 's'}.` : s.mode === 'game' ? `${s.right} / ${n} correct · best streak ${s.best} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : `${n} cards reviewed`;
  app.innerHTML = `<div class="sess result"><div class="card"><div class="big">${s.mode === 'game' ? pct + '%' : '<svg class="ic bigic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>'}</div><h2>${s.mode === 'game' ? (pct >= 90 ? 'Excellent work' : pct >= 70 ? 'Great work' : pct >= 50 ? 'Good effort' : 'Keep practicing') : 'Session complete'}</h2><p class="mute" style="font-size:18px">${esc(msg)}</p>
  ${s.missed.length ? `<h3 style="margin:20px 0 8px">To review</h3><div class="list" style="text-align:left">${s.missed.map(c => `<a href="${c.cc ? '#country-' + c.cc.toLowerCase() : '#cards'}"><span>${esc(c.q)}</span><small>${esc(c.a)}</small></a>`).join('')}</div>` : ''}
  <div class="row" style="justify-content:center;margin-top:20px">${s.missed.length ? '<button class="btn pri" id="retry">Retry missed</button>' : ''}<button class="btn sea" id="again">Play again</button>${s.mode === 'learn' ? '<button class="btn pri" id="toquiz">Now quiz me</button>' : ''}<a class="btn" href="${s.deck ? '#deck-' + s.deck.id : '#study-custom'}">Done</a></div></div></div>`;
  $('#again').onclick = () => startSession(s.mode, s.ccs, s.kinds, s.deck, s.mode === 'learn' ? 0 : n, { regs: s.regs, gm: s.gm, t: s.tpq });
  if ($('#retry')) $('#retry').onclick = () => { S.session = { ...s, cards: shuffle(s.missed).map(c => ({ ...c, mode: null })), i: 0, right: 0, missed: [], streak: 0, best: 0, xp: 0, xpPaid: 0, t0: Date.now() }; route(); };
  if ($('#toquiz')) $('#toquiz').onclick = () => startSession('game', s.ccs, s.kinds.length ? s.kinds : ['cap', 'flag'], null, 20);
}

/* ================= LEARN IN SECTIONS (10+ per country / continent) ================= */
const SEC_MIN = 10;
const secStore = () => store.get('sec', {});
const paras = t => String(t || '').split(/\n{2,}/).map(p => `<p>${md(p).replace(/\n/g, '<br>')}</p>`).join('');
const cname = c => c.name;
const hiName = s => String(s || '').replace(/\s*[-–]?\s*[\d,.]+\s*m\s*$/, '').trim();
/* question kinds built from the atlas data; each returns {q, options, answer, why, img?} or null */
const GQ = {
  cap: (c, pool) => c.cap[0] && mc(`What is the capital of ${c.name}?`, c.cap[0], pool.filter(x => x !== c && x.cap[0]).map(x => x.cap[0]), `${c.cap[0]} is the capital of ${c.name}.`),
  capr: (c, pool) => c.cap[0] && mc(`${c.cap[0]} is the capital of which country?`, c.name, pool.filter(x => x !== c).map(cname), `${c.cap[0]} is the capital of ${c.name}.`),
  cont: c => mc(`Which continent is ${c.name} in?`, c.cont, CONT.map(x => x.name).filter(n => n !== c.cont), `${c.name} is in ${c.cont}.`),
  sub: c => mc(`Which region of the world is ${c.name} in?`, c.sub, [...new Set(D.list.map(x => x.sub))].filter(s => s && s !== c.sub), `${c.name} is in ${c.sub}.`),
  lang: (c, pool) => c.lang[0] && mc(`Which language is spoken in ${c.name}?`, c.lang[0], [...new Set(pool.flatMap(x => x.lang))].filter(l => !c.lang.includes(l)), `Languages of ${c.name}: ${c.lang.join(', ')}.`),
  cur: (c, pool) => c.cur[0] && mc(`What currency is used in ${c.name}?`, c.cur[0], [...new Set(pool.flatMap(x => x.cur))].filter(l => !c.cur.includes(l)), `${c.name} uses the ${c.cur.join(', ')}.`),
  dem: (c, pool) => c.dem && mc(`What are people from ${c.name} called?`, c.dem, pool.filter(x => x !== c && x.dem && x.dem !== c.dem).map(x => x.dem), `People from ${c.name} are called ${c.dem}.`),
  hi: (c, pool) => c.hi && hiName(c.hi) && mc(`What is the highest point in ${c.name}?`, hiName(c.hi), pool.filter(x => x !== c && x.hi).map(x => hiName(x.hi)).filter(Boolean), `The highest point in ${c.name} is ${c.hi}.`),
  tld: (c, pool) => c.tld && mc(`Which internet domain belongs to ${c.name}?`, c.tld, pool.filter(x => x !== c && x.tld).map(x => x.tld), `${c.name}'s domain is ${c.tld}.`),
  call: (c, pool) => c.call && mc(`What is the calling code of ${c.name}?`, c.call, pool.filter(x => x !== c && x.call && x.call !== c.call).map(x => x.call), `${c.name}'s calling code is ${c.call}.`),
  land: c => mc(`Is ${c.name} landlocked (no coastline)?`, c.land ? 'Yes' : 'No', [c.land ? 'No' : 'Yes'], c.land ? `${c.name} has no coastline.` : `${c.name} has a coastline.`, 2),
  border: (c, pool) => { const b = (c.borders || []).map(x => D.c3[x]).filter(Boolean); if (!b.length) return null; const a = b[Math.floor(Math.random() * b.length)]; return mc(`Which of these countries borders ${c.name}?`, a.name, pool.filter(x => x !== c && !b.includes(x)).map(cname), `${c.name} borders ${b.map(cname).join(', ')}.`); },
  pop: (c, pool) => { const set = [c, ...pick(pool.filter(x => x !== c && x.pop), 3)]; if (set.length < 4) return null; const top = set.reduce((a, x) => x.pop > a.pop ? x : a); return mc(`Which of these has the most people?`, top.name, set.filter(x => x !== top).map(cname), set.map(x => `${x.name}: ${fmt(x.pop)}`).join(' · '), 4, true); },
  area: (c, pool) => { const set = [c, ...pick(pool.filter(x => x !== c && x.area), 3)]; if (set.length < 4) return null; const top = set.reduce((a, x) => x.area > a.area ? x : a); return mc(`Which of these is the largest by area?`, top.name, set.filter(x => x !== top).map(cname), set.map(x => `${x.name}: ${fmt(Math.round(x.area))} km²`).join(' · '), 4, true); },
  flag: (c, pool) => D.flagUrl[c.cc] ? { ...mc(`Which country does this flag belong to?`, c.name, pool.filter(x => x !== c).map(cname), `That is the flag of ${c.name}.`), img: flag(c.cc, 120, 90, 'fl qflag') } : null
};
function mc(q, a, others, why, n = 4, keep) {
  const opts = keep ? [a, ...others.slice(0, n - 1)] : [a, ...pick([...new Set(others)].filter(x => x && x !== a), n - 1)];
  if (opts.length < 2) return null; const o = shuffle(opts); return { q, options: o, answer: o.indexOf(a), why };
}
const THEME = [[/geograph|environment|map|physical/i, ['area', 'border', 'land', 'hi', 'cont', 'sub']], [/people|society|language|fun/i, ['lang', 'dem', 'pop']], [/government|politic|history|overview|introduction|background/i, ['cap', 'capr', 'cont', 'flag']], [/econom|energy|trade/i, ['cur', 'pop', 'area']], [/communication|transport|internet/i, ['tld', 'call', 'cap']], [/neighbo|border/i, ['border', 'capr', 'flag']], [/region|continent/i, ['capr', 'cap', 'flag', 'sub']]];
const ALLK = Object.keys(GQ);
function themeKinds(title) { for (const [re, ks] of THEME) if (re.test(title)) return ks; return ALLK; }
/* 5–7 questions: subjects first, themed kinds first, then any kind */
function buildChecks(subjects, pool, title, n = 6) {
  const ks = themeKinds(title), out = [], seen = new Set();
  const tryAdd = (c, k) => { if (out.length >= n) return; const q = GQ[k](c, pool.length > 4 ? pool : D.list); if (q && !seen.has(q.q)) { seen.add(q.q); out.push(q); } };
  for (const c of subjects) for (const k of shuffle(ks)) tryAdd(c, k);
  for (const c of subjects) for (const k of shuffle(ALLK)) tryAdd(c, k);
  for (const c of shuffle(pool)) for (const k of shuffle(ks)) { if (out.length >= Math.max(5, n)) break; tryAdd(c, k); }
  return out.slice(0, Math.max(5, Math.min(11, n)));
}
function secHTML(i, s, qs, done) {
  return `<section class="lsec ${done != null ? 'is-done' : ''}" id="sec-${i}">
    <div class="lsec-h"><span class="lsec-n">${done != null ? CKI : i + 1}</span><div><small>Section ${i + 1}</small><h2>${esc(s.title)}</h2></div></div>
    <div class="lsec-b">${s.html}</div>
    <div class="scheck"><div class="row" style="justify-content:space-between"><h3>Section check · ${qs.length} questions</h3><span class="mute small sc-score">${done != null ? `Best: ${done}/${qs.length} · XP earned` : `Up to ${qs.length * 10 + 30} XP`}</span></div>
      <p class="mute small" style="margin:8px 0 14px">Questions open on their own page, one at a time. Pick timed or untimed, and multiple choice or type-in.</p>
      <button class="btn pri sc-start" data-i="${i}">${done != null ? 'Retake section check' : 'Start section check'} →</button>
    </div></section>`;
}
const CKI = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
function sectionPage(key, head, secs, live) {
  const done = () => secStore()[key] || {};
  const total = Math.max(SEC_MIN, secs.length);
  app.innerHTML = head + `<div class="secbar" id="secbar"></div><div id="secs"></div>`;
  const bar = () => { const d = done(), dn = Object.keys(d).length; $('#secbar').innerHTML = `<div class="row" style="justify-content:space-between"><b>${dn} of ${total} sections complete</b><span class="mute small">Finish a section check to earn XP</span></div><div class="secdots">${secs.map((_, i) => `<a href="#" data-go="${i}" class="${d[i] != null ? 'done' : 'open'}" title="Section ${i + 1}"></a>`).join('')}</div>`; $$('[data-go]').forEach(a => a.onclick = e => { e.preventDefault(); $('#sec-' + a.dataset.go)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); };
  secs.forEach((s, i) => {
    const qs = s.qs(); $('#secs').insertAdjacentHTML('beforeend', secHTML(i, s, qs, done()[i])); const el = $('#sec-' + i);
    $$('.lsec-b .md, .lsec-b p', el).forEach(m => m.dataset.place = s.place || PLACE);
    $('.sc-start', el).onclick = () => { CHECK = { key, i, title: s.title, qs, place: s.place || PLACE, back: __nav.page(), total }; go('check'); };
  });
  bar(); try { linkTerms(app, PLACE); } catch {}
  if (CHECK?.key === key) setTimeout(() => document.getElementById('sec-' + CHECK.i)?.scrollIntoView({ block: 'center' }), 60);
}
async function viewLearnCountry(code, live) {
  const c = D.cc[code.toUpperCase()]; if (!c) return go('explore'); PLACE = c.name;
  const cont = contByName[c.cont];
  app.innerHTML = `<div class="card row" style="margin-top:24px"><span class="spin"></span> Loading ${esc(c.name)}…</div>`;
  const info = await loadInfo(c.cc).catch(() => []); if (!live()) return;
  const nb = (c.borders || []).map(x => D.c3[x]).filter(Boolean);
  const region = D.list.filter(x => x.sub === c.sub && x !== c), contL = D.list.filter(x => x.cont === c.cont);
  const pool = [...new Set([...nb, ...region, ...contL])];
  const secs = [{ title: 'Map, flag and key facts', html: `<div class="row" style="gap:20px;align-items:center">${flag(c.cc, 150, 112)}<div class="facts" style="flex:1 1 300px;margin:0">${factBox('Capital', esc(c.cap.join(', ') || '—'))}${factBox('Population', fmt(c.pop))}${factBox('Area', c.area ? fmt(Math.round(c.area)) + ' km²' : '—')}${factBox('Region', esc(c.cont + ' · ' + c.sub))}${factBox('Languages', esc(c.lang.join(', ') || '—'))}${factBox('Currency', esc(c.cur.join(', ') || '—'))}</div></div>`, qs: () => buildChecks([c], pool, 'overview flag', 6) }];
  for (const [t, items] of info) secs.push({ title: t, html: items.slice(0, 8).map(([l, x]) => `<div class="item"><h3>${md(l)}</h3><div class="md">${paras(x.length > 1400 ? x.slice(0, 1200).replace(/\s\S*$/, '') + '…' : x)}</div></div>`).join('') + (items.length > 8 ? `<p class="mute small">${items.length - 8} more facts on the <a href="#info-${code}">full information page</a>.</p>` : ''), qs: () => buildChecks([c], pool, t, 6) });
  secs.push({ title: 'Neighbors', html: nb.length ? `<p>${esc(c.name)} shares a land border with ${nb.length} countr${nb.length === 1 ? 'y' : 'ies'}.</p><div class="list">${nb.map(x => `<a href="#country-${x.cc.toLowerCase()}">${flag(x.cc, 32, 24)}<span>${esc(x.name)}</span><small>${esc(x.cap[0] || '')}</small></a>`).join('')}</div>` : `<p>${esc(c.name)} has no land borders: it is surrounded by water. Its closest neighbors in ${esc(c.sub)} are listed in the next section.</p>`, qs: () => buildChecks(nb.length ? nb : region.slice(0, 4), pool, 'neighbors', 6) });
  const addRegion = () => secs.push({ title: `The region: ${c.sub}`, html: `<p>${esc(c.name)} is one of ${region.length + 1} countries and territories in ${esc(c.sub)}.</p><div class="list">${region.slice(0, 30).map(x => `<a href="#country-${x.cc.toLowerCase()}">${flag(x.cc, 32, 24)}<span>${esc(x.name)}</span><small>${esc(x.cap[0] || '')}</small></a>`).join('')}</div>`, qs: () => buildChecks(pick(region, 4), pool, 'region', 6) });
  const addCont = () => secs.push({ title: `The continent: ${c.cont}`, html: `<p>${md(cont.intro)}</p><div class="facts">${Object.entries(cont.stats).slice(0, 6).map(([k, v]) => factBox(k, esc(v))).join('')}</div><p><a href="#learnc-${cont.id}">Learn all of ${esc(cont.name)} in sections</a></p>`, qs: () => buildChecks(pick(contL, 4), contL, 'continent', 7) });
  addRegion(); addCont();
  let extra = 0; while (secs.length < SEC_MIN) { const sample = pick(pool, 3); extra++; secs.push({ title: `Practice round ${extra}: places near ${c.name}`, html: `<div class="list">${sample.map(x => `<a href="#country-${x.cc.toLowerCase()}">${flag(x.cc, 32, 24)}<span>${esc(x.name)}</span><small>${esc(x.cap[0] || '')} · ${fmt(x.pop)} people</small></a>`).join('')}</div>`, qs: () => buildChecks(sample, pool, 'any', 7) }); }
  sectionPage('c:' + c.cc, `<div class="crumbs"><a href="#explore">Explore</a> › <a href="#continent-${cont.id}">${esc(c.cont)}</a> › <a href="#country-${code}">${esc(c.name)}</a> › Learn in sections</div><div class="row info-head">${flag(c.cc, 72, 54)}<div style="flex:1 1 240px"><h1 class="page-h">Learn ${esc(c.name)}</h1><p class="mute" style="margin:0">${secs.length} sections, each with a short check. Earn XP for every section you finish.</p></div><a class="btn" href="#country-${code}">Back to guide</a></div>`, secs, live);
}
/* ================= SECTION CHECK (one question at a time, separate page) ================= */
let CHECK = null;
function viewCheck(live) {
  if (!CHECK) return go('home');
  const C = CHECK, qs = C.qs, opt = store.get('chkopt', { style: 'mc', timed: false });
  const backLink = `<a href="#${C.back}" class="ck-return">Back to the lesson</a>`;
  const setup = () => {
    app.innerHTML = `<div class="ck-wrap">${backLink}
      <div class="ck-card ck-setup"><small class="mute">Section ${C.i + 1} check · ${esc(C.place)}</small><h1>${esc(C.title)}</h1><p class="mute">${qs.length} questions · up to ${qs.length * 10 + 30} XP</p>
        <h3>Answer by</h3><div class="ck-seg" data-o="style"><button class="ck-pill ${opt.style === 'mc' ? 'on' : ''}" data-v="mc">Multiple choice</button><button class="ck-pill ${opt.style === 'type' ? 'on' : ''}" data-v="type">Type in</button></div>
        <h3>Timing</h3><div class="ck-seg" data-o="timed"><button class="ck-pill ${!opt.timed ? 'on' : ''}" data-v="0">No timer</button><button class="ck-pill ${opt.timed ? 'on' : ''}" data-v="1">Timed · 20 s each</button></div>
        <button class="btn pri ck-go" id="ckStart">Start</button></div></div>`;
    $$('.ck-seg').forEach(g => g.onclick = e => { const b = e.target.closest('.ck-pill'); if (!b) return; $$('.ck-pill', g).forEach(x => x.classList.toggle('on', x === b)); if (g.dataset.o === 'style') opt.style = b.dataset.v; else opt.timed = b.dataset.v === '1'; store.set('chkopt', opt); });
    $('#ckStart').onclick = () => run();
  };
  const lev = (a, b) => { const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; };
  const typedOk = (typed, ans) => { const t = norm(typed).replace(/[^a-z0-9]/g, ''), a = norm(ans).replace(/[^a-z0-9]/g, ''); if (!t) return false; return t === a || (a.length > 4 && lev(t, a) <= Math.max(1, Math.floor(a.length * .15))); };
  const run = () => {
    let k = 0, right = 0, timer = null;
    const show = () => {
      const q = qs[k], last = k === qs.length - 1, typeIt = opt.style === 'type' && q.options[q.answer].length <= 40;
      app.innerHTML = `<div class="ck-wrap">${backLink}
        <div class="ck-top"><span>Question ${k + 1} of ${qs.length}</span><span>${right} correct</span></div>
        <div class="ck-prog"><i style="width:${k / qs.length * 100}%"></i></div>
        ${opt.timed ? '<div class="ck-time"><i id="ckT"></i></div>' : ''}
        <div class="ck-flip" id="ckF"><div class="ck-face ck-front">
          ${q.img ? `<div class="qimg">${q.img}</div>` : ''}<h2 class="ck-q">${esc(q.q)}</h2>
          ${!typeIt ? `${opt.style === 'type' ? '<p class="mute small">This answer is long, so pick it from the list.</p>' : ''}<div class="ck-opts">${q.options.map((o, j) => `<button class="ck-opt" data-j="${j}">${esc(o)}</button>`).join('')}</div>`
            : `<form class="ck-type" id="ckForm"><input id="ckIn" autocomplete="off" placeholder="Your answer" aria-label="Your answer"><button class="btn pri">Check</button></form><p class="mute small">Small typos are OK.</p>`}
        </div><div class="ck-face ck-back" id="ckBack"></div></div>
        <div class="ck-next"><button class="btn pri" id="ckNext" hidden>${last ? 'See results' : 'Next question'} →</button></div></div>`;
      const answer = (ok, given) => {
        clearInterval(timer); if ($('#ckF').classList.contains('flipped')) return;
        if (ok) right++;
        $('#ckBack').innerHTML = `<div class="ck-verdict ${ok ? 'good' : 'bad'}">${ok ? 'Correct' : given === null ? "Time's up" : 'Not quite'}</div>
          <p class="ck-ans">Answer: <b>${esc(q.options[q.answer])}</b></p>${!ok && given ? `<p class="mute">You said: ${esc(given)}</p>` : ''}<p class="ck-why">${esc(q.why || '')}</p>`;
        $('#ckF').classList.add('flipped', ok ? 'ok' : 'no');
        const n = $('#ckNext'); n.hidden = false; setTimeout(() => n.focus(), 350);
      };
      if (!typeIt) $('.ck-opts').onclick = e => { const b = e.target.closest('.ck-opt'); if (!b) return; answer(+b.dataset.j === q.answer, q.options[+b.dataset.j]); };
      else { $('#ckIn').focus(); $('#ckForm').onsubmit = e => { e.preventDefault(); const v = $('#ckIn').value; if (!v.trim()) return; answer(typedOk(v, q.options[q.answer]), v); }; }
      if (opt.timed) { const T = 20000, t0 = Date.now(); timer = setInterval(() => { if (!live()) return clearInterval(timer); const f = Math.max(0, 1 - (Date.now() - t0) / T); const b = $('#ckT'); if (b) b.style.width = f * 100 + '%'; if (f <= 0) answer(false, null); }, 100); }
      $('#ckNext').onclick = () => { const f = $('#ckF'); f.classList.add('leave'); setTimeout(() => { k++; k < qs.length ? show() : finish(); }, 260); };
    };
    const finish = () => {
      const all = secStore(), mine = all[C.key] || {}, first = mine[C.i] == null; mine[C.i] = Math.max(mine[C.i] ?? 0, right); all[C.key] = mine; store.set('sec', all);
      const xp = first ? right * 10 + 20 + (right === qs.length ? 10 : 0) : 0;
      if (xp) addXP(xp, `Section ${C.i + 1} complete`);
      app.innerHTML = `<div class="ck-wrap">${backLink}<div class="ck-card ck-done"><div class="ck-score">${right}<small>/${qs.length}</small></div><h2>${right === qs.length ? 'Perfect score' : right >= qs.length * .7 ? 'Nice work' : 'Keep practicing'}</h2>
        <p class="mute">${xp ? `+${xp} XP earned` : 'XP for this section was already earned'}</p>
        <div class="row" style="justify-content:center;gap:12px;margin-top:20px"><button class="btn" id="ckAgain">Try again</button><a class="btn pri" href="#${C.back}">Back to the lesson</a></div></div></div>`;
      $('#ckAgain').onclick = () => setup();
    };
    show();
  };
  setup();
}
function viewLearnCont(id, live) {
  const cont = contById[id]; if (!cont) return go('explore'); PLACE = cont.name;
  const contL = D.list.filter(x => x.cont === cont.name), pool = contL.length > 4 ? contL : D.list;
  const secs = [];
  for (const [grp, items] of cont.info) for (const [t, x] of items) secs.push({ title: `${t}`, html: `<span class="pill">${esc(grp)}</span><div class="md" style="margin-top:12px">${paras(x)}</div>`, qs: () => buildChecks(pick(contL.length ? contL : D.list, 4), pool, grp + ' ' + t, 6) });
  secs.push({ title: `Countries of ${cont.name}`, html: contL.length ? `<div class="list">${contL.map(x => `<a href="#country-${x.cc.toLowerCase()}">${flag(x.cc, 32, 24)}<span>${esc(x.name)}</span><small>${esc(x.cap[0] || '')}</small></a>`).join('')}</div>` : '<p>No countries: Antarctica is governed by the Antarctic Treaty.</p>', qs: () => buildChecks(pick(pool, 5), pool, 'capitals', 7) });
  let extra = 0; while (secs.length < SEC_MIN) { extra++; const sample = pick(pool, 3); secs.push({ title: `Practice round ${extra}`, html: `<div class="list">${sample.map(x => `<a href="#country-${x.cc.toLowerCase()}">${flag(x.cc, 32, 24)}<span>${esc(x.name)}</span><small>${esc(x.cap[0] || '')}</small></a>`).join('')}</div>`, qs: () => buildChecks(sample, pool, 'any', 7) }); }
  sectionPage('k:' + cont.id, `<div class="crumbs"><a href="#explore">Explore</a> › <a href="#continent-${cont.id}">${esc(cont.name)}</a> › Learn in sections</div><div class="row info-head"><span class="dot" style="width:22px;height:22px;background:${cont.color}"></span><div style="flex:1 1 240px"><h1 class="page-h">Learn ${esc(cont.name)}</h1><p class="mute" style="margin:0">${secs.length} sections, each with a short check. Earn XP for every section you finish.</p></div><a class="btn" href="#continent-${cont.id}">Back to ${esc(cont.name)}</a></div>`, secs, live);
}

/* ================= XP, levels, packs, locker ================= */
const RAR = { common: ['Common', '#94a3b8', 50], uncommon: ['Uncommon', '#22c55e', 27], rare: ['Rare', '#3b82f6', 14], epic: ['Epic', '#a855f7', 7], legendary: ['Legendary', '#f59e0b', 2] };
const RORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
let ITEMS = [], IID = {};
function buildItems() { ITEMS = (() => {
  const out = [];
  const add = (type, sub, id, name, rar, extra = {}) => out.push({ id: type + ':' + id, type, sub, name, rar, ...extra });
  // explorer and geographer cards: [id, name, known for, glyph, rarity, hue]
  [['battuta', 'Ibn Battuta', 'Traveled 117,000 km', 'IB', 'epic', 30], ['zhenghe', 'Zheng He', 'Treasure voyages', 'ZH', 'epic', 0], ['polo', 'Marco Polo', 'Silk Road travels', 'MP', 'rare', 40], ['magellan', 'Ferdinand Magellan', 'First circumnavigation', 'FM', 'legendary', 210], ['amundsen', 'Roald Amundsen', 'First to the South Pole', 'RA', 'epic', 195],
   ['tenzing', 'Tenzing Norgay', 'First up Everest', 'TN', 'legendary', 250], ['hillary', 'Edmund Hillary', 'First up Everest', 'EH', 'rare', 230], ['cook', 'James Cook', 'Mapped the Pacific', 'JC', 'rare', 205], ['humboldt', 'Alexander von Humboldt', 'Father of geography', 'AH', 'epic', 140], ['mercator', 'Gerardus Mercator', 'The Mercator map', 'GM', 'uncommon', 60],
   ['eratosthenes', 'Eratosthenes', "Measured Earth's size", 'Er', 'rare', 45], ['ptolemy', 'Ptolemy', 'Geographia', 'Pt', 'common', 35], ['sacagawea', 'Sacagawea', 'Guide across America', 'Sa', 'uncommon', 15], ['henson', 'Matthew Henson', 'Arctic explorer', 'MH', 'uncommon', 185], ['shackleton', 'Ernest Shackleton', 'Endurance expedition', 'ES', 'rare', 215],
   ['bell', 'Gertrude Bell', 'Mapped the Middle East', 'GB', 'uncommon', 330], ['tasman', 'Abel Tasman', 'Reached New Zealand', 'AT', 'common', 170], ['erikson', 'Leif Erikson', 'Reached North America', 'LE', 'common', 100], ['cousteau', 'Jacques Cousteau', 'Explored the oceans', 'JC', 'rare', 190], ['tereshkova', 'Valentina Tereshkova', 'First woman in space', 'VT', 'epic', 270]]
    .forEach(([id, name, f, g, r, h]) => add('card', 'Explorer', id, name, r, { glyph: g, label: f, hue: h }));
  // landmark cards
  [['everest', 'Mount Everest', '8,849 m', 'legendary', 210], ['mariana', 'Mariana Trench', '10,935 m deep', 'legendary', 230], ['nile', 'Nile River', '6,650 km', 'epic', 190], ['amazon', 'Amazon River', '6,400 km', 'epic', 140], ['sahara', 'Sahara Desert', '9,200,000 km²', 'rare', 40],
   ['reef', 'Great Barrier Reef', '2,300 km', 'rare', 175], ['canyon', 'Grand Canyon', '1,857 m deep', 'uncommon', 20], ['victoria', 'Victoria Falls', '108 m', 'uncommon', 200], ['baikal', 'Lake Baikal', '1,642 m deep', 'rare', 220], ['angel', 'Angel Falls', '979 m', 'uncommon', 160],
   ['himalaya', 'Himalayas', '14 peaks over 8,000 m', 'epic', 250], ['andes', 'Andes', '7,000 km long', 'common', 30], ['dead', 'Dead Sea', '−430 m', 'uncommon', 55], ['caspian', 'Caspian Sea', '371,000 km²', 'common', 195], ['antarctica', 'Antarctic Ice Sheet', '4.8 km thick', 'rare', 200], ['kilimanjaro', 'Kilimanjaro', '5,895 m', 'common', 15]]
    .forEach(([id, name, stat, r, h]) => add('card', 'Landmark', id, name, r, { glyph: stat, label: stat, hue: h, eq: 1 }));
  // flag cards
  [['JP', 'common'], ['FR', 'common'], ['BR', 'common'], ['CA', 'common'], ['IT', 'common'], ['DE', 'common'], ['IN', 'uncommon'], ['KE', 'uncommon'], ['NO', 'uncommon'], ['MX', 'uncommon'], ['ZA', 'uncommon'], ['KR', 'uncommon'], ['CH', 'rare'], ['KI', 'rare'], ['LK', 'rare'], ['MZ', 'rare'], ['PG', 'epic'], ['SC', 'epic'], ['BT', 'legendary'], ['NP', 'legendary']]
    .forEach(([cc, r]) => add('card', 'Flag', cc, (D.cc[cc] ? D.cc[cc].name : cc), r, { flag: cc, label: 'Flag', hue: 200 }));
  // avatar frames
  [['copper', 'Copper frame', 'common', '#b45309'], ['silver', 'Silver frame', 'uncommon', '#94a3b8'], ['gold', 'Gold frame', 'rare', '#ca8a04'], ['neon', 'Neon frame', 'rare', '#22d3ee'],
   ['plasma', 'Plasma frame', 'epic', '#f43f5e'], ['aurora', 'Aurora frame', 'epic', '#34d399'], ['prism', 'Prism frame', 'legendary', '#ef4444'], ['mint', 'Mint frame', 'common', '#6ee7b7']]
    .forEach(([id, name, r, bg]) => add('frame', 'Frame', id, name, r, { bg }));
  // accent colors
  [['ocean', 'Ocean accent', 'common', '#0284c7', '#0d9488'], ['grape', 'Grape accent', 'uncommon', '#7c3aed', '#c026d3'], ['ember', 'Ember accent', 'uncommon', '#ea580c', '#dc2626'], ['forest', 'Forest accent', 'common', '#15803d', '#0d9488'], ['rose', 'Rose accent', 'rare', '#e11d48', '#f97316'], ['midnight', 'Midnight accent', 'epic', '#1e3a8a', '#7c3aed'], ['sunburst', 'Sunburst accent', 'legendary', '#d97706', '#db2777']]
    .forEach(([id, name, r, a, b]) => add('accent', 'Accent', id, name, r, { a, b }));
  // titles
  [['wanderer', 'Wanderer', 'common'], ['compass', 'Compass', 'common'], ['navigator', 'Navigator', 'uncommon'], ['pathfinder', 'Pathfinder', 'uncommon'], ['voyager', 'Voyager', 'uncommon'], ['cartographer', 'Cartographer', 'rare'], ['globetrotter', 'Globetrotter', 'rare'], ['summit', 'Summit', 'epic'], ['atlas', 'Atlas', 'epic'], ['polaris', 'Polaris', 'legendary']]
    .forEach(([id, name, r]) => add('title', 'Title', id, name, r));
  return out;
})(); IID = Object.fromEntries(ITEMS.map(i => [i.id, i])); }
const xpTotal = () => store.get('xp', 0);
function levelInfo(xp = xpTotal()) { let lv = 1, need = 100, rem = xp; while (rem >= need) { rem -= need; lv++; need = 100 + 50 * (lv - 1); } return { lv, rem, need }; }
const inv = () => store.get('inv', {});
const eqd = () => store.get('eq', {});
const packsLeft = () => store.get('packs', 0);
function cardArt(it, cls = '') {
  if (!it) return `<div class="cart cart-def ${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg></div>`;
  if (it.flag) return `<div class="cart flagc r-${it.rar} ${cls}">${flag(it.flag, 120, 90)}</div>`;
  return `<div class="cart r-${it.rar} ${it.eq ? 'is-eq' : ''} ${cls}" style="--h:${it.hue}"><b>${esc(it.glyph)}</b></div>`;
}
function itemArt(it) {
  if (it.type === 'card') return `<div class="tcardx r-${it.rar}" style="--h:${it.hue}">${cardArt(it)}<span class="tcx-sub">${esc(it.sub)}</span><b>${esc(it.name)}</b><small>${esc(it.label)}</small></div>`;
  if (it.type === 'frame') return `<div class="tcardx r-${it.rar}"><div class="fprev" style="--fbg:${it.bg}">${cardArt(IID[eqd().pfp])}</div><span class="tcx-sub">Avatar frame</span><b>${esc(it.name)}</b></div>`;
  if (it.type === 'accent') return `<div class="tcardx r-${it.rar}"><div class="aprev" style="background:transparent"></div><span class="tcx-sub">Accent color</span><b>${esc(it.name)}</b></div>`;
  return `<div class="tcardx r-${it.rar}"><div class="tprev">${esc(it.name)}</div><span class="tcx-sub">Title</span><b>${esc(it.name)}</b></div>`;
}
function avatar(size = 36) {
  const e = eqd(), fr = IID[e.frame];
  return `<span class="ava ${fr ? 'has-frame' : ''}" style="--s:${size}px;${fr ? `--fbg:${fr.bg}` : ''}">${cardArt(IID[e.pfp])}</span>`;
}
function applyAccent() { const a = IID[eqd().accent], r = document.documentElement; if (a) { r.style.setProperty('--sea', a.a); r.style.setProperty('--grad2', a.b); } else if (r.dataset.pal === 'custom') applyCustom(store.get('custom', null)); else { r.style.removeProperty('--sea'); r.style.removeProperty('--grad2'); } }
function renderMe() {
  const el = $('#meChip'); if (!el) return; const L = levelInfo(), pk = packsLeft();
  el.innerHTML = `${avatar(30)}<span class="me-t"><b>Level ${L.lv}</b><span class="me-bar"><i style="width:${Math.round(L.rem / L.need * 100)}%"></i></span></span>${pk ? `<span class="me-pk" title="Packs to open">${pk}</span>` : ''}`;
  el.setAttribute('aria-label', `Level ${L.lv}, ${L.rem} of ${L.need} XP${pk ? `, ${pk} packs to open` : ''}. Open your locker`);
  applyAccent();
}
function levelCard() { const L = levelInfo(), pk = packsLeft(); return `<a class="card qa tilt lvcard" href="#locker"><span class="pill">Level ${L.lv}</span><b>${pk ? `${pk} pack${pk > 1 ? 's' : ''} to open` : 'Your locker'}</b><small>${L.rem} / ${L.need} XP to level ${L.lv + 1}</small><div class="meter"><i style="width:${Math.round(L.rem / L.need * 100)}%"></i></div></a>`; }
function xpPop(n, why) { const d = document.createElement('div'); d.className = 'xppop'; d.innerHTML = `<b>+${n} XP</b><span>${esc(why)}</span>`; document.body.appendChild(d); requestAnimationFrame(() => d.classList.add('show')); setTimeout(() => { d.classList.remove('show'); setTimeout(() => d.remove(), 400); }, 2200); }
function addXP(n, why) {
  const before = levelInfo().lv; store.set('xp', xpTotal() + n); const after = levelInfo().lv;
  xpPop(n, why);
  if (after > before) { store.set('packs', packsLeft() + (after - before)); setTimeout(() => levelUpModal(after), 900); }
  renderMe();
}
function levelUpModal(lv) {
  modal(`<div class="lvup"><span class="lvup-n">${lv}</span><h2>Level ${lv}</h2><p class="mute">You earned a pack. Open it now or keep it for later in your locker.</p><div class="row" style="justify-content:center;margin-top:16px"><button class="btn" data-close>Later</button><button class="btn pri" id="lvopen">Open pack</button></div></div>`, c => { $('#lvopen').onclick = () => { c(); openPack(); }; });
}
function rollItem() {
  const tot = RORDER.reduce((a, r) => a + RAR[r][2], 0); let x = Math.random() * tot, rar = 'common';
  for (const r of RORDER) { x -= RAR[r][2]; if (x <= 0) { rar = r; break; } }
  const pool = ITEMS.filter(i => i.rar === rar); return pool[Math.floor(Math.random() * pool.length)];
}
function equip(it) { const e = eqd(); const slot = { card: 'pfp', frame: 'frame', accent: 'accent', title: 'title' }[it.type]; e[slot] = it.id; store.set('eq', e); renderMe(); }
function openPack() {
  if (packsLeft() < 1) { toast('No packs to open. Finish section checks to level up.'); return; }
  store.set('packs', packsLeft() - 1);
  const it = rollItem(), have = inv(), dup = !!have[it.id];
  have[it.id] = (have[it.id] || 0) + 1; store.set('inv', have);
  const [rname, rcol] = RAR[it.rar];
  const ov = document.createElement('div'); ov.className = 'pk-ov'; ov.style.setProperty('--rc', rcol);
  ov.innerHTML = `<div class="pk-stage"><div class="pk-rays"></div><button class="pk" type="button" aria-label="Open pack"><span class="pk-foil"></span><span class="pk-logo">geography<span>factbook</span></span><span class="pk-name">Atlas pack</span><span class="pk-tap">Tap to open</span></button><div class="pk-card" hidden>${itemArt(it)}</div><div class="pk-info" hidden><span class="pk-r">${rname}</span><h2>${esc(it.name)}</h2><p class="mute">${dup ? 'Duplicate: +20 XP instead.' : it.type === 'card' ? 'New card. Use it as your profile picture.' : 'New item for your locker.'}</p><div class="row" style="justify-content:center"><button class="btn" id="pkdone">Done</button>${!dup ? '<button class="btn" id="pkeq">Equip</button>' : ''}${packsLeft() ? `<button class="btn pri" id="pkmore">Open another (${packsLeft()})</button>` : ''}</div></div></div>`;
  document.body.appendChild(ov); requestAnimationFrame(() => ov.classList.add('show'));
  const close = () => { ov.classList.remove('show'); setTimeout(() => ov.remove(), 300); renderMe(); if (__nav.page() === 'locker') route(); };
  const reveal = () => {
    const pk = $('.pk', ov); if (pk.classList.contains('go')) return; pk.classList.add('go');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => { ov.classList.add('flash', 'r-' + it.rar); pk.hidden = true; $('.pk-card', ov).hidden = false; setTimeout(() => { $('.pk-info', ov).hidden = false; $('#pkdone').focus(); }, reduce ? 0 : 500); if (dup) store.set('xp', xpTotal() + 20); }, reduce ? 50 : 1500);
  };
  $('.pk', ov).onclick = reveal; setTimeout(() => $('.pk', ov).focus(), 50);
  ov.addEventListener('click', e => { if (e.target.id === 'pkdone') close(); if (e.target.id === 'pkeq') { equip(it); toast('Equipped ' + it.name); close(); } if (e.target.id === 'pkmore') { ov.remove(); renderMe(); openPack(); } });
  const key = e => { if (e.key === 'Escape' && $('.pk-info', ov) && !$('.pk-info', ov).hidden) { close(); document.removeEventListener('keydown', key); } }; document.addEventListener('keydown', key);
}
function viewLocker(live) {
  const L = levelInfo(), have = inv(), e = eqd(), tab = store.get('lockTab', 'card');
  const tabs = [['card', 'Cards'], ['frame', 'Frames'], ['accent', 'Accents'], ['title', 'Titles']];
  const list = ITEMS.filter(i => i.type === tab).sort((a, b) => RORDER.indexOf(a.rar) - RORDER.indexOf(b.rar));
  const owned = ITEMS.filter(i => have[i.id]).length;
  const slot = { card: 'pfp', frame: 'frame', accent: 'accent', title: 'title' }[tab];
  app.innerHTML = `<div class="crumbs"><a href="#home">Home</a> › Locker</div>
  <section class="prof card"><div class="prof-a">${avatar(96)}</div><div class="prof-t"><small>${IID[e.title] ? esc(IID[e.title].name) : 'No title yet'}</small><h1 class="page-h" style="margin:0">Level ${L.lv}</h1><div class="meter xpm"><i style="width:${Math.round(L.rem / L.need * 100)}%"></i></div><span class="mute small">${L.rem} / ${L.need} XP to level ${L.lv + 1} · ${xpTotal()} XP total · ${owned} of ${ITEMS.length} items collected</span></div>
    <button class="btn pri" id="lkopen" ${packsLeft() ? '' : 'disabled'}>${packsLeft() ? `Open pack (${packsLeft()})` : 'No packs yet'}</button></section>
  <p class="mute small" style="margin:16px 0">Earn XP by finishing section checks on any country or continent (Learn in sections): 10 XP per correct answer, 20 XP for finishing, 10 more for a perfect score. Study games give 3 XP per correct answer. Every level gives one pack. Rarities: ${RORDER.map(r => `<span class="rtag" style="--rc:${RAR[r][1]}">${RAR[r][0]}</span>`).join(' ')}</p>
  <div class="tabbar">${tabs.map(([k, n]) => `<button class="chip ${k === tab ? 'on' : ''}" data-tab="${k}">${n} <span class="mute">${ITEMS.filter(i => i.type === k && have[i.id]).length}/${ITEMS.filter(i => i.type === k).length}</span></button>`).join('')}</div>
  <div class="locker">${tab !== 'card' ? `<button class="litem ${e[slot] ? '' : 'on'}" data-none="1"><div class="tcardx"><div class="tprev">None</div><span class="tcx-sub">Default</span><b>No ${tabs.find(t => t[0] === tab)[1].toLowerCase().slice(0, -1)}</b></div></button>` : `<button class="litem ${e.pfp ? '' : 'on'}" data-none="1"><div class="tcardx">${cardArt(null)}<span class="tcx-sub">Default</span><b>geographyfactbook</b></div></button>`}
    ${list.map(i => have[i.id] ? `<button class="litem ${e[slot] === i.id ? 'on' : ''}" data-id="${i.id}" title="${esc(i.name)} · ${RAR[i.rar][0]}">${itemArt(i)}${have[i.id] > 1 ? `<span class="lx">×${have[i.id]}</span>` : ''}${e[slot] === i.id ? '<span class="leq">Equipped</span>' : ''}</button>` : `<div class="litem locked r-${i.rar}"><div class="tcardx"><div class="lq">?</div><span class="tcx-sub">${RAR[i.rar][0]}</span><b>Not found yet</b></div></div>`).join('')}</div>`;
  $$('[data-tab]').forEach(b => b.onclick = () => { store.set('lockTab', b.dataset.tab); route(); });
  $$('[data-id]').forEach(b => b.onclick = () => { equip(IID[b.dataset.id]); route(); });
  $$('[data-none]').forEach(b => b.onclick = () => { const x = eqd(); delete x[slot]; store.set('eq', x); renderMe(); route(); });
  $('#lkopen').onclick = openPack;
}

/* ================= DECKS ================= */
const decks = () => store.get('decks', []);
const saveDecks = d => store.set('decks', d);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function modal(html, bind) {
  const m = $('#modal'); const mc = $('#modalc'); mc.classList.remove('wide'); mc.onclick = null; mc.innerHTML = html; m.classList.add('show');
  const close = () => m.classList.remove('show');
  m.onclick = e => { if (e.target === m || e.target.closest('[data-close]')) close(); };
  bind && bind(close); $('#modalc :is(input[type=text],input[type=search])')?.focus({ preventScroll: true }); mc.scrollTop = 0;
}
function saveDeckModal(ccs, kinds, regs = []) {
  const eid = store.get('editDeck', null), dl = decks(), ex = eid && dl.find(y => y.id === eid);
  if (ex) { ex.ccs = ccs; ex.kinds = kinds; ex.regs = regs; saveDecks(dl); store.set('editDeck', null); toast('Deck updated'); return go('deck-' + eid); }
  const guess = !ccs.length && regs.length ? 'Regions of ' + [...new Set(regs.map(r => D.cc[r.split(':')[0]]?.name))].slice(0, 2).join(' & ') : ccs.length === 1 ? D.cc[ccs[0]].name : (() => { const cs = [...new Set(ccs.map(c => D.cc[c].cont))]; return cs.length === 1 ? cs[0] : 'World'; })() + ' – ' + kinds.map(k => kindName[k].split(' to ').pop()).slice(0, 2).join(' & ');
  modal(`<h2>Save as a deck</h2><p class="mute">This deck rebuilds itself from the atlas data, so it always stays up to date.</p><label class="f" for="dn">Deck name</label><input type="text" id="dn" value="${esc(guess)}"><div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn pri" id="dsave">Save deck</button></div>`, close => {
    $('#dsave').onclick = () => { const d = decks(); const id = newId(); d.unshift({ id, type: 'auto', name: $('#dn').value.trim() || guess, ccs, kinds, regs, made: Date.now() }); saveDecks(d); close(); toast('Deck saved'); go('deck-' + id); };
  });
}
function addToDeckModal(ccs) {
  const auto = decks().filter(d => d.type === 'auto');
  modal(`<h2>Add to a deck</h2>${auto.length ? `<div class="list" style="grid-template-columns:1fr;margin:12px 0">${auto.map(d => `<a href="#" data-d="${d.id}"><span>${esc(d.name)}</span><small>${d.ccs.length} places</small></a>`).join('')}</div>` : '<p class="mute">You have no atlas decks yet.</p>'}
  <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn pri" id="newd">New deck</button></div>`, close => {
    $('#modalc').addEventListener('click', e => { const a = e.target.closest('[data-d]'); if (!a) return; e.preventDefault(); const d = decks(); const x = d.find(y => y.id === a.dataset.d); ccs.forEach(c => { if (!x.ccs.includes(c)) x.ccs.push(c); }); saveDecks(d); close(); toast('Added to ' + x.name); });
    $('#newd').onclick = () => { close(); saveDeckModal(ccs, store.get('kinds', ['cap', 'flag', 'map'])); };
  });
}
/* 100 ready-made decks built from the atlas data */
const PCATS = [['world', 'World'], ['cont', 'Continents'], ['reg', 'Regions'], ['theme', 'Themes'], ['states', 'States & provinces']];
const PRESETS = (() => {
  const out = [], P = (id, cat, name, desc, ccs, kinds, regs) => out.push({ id, cat, name, desc, ccs, kinds, regs });
  const sov = c => c.ind || c.un;
  const pick = f => () => D.list.filter(c => sov(c) && f(c)).map(c => c.cc);
  const all = pick(() => true);
  const KN = { cap: 'capitals', capr: 'capital → country', flag: 'flags', map: 'map', cur: 'currencies', lang: 'languages', hi: 'highest points', region: 'world regions', border: 'neighbors' };
  // World
  P('w-cap', 'world', 'World capitals', 'The capital city of every country.', all, ['cap']);
  P('w-capr', 'world', 'Capitals to countries', 'Given a capital, name its country.', all, ['capr']);
  P('w-flag', 'world', 'Flags of the world', 'Every country’s flag.', all, ['flag']);
  P('w-map', 'world', 'World map', 'Find every country on the world map.', all, ['map']);
  P('w-cur', 'world', 'World currencies', 'The money used in every country.', all, ['cur']);
  P('w-lang', 'world', 'World languages', 'The main languages of every country.', all, ['lang']);
  P('w-hi', 'world', 'Highest points of the world', 'The tallest mountain in every country.', all, ['hi']);
  P('w-reg', 'world', 'World regions', 'Which part of the world each country is in.', all, ['region']);
  P('w-bor', 'world', 'Neighbors of the world', 'Which countries share a land border.', all, ['border']);
  P('w-ess', 'world', 'World essentials', 'Capitals, flags and map locations for every country.', all, ['cap', 'flag', 'map']);
  // Continents: 6 continents × 7 decks
  for (const ct of ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania']) {
    const f = pick(c => c.cont === ct), s = cslug(ct);
    P(`c-${s}-ess`, 'cont', `${ct} essentials`, `Capitals, flags and map locations across ${ct}.`, f, ['cap', 'flag', 'map']);
    P(`c-${s}-cap`, 'cont', `Capitals of ${ct}`, `Every capital city in ${ct}.`, f, ['cap', 'capr']);
    P(`c-${s}-flag`, 'cont', `Flags of ${ct}`, `Every flag in ${ct}.`, f, ['flag']);
    P(`c-${s}-map`, 'cont', `Map of ${ct}`, `Find each country of ${ct} on the map.`, f, ['map']);
    P(`c-${s}-cur`, 'cont', `Currencies of ${ct}`, `The money used across ${ct}.`, f, ['cur']);
    P(`c-${s}-lang`, 'cont', `Languages of ${ct}`, `The main languages spoken across ${ct}.`, f, ['lang']);
    P(`c-${s}-hi`, 'cont', `Highest points of ${ct}`, `The tallest mountain in each country of ${ct}.`, f, ['hi']);
  }
  // Regions: capitals and flags of each world region, territories included
  const RG = ['Northern Europe', 'Western Europe', 'Central Europe', 'Southern Europe', 'Eastern Europe', 'Southeast Europe', 'Western Asia', 'Central Asia', 'Southern Asia', 'Eastern Asia', 'South-Eastern Asia', 'Northern Africa', 'Western Africa', 'Middle Africa', 'Eastern Africa', 'Southern Africa', 'North America', 'Central America', 'Caribbean', 'South America', 'Australia and New Zealand', 'Melanesia', 'Micronesia', 'Polynesia'];
  for (const r of RG) P('r-' + cslug(r), 'reg', r === 'Western Asia' ? 'Western Asia and the Middle East' : r, `Capitals, flags and map locations of ${r}.`, () => D.list.filter(c => c.sub === r).map(c => c.cc), ['cap', 'flag', 'map']);
  // Themes
  const set = s => () => s.split(' ').filter(cc => D.cc[cc]);
  const top = (key, n, desc) => () => D.list.filter(c => sov(c) && c[key]).sort((a, b) => desc ? b[key] - a[key] : a[key] - b[key]).slice(0, n).map(c => c.cc);
  const speaks = l => pick(c => c.lang.includes(l));
  P('t-g7', 'theme', 'G7 countries', 'The seven large economies of the G7.', set('CA FR DE IT JP GB US'), ['cap', 'flag', 'map', 'cur']);
  P('t-g20', 'theme', 'G20 countries', 'The 19 countries of the G20.', set('AR AU BR CA CN FR DE IN ID IT JP KR MX RU SA ZA TR GB US'), ['cap', 'flag', 'map']);
  P('t-eu', 'theme', 'European Union', 'The 27 member countries of the EU.', set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'), ['cap', 'flag', 'map']);
  P('t-nordic', 'theme', 'Nordic countries', 'Denmark, Finland, Iceland, Norway and Sweden.', set('DK FI IS NO SE'), ['cap', 'flag', 'map', 'cur', 'lang', 'hi']);
  P('t-micro', 'theme', 'Microstates', 'Europe’s tiny countries.', set('AD LI MC SM VA MT LU'), ['cap', 'flag', 'map']);
  P('t-land', 'theme', 'Landlocked countries', 'Countries with no coastline.', pick(c => c.land), ['cap', 'flag', 'map', 'border']);
  P('t-big', 'theme', '25 largest countries', 'The biggest countries by area.', top('area', 25, true), ['cap', 'flag', 'map']);
  P('t-pop', 'theme', '25 most populated countries', 'Where most people live.', top('pop', 25, true), ['cap', 'flag', 'map']);
  P('t-small', 'theme', '25 smallest countries', 'The tiniest countries by area.', top('area', 25, false), ['cap', 'flag', 'map']);
  P('t-stan', 'theme', 'The “-stan” countries', 'From Afghanistan to Uzbekistan.', pick(c => /stan$/.test(c.name)), ['cap', 'flag', 'map']);
  P('t-euro', 'theme', 'Countries that use the euro', 'Every country whose money is the euro.', pick(c => c.cur.some(x => /^Euro\b/.test(x))), ['cap', 'flag', 'map']);
  P('t-en', 'theme', 'English-speaking countries', 'Countries where English is a main language.', speaks('English'), ['cap', 'flag', 'map']);
  P('t-es', 'theme', 'Spanish-speaking countries', 'Countries where Spanish is a main language.', speaks('Spanish'), ['cap', 'flag', 'map']);
  P('t-fr', 'theme', 'French-speaking countries', 'Countries where French is a main language.', speaks('French'), ['cap', 'flag', 'map']);
  P('t-ar', 'theme', 'Arabic-speaking countries', 'Countries where Arabic is a main language.', speaks('Arabic'), ['cap', 'flag', 'map']);
  P('t-pt', 'theme', 'Portuguese-speaking countries', 'Countries where Portuguese is a main language.', speaks('Portuguese'), ['cap', 'flag', 'map']);
  // States and provinces: find each one on its country's map
  const ST = [['US', 'US states', 'All 50 states of the United States.', s => s[1].length === 2 && !['AS', 'GU', 'MP', 'PR', 'UM', 'VI', 'DC'].includes(s[1])], ['CA', 'Canadian provinces and territories', 'Canada’s 13 provinces and territories.'], ['MX', 'Mexican states', 'Mexico’s 32 states.'], ['BR', 'Brazilian states', 'Brazil’s 27 states.'], ['AU', 'Australian states and territories', 'Australia’s states and territories.'], ['IN', 'Indian states and territories', 'India’s states and union territories.'], ['CN', 'Chinese provinces', 'China’s provinces and regions.'], ['DE', 'German states', 'Germany’s 16 states.']];
  for (const [cc, name, desc, f] of ST) P('s-' + cc.toLowerCase(), 'states', name, desc + ' Find each one on the map.', () => [], ['rloc'], async () => { await loadDeep(D.cc[cc].cont); return (D.deep[cc]?.states || []).filter(s => !f || f(s)).map(s => cc + ':' + s[1]); });
  for (const p of out) p.kn = p.kinds.map(k => k === 'rloc' ? 'map' : KN[k]).join(', ');
  return out;
})();
function presetDeck(p, regs) { return { id: newId(), type: 'auto', preset: p.id, name: p.name, ccs: p.ccs(), kinds: p.kinds, regs: regs || [], made: Date.now() }; }
async function addPreset(p) { const regs = p.regs ? await p.regs() : []; const d = decks(); const x = presetDeck(p, regs); d.unshift(x); saveDecks(d); return x; }

async function deckCards(d) {
  if (d.type === 'custom') return d.cards.map(c => ({ id: 'u:' + d.id + ':' + c.id, q: c.f, a: c.b }));
  const rg = d.regs || [];
  if (d.kinds.includes('state') || rg.length) await Promise.all([...new Set([...(d.kinds.includes('state') ? d.ccs : []), ...rg.map(r => r.split(':')[0])].map(cc => D.cc[cc]?.cont).filter(Boolean))].map(loadDeep));
  if (d.kinds.includes('map')) await load50();
  return genCards(d.ccs, d.kinds, rg);
}
async function viewCards(live) {
  const L = decks(); const p = progress();
  app.innerHTML = `<div class="row" style="justify-content:space-between"><div><h1>Flashcards</h1><p class="mute" style="font-size:18px">${p.reviewed ? `${p.streak} day streak · ${p.mastered} mastered · ${p.due} due today` : 'Pick from 100 ready-made decks or write your own.'}</p></div>
  <div class="row"><button class="btn" id="newc">Write my own deck</button></div></div>
  <section class="sec"><h2 style="margin-bottom:16px">My decks</h2><div class="grid" id="dl">${L.length ? '<div class="spin"></div>' : '<div class="card empty" style="grid-column:1/-1">No decks yet. Add a ready-made one below or write your own.</div>'}</div></section>
  <section class="sec" id="ready"><div class="row" style="justify-content:space-between;align-items:baseline"><h2 style="margin:0">Ready-made decks</h2><span class="mute small">${PRESETS.length} decks built from the atlas</span></div>
    <div class="pfilter"><div class="srch"><input type="search" id="pq" placeholder="Search decks" aria-label="Search ready-made decks"></div><div class="row" id="pcats" role="tablist">${[['all', 'All'], ...PCATS].map(([k, n]) => `<button class="chip ${k === 'all' ? 'on' : ''}" data-pc="${k}" role="tab">${esc(n)} <span class="mute">${k === 'all' ? PRESETS.length : PRESETS.filter(p => p.cat === k).length}</span></button>`).join('')}</div></div>
    <div class="pgrid" id="pg"></div></section>`;
  let pcat = 'all';
  const drawP = () => {
    const q = norm($('#pq').value.trim()), mine = new Map(decks().filter(d => d.preset).map(d => [d.preset, d.id]));
    const list = PRESETS.filter(p => (pcat === 'all' || p.cat === pcat) && (!q || norm(p.name + ' ' + p.desc + ' ' + p.kn).includes(q)));
    $('#pg').innerHTML = list.length ? list.map(p => { const n = p.cat === 'states' ? 0 : p.ccs().length, have = mine.get(p.id); return `<div class="pdeck"><span class="pcat">${esc(PCATS.find(c => c[0] === p.cat)[1])}</span><b>${esc(p.name)}</b><span class="mute small">${esc(p.desc)}</span><span class="pmeta">${n ? n + ' places · ' : ''}${esc(p.kn)}</span><div class="row">${have ? `<a class="btn sm" href="#deck-${have}">Added · Open</a>` : `<button class="btn sm sea" data-add="${p.id}">Add deck</button>`}<button class="btn sm" data-go="${p.id}">Study now</button></div></div>`; }).join('') : '<div class="card empty">No decks match. Try a shorter word.</div>';
  };
  drawP();
  $('#pq').oninput = drawP;
  $('#pcats').onclick = e => { const b = e.target.closest('[data-pc]'); if (!b) return; pcat = b.dataset.pc; $$('#pcats .chip').forEach(x => x.classList.toggle('on', x === b)); drawP(); };
  $('#pg').onclick = async e => {
    const b = e.target.closest('[data-add],[data-go]'); if (!b) return; const p = PRESETS.find(x => x.id === (b.dataset.add || b.dataset.go)); b.disabled = true;
    let d = decks().find(x => x.preset === p.id) || await addPreset(p); if (!live()) return;
    if (b.dataset.add) { toast('Added ' + p.name); viewCards(live); return; }
    startSession('flash', d.ccs || [], d.kinds || [], d, 20, { regs: d.regs || [] });
  };
  $('#newc').onclick = () => modal(`<h2>New deck</h2><label class="f" for="dn">Deck name</label><input type="text" id="dn" placeholder="Deck name"><div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn pri" id="dsave">Create</button></div>`, close => {
    $('#dsave').onclick = () => { const n = $('#dn').value.trim(); if (!n) return $('#dn').focus(); const d = decks(); const id = newId(); d.unshift({ id, type: 'custom', name: n, cards: [], made: Date.now() }); saveDecks(d); close(); go('deck-' + id); };
  });
  if (!L.length) return;
  const rows = await Promise.all(L.map(async d => [d, deckStats(await deckCards(d))]));
  if (!live()) return;
  $('#dl').innerHTML = rows.map(([d, st]) => `<div class="card deck"><div class="row" style="justify-content:space-between"><h3><a href="#deck-${d.id}" style="color:inherit;text-decoration:none">${esc(d.name)}</a></h3><span class="small mute">${d.type === 'custom' ? 'My cards' : 'Atlas'}</span></div>
    <div class="meta"><span>${st.total} cards</span><span>${st.due} to study</span><span>${st.mastered} mastered</span></div><div class="meter"><i style="width:${st.total ? st.mastered / st.total * 100 : 0}%"></i></div>
    <div class="row"><button class="btn sm sea" data-s="${d.id}" ${st.total ? '' : 'disabled'}>Study</button><button class="btn sm" data-qz="${d.id}" ${st.total >= 4 ? '' : 'disabled'}>Quiz</button><a class="btn sm" href="#deck-${d.id}">Open</a></div></div>`).join('');
  $('#dl').onclick = e => { const b = e.target.closest('[data-s],[data-qz]'); if (!b) return; const d = decks().find(x => x.id === (b.dataset.s || b.dataset.qz)); startSession(b.dataset.s ? 'flash' : 'game', d.ccs || [], d.kinds || [], d, 20, { regs: d.regs || [] }); };
}
async function viewDeck(id, live) {
  const all = decks(); const d = all.find(x => x.id === id); if (!d) return go('cards');
  const cards = await deckCards(d); if (!live()) return;
  const st = deckStats(cards);
  app.innerHTML = `<div class="crumbs"><a href="#cards">Flashcards</a> › ${esc(d.name)}</div>
  <div class="row" style="justify-content:space-between"><div><h1 id="dname">${esc(d.name)}</h1><p class="mute">${st.total} cards · ${st.due} to study · ${st.mastered} mastered ${d.type === 'auto' ? '· builds itself from the atlas' : ''}</p></div>
  <div class="row"><button class="btn sea" id="ds" ${st.total ? '' : 'disabled'}>Study flashcards</button><button class="btn pri" id="dq" ${st.total >= 4 ? '' : 'disabled'}>Quiz</button>${d.type === 'auto' ? '<button class="btn" id="dl">Learn</button>' : ''}</div></div>
  <div class="row" style="margin:8px 0 20px"><button class="btn sm" id="ren">Rename</button>${d.type === 'auto' ? '<button class="btn sm" id="edit">Change places &amp; card types</button>' : ''}<button class="btn sm" id="del">Delete deck</button></div>
  ${d.type === 'custom' ? `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))">
    <div class="card"><h3>Add a card</h3><form id="addf"><label class="f" for="cf1">Front (question)</label><input type="text" id="cf1" placeholder="Question"><label class="f" for="cf2">Back (answer)</label><input type="text" id="cf2" placeholder="Answer"><button class="btn pri" style="margin-top:12px">Add card</button></form>
      <details style="margin-top:16px"><summary class="small" style="cursor:pointer;font-weight:600">Paste many at once</summary><p class="mute small">One card per line: <code>front - back</code></p><textarea id="bulk" placeholder="Question - answer"></textarea><button class="btn sm" id="bulkb" style="margin-top:8px">Add all</button></details></div>
    <div class="card"><h3>Need ideas?</h3><p class="mute small">Ready-made decks cover capitals, flags, maps, currencies, languages and more for every country, continent and region.</p><a class="btn" href="#cards" style="margin-top:8px">Browse 100 ready-made decks</a></div></div>
  <h2 style="margin:28px 0 12px">Cards (${d.cards.length})</h2><div class="cardlist" id="cl">${d.cards.map(c => `<div class="ci"><div><b>${esc(c.f)}</b></div><div class="mute">${esc(c.b)}</div><button class="btn sm" data-x="${c.id}" aria-label="Delete card"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`).join('') || '<div class="empty">No cards yet.</div>'}</div>`
  : `<h2 style="margin:8px 0 12px">Preview</h2><div class="cardlist">${cards.slice(0, 60).map(c => `<div class="ci"><div>${c.cc ? flag(c.cc, 24, 18) : ''} <b>${esc(c.fr.t === 'flag' ? 'Flag of ?' : c.fr.t === 'map' ? 'Highlighted on map: ?' : c.fr.t === 'rmap' ? 'Marked on map: ?' : c.q)}</b></div><div class="mute">${esc(c.a)}</div><span class="small mute">${esc(kindName[c.kind] || '')}</span></div>`).join('')}</div>${cards.length > 60 ? `<p class="mute small">…and ${cards.length - 60} more.</p>` : ''}`}`;
  const upd = f => { const a = decks(); const x = a.find(y => y.id === id); f(x); saveDecks(a); };
  $('#ds').onclick = () => startSession('flash', d.ccs || [], d.kinds || [], d, 20, { regs: d.regs || [] });
  $('#dq').onclick = () => startSession('game', d.ccs || [], d.kinds || [], d, 20, { regs: d.regs || [] });
  if ($('#dl')) $('#dl').onclick = () => startSession('learn', d.ccs, d.kinds, d, 0);
  $('#ren').onclick = () => modal(`<h2>Rename deck</h2><input type="text" id="rn" value="${esc(d.name)}"><div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn pri" id="rs">Save</button></div>`, close => { $('#rs').onclick = () => { upd(x => x.name = $('#rn').value.trim() || x.name); close(); route(); }; });
  $('#del').onclick = () => modal(`<h2>Delete “${esc(d.name)}”?</h2><p class="mute">Its cards and progress for this deck will be removed.</p><div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn" data-close>Keep it</button><button class="btn pri" id="dy">Delete</button></div>`, close => { $('#dy').onclick = () => { saveDecks(decks().filter(x => x.id !== id)); close(); go('cards'); }; });
  if ($('#edit')) $('#edit').onclick = () => { store.set('sel', { ccs: d.ccs, regs: d.regs || [] }); store.set('kinds', d.kinds); store.set('editDeck', id); go('study-custom'); };
  if (d.type !== 'custom') return;
  const add = list => { upd(x => list.forEach(([f, b]) => x.cards.push({ id: newId(), f, b }))); route(); };
  $('#addf').onsubmit = e => { e.preventDefault(); const f = $('#cf1').value.trim(), b = $('#cf2').value.trim(); if (!f || !b) return toast('Fill in both sides'); add([[f, b]]); };
  $('#bulkb').onclick = () => { const L = $('#bulk').value.split('\n').map(l => l.split(/\s+[-–—:]\s+|\t/)).filter(p => p.length >= 2 && p[0].trim() && p[1].trim()).map(p => [p[0].trim(), p.slice(1).join(' - ').trim()]); if (!L.length) return toast('Use one "front - back" per line'); add(L); toast(`Added ${L.length} cards`); };
  $('#cl').onclick = e => { const b = e.target.closest('[data-x]'); if (b) { upd(x => x.cards = x.cards.filter(c => c.id !== b.dataset.x)); route(); } };

}


/* ================= SOURCES ================= */
const FB_SLUG = { KR: 'korea-south', KP: 'korea-north', CD: 'congo-democratic-republic-of-the', CG: 'congo-republic-of-the', BS: 'bahamas-the', GM: 'gambia-the', FM: 'micronesia-federated-states-of', MM: 'burma', CV: 'cabo-verde', CZ: 'czechia', SZ: 'eswatini', TL: 'timor-leste', TR: 'turkey-turkiye', CI: 'cote-divoire', VA: 'holy-see-vatican-city', US: 'united-states', GB: 'united-kingdom', VI: 'virgin-islands', VG: 'british-virgin-islands', FK: 'falkland-islands-islas-malvinas', MO: 'macau', PS: 'west-bank', MK: 'north-macedonia', RU: 'russia', VN: 'vietnam', LA: 'laos', SY: 'syria', IR: 'iran', BN: 'brunei', BO: 'bolivia', VE: 'venezuela', TZ: 'tanzania', MD: 'moldova', ST: 'sao-tome-and-principe', CW: 'curacao', BL: 'saint-barthelemy', RE: 'reunion', AX: 'aland-islands', PN: 'pitcairn-islands', SH: 'saint-helena-ascension-and-tristan-da-cunha', HM: 'heard-island-and-mcdonald-islands', SJ: 'svalbard', UM: 'united-states-pacific-island-wildlife-refuges', XK: 'kosovo' };
const slugify = s => norm(s).replace(/['’.,()]/g, '').replace(/&/g, 'and').replace(/\s+/g, '-');
const wiki = t => 'https://en.wikipedia.org/wiki/' + encodeURIComponent(t.replace(/ /g, '_'));
const wikiSearch = t => 'https://en.wikipedia.org/w/index.php?search=' + encodeURIComponent(t);
const brit = t => 'https://www.britannica.com/search?query=' + encodeURIComponent(t);
function sourcesFor(kind, o) {
  let L = [];
  if (kind === 'country') L = [['CIA World Factbook', `https://www.cia.gov/the-world-factbook/countries/${FB_SLUG[o.cc] || slugify(o.name)}/`, 'Official US government reference – most facts and figures on this page'], ['Wikipedia', wiki(o.name), 'Free encyclopedia with sources for every claim'], ['Britannica', brit(o.name), 'Encyclopaedia written by experts'], ['World Bank data', `https://data.worldbank.org/country/${o.c3.toLowerCase()}`, 'Population, economy and development statistics'], ['Natural Earth', 'https://www.naturalearthdata.com/', 'Map borders used on this site']];
  if (kind === 'continent') L = [['Wikipedia', wiki(o.name === 'Oceania' ? 'Oceania' : o.name), 'Overview with sources'], ['Britannica', brit(o.name), 'Expert-written encyclopaedia'], ['National Geographic Education', 'https://education.nationalgeographic.org/resource/continent/', 'What continents are and how they formed'], ['CIA World Factbook', 'https://www.cia.gov/the-world-factbook/', 'Country-by-country facts']];
  if (kind === 'ocean') L = [['CIA World Factbook', `https://www.cia.gov/the-world-factbook/oceans/${slugify(o.name)}/`, 'Source of the facts on this page'], ['NOAA Ocean Service', 'https://oceanservice.noaa.gov/facts/', 'US government ocean facts'], ['Wikipedia', wiki(o.name), 'Overview with sources']];
  if (kind === 'place') L = [['Wikipedia', wikiSearch(o.name + (o.ctx ? ' ' + o.ctx : '')), 'Search for this place'], ['GeoNames', `https://www.geonames.org/search.html?q=${encodeURIComponent(o.name)}${o.cc ? '&country=' + o.cc : ''}`, 'Source of city population and coordinates'], ['Britannica', brit(o.name), 'Expert-written encyclopaedia']];
  return `<div class="sources"><h3>Sources &amp; further reading</h3><p class="mute small">${kind === 'place' ? 'Population and location come from GeoNames. Use these sources to read more.' : 'Facts on this page come from the sources below. Each link opens in a new tab.'}</p><ul>${L.map(([n, u, d]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a><span>${esc(d)}</span></li>`).join('')}</ul></div>`;
}

/* ================= GLOSSARY TERMS ================= */
const GL = (window.GLOSSARY || []).map(g => ({ ...g, re: new RegExp(`\\b(${g.t.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})\\b`, 'i') }));
const GL_ALL = GL.length ? new RegExp(`\\b(${GL.flatMap(g => g.t).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})\\b`, 'gi') : null;
let PLACE = '';
function linkTerms(root, place) {
  if (!GL_ALL || !root) return; PLACE = place || PLACE;
  for (const box of root.querySelectorAll('.md:not([data-gl])')) {
    box.dataset.gl = 1; box.dataset.place = place || '';
    const used = new Set();
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (node.parentElement.closest('button,a,mark.term')) continue;
      const txt = node.nodeValue; GL_ALL.lastIndex = 0; let m, last = 0, frag = null;
      while ((m = GL_ALL.exec(txt))) {
        const g = GL.find(x => x.re.test(m[0])); if (!g || used.has(g.t[0])) continue; used.add(g.t[0]);
        frag = frag || document.createDocumentFragment();
        frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
        const b = document.createElement('button'); b.type = 'button'; b.className = 'term'; b.dataset.term = g.t[0]; b.textContent = m[0]; frag.appendChild(b); last = m.index + m[0].length;
      }
      if (frag) { frag.appendChild(document.createTextNode(txt.slice(last))); node.replaceWith(frag); }
    }
  }
}
function termPop(btn) {
  closeTerm();
  const g = GL.find(x => x.t[0] === btn.dataset.term); if (!g) return;
  const box = btn.closest('.md'); const place = box?.dataset.place || PLACE || 'this place';
  const sent = (box?.textContent || '').split(/(?<=[.;!?\n])\s+/).find(x => x.toLowerCase().includes(btn.textContent.toLowerCase())) || '';
  const quote = sent.trim().slice(0, 180);
  const pop = document.createElement('div'); pop.className = 'tpop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Definition of ' + btn.textContent);
  pop.innerHTML = `<div class="row" style="justify-content:space-between;gap:8px"><b class="tw">${esc(btn.textContent)}</b><button class="tx" aria-label="Close"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><p>${esc(g.d)}</p>${quote ? `<div class="tq"><small>In this guide</small>“${esc(quote)}${quote.length >= 180 ? '…' : ''}”</div>` : ''}<p class="te"><b>What it means here:</b> ${esc(g.e.replace(/\{P\}/g, place))}</p>`;
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect(), W = Math.min(360, innerWidth - 24);
  pop.style.width = W + 'px';
  const left = Math.max(12, Math.min(innerWidth - W - 12, r.left + r.width / 2 - W / 2));
  const h = pop.offsetHeight; const below = r.bottom + 10 + h < innerHeight;
  pop.style.left = left + 'px'; pop.style.top = (below ? r.bottom + 10 : Math.max(12, r.top - h - 10)) + 'px';
  pop.querySelector('.tx').onclick = closeTerm; btn.setAttribute('aria-expanded', 'true'); pop._btn = btn;
}
function closeTerm() { const p = $('.tpop'); if (p) { p._btn?.setAttribute('aria-expanded', 'false'); p.remove(); } }
document.addEventListener('click', e => { const t = e.target.closest('.term'); if (t) { e.preventDefault(); termPop(t); return; } if (!e.target.closest('.tpop')) closeTerm(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeTerm(); });
window.addEventListener('scroll', closeTerm, { passive: true });
new MutationObserver(() => linkTerms(app, PLACE)).observe(app, { childList: true, subtree: true });

/* ================= MORE INFO ================= */
const infoP = {};
const loadInfo = cc => infoP[cc] || (infoP[cc] = fetch(`/data/info/${cc}.json`).then(r => r.ok ? r.json() : []).catch(() => []));
function viewInfo(code) { go('country-' + code); }
async function infoBlock(el, c, live) {
  const info = await loadInfo(c.cc); if (!live()) return;
  if (!info.length) { el.innerHTML = `<p class="mute">The CIA World Factbook doesn't have a separate entry for ${esc(c.name)}. The key facts are at the top of this page.</p>`; return; }
  el.innerHTML = `<div class="info-tools"><input type="search" id="isrch" placeholder="Search facts" aria-label="Search facts"><span class="mute small" id="icount"></span></div>
  <div class="info-wrap"><nav class="info-nav" id="inav"></nav><div id="ibody"></div></div>`;
  $('#inav').innerHTML = info.map(([t, items], i) => `<a href="#" data-s="${i}">${esc(t)} <small>${items.length}</small></a>`).join('');
  const render = q => {
    const qq = norm(q.trim()); let n = 0;
    const hl = t => { let h = md(t); if (qq.length > 1) { const re = new RegExp('(' + q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'); h = h.replace(/(<[^>]+>)|([^<]+)/g, (m, tag, text) => tag || text.replace(re, '<mark>$1</mark>')); } return h; };
    $('#ibody').innerHTML = info.map(([t, items], i) => {
      const its = items.filter(([l, x]) => !qq || norm(l).includes(qq) || norm(x).includes(qq)); n += its.length; if (!its.length) return '';
      return `<section class="isec" id="is${i}"><h3 class="isec-h">${esc(t)}</h3>${its.map(([l, x]) => `<div class="item ifact"><div class="row" style="justify-content:space-between;gap:8px"><h3>${hl(l)}</h3><button class="btn sm addc" data-l="${esc(l)}" data-x="${esc(x)}">+ Flashcard</button></div>${factLead(c.name, l, x)}<div class="md">${hl(x)}</div><div class="ifx" data-q="${esc(l.replace(/\s*\(.*?\)\s*/g, ' ').trim() + ' ' + c.name)}"><div class="ifx-sk"></div></div></div>`).join('')}</section>`;
    }).join('') || `<div class="card empty">No facts match “${esc(q)}”.</div>`;
    $('#icount').textContent = qq ? `${n} matching fact${n === 1 ? '' : 's'}` : `${n} facts`;
    io?.disconnect(); io = explainFacts($('#ibody'), c.name, live);
    placeFactPhotos($('#ibody'));
  };
  let io; render('');
  let tm; $('#isrch').oninput = e => { clearTimeout(tm); tm = setTimeout(() => render(e.target.value), 150); };
  $('#inav').onclick = e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); $('#isrch').value && ($('#isrch').value = '', render('')); document.getElementById('is' + a.dataset.s)?.scrollIntoView({ behavior: 'smooth' }); };
  $('#ibody').addEventListener('click', e => { const b = e.target.closest('.addc'); if (!b) return; const txt = b.dataset.x.split('\n')[0].replace(/\*\*/g, ''); cardModal(`${c.name}: ${b.dataset.l}?`, txt.length > 260 ? txt.slice(0, 250).replace(/\s\S*$/, '') + '…' : txt); });
}
function cardModal(front, back) {
  const custom = decks().filter(d => d.type === 'custom');
  modal(`<h2>Make a flashcard</h2><label class="f" for="mf">Front</label><input type="text" id="mf" value="${esc(front)}"><label class="f" for="mb">Back</label><textarea id="mb">${esc(back)}</textarea>
  <label class="f" for="md">Add to deck</label><select id="md">${custom.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}<option value="__new">+ New deck…</option></select><input type="text" id="mdn" placeholder="New deck name" ${custom.length ? 'hidden' : ''} style="margin-top:8px" value="${custom.length ? '' : 'My facts'}">
  <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn pri" id="ms">Save card</button></div>`, close => {
    $('#md').onchange = e => $('#mdn').hidden = e.target.value !== '__new';
    if (!custom.length) $('#md').value = '__new';
    $('#ms').onclick = () => {
      const f = $('#mf').value.trim(), b = $('#mb').value.trim(); if (!f || !b) return toast('Fill in both sides');
      const all = decks(); let d = all.find(x => x.id === $('#md').value);
      if (!d) { d = { id: newId(), type: 'custom', name: $('#mdn').value.trim() || 'My facts', cards: [], made: Date.now() }; all.unshift(d); }
      d.cards.push({ id: newId(), f, b }); saveDecks(all); close(); toast('Added to ' + d.name);
    };
  });
}

/* ================= MOVING BACKGROUND + TILT ================= */
{
  const root = document.documentElement; let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0, sx = 50, sy = 30;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // topographic contour lines, drawn once
  const W = 1600, H = 1100; let paths = '';
  const blobs = [[300, 260, 9], [1250, 320, 8], [820, 860, 10], [150, 900, 6], [1450, 950, 7]];
  for (const [bx, by, n] of blobs) for (let k = 1; k <= n; k++) {
    const r = k * 34, pts = [];
    for (let a = 0; a <= 64; a++) { const t = a / 64 * Math.PI * 2; const w = 1 + .16 * Math.sin(3 * t + k * .7 + bx) + .09 * Math.sin(5 * t + by) + .05 * Math.sin(7 * t + k); pts.push([(bx + Math.cos(t) * r * w * 1.25).toFixed(1), (by + Math.sin(t) * r * w).toFixed(1)]); }
    paths += `<path d="M${pts.map(p => p.join(',')).join('L')}Z"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke="#16a34a" stroke-width="1.1">${paths}</g></svg>`;
  const topo = document.querySelector('.bg-topo'); if (topo) topo.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  const tick = () => { cx += (tx - cx) * .08; cy += (ty - cy) * .08; root.style.setProperty('--mx', cx.toFixed(4)); root.style.setProperty('--my', cy.toFixed(4)); root.style.setProperty('--sx', sx + '%'); root.style.setProperty('--sy', sy + '%'); window.__m = [cx, cy]; raf = Math.abs(tx - cx) + Math.abs(ty - cy) > .001 ? requestAnimationFrame(tick) : 0; };
  if (!reduce) window.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    tx = e.clientX / innerWidth - .5; ty = e.clientY / innerHeight - .5; sx = (e.clientX / innerWidth * 100).toFixed(1); sy = (e.clientY / innerHeight * 100).toFixed(1);
    if (!raf) raf = requestAnimationFrame(tick);
    const t = e.target.closest?.('.tilt');
    $$('.tilt.tilting').forEach(x => { if (x !== t) { x.classList.remove('tilting'); x.style.transform = ''; } });
    if (t) { const r = t.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5; t.classList.add('tilting'); t.style.transform = `perspective(900px) rotateY(${(px * 6).toFixed(2)}deg) rotateX(${(-py * 6).toFixed(2)}deg) translateY(-3px)`; t.style.setProperty('--gx', ((px + .5) * 100).toFixed(1) + '%'); t.style.setProperty('--gy', ((py + .5) * 100).toFixed(1) + '%'); }
  }, { passive: true });
}

/* ================= dark mode ================= */
{
  const setMode = m => { document.documentElement.dataset.mode = m; store.set('mode', m); $('#modeBtn').setAttribute('aria-pressed', m === 'dark'); $('#modeBtn').title = m === 'dark' ? 'Light mode' : 'Dark mode'; };
  setMode(store.get('mode', 'light'));
  $('#modeBtn').onclick = () => setMode(document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark');
  const CSLOTS = [['text1', 'Text 1', 'Main text'], ['text2', 'Text 2', 'Secondary text'], ['bg1', 'Background 1', 'Page background'], ['bg2', 'Background 2', 'Cards and panels'], ['accent', 'Accent', 'Buttons, links and highlights'], ['bar', 'Top bar', 'The bar at the top']];
  const hex = v => { const m = String(v).match(/\d+(\.\d+)?/g); if (!m || String(v).startsWith('#')) return String(v).startsWith('#') ? String(v).slice(0, 7) : '#000000'; return '#' + m.slice(0, 3).map(n => (+n | 0).toString(16).padStart(2, '0')).join(''); };
  const fromCurrent = () => { const cs = getComputedStyle(document.documentElement), bar = getComputedStyle($('.top') || document.body).backgroundColor; return { text1: hex(cs.getPropertyValue('--ink').trim() || '#14201a'), text2: hex(cs.getPropertyValue('--mute').trim() || '#5f6d66'), bg1: hex(getComputedStyle(document.body).backgroundColor), bg2: hex(cs.getPropertyValue('--paper').trim() || '#ffffff'), accent: hex(getComputedStyle($('.btn.pri') || document.body).backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.getPropertyValue('--sea').trim() : '#16a34a'), bar: hex(bar) }; };
  const custom = () => store.get('custom', null) || { text1: '#1b2430', text2: '#5b6675', bg1: '#e8eef5', bg2: '#ffffff', accent: '#e4572e', bar: '#1b2430' };
  const THEMES = [
    ['green', 'Original green', ['#ffffff', '#f5f7f6', '#16a34a', '#ecfdf3'], ['#16a34a', '#0d9488', '#ffffff']],
    ['yellow', 'Yellow, black & white', ['#111111', '#fde047', '#111111', '#fffbea'], ['#facc15', '#111111', '#ffffff']],
    ['tomato', 'Gray & tomato', ['#ff6347', '#dedede', '#ff6347', '#ffe1da'], ['#ff6347', '#dedede', '#f7f7f7']],
    ['steel', 'Steel blue & violet', ['#4682b4', '#d6e2f0', '#4682b4', '#e5d6fa'], ['#4682b4', '#8a2be2', '#d6e2f0']],
    ['metal', 'Metallic blue', ['#14283d', '#d9e3ee', '#1e3d5c', '#dfe8f1'], ['#1e3d5c', '#5b86b0', '#b7cbe0']],
    ['earthy', 'Earthy & serene', ['#5b6770', '#e9dcc3', '#4f7942', '#d9c8a6'], ['#e9dcc3', '#5b6770', '#5fa8d3', '#4f7942']],
    ['custom', 'My custom colors', null, null]
  ];
  const setPal = k => { const r = document.documentElement; if (k === 'green') delete r.dataset.pal; else r.dataset.pal = k; store.set('pal', k); applyCustom(k === 'custom' ? custom() : null); };
  const openSettings = () => {
    const cur = store.get('pal', 'green');
    modal(`<h2>Settings</h2><h3 style="margin:16px 0 0;font-size:16px">Color theme</h3><p class="mute small" style="margin:4px 0 0">Changes the colors everywhere on the site. Saved in this browser.</p>
      <div class="themes" role="radiogroup" aria-label="Color theme">${THEMES.map(([k, n, p, sw]) => { if (!p) { const c = custom(); p = [c.bar, c.bg1, c.accent, c.bg2]; sw = [c.text1, c.text2, c.bg1, c.accent]; } return `<button class="th ${k === cur ? 'on' : ''}" data-th="${k}" role="radio" aria-checked="${k === cur}"><div class="th-prev" style="background:${p[1]}"><div class="th-bar" style="background:${p[0]}"></div><div class="th-btn" style="background:${p[2]}"></div><div class="th-tile" style="background:${p[3]}"></div></div><div class="th-sw">${sw.map(c => `<i style="background:${c}"></i>`).join('')}</div><b>${esc(n)}</b></button>`; }).join('')}</div>
      <h3 style="margin:20px 0 0;font-size:16px">Custom colors</h3><p class="mute small" style="margin:4px 0 10px">Pick your own. Changes show straight away and switch you to your custom theme.</p>
      <div class="cpick">${CSLOTS.map(([k, n, d]) => `<label class="cp"><input type="color" data-ck="${k}" value="${esc(custom()[k])}"><span><b>${esc(n)}</b><small class="mute">${esc(d)}</small></span></label>`).join('')}</div>
      <div class="row" style="margin:8px 0 4px"><button class="btn sm" id="cpUse">Use my custom colors</button><button class="btn sm" id="cpReset">Start from current theme</button></div>
      <div class="setrow"><div><b>Dark mode</b><div class="mute small">Dark backgrounds, same theme colors.</div></div><button class="btn sm" id="setDark">${document.documentElement.dataset.mode === 'dark' ? 'Turn off' : 'Turn on'}</button></div>
      <div class="row" style="justify-content:flex-end"><button class="btn pri" data-close>Done</button></div>`, close => {
      $$('#modalc [data-th]').forEach(b => b.onclick = () => { setPal(b.dataset.th); $$('#modalc [data-th]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); route(); });
      const markOn = k => $$('#modalc [data-th]').forEach(x => { x.classList.toggle('on', x.dataset.th === k); x.setAttribute('aria-checked', x.dataset.th === k); });
      $$('#modalc [data-ck]').forEach(i => i.oninput = () => { const c = custom(); c[i.dataset.ck] = i.value; store.set('custom', c); setPal('custom'); markOn('custom'); paintCustom(); });
      const paintCustom = () => { const c = custom(), t = $('#modalc [data-th=custom]'); if (!t) return; t.querySelector('.th-prev').style.background = c.bg1; t.querySelector('.th-bar').style.background = c.bar; t.querySelector('.th-btn').style.background = c.accent; t.querySelector('.th-tile').style.background = c.bg2; t.querySelectorAll('.th-sw i').forEach((e, n) => e.style.background = [c.text1, c.text2, c.bg1, c.accent][n]); };
      $$('#modalc [data-ck]').forEach(i => i.onchange = () => route());
      $('#cpUse').onclick = () => { setPal('custom'); markOn('custom'); route(); };
      $('#cpReset').onclick = () => { const c = fromCurrent(); store.set('custom', c); $$('#modalc [data-ck]').forEach(i => i.value = c[i.dataset.ck]); paintCustom(); setPal('custom'); markOn('custom'); route(); };
      $('#setDark').onclick = () => { $('#modeBtn').click(); $('#setDark').textContent = document.documentElement.dataset.mode === 'dark' ? 'Turn off' : 'Turn on'; route(); };
    });
  };
  $('#setBtn').onclick = openSettings;
}
/* ================= DAILY COUNTRY ================= */
// One country outline a day, six guesses. Everyone gets the same country on the same date.
const DAY1 = Math.floor(Date.UTC(2026, 11, 21) / 864e5);
const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const shuffleBy = (a, r) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const seedOf = s => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const nations = () => D.list.filter(c => c.ind || c.un).sort((a, b) => a.cc < b.cc ? -1 : 1);
const dailyPick = n => { const pool = shuffleBy(nations().filter(c => c.area >= 20000), rng(20261221)); return pool[(n - 1) % pool.length]; };
function shapeSVG(cc, W = 360, H = 270) { // needs load50()
  const f = mainland(D.f50cc[cc]); if (!f) return '';
  const c = d3.geoCentroid(f), p = d3.geoOrthographic().rotate([-c[0], -c[1]]).clipAngle(90).precision(.3).fitExtent([[12, 12], [W - 12, H - 12]], f);
  return `<svg class="shape" viewBox="0 0 ${W} ${H}" role="img" aria-label="Outline of a country"><path d="${d3.geoPath(p)(f)}"/></svg>`;
}
const bearing = (a, b) => { const r = Math.PI / 180, dl = (b[1] - a[1]) * r, y = Math.sin(dl) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos(dl); return (Math.atan2(y, x) / r + 360) % 360; };
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const guessInfo = (g, a) => { const d = km(g.ll, a.ll), b = bearing(g.ll, a.ll); return { d, b, dir: COMPASS[Math.round(b / 45) % 8], pct: g === a ? 100 : Math.min(99, Math.round((1 - d / 20015) * 100)) }; };
function dailyStreak() { const h = store.get('daily', {}); let n = dayNum() - DAY1 + 1, s = 0; if (!h[n]?.w) n--; while (h[n]?.w) { s++; n--; } return s; }
async function shareText(text, btn) {
  const said = btn.textContent;
  try { if (navigator.share && matchMedia('(pointer:coarse)').matches) { await navigator.share({ text }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
  btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = said; }, 1800);
}
async function mountDaily(el, live) {
  const n = dayNum() - DAY1 + 1, ans = dailyPick(n), TRIES = 6;
  el.innerHTML = `<div class="day card"><div class="day-shape"><span class="spin"></span></div><div class="day-play"><h1>Which country is this?</h1><p class="mute">Daily country ${n}. Six guesses, and a new one tomorrow.</p><div class="day-body"></div></div></div>`;
  await load50(); if (!live()) return;
  const body = $('.day-body', el), names = nations().map(c => [c, norm(c.name)]);
  $('.day-shape', el).innerHTML = shapeSVG(ans.cc);
  const mine = () => store.get('daily', {})[n] || { g: [] };
  const rows = s => s.g.map(cc => { const c = D.cc[cc], i = guessInfo(c, ans), hit = c === ans; return `<li class="${hit ? 'hit' : ''}"><b>${esc(c.name)}</b>${hit ? '<span>Correct</span>' : `<span class="day-dir"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="transform:rotate(${Math.round(i.b)}deg)"><path d="M12 19V5M5 12l7-7 7 7"/></svg>${fmt(Math.round(i.d))} km ${i.dir}</span>`}</li>`; }).join('');
  const paint = focus => {
    const s = mine(), over = s.w || s.g.length >= TRIES, left = TRIES - s.g.length;
    if (over) {
      const st = dailyStreak();
      body.innerHTML = `<div class="day-end">${flag(ans.cc, 64, 48)}<div><b>${s.w ? `${esc(ans.name)}, in ${s.g.length} ${s.g.length === 1 ? 'guess' : 'guesses'}` : `It was ${esc(ans.name)}`}</b><p class="mute small">${st ? `${st} day streak. ` : ''}The next country arrives at midnight.</p></div></div>
        <ol class="day-rows">${rows(s)}</ol>
        <div class="row"><button class="btn pri" data-share>Share result</button><a class="btn" href="#country-${ans.cc.toLowerCase()}">Read about ${esc(ans.name)}</a><a class="btn" href="#quizzes">Play a quiz</a></div>
        <p class="guest-only small"><button class="linkish" data-up>Make a free account</button> to keep your streak and XP on any device.</p>`;
      $('[data-share]', body).onclick = e => shareText(`geographyfactbook daily country ${n}: ${s.w ? s.g.length : 'X'}/${TRIES}\n${s.g.map(cc => { const p = guessInfo(D.cc[cc], ans).pct; return p === 100 ? '\u{1F7E9}' : p >= 85 ? '\u{1F7E8}' : p >= 65 ? '\u{1F7E7}' : '\u{1F7E5}'; }).join('')}\nhttps://geographyfactbook.com/daily/`, e.target);
      $('[data-up]', body).onclick = () => dispatchEvent(new Event('lg:signup'));
      return;
    }
    const hints = [s.g.length >= 2 && `It is in ${ans.cont}.`, s.g.length >= 4 && ans.cap[0] && `Its capital starts with ${ans.cap[0][0]}.`].filter(Boolean);
    body.innerHTML = `<form class="day-form"><div class="day-in"><input type="text" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Type a country" aria-label="Your guess" role="combobox" aria-expanded="false" aria-controls="daysug"><div class="day-sug" id="daysug" role="listbox" hidden></div></div><button class="btn pri">Guess</button></form>
      <p class="mute small" aria-live="polite">${left} ${left === 1 ? 'guess' : 'guesses'} left.${hints.length ? ` Hint: ${esc(hints.join(' '))}` : ''}</p><ol class="day-rows">${rows(s)}</ol>`;
    const inp = $('input', body), sug = $('.day-sug', body); let opts = [], at = 0;
    const list = () => {
      const q = norm(inp.value.trim()), used = new Set(s.g);
      opts = !q ? [] : names.filter(([c, m]) => !used.has(c.cc) && m.includes(q)).sort((a, b) => (b[1].startsWith(q) - a[1].startsWith(q)) || (a[1] < b[1] ? -1 : 1)).slice(0, 6).map(x => x[0]); at = 0; show();
    };
    const show = () => { sug.hidden = !opts.length; inp.setAttribute('aria-expanded', !!opts.length); sug.innerHTML = opts.map((c, i) => `<button type="button" role="option" tabindex="-1" aria-selected="${i === at}" data-cc="${c.cc}">${esc(c.name)}</button>`).join(''); };
    const guess = c => {
      const all = store.get('daily', {}), me = all[n] || { g: [] }; if (me.w || me.g.length >= TRIES || me.g.includes(c.cc)) return paint(true);
      me.g.push(c.cc); if (c === ans) me.w = 1; all[n] = me; store.set('daily', all);
      if (me.w || me.g.length >= TRIES) addXP(me.w ? 40 + (TRIES - me.g.length) * 10 : 10, 'Daily country');
      paint(true);
    };
    inp.oninput = list; inp.onblur = () => setTimeout(() => { sug.hidden = true; }, 150);
    inp.onkeydown = e => { if (!opts.length) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length; show(); } else if (e.key === 'Escape') { sug.hidden = true; } };
    sug.onmousedown = e => e.preventDefault();
    sug.onclick = e => { const b = e.target.closest('[data-cc]'); if (b) guess(D.cc[b.dataset.cc]); };
    $('form', body).onsubmit = e => { e.preventDefault(); if (opts[at]) guess(opts[at]); else toast(inp.value.trim() ? 'Pick a country from the list' : 'Type a country first'); };
    if (focus) inp.focus({ preventScroll: true });
  };
  paint(false);
}
function viewDaily(live) {
  app.innerHTML = `<div id="dayhost"></div><section class="sec"><h2>How it works</h2><p>After each guess you see how far away the answer is and which way to go, measured between the middles of the two countries. You get a hint after two guesses and another after four.</p></section>`;
  mountDaily($('#dayhost'), live);
}

/* ================= QUIZZES ================= */
// Keys look like quiz-flags-europe (addresses are in scripts/places.mjs). Adding ?class=code&n=10 gives everyone
// who opens the link the same questions, with no account needed.
const QK = { flags: 'Flags', capitals: 'Capitals', shapes: 'Country shapes' };
const QA = [['world', 'the world'], ...['africa', 'asia', 'europe', 'north-america', 'south-america', 'oceania'].map(id => [id, contById[id].name])];
const qPool = (kind, area) => nations().filter(c => (area === 'world' || c.cont === contById[area].name) && (kind !== 'capitals' || c.cap.length) && (kind !== 'shapes' || c.area >= 5000));
function viewQuizzes() {
  app.innerHTML = `<h1 class="page-h">Quizzes</h1><p class="mute" style="font-size:18px">Pick what to practice. Your first quiz needs no account.</p>
    <a class="card day-link" href="#daily"><span><b>Daily country</b><small class="mute">Guess the country from its shape in six tries</small></span><span class="btn">${store.get('daily', {})[dayNum() - DAY1 + 1]?.g.length ? 'Open' : 'Play today'}</span></a>
    ${Object.entries(QK).map(([k, n]) => `<section class="sec"><h2>${n}</h2><div class="qz-grid">${QA.map(([a, an]) => { const best = store.get('quizbest', {})[k + '-' + a]; return `<a class="card qz" href="#quiz-${k}-${a}"><b>${a === 'world' ? 'The world' : esc(an)}</b><small class="mute">${qPool(k, a).length} countries${best != null ? `, best ${best}%` : ''}</small></a>`; }).join('')}</div></section>`).join('')}`;
}
function viewQuiz(kind, area, live) {
  const A = QA.find(x => x[0] === area); if (!QK[kind] || !A) return go('quizzes');
  const name = `${QK[kind]} of ${A[1]} quiz`, pool = qPool(kind, area), id = kind + '-' + area;
  const par = new URLSearchParams(location.search), code = (par.get('class') || '').replace(/[^a-z0-9]/gi, '').slice(0, 12);
  const link = (c, k) => `${location.origin}${location.pathname}?class=${c}&n=${k}`;
  const lens = [10, 20].filter(k => k < pool.length).concat(pool.length);
  let N = code ? Math.max(1, Math.min(pool.length, parseInt(par.get('n')) || 10)) : lens[0];
  const ansOf = c => kind === 'capitals' ? c.cap.join(', ') : c.name;
  const make = seed => {
    const r = rng(seedOf(seed + id));
    return shuffleBy(pool, r).slice(0, N).map(c => {
      const near = pool.filter(x => x !== c && x.cont === c.cont), from = near.length >= 3 ? near : pool.filter(x => x !== c);
      return { c, opts: shuffleBy([c, ...shuffleBy(from, r).slice(0, 3)], r) };
    });
  };
  let sd;
  const guestDone = () => !code && document.body.classList.contains('guest') && store.get('freequiz', 0);
  const setup = () => {
    app.innerHTML = `<div class="crumbs"><a href="#quizzes">Quizzes</a> › ${esc(name)}</div>
      <div class="qz-top card"><h1>${esc(name)}</h1><p class="mute">${code ? `Class quiz. Everyone with this link gets the same ${N} questions.` : { flags: 'See a flag and pick the country.', capitals: 'See a country and pick its capital.', shapes: 'See an outline and pick the country.' }[kind]}</p>
        ${code ? '' : `<div class="qz-len" role="group" aria-label="Number of questions">${lens.map(k => `<button class="chip ${k === N ? 'on' : ''}" data-n="${k}">${k === pool.length ? `All ${k}` : k}</button>`).join('')}</div>`}
        <div class="row"><button class="btn pri" id="qzgo">Start</button>${code ? '' : '<button class="btn" id="qzclass">Share with a class</button>'}</div><div id="qzshare"></div></div>
      <section class="sec"><h2>Study list</h2><p class="mute">All ${pool.length} countries in this quiz.</p><div class="cgrid">${pool.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => `<a class="ccard" href="#country-${c.cc.toLowerCase()}">${flag(c.cc)}<div><b>${esc(c.name)}</b><small>${esc(c.cap[0] || '')}</small></div></a>`).join('')}</div></section>`;
    if ($('.qz-len')) $('.qz-len').onclick = e => { const b = e.target.closest('[data-n]'); if (!b) return; N = +b.dataset.n; $$('.qz-len .chip').forEach(x => x.classList.toggle('on', x === b)); $('#qzshare').innerHTML = ''; };
    $('#qzgo').onclick = () => guestDone() ? dispatchEvent(new Event('lg:signup')) : play(Object.assign(make(sd = code || Math.random().toString(36).slice(2, 8)), { seed: sd }));
    if ($('#qzclass')) $('#qzclass').onclick = () => {
      const u = link(Math.random().toString(36).slice(2, 8), N);
      $('#qzshare').innerHTML = `<label class="qz-link">Send this link to your class. Everyone gets the same ${N} questions in the same order, and nobody needs an account.<span class="row"><input type="text" readonly value="${esc(u)}" aria-label="Class link"><button class="btn" type="button">Copy link</button></span></label>`;
      $('#qzshare input').onfocus = e => e.target.select(); $('#qzshare button').onclick = e => shareText(u, e.target);
    };
  };
  const play = async qs => {
    if (kind === 'shapes') { app.innerHTML = '<div class="qz-play"><span class="spin"></span></div>'; await load50(); if (!live()) return; }
    let k = 0, right = 0; const miss = [];
    const show = () => {
      const { c, opts } = qs[k]; let done = false;
      app.innerHTML = `<div class="qz-play"><div class="ck-top"><span>Question ${k + 1} of ${qs.length}</span><span>${right} correct</span></div><div class="ck-prog"><i style="width:${k / qs.length * 100}%"></i></div>
        <div class="card qz-q">${kind === 'flags' ? `<img class="qz-flag" data-fl="${c.cc}" src="${D.flagUrl[c.cc] || BLANK}" width="240" height="180" alt="A flag">` : kind === 'shapes' ? shapeSVG(c.cc) : ''}<h1>${kind === 'capitals' ? `What is the capital of ${esc(c.name)}?` : kind === 'flags' ? 'Which country has this flag?' : 'Which country is this?'}</h1>
        <div class="opts">${opts.map((o, i) => `<button data-i="${i}">${esc(ansOf(o))}</button>`).join('')}</div><p class="qz-say" aria-live="polite"></p><button class="btn pri" id="qznext" hidden>${k === qs.length - 1 ? 'See results' : 'Next'}</button></div></div>`;
      $('.opts').onclick = e => {
        const b = e.target.closest('[data-i]'); if (!b || done) return; done = true; const o = opts[+b.dataset.i], ok = o === c;
        if (ok) right++; else miss.push(c);
        $$('.opts button').forEach((x, i) => { x.disabled = true; if (opts[i] === c) x.classList.add('ok'); }); if (!ok) b.classList.add('no');
        $('.qz-say').textContent = ok ? 'Correct' : kind === 'capitals' ? `Not quite. ${ansOf(o)} is the capital of ${o.name}.` : `Not quite. It is ${c.name}.`;
        $('.ck-top span:last-child').textContent = `${right} correct`; const nx = $('#qznext'); nx.hidden = false; nx.focus({ preventScroll: true });
      };
      $('#qznext').onclick = () => { k++; k < qs.length ? show() : finish(); };
    };
    const keys = e => { if (/^[1-4]$/.test(e.key) && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) $(`.qz-play .opts [data-i="${e.key - 1}"]`)?.click(); };
    document.addEventListener('keydown', keys); onClean(() => document.removeEventListener('keydown', keys));
    const finish = () => {
      const pct = Math.round(right / qs.length * 100), best = store.get('quizbest', {});
      if (!(best[id] >= pct)) { best[id] = pct; store.set('quizbest', best); }
      if (!code) store.set('freequiz', 1);
      if (right) addXP(right * 3, name);
      app.innerHTML = `<div class="qz-play"><div class="card qz-end"><div class="ck-score">${right}<small>/${qs.length}</small></div><h1>${pct === 100 ? 'Perfect score' : pct >= 70 ? 'Nice work' : 'Keep practicing'}</h1><p class="mute">${esc(name)}, best ${best[id]}%</p>
        <div class="row"><button class="btn pri" id="qzre">${code ? 'Try again' : 'Play again'}</button><button class="btn" id="qzsc">${code ? 'Copy my score' : 'Challenge a friend'}</button><a class="btn" href="#quizzes">All quizzes</a></div>
        <p class="guest-only small"><button class="linkish" data-up>Make a free account</button> to save your ${right * 3} XP and play every quiz.</p>
        ${miss.length ? `<h2>To review</h2><div class="list">${miss.map(c => `<a href="#country-${c.cc.toLowerCase()}"><span>${esc(c.name)}</span><small>${esc(c.cap[0] || '')}</small></a>`).join('')}</div>` : ''}</div></div>`;
      const seed = code || qs.seed;
      $('#qzre').onclick = () => setup();
      $('#qzsc').onclick = e => shareText(`${name}: I got ${right}/${qs.length}.${code ? '' : ' Can you beat it?'}\n${link(seed, qs.length)}`, e.target);
      $('[data-up]').onclick = () => dispatchEvent(new Event('lg:signup'));
    };
    show();
  };
  setup();
}

/* ================= boot ================= */
(async () => {
  try {
    const bar = $('#loadbar'), txt = $('#loadtxt');
    let a = 0, b = 0; const upd = () => { bar.style.width = Math.min(100, (a + b) / (115000 + 108000) * 100) + '%'; };
    const [list, w] = await Promise.all([getJSON('/data/countries.json', n => { a = n; upd(); }), getJSON('/data/world-110m.json', n => { b = n; upd(); })]);
    D.list = list;
    for (const c of list) { D.cc[c.cc] = c; D.c3[c.c3] = c; if (c.n3) D.n3[c.n3] = c; }
    D.w110 = w; D.f110 = topojson.feature(w, w.objects.countries).features;
    for (const f of D.f110) { const c = D.n3[String(f.id).padStart(3, '0')]; if (c) f.cc = c.cc; }
    txt.textContent = 'Ready';
    buildItems(); renderMe();
    window.addEventListener('lg:nav', route);
    route();
    document.getElementById('static')?.remove(); // the plain-text copy of this page (scripts/pages.mjs)
    loadFlags();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="load"><h2>Couldn't load the atlas</h2><p class="mute">Check your connection and reload the page.</p></div>`;
  }
})();
window.__lg = { renderMe: () => renderMe(), route: () => route() };
}
