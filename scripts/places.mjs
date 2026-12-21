// Every page that has its own web address: page key -> { p: path, t: browser title, n: name }.
// Used by the app (through vite.config.js) and by scripts/pages.mjs, so both always agree.
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const SITE = 'https://geographyfactbook.com';
export const CONTINENT_IDS = ['africa', 'asia', 'europe', 'north-america', 'south-america', 'oceania', 'antarctica'];
export const OCEAN_IDS = ['pacific', 'atlantic', 'indian', 'southern', 'arctic'];
const cap = s => s.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

export function places(countries) {
  const P = {
    home: { p: '/', n: 'Home', t: 'geographyfactbook: facts, maps and quizzes for every country' },
    explore: { p: '/explore/', n: 'Explore', t: 'World map and list of all countries | geographyfactbook' },
    oceans: { p: '/oceans/', n: 'Oceans', t: 'The five oceans | geographyfactbook' },
  };
  for (const id of CONTINENT_IDS) P['continent-' + id] = { p: `/continent/${id}/`, n: cap(id), t: `${cap(id)}: countries, map and facts | geographyfactbook` };
  for (const id of OCEAN_IDS) P['ocean-' + id] = { p: `/ocean/${id}/`, n: cap(id) + ' Ocean', t: `${cap(id)} Ocean: map and facts | geographyfactbook` };
  for (const c of countries) P['country-' + c.cc.toLowerCase()] = { p: `/country/${slug(c.name)}/`, n: c.name, t: `${c.name}: map, flag, capital and facts | geographyfactbook` };
  return P;
}
