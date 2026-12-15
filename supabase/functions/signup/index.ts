// Creates a username + password account. No email is collected: the username is
// turned into an internal address that is never emailed.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let body: { username?: string; password?: string };
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const username = String(body.username ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return json({ error: 'Usernames are 3–20 letters, numbers or underscores' }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: 'Passwords need 8–72 characters' }, 400);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: taken } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
  if (taken) return json({ error: 'That username is taken' }, 409);
  const { error } = await admin.auth.admin.createUser({
    email: `${username}@users.geographyfactbook.com`, password, email_confirm: true, user_metadata: { username },
  });
  if (error) return json({ error: /already/i.test(error.message) ? 'That username is taken' : 'Could not create the account' }, 400);
  return json({ ok: true });
});
