// Returns Google Analytics numbers for verified (admin) accounts only.
// Secrets: GA_SA_KEY (service account JSON), GA_PROPERTY_ID (numeric property ID).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const b64url = (buf: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof buf === 'string' ? new TextEncoder().encode(buf) : new Uint8Array(buf as ArrayBuffer);
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

let cached: { token: string; exp: number } | null = null;
async function googleToken(sa: { client_email: string; private_key: string }) {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64url(sig)}` }),
  });
  const t = await r.json();
  if (!r.ok) throw new Error('Google sign-in failed: ' + (t.error_description || t.error || r.status));
  cached = { token: t.access_token, exp: Date.now() + t.expires_in * 1000 };
  return cached.token;
}

// Signs in as the site owner's own Google account with a saved refresh token.
// Secrets: GA_CLIENT_ID, GA_CLIENT_SECRET, GA_REFRESH_TOKEN (used instead of GA_SA_KEY when set).
async function oauthToken(o: { id?: string; secret?: string; refresh?: string }) {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: o.id!, client_secret: o.secret!, refresh_token: o.refresh! }),
  });
  const t = await r.json();
  if (!r.ok) throw new Error('Google sign-in failed: ' + (t.error_description || t.error || r.status));
  cached = { token: t.access_token, exp: Date.now() + t.expires_in * 1000 };
  return cached.token;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const auth = req.headers.get('Authorization') ?? '';
  const url = Deno.env.get('SUPABASE_URL')!;
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: 'Sign in first' }, 401);
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: me } = await admin.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  if (!me?.is_admin) return json({ error: 'Only verified accounts can see this' }, 403);

  const rawKey = Deno.env.get('GA_SA_KEY'), prop = Deno.env.get('GA_PROPERTY_ID');
  const oauth = { id: Deno.env.get('GA_CLIENT_ID'), secret: Deno.env.get('GA_CLIENT_SECRET'), refresh: Deno.env.get('GA_REFRESH_TOKEN') };
  const hasOAuth = !!(oauth.id && oauth.secret && oauth.refresh);
  if (!prop || (!hasOAuth && !rawKey)) return json({ error: 'Google Analytics is not connected yet', setup: true }, 503);
  try {
    const token = hasOAuth ? await oauthToken(oauth) : await googleToken(JSON.parse(rawKey!));
    const ga = async (path: string, body: unknown) => {
      const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${prop}:${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'Google Analytics error ' + r.status); return j;
    };
    const num = (rep: any, row = 0, col = 0) => Number(rep.rows?.[row]?.metricValues?.[col]?.value ?? 0);
    const metrics = [{ name: 'totalUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }];
    const [rt, ranges, countries, daily] = await Promise.all([
      ga('runRealtimeReport', { metrics: [{ name: 'activeUsers' }] }),
      ga('batchRunReports', { requests: [['today', 'today'], ['7daysAgo', 'today'], ['28daysAgo', 'today'], ['2020-01-01', 'today']].map(([s, e]) => ({ dateRanges: [{ startDate: s, endDate: e }], metrics })) }),
      ga('runReport', { dateRanges: [{ startDate: '28daysAgo', endDate: 'today' }], dimensions: [{ name: 'country' }], metrics: [{ name: 'totalUsers' }], orderBys: [{ metric: { metricName: 'totalUsers' }, desc: true }], limit: 10 }),
      ga('runReport', { dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }], dimensions: [{ name: 'date' }], metrics: [{ name: 'totalUsers' }], orderBys: [{ dimension: { dimensionName: 'date' } }] }),
    ]);
    const label = ['today', 'last7', 'last28', 'allTime'];
    const periods = Object.fromEntries(ranges.reports.map((rep: any, i: number) => [label[i], { users: num(rep, 0, 0), sessions: num(rep, 0, 1), views: num(rep, 0, 2) }]));
    return json({
      online: num(rt),
      periods,
      countries: (countries.rows ?? []).map((r: any) => ({ country: r.dimensionValues[0].value, users: Number(r.metricValues[0].value) })),
      daily: (daily.rows ?? []).map((r: any) => ({ date: r.dimensionValues[0].value, users: Number(r.metricValues[0].value) })),
      at: new Date().toISOString(),
    });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
