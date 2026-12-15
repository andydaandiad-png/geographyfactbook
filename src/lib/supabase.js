import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_KEY;

// Null until the Supabase project is set up; pages show a notice instead of failing.
export const supabase = url && key ? createClient(url, key, { auth: { persistSession: true, storageKey: 'lg.auth' } }) : null;

export const usernameEmail = u => `${u.trim().toLowerCase()}@users.geographyfactbook.com`;

export async function signUp(username, password) {
  const r = await fetch(`${url}/functions/v1/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ username, password })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Could not create the account');
  return signIn(username, password);
}

export async function signIn(username, password) {
  const { error } = await supabase.auth.signInWithPassword({ email: usernameEmail(username), password });
  if (error) throw new Error(/invalid/i.test(error.message) ? 'Wrong username or password' : error.message);
}
