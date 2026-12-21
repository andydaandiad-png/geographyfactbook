import { supabase } from './supabase.js';

// Edits the owner made in edit mode (table site_overrides), applied to the page for every visitor.
// Each element of the legacy page gets a stable key (data-ovp) the first time it is seen:
// the id of its nearest ancestor with an id, plus its child positions from there.

const ROOT_SEL = '.legacy-root';
const SKIP = '#edit-ui, #edit-pencil, script, style, svg *';
const STYLE_KEYS = { color: 'color', bg: 'backgroundColor', size: 'fontSize', weight: 'fontWeight', align: 'textAlign', radius: 'borderRadius' };
const INLINE = new Set(['B', 'I', 'EM', 'STRONG', 'SMALL', 'SPAN', 'BR', 'SUP', 'SUB', 'U', 'MARK']);
const SAFE_URL = /^(https?:\/\/|#|mailto:)/i;

let list = [];
let started = false;
const listeners = new Set();
export const onOverrides = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export const getOverrides = () => list;

export const currentPage = () => decodeURIComponent(location.hash.slice(1)) || 'home';
export const pagePattern = h => h.replace(/^(country|state|city|continent|ocean|info|learn|learnc|deck|admin-account)-.+$/, '$1-*');
const pagesNow = () => { const h = currentPage(); return new Set([h, pagePattern(h), '*']); };

export function keyOf(el) {
  if (el.dataset.ovp) return el.dataset.ovp;
  const steps = []; let n = el;
  while (n && !n.id && n.parentElement) { steps.unshift([...n.parentElement.children].indexOf(n)); n = n.parentElement; }
  return (n && n.id ? n.id : 'root') + ':' + steps.join('.');
}
function stamp(root) {
  for (const el of root.querySelectorAll('*:not([data-ovp])')) {
    if (el.closest(SKIP)) continue;
    el.dataset.ovp = keyOf(el);
  }
}
const find = (root, key) => root.querySelector(`[data-ovp="${CSS.escape(key)}"]`);

function remember(el) {
  if (el.dataset.ovSaved) return;
  el.dataset.ovSaved = '1';
  el.dataset.ovText = el.textContent;
  el.dataset.ovStyle = el.getAttribute('style') || '';
  if (el.hasAttribute('href')) el.dataset.ovHref = el.getAttribute('href');
  if (el.hasAttribute('src')) el.dataset.ovSrc = el.getAttribute('src');
}

export function applyOverrides() {
  const root = document.querySelector(ROOT_SEL); if (!root) return;
  if (document.getElementById('loadtxt') || !document.getElementById('app')?.children.length) return; // page still loading
  stamp(root);
  const pages = pagesNow();
  for (const o of list) {
    if (!pages.has(o.page)) continue;
    const el = find(root, o.target); if (!el) continue;
    remember(el);
    const v = o.value || {};
    if (o.kind === 'text' && typeof v.text === 'string' && el.textContent !== v.text && [...el.children].every(c => INLINE.has(c.tagName))) el.textContent = v.text;
    else if (o.kind === 'hide') el.classList.add('ov-hidden');
    else if (o.kind === 'style') for (const [k, prop] of Object.entries(STYLE_KEYS)) { if (v[k] && String(v[k]).length < 40) el.style[prop] = v[k]; }
    else if (o.kind === 'href' && SAFE_URL.test(v.href || '') && el.getAttribute('href') !== v.href) el.setAttribute('href', v.href);
    else if (o.kind === 'src' && /^https?:\/\//i.test(v.src || '') && el.getAttribute('src') !== v.src) el.setAttribute('src', v.src);
    else if (o.kind === 'move') {
      const parent = el.parentElement, before = v.before ? find(root, v.before) : null;
      if (before && before.parentElement === parent) { if (el.nextElementSibling !== before) parent.insertBefore(el, before); }
      else if (!v.before && parent.lastElementChild !== el) parent.appendChild(el);
    }
  }
}

// Puts back everything an override changed, then re-renders the page and applies what's left.
export function resetApplied() {
  const root = document.querySelector(ROOT_SEL); if (!root) return;
  for (const el of root.querySelectorAll('[data-ov-saved]')) {
    if (el.children.length === 0 || el.textContent !== el.dataset.ovText) el.textContent = el.dataset.ovText;
    el.setAttribute('style', el.dataset.ovStyle); if (!el.dataset.ovStyle) el.removeAttribute('style');
    if (el.dataset.ovHref != null) el.setAttribute('href', el.dataset.ovHref);
    if (el.dataset.ovSrc != null) el.setAttribute('src', el.dataset.ovSrc);
    delete el.dataset.ovSaved;
  }
  root.querySelectorAll('.ov-hidden').forEach(el => el.classList.remove('ov-hidden'));
  try { window.__lg?.route(); } catch {}
  setTimeout(applyOverrides, 50);
}

async function load() {
  const { data } = await supabase.from('site_overrides').select('id,page,target,kind,value,created_at,updated_at').order('created_at');
  if (Array.isArray(data)) { const had = list.length; list = data; if (had) resetApplied(); else applyOverrides(); listeners.forEach(f => f(list)); }
}

export function startOverrides() {
  if (started || !supabase) return; started = true;
  load();
  let t = 0;
  const kick = () => { clearTimeout(t); t = setTimeout(applyOverrides, 80); };
  const wait = setInterval(() => {
    const root = document.querySelector(ROOT_SEL); if (!root) return;
    clearInterval(wait);
    new MutationObserver(muts => { if (muts.some(m => !(m.target.closest && m.target.closest(SKIP)))) kick(); }).observe(root, { childList: true, subtree: true });
  }, 100);
  addEventListener('hashchange', kick);
  // other visitors see the owner's edits as soon as they are saved
  try { supabase.channel('site-overrides').on('postgres_changes', { event: '*', schema: 'public', table: 'site_overrides' }, () => load()).subscribe(); } catch {}
}

export async function saveOverride(page, target, kind, value) {
  const { data, error } = await supabase.from('site_overrides').upsert({ page, target, kind, value, updated_at: new Date().toISOString() }, { onConflict: 'page,target,kind' }).select().single();
  if (error) throw error;
  list = list.filter(o => !(o.page === page && o.target === target && o.kind === kind)).concat(data);
  applyOverrides(); listeners.forEach(f => f(list));
  return data;
}
export async function removeOverrides(ids) {
  if (!ids.length) return;
  const { error } = await supabase.from('site_overrides').delete().in('id', ids);
  if (error) throw error;
  list = list.filter(o => !ids.includes(o.id));
  resetApplied(); listeners.forEach(f => f(list));
}
