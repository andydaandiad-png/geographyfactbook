import { supabase } from './supabase.js';

// Keeps XP, streaks, decks and card reviews in the account (table user_progress), so they follow you
// to any device. The site itself reads and writes localStorage; this copies it both ways.
const KEYS = ['xp', 'packs', 'inv', 'eq', 'srs', 'log', 'sec', 'decks', 'daily', 'quizbest'];
const OWNER = 'lg.owner'; // whose progress this browser holds; empty for a visitor without an account
const read = () => { const o = {}; for (const k of KEYS) { try { const v = localStorage.getItem('lg.' + k); if (v != null) o[k] = JSON.parse(v); } catch {} } return o; };
const write = o => { for (const k of KEYS) { try { o[k] === undefined ? localStorage.removeItem('lg.' + k) : localStorage.setItem('lg.' + k, JSON.stringify(o[k])); } catch {} } };

const by = (a = {}, b = {}, pick) => { const o = { ...a }; for (const k in b) o[k] = k in a ? pick(a[k], b[k]) : b[k]; return o; };
const max = (a, b) => Math.max(a, b);
// Combines two copies without losing anything from either.
export function merge(a, b) {
  const ahead = (a.xp || 0) >= (b.xp || 0) ? a : b, o = { ...a, ...b, ...ahead };
  o.xp = max(a.xp || 0, b.xp || 0);
  if (a.inv || b.inv) o.inv = by(a.inv, b.inv, (x, y) => (typeof x === 'number' && typeof y === 'number' ? max(x, y) : x || y));
  if (a.srs || b.srs) o.srs = by(a.srs, b.srs, (x, y) => ((x.l || 0) >= (y.l || 0) ? x : y));
  if (a.log || b.log) o.log = by(a.log, b.log, max);
  if (a.quizbest || b.quizbest) o.quizbest = by(a.quizbest, b.quizbest, max);
  if (a.sec || b.sec) o.sec = by(a.sec, b.sec, (x, y) => by(x, y, max));
  if (a.daily || b.daily) o.daily = by(a.daily, b.daily, (x, y) => (x.g.length >= y.g.length ? x : y));
  if (a.decks || b.decks) o.decks = [...(a.decks || []), ...(b.decks || []).filter(d => !(a.decks || []).some(e => e.id === d.id))];
  return o;
}

let uid = null, saved = '', seen = '', timer = 0;
async function pull() {
  const { data, error } = await supabase.from('user_progress').select('data,updated_at').eq('user_id', uid).maybeSingle();
  if (error) return false;
  if (data && data.updated_at === seen) return true;
  seen = data?.updated_at || '';
  const before = JSON.stringify(read());
  const now = merge(read(), data?.data || {});
  write(now); saved = JSON.stringify(data?.data || {});
  if (JSON.stringify(read()) !== before) { try { window.__lg?.renderMe?.(); } catch {} }
  return true;
}
async function push() {
  if (!uid) return true;
  const o = read(), s = JSON.stringify(o); if (s === saved) return true;
  const at = new Date().toISOString();
  const { data, error } = await supabase.from('user_progress').upsert({ user_id: uid, data: o, updated_at: at }).select('updated_at').maybeSingle();
  if (error) return false;
  saved = s; seen = data?.updated_at || at; return true;
}

export async function startProgress(id) {
  if (!supabase || !id || uid === id) return;
  let owner = null; try { owner = localStorage.getItem(OWNER); } catch {}
  if (owner && owner !== id) write({}); // a different account used this browser: don't mix the two
  uid = id;
  if (!await pull()) { uid = null; return; }
  try { localStorage.setItem(OWNER, id); } catch {}
  await push();
  clearInterval(timer); timer = setInterval(push, 5000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') push(); else if (uid) push().then(ok => ok && pull()); });
}
// Before signing out: save, then clear this browser so the next person starts fresh.
export async function endProgress() {
  clearInterval(timer);
  if (uid && await push()) { write({}); try { localStorage.removeItem(OWNER); } catch {} }
  uid = null;
}
