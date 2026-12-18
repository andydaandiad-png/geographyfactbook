// Looks up Wikipedia articles for a question, in the visitor's browser.
const WIKI = 'https://en.wikipedia.org';
const api = params => fetch(`${WIKI}/w/api.php?${new URLSearchParams({ format: 'json', origin: '*', ...params })}`).then(r => { if (!r.ok) throw new Error('Wikipedia did not answer'); return r.json(); });
const STOP = /^(what|who|whom|whose|which|where|when|why|how|is|are|was|were|do|does|did|can|could|tell me|give me|find|show me|explain|about|the|a|an|me|sources?|for|on|of|please)\b\s*/i;

export function searchTerms(q) {
  let s = q.trim().replace(/[?!.]+$/, '');
  for (let i = 0; i < 8; i++) { const t = s.replace(STOP, ''); if (t === s) break; s = t; }
  return s || q;
}

export async function findSources(question, n = 3) {
  const terms = searchTerms(question);
  const found = await api({ action: 'query', list: 'search', srsearch: terms, srlimit: String(Math.max(n, 5)), srprop: 'snippet' });
  const hits = (found.query?.search || []).filter(h => !/\(disambiguation\)$/.test(h.title)).slice(0, n);
  if (!hits.length) return [];
  const ex = await api({ action: 'query', prop: 'extracts', exintro: '1', explaintext: '1', exsentences: '10', redirects: '1', titles: hits.map(h => h.title).join('|') });
  const byTitle = {};
  for (const p of Object.values(ex.query?.pages || {})) byTitle[p.title] = p.extract || '';
  for (const r of ex.query?.redirects || []) byTitle[r.from] = byTitle[r.to];
  return hits.map((h, i) => ({
    id: String(i + 1),
    title: h.title,
    url: `${WIKI}/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`,
    snippet: h.snippet.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'"),
    text: (byTitle[h.title] || '').slice(0, 1800),
  }));
}
