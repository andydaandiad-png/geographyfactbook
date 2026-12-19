// Writes a short answer with numbered sources for the Ask page, using Google's free Gemini API.
// The browser finds the Wikipedia articles and sends them here; this adds nothing else.
// Secret: GEMINI_API_KEY (added by the owner in Supabase). Limits: 30 answers an hour per visitor,
// 1,200 a day for the whole site, so the free quota lasts.
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash'];
const PER_HOUR = 30, PER_DAY = 1200;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const SYSTEM = 'You are a friendly study helper on a geography website for students. ' +
  'Answer the question in 2 to 5 short sentences, using ONLY the numbered sources given. ' +
  'After each fact, cite the source it came from like [1] or [2]. ' +
  'If the sources do not answer the question, say you could not find it in the sources. Never make facts up. ' +
  'Plain text only, no headings. Do not mention being an AI.';

async function hash(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('gfb-ask:' + s));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const key = Deno.env.get('GEMINI_API_KEY');
    const body = await req.json().catch(() => ({}));
    if (body.ping) return json({ ready: !!key });
    if (!key) return json({ error: 'not_set_up' }, 503);

    const question = String(body.question || '').trim().slice(0, 500);
    const sources = (Array.isArray(body.sources) ? body.sources : []).slice(0, 5)
      .map((s: any, i: number) => ({ id: String(i + 1), title: String(s.title || '').slice(0, 200), text: String(s.text || '').slice(0, 2000) }))
      .filter((s: any) => s.title && s.text);
    if (!question || !sources.length) return json({ error: 'Ask a question' }, 400);

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const who = await hash((req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown');
    const hourAgo = new Date(Date.now() - 3600e3).toISOString(), dayAgo = new Date(Date.now() - 86400e3).toISOString();
    const [{ count: mine }, { count: all }] = await Promise.all([
      db.from('ask_log').select('id', { count: 'exact', head: true }).eq('who', who).gte('at', hourAgo),
      db.from('ask_log').select('id', { count: 'exact', head: true }).gte('at', dayAgo),
    ]);
    if ((mine ?? 0) >= PER_HOUR) return json({ error: 'busy', message: 'You’ve asked a lot this hour. Try again later, or use Find sources.' }, 429);
    if ((all ?? 0) >= PER_DAY) return json({ error: 'busy', message: 'Answers are used up for today. Find sources still works.' }, 429);
    await db.from('ask_log').insert({ who });
    if (Math.random() < 0.02) await db.from('ask_log').delete().lt('at', new Date(Date.now() - 3 * 86400e3).toISOString());

    const prompt = 'Sources:\n' + sources.map((s: any) => `[${s.id}] ${s.title}: ${s.text}`).join('\n\n') + `\n\nQuestion: ${question}`;
    let last = '';
    for (const model of MODELS) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.3, maxOutputTokens: 500 },
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (r.ok) {
        const text = (out.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('').trim();
        if (text) return json({ text });
        last = 'No answer came back';
      } else {
        last = out?.error?.message || `Error ${r.status}`;
        if (r.status === 429) return json({ error: 'busy', message: 'Answers are busy right now. Try again in a minute, or use Find sources.' }, 429);
      }
    }
    return json({ error: 'failed', message: last }, 502);
  } catch (e) {
    return json({ error: 'failed', message: (e as Error).message }, 500);
  }
});
