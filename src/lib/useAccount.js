import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';

// Current session plus this user's profile row ({username, is_admin}).
export function useAccount() {
  const [state, set] = useState({ loading: !!supabase, session: null, profile: null });
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const load = async session => {
      let profile = null;
      if (session) ({ data: profile } = await supabase.from('profiles').select('id, username, is_admin').eq('id', session.user.id).maybeSingle());
      if (alive) set({ loading: false, session, profile });
    };
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => load(session));
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);
  return state;
}
