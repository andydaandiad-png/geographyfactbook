// Every page that has its own web address: page key -> { p: path, t: browser title, n: name }.
// Used by the app (through vite.config.js) and by scripts/pages.mjs, so both always agree.
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const SITE = 'https://geographyfactbook.com';
export const CONTINENT_IDS = ['africa', 'asia', 'europe', 'north-america', 'south-america', 'oceania', 'antarctica'];
export const OCEAN_IDS = ['pacific', 'atlantic', 'indian', 'southern', 'arctic'];
const cap = s => s.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

// Quizzes: one page per kind and area, e.g. key "quiz-flags-europe" at /quiz/flags-of-europe/.
export const QUIZ_KINDS = { flags: 'Flags', capitals: 'Capitals', shapes: 'Country shapes' };
export const QUIZ_AREAS = ['world', 'africa', 'asia', 'europe', 'north-america', 'south-america', 'oceania'];
export const quizName = (kind, area) => `${QUIZ_KINDS[kind]} of ${area === 'world' ? 'the world' : cap(area)}`;

export function places(countries) {
  const P = {
    home: { p: '/', n: 'Home', t: 'geographyfactbook: facts, maps and quizzes for every country' },
    explore: { p: '/explore/', n: 'Explore', t: 'World map and list of all countries | geographyfactbook' },
    oceans: { p: '/oceans/', n: 'Oceans', t: 'The five oceans | geographyfactbook' },
  };
  P.daily = { p: '/daily/', n: 'Daily country', t: 'Guess the country from its shape: a new one every day | geographyfactbook' };
  P.quizzes = { p: '/quizzes/', n: 'Quizzes', t: 'Free geography quizzes: flags, capitals and country shapes | geographyfactbook' };
  for (const k in QUIZ_KINDS) for (const a of QUIZ_AREAS) P[`quiz-${k}-${a}`] = { p: `/quiz/${k}-of-${a === 'world' ? 'the-world' : a}/`, n: quizName(k, a) + ' quiz', t: `${quizName(k, a)} quiz: free, no sign-up | geographyfactbook` };
  for (const id of CONTINENT_IDS) P['continent-' + id] = { p: `/continent/${id}/`, n: cap(id), t: `${cap(id)}: countries, map and facts | geographyfactbook` };
  for (const id of OCEAN_IDS) P['ocean-' + id] = { p: `/ocean/${id}/`, n: cap(id) + ' Ocean', t: `${cap(id)} Ocean: map and facts | geographyfactbook` };
  for (const c of countries) P['country-' + c.cc.toLowerCase()] = { p: `/country/${slug(c.name)}/`, n: c.name, t: `${c.name}: map, flag, capital and facts | geographyfactbook` };
  return P;
}
