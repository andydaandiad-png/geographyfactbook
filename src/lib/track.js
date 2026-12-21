import { supabase } from './supabase.js';
import { page as currentPage } from './router.js';
import tzCountry from './tzCountry.js';

// Counts visits for the admin Usage overview. Stores only a random visitor id,
// the page, and a country guessed from the browser's time zone. No names, no IP addresses.
let started = false;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
export function startTracking() {
  if (started || !supabase) return; started = true;
  try {
  let v;
  try { v = localStorage.getItem('lg.vid'); if (!v) { v = uuid(); localStorage.setItem('lg.vid', v); } }
  catch { v = uuid(); }
  let c = null;
  try { c = tzCountry[Intl.DateTimeFormat().resolvedOptions().timeZone] || null; } catch {}
  const send = p => supabase.rpc('track', { v, p, c }).then(() => {}, () => {});
  const page = () => send(currentPage().slice(0, 120));
  page();
  addEventListener('lg:nav', page);
  setInterval(() => { if (document.visibilityState === 'visible') send(null); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') send(null); });
  } catch { /* counting must never break the site */ }
}
