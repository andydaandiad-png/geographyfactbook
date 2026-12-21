// Runs after `vite build`. Writes a real page (dist/country/france/index.html and so on) for every
// place in places.mjs, with its facts in the HTML, so search engines and link previews can read it
// without running the app. The app loads on top and removes this text once it has drawn the page.
// Also writes sitemap.xml, robots.txt, 404.html and the flag images.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { places, SITE, CONTINENT_IDS, OCEAN_IDS, QUIZ_KINDS, QUIZ_AREAS, quizName } from './places.mjs';

const root = path.resolve(import.meta.dirname, '..'), dist = path.join(root, 'dist');
const json = f => JSON.parse(fs.readFileSync(path.join(root, 'public/data', f), 'utf8'));
const list = json('countries.json'), flags = json('flags.json'), oceans = json('oceans.json');
const P = places(list), byC3 = Object.fromEntries(list.map(c => [c.c3, c]));
const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'public/legacy/continents.js'), 'utf8'), box);
const CONT = Object.fromEntries(box.window.CONTINENTS.map(c => [c.id, c]));
const cid = name => name.toLowerCase().replace(/\s+/g, '-');
const deep = {}; for (const id of CONTINENT_IDS) Object.assign(deep, json(`deep-${id}.json`));

const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>').replace(/\n/g, '<br>');
const fmt = n => Number(n).toLocaleString('en-US');
const link = (key, text) => `<a href="${P[key].p}">${esc(text ?? P[key].n)}</a>`;
const ckey = c => 'country-' + c.cc.toLowerCase();
const clip = (s, n = 158) => { s = s.replace(/\*+/g, '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s\S*$/, '') + '…'; };
const facts = rows => `<dl>${rows.filter(r => r[1]).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
const info = secs => secs.map(([t, items]) => `<section><h2>${esc(t)}</h2>${items.map(([k, v]) => `<h3>${esc(k)}</h3><p>${md(v)}</p>`).join('')}</section>`).join('');
const countryList = cs => `<ul class="s-list">${cs.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => `<li>${link(ckey(c))}</li>`).join('')}</ul>`;
const crumbs = keys => `<p class="s-crumbs">${keys.map((k, i) => (i === keys.length - 1 ? esc(P[k].n) : link(k))).join(' › ')}</p>`;

function country(c) {
  const k = ckey(c), cont = 'continent-' + cid(c.cont), f = `public/data/info/${c.cc}.json`;
  const secs = fs.existsSync(path.join(root, f)) ? json(`info/${c.cc}.json`) : [];
  const nb = c.borders.map(b => byC3[b]).filter(Boolean), d = deep[c.cc] || { states: [], cities: [] };
  const caps = c.cap.join(' and ');
  const intro = [`${c.name} is ${c.ind ? 'a country' : 'a territory'} in ${c.sub.includes(c.cont) ? c.sub : `${c.sub}, ${c.cont}`}.`,
    caps && `Its capital is ${caps}.`, c.pop && `About ${fmt(c.pop)} people live there.`, c.area && `It covers ${fmt(Math.round(c.area))} km².`].filter(Boolean).join(' ');
  return {
    desc: clip(`${intro} See the map, flag, history, people, economy and geography of ${c.name}.`),
    trail: ['explore', cont, k],
    html: `${crumbs(['explore', cont, k])}
${flags[c.cc] ? `<img src="/flags/${c.cc.toLowerCase()}.svg" width="160" height="120" alt="Flag of ${esc(c.name)}">` : ''}
<h1>${esc(c.name)}</h1><p>${esc(intro)}</p>
${facts([['Official name', esc(c.official)], ['Capital', esc(c.cap.join(', '))], ['Population', c.pop && fmt(c.pop)], ['Area', c.area && fmt(Math.round(c.area)) + ' km²'], ['Continent', link(cont)], ['Region', esc(c.sub)], ['Languages', esc(c.lang.join(', '))], ['Currency', esc(c.cur.join(', '))], ['Highest point', esc(c.hi)], ['Lowest point', esc(c.lo)], ['People are called', esc(c.dem)], ['Calling code', esc(c.call)], ['Internet domain', esc(c.tld)]])}
${info(secs)}
${d.cities.length ? `<section><h2>Largest cities in ${esc(c.name)}</h2><ol>${d.cities.slice(0, 10).map(x => `<li>${esc(x[0])}, ${fmt(x[1])} people</li>`).join('')}</ol></section>` : ''}
${d.states.length ? `<section><h2>States and regions of ${esc(c.name)}</h2><p>${d.states.map(x => esc(x[0])).join(', ')}</p></section>` : ''}
${nb.length ? `<section><h2>Countries that border ${esc(c.name)}</h2>${countryList(nb)}</section>` : ''}
<p class="s-src">Facts from the CIA World Factbook. City populations from GeoNames.</p>`,
  };
}
function continent(id) {
  const c = CONT[id], cs = list.filter(x => x.cont === c.name);
  return {
    desc: clip(c.intro), trail: ['explore', 'continent-' + id],
    html: `${crumbs(['explore', 'continent-' + id])}<h1>${esc(c.name)}</h1><p>${esc(c.intro)}</p>${facts(Object.entries(c.stats).map(([k, v]) => [k, esc(v)]))}${info(c.info)}<section><h2>Countries and territories in ${esc(c.name)}</h2>${countryList(cs)}</section>`,
  };
}
function ocean(id) {
  const k = 'ocean-' + id, o = oceans.find(x => x.name === P[k].n);
  return { desc: clip(`${o.name}: depth, size, climate, resources and map. ${o.info[0][1][0][1]}`), trail: ['explore', 'oceans', k], html: `${crumbs(['explore', 'oceans', k])}<h1>${esc(o.name)}</h1>${info(o.info)}<p class="s-src">Facts from the CIA World Factbook.</p>` };
}
const byContinent = CONTINENT_IDS.map(id => `<section><h2>${link('continent-' + id)}</h2>${countryList(list.filter(c => c.cont === CONT[id].name))}</section>`).join('');
const oceanList = `<ul class="s-list">${OCEAN_IDS.map(id => `<li>${link('ocean-' + id)}</li>`).join('')}</ul>`;

const build = {
  home: () => ({ desc: 'Learn geography for free: maps, flags, capitals and facts for every country, continent and ocean, plus quizzes and flashcards.', trail: [], html: `<h1>geographyfactbook</h1><p>Maps, flags, capitals and facts for every country, continent and ocean, with quizzes and flashcards to learn them.</p>${byContinent}<section><h2>${link('oceans')}</h2>${oceanList}</section>` }),
  explore: () => ({ desc: `Explore the world map and open any of ${list.length} countries and territories for its flag, capital, history and facts.`, trail: ['explore'], html: `<h1>Explore the world</h1>${byContinent}<section><h2>${link('oceans')}</h2>${oceanList}</section>` }),
  oceans: () => ({ desc: 'The Pacific, Atlantic, Indian, Southern and Arctic oceans: maps, depth, size and facts about each one.', trail: ['explore', 'oceans'], html: `${crumbs(['explore', 'oceans'])}<h1>The five oceans</h1><p>One connected world ocean covers about 71% of Earth. Geographers divide it into five.</p>${oceanList}` }),
};
const quizLinks = k => `<ul class="s-list">${QUIZ_AREAS.map(a => `<li>${link(`quiz-${k}-${a}`)}</li>`).join('')}</ul>`;
function quiz(kind, area) {
  const k = `quiz-${kind}-${area}`, name = quizName(kind, area), where = area === 'world' ? 'the world' : P['continent-' + area].n;
  const cs = list.filter(c => (c.ind || c.un) && (area === 'world' || cid(c.cont) === area)).sort((a, b) => a.name.localeCompare(b.name));
  const ask = { flags: `See a flag and pick the country it belongs to`, capitals: `See a country and pick its capital city`, shapes: `See an outline and pick the country` }[kind];
  return {
    desc: clip(`Free ${name.toLowerCase().replace(where.toLowerCase(), where)} quiz. ${ask}. Instant answers, plus a study list of all ${cs.length} countries and a link to share with a class.`), trail: ['quizzes', k],
    html: `${crumbs(['quizzes', k])}<h1>${esc(name)} quiz</h1><p>${ask}. Multiple choice with instant answers. Teachers can share one link so a whole class gets the same questions.</p>
<section><h2>Study list: ${cs.length} countries</h2><table>${cs.map(c => `<tr>${flags[c.cc] ? `<td><img src="/flags/${c.cc.toLowerCase()}.svg" width="40" height="30" loading="lazy" alt="Flag of ${esc(c.name)}"></td>` : '<td></td>'}<td>${link(ckey(c))}</td><td>${esc(c.cap.join(', '))}</td></tr>`).join('')}</table></section>
<section><h2>More ${QUIZ_KINDS[kind].toLowerCase()} quizzes</h2>${quizLinks(kind)}</section>`,
  };
}
build.daily = () => ({ desc: 'Guess the country from its shape in six tries. Each guess tells you how far away you are and which way to go. A new country every day, free.', trail: ['daily'], html: `<h1>Guess today’s country</h1><p>You see the outline of one country and get six guesses. After each guess you see how far away the answer is and which direction to look. There is a new country every day, and everyone gets the same one.</p><p>Want more practice? Try the ${link('quizzes', 'geography quizzes')}.</p>` });
build.quizzes = () => ({ desc: 'Free geography quizzes for every continent: flags, capitals and country shapes. Share one link so a whole class gets the same questions.', trail: ['quizzes'], html: `<h1>Geography quizzes</h1><p>Flags, capitals and country shapes for the whole world or one continent.</p>${Object.keys(QUIZ_KINDS).map(k => `<section><h2>${QUIZ_KINDS[k]}</h2>${quizLinks(k)}</section>`).join('')}<p>${link('daily', 'Guess today’s country')}</p>` });
for (const k in QUIZ_KINDS) for (const a of QUIZ_AREAS) build[`quiz-${k}-${a}`] = () => quiz(k, a);
for (const id of CONTINENT_IDS) build['continent-' + id] = () => continent(id);
for (const id of OCEAN_IDS) build['ocean-' + id] = () => ocean(id);
for (const c of list) build[ckey(c)] = () => country(c);

const shell = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
for (const m of ['<!--head-->', '<!--static-->', '<title>geographyfactbook</title>']) if (shell.split(m).length !== 2) throw new Error('index.html must contain exactly one ' + m);
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const CSS = `#static{position:absolute;inset:0 0 auto 0;min-height:100vh;z-index:50;background:#fff;color:#0a0a0a;font:400 16px/1.6 Geist,system-ui,sans-serif}#static .s-in{max-width:1152px;margin:0 auto;padding:24px 16px 64px}#static h1{font-size:36px;font-weight:500;line-height:1.2;margin:16px 0}#static h2{font-size:24px;font-weight:500;margin:32px 0 8px}#static h3{font-size:16px;font-weight:500;margin:16px 0 4px}#static p{margin:0 0 12px;max-width:75ch}#static a{color:inherit}#static nav a{margin-right:16px}#static dl{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin:24px 0}#static dl div{border:1px solid #e5e5e5;border-radius:8px;padding:16px}#static dt,.s-crumbs,.s-src{color:#737373;font-size:14px}#static dd{margin:0}#static img{border:1px solid #e5e5e5;border-radius:8px}#static td{padding:6px 16px 6px 0}#static .s-list{columns:180px;padding-left:20px}[data-mode=dark] #static{background:#0a0a0a;color:#fafafa}[data-mode=dark] #static dl div,[data-mode=dark] #static img{border-color:#262626}[data-mode=dark] #static :is(dt,.s-crumbs,.s-src){color:#a3a3a3}`;

let n = 0;
for (const [key, pl] of Object.entries(P)) {
  const pg = build[key](), url = SITE + pl.p;
  const head = `<meta name="description" content="${esc(pg.desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="geographyfactbook">
<meta property="og:title" content="${esc(pl.t)}"><meta property="og:description" content="${esc(pg.desc)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/icon-512.png">
${key === 'home' ? ld({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'geographyfactbook', url }) : ld({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: pg.trail.map((k, i) => ({ '@type': 'ListItem', position: i + 1, name: P[k].n, item: SITE + P[k].p })) })}
<style>${CSS}</style>`;
  // An old "#..." link opens the app on another page, so this page's text is dropped straight away.
  const body = `<div id="static"><div class="s-in"><nav>${link('home', 'geographyfactbook')}${link('explore')}${link('quizzes')}${link('daily')}${link('oceans')}</nav><main>${pg.html}</main></div></div><script>if(location.hash.length>1)document.getElementById('static').remove()</script>`;
  const out = shell.replace('<title>geographyfactbook</title>', () => `<title>${esc(pl.t)}</title>`).replace('<!--head-->', () => head).replace('<!--static-->', () => body);
  const file = path.join(dist, pl.p, 'index.html');
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, out); n++;
}
// Unknown addresses open the app on the home page.
fs.writeFileSync(path.join(dist, '404.html'), shell.replace('<!--head-->', '<meta name="robots" content="noindex">').replace('<!--static-->', ''));
fs.mkdirSync(path.join(dist, 'flags'), { recursive: true });
for (const c of list) if (flags[c.cc]) fs.writeFileSync(path.join(dist, 'flags', c.cc.toLowerCase() + '.svg'), flags[c.cc]);
fs.writeFileSync(path.join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.values(P).map(p => `<url><loc>${SITE}${p.p}</loc></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`pages: ${n}, sitemap and robots.txt written`);
