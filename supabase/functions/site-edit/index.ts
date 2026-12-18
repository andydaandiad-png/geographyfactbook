// Owner-only site editor: Claude reads and changes the site's files on GitHub.
// Each call runs ONE model step, so no call gets near the function time limit; the
// browser keeps the conversation and the not-yet-published changes and calls again.
// Secrets (added by the owner in Supabase, never in code):
//   ANTHROPIC_API_KEY  the owner's Claude API key
//   GH_TOKEN           a fine-grained GitHub token with Contents: read and write on the repo
import { createClient } from 'npm:@supabase/supabase-js@2';

const REPO = 'andydaandiad-png/geographyfactbook';
const BRANCH = 'main';
// USD per million tokens: [input, output, 5-minute cache write, cache read]; Haiku costs more past 100k prompt tokens
const MODELS: Record<string, (promptTokens: number) => number[]> = {
  'claude-haiku-5-5': (p) => (p > 100_000 ? [0.5, 2.5, 0.625, 0.05] : [0.1, 0.5, 0.125, 0.01]),
  'claude-sonnet-5-5': () => [2, 10, 2.5, 0.1],
  'claude-opus-5-5': () => [4, 20, 5, 0.2],
};
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const SYSTEM = `You change the website geographyfactbook.com for its owner, Andy. The site's code is on GitHub (${REPO}); every published change deploys in about a minute.
Layout of the code:
- index.html: page shell (Vite entry). src/main.jsx, src/App.jsx: React app; src/pages/ (Admin, Ask) and src/components/ use the Astryx design system (@astryxdesign/core).
- public/legacy/app.js: most of the site (home, explore, country pages, study, flashcards, locker, XP). Vanilla JS, hash routes in the "routes" array.
- public/legacy/style.css: styles for the legacy pages; theme colors are CSS variables (--sea is the accent, --ink text, --paper cards, --line borders).
- public/legacy/capitals.js: the World capitals map on the Study page. public/legacy/glossary.js, continents.js: data.
- public/data/*.json: country data. Don't rewrite large data files.
Rules:
- Look before you change: use search_file and read_file to find the exact text, then make small edits with edit_file. Keep everything else working.
- edit_file's old_text must match the file exactly and only once. Read the lines first.
- The site must not mention AI anywhere visitors can see.
- Be quick and economical: don't read whole big files, read the lines you need.
- When you are done, reply with a short plain summary of what you changed (no code). The owner reviews and presses Publish.`;

const TOOLS = [
  { name: 'list_files', description: 'List files in the repo under a folder (no node_modules or dist).', input_schema: { type: 'object', properties: { folder: { type: 'string', description: 'e.g. "src" or "public/legacy". Empty for the top.' } } } },
  { name: 'search_file', description: 'Find lines in one file that contain some text (case-insensitive). Returns line numbers and the lines.', input_schema: { type: 'object', properties: { path: { type: 'string' }, text: { type: 'string' } }, required: ['path', 'text'] } },
  { name: 'read_file', description: 'Read lines of a file (1-based, inclusive). At most 400 lines per call.', input_schema: { type: 'object', properties: { path: { type: 'string' }, start_line: { type: 'integer' }, end_line: { type: 'integer' } }, required: ['path'] } },
  { name: 'edit_file', description: 'Replace text in a file. old_text must occur exactly once.', input_schema: { type: 'object', properties: { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } }, required: ['path', 'old_text', 'new_text'] } },
  { name: 'create_file', description: 'Create a new file, or replace a small file completely.', input_schema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
];

const gh = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    ...init, headers: { Authorization: `Bearer ${Deno.env.get('GH_TOKEN')}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(init.headers || {}) },
  });
  const body = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${body?.message || 'error'}`);
  return body;
};
const decode = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
const safePath = (p: string) => { const s = String(p || '').replace(/^\/+/, ''); if (!s || s.includes('..') || /^(\.git|\.github|node_modules|dist)\//.test(s) || s === '.env') throw new Error('That path is off limits'); return s; };

// staged: { path: newContent } for changes not published yet
async function fileText(path: string, staged: Record<string, string>) {
  if (path in staged) return staged[path];
  const f = await gh(`/contents/${encodeURI(path)}?ref=${BRANCH}`);
  if (Array.isArray(f)) throw new Error('That is a folder');
  if (f.content) return decode(f.content);
  const blob = await gh(`/git/blobs/${f.sha}`); // files over 1 MB
  return decode(blob.content);
}

async function runTool(name: string, input: any, staged: Record<string, string>): Promise<string> {
  if (name === 'list_files') {
    const tree = await gh(`/git/trees/${BRANCH}?recursive=1`);
    const pre = String(input.folder || '').replace(/^\/+|\/+$/g, '');
    const items = tree.tree.filter((t: any) => t.type === 'blob' && (!pre || t.path.startsWith(pre + '/')) && !/^(node_modules|dist)\//.test(t.path))
      .map((t: any) => `${t.path} (${t.size} bytes)`);
    const extra = Object.keys(staged).filter((p) => !items.some((i: string) => i.startsWith(p + ' '))).map((p) => `${p} (new, not published)`);
    const all = items.concat(extra);
    return all.slice(0, 300).join('\n') + (all.length > 300 ? `\n…and ${all.length - 300} more` : '');
  }
  const path = safePath(input.path);
  if (name === 'search_file') {
    const lines = (await fileText(path, staged)).split('\n'), q = String(input.text).toLowerCase();
    const hits = lines.map((l, i) => [i + 1, l] as const).filter(([, l]) => l.toLowerCase().includes(q)).slice(0, 40);
    return hits.length ? hits.map(([n, l]) => `${n}: ${l.length > 300 ? l.slice(0, 300) + '…' : l}`).join('\n') : 'No matches';
  }
  if (name === 'read_file') {
    const lines = (await fileText(path, staged)).split('\n');
    const a = Math.max(1, input.start_line || 1), b = Math.min(lines.length, input.end_line || a + 199, a + 399);
    return `${path} has ${lines.length} lines. Lines ${a}-${b}:\n` + lines.slice(a - 1, b).map((l, i) => `${a + i}: ${l.length > 2000 ? l.slice(0, 2000) + '…(line cut)' : l}`).join('\n');
  }
  if (name === 'edit_file') {
    const text = await fileText(path, staged), n = text.split(input.old_text).length - 1;
    if (n !== 1) return `Not changed: old_text was found ${n} times. It must match exactly once.`;
    staged[path] = text.replace(input.old_text, () => input.new_text);
    return 'Changed.';
  }
  if (name === 'create_file') { staged[path] = String(input.content); return 'Saved.'; }
  return 'Unknown tool';
}

async function publish(staged: Record<string, string>, message: string) {
  const ref = await gh(`/git/ref/heads/${BRANCH}`);
  const head = await gh(`/git/commits/${ref.object.sha}`);
  const tree = await gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree: Object.entries(staged).map(([path, content]) => ({ path: safePath(path), mode: '100644', type: 'blob', content })) }) });
  const commit = await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [head.sha] }) });
  await gh(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
  return commit.sha;
}

async function undoLast() { // puts back the files from before the newest commit, as a new commit
  const ref = await gh(`/git/ref/heads/${BRANCH}`);
  const head = await gh(`/git/commits/${ref.object.sha}`);
  if (!head.parents?.length) throw new Error('Nothing to undo');
  const commit = await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message: `Undo: ${head.message.split('\n')[0]}`, tree: (await gh(`/git/commits/${head.parents[0].sha}`)).tree.sha, parents: [head.sha] }) });
  await gh(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
  return { sha: commit.sha, undone: head.message.split('\n')[0] };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: 'Sign in first' }, 401);
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: me } = await admin.from('profiles').select('is_owner').eq('id', user.id).maybeSingle();
    if (!me?.is_owner) return json({ error: 'Only the site owner can edit the site' }, 403);
    const key = Deno.env.get('ANTHROPIC_API_KEY'), tok = Deno.env.get('GH_TOKEN');
    if (!key || !tok) return json({ setup: true, missing: [!key && 'ANTHROPIC_API_KEY', !tok && 'GH_TOKEN'].filter(Boolean) }, 400);

    const body = await req.json();
    if (body.action === 'publish') {
      const staged = body.staged || {};
      if (!Object.keys(staged).length) return json({ error: 'No changes to publish' }, 400);
      return json({ sha: await publish(staged, String(body.message || 'Edit from the admin page').slice(0, 200)) });
    }
    if (body.action === 'undo') return json(await undoLast());
    if (body.action === 'status') return json({ ok: true });

    // one model step
    const staged: Record<string, string> = body.staged || {};
    const messages = body.messages || [];
    const MODEL = body.model in MODELS ? body.model : DEFAULT_MODEL;
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }], tools: TOOLS, messages }),
    });
    const out = await r.json();
    if (!r.ok) return json({ error: `Claude API: ${out?.error?.message || r.status}` }, 502);
    // record what this call cost, from the model's list prices
    const u = out.usage || {};
    const prompt = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    const [pi, po, pw, pr] = MODELS[MODEL](prompt);
    const cost = ((u.input_tokens || 0) * pi + (u.output_tokens || 0) * po + (u.cache_creation_input_tokens || 0) * pw + (u.cache_read_input_tokens || 0) * pr) / 1e6;
    await admin.from('api_spend').insert({ input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0, cache_write_tokens: u.cache_creation_input_tokens || 0, cache_read_tokens: u.cache_read_input_tokens || 0, cost });
    const results: any[] = [];
    const steps: { tool: string; label: string; result: string }[] = [];
    for (const block of out.content || []) {
      if (block.type !== 'tool_use') continue;
      let res: string;
      try { res = await runTool(block.name, block.input || {}, staged); } catch (e) { res = 'Error: ' + (e as Error).message; }
      results.push({ type: 'tool_result', tool_use_id: block.id, content: res.length > 30000 ? res.slice(0, 30000) + '\n…(cut)' : res });
      steps.push({ tool: block.name, label: block.input?.path || block.input?.folder || '', result: res.slice(0, 200) });
    }
    const next = [...messages, { role: 'assistant', content: out.content }];
    if (results.length) next.push({ role: 'user', content: results });
    const text = (out.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
    return json({ messages: next, staged, steps, text, done: out.stop_reason !== 'tool_use', usage: out.usage, cost });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
