import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';

export const PROFILE_FIELDS = 'id, username, is_admin, is_owner, avatar_url, title, badges, level_grant, created_at';

// Current session plus this user's profile row.
export function useAccount() {
  const [state, set] = useState({ loading: !!supabase, session: null, profile: null });
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const load = async session => {
      let profile = null;
      if (session) ({ data: profile } = await supabase.from('profiles').select(PROFILE_FIELDS).eq('id', session.user.id).maybeSingle());
      if (alive) set({ loading: false, session, profile });
    };
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => load(session));
    const reload = () => supabase.auth.getSession().then(({ data }) => load(data.session));
    addEventListener('lg:profile-changed', reload);
    return () => { alive = false; sub.subscription.unsubscribe(); removeEventListener('lg:profile-changed', reload); };
  }, []);
  return state;
}

export const profileChanged = () => dispatchEvent(new Event('lg:profile-changed'));

// XP needed to reach a level, matching the level curve in public/legacy/app.js.
export const xpForLevel = lv => { let xp = 0; for (let k = 1; k < lv; k++) xp += 100 + 50 * (k - 1); return xp; };

// An admin-granted level lifts this browser's XP up to that level (never lowers it).
export function applyLevelGrant(level) {
  if (!level) return;
  try {
    const need = xpForLevel(level), have = JSON.parse(localStorage.getItem('lg.xp') || '0');
    if (have < need) { localStorage.setItem('lg.xp', JSON.stringify(need)); window.__lg?.renderMe?.(); }
  } catch {}
}
