import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Markdown } from '@astryxdesign/core/Markdown';
import { Citation } from '@astryxdesign/core/Citation';
import { ChatMessageList, ChatMessage, ChatMessageBubble, ChatSystemMessage, ChatComposer } from '@astryxdesign/core/Chat';
import { findSources } from '../lib/sources.js';
import { supabase } from '../lib/supabase.js';

// Everything here runs in the visitor's own browser: questions go to Wikipedia's
// public search, and answers are written by a small model downloaded once and kept
// in the browser. Nothing is sent to a server of ours, and it costs nothing to run.
const MODELS = {
  quick: { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', name: 'Quick', size: 'about 300 MB' },
  better: { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', name: 'Better', size: 'about 1 GB' },
};
const EXAMPLES = ['Why is the Dead Sea so salty?', 'How were the Himalayas formed?', 'What is the capital of Australia and why?', 'Sources about the Amazon rainforest'];
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };

let enginePromise = null; // shared across visits to this page
async function loadEngine(modelId, onProgress) {
  const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
  const worker = new Worker(new URL('../lib/llmWorker.js', import.meta.url), { type: 'module' });
  return CreateWebWorkerMLCEngine(worker, modelId, { initProgressCallback: onProgress });
}

function prompt(sources) {
  return 'You are a friendly study helper on a geography website for students. ' +
    'Answer the question in 2 to 5 short sentences, using ONLY the numbered sources below. ' +
    'After each fact, cite the source it came from like [1] or [2]. ' +
    'If the sources do not answer the question, say you could not find it in the sources. Never make facts up.\n\nSources:\n' +
    sources.map(s => `[${s.id}] ${s.title}: ${s.text}`).join('\n\n');
}

function SourceList({ sources }) {
  if (!sources?.length) return null;
  return (
    <Stack gap={2}>
      <Text size="sm" color="secondary">Sources</Text>
      <Stack direction="horizontal" gap={2} wrap="wrap">
        {sources.map(s => <Citation key={s.id} number={+s.id} source={{ title: s.title, url: s.url }} />)}
      </Stack>
    </Stack>
  );
}

function SourceCards({ sources }) {
  return (
    <Stack gap={2}>
      {sources.map(s => (
        <Card key={s.id} padding={3}>
          <Stack gap={1}>
            <a href={s.url} target="_blank" rel="noopener noreferrer" className="ask-src-title">{s.title}</a>
            <Text size="sm" color="secondary">{(s.text || s.snippet).slice(0, 260).replace(/\s\S*$/, '')}…</Text>
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}

export default function Ask() {
  const [mode, setMode] = useState('answer');
  const [gpu, setGpu] = useState(null); // null = checking, true/false
  const [server, setServer] = useState(null); // null = checking, true = answers from the site's server, false = not set up
  const [model, setModel] = useState(null); // { state: 'loading'|'ready'|'error', key, progress, text }
  const [msgs, setMsgs] = useState([]);
  const [busy, setBusy] = useState(false);
  const engine = useRef(null);
  const stopped = useRef(false);

  useEffect(() => {
    (async () => {
      // answers written by the site's server need nothing from the visitor's browser
      let srv = false;
      try { const { data } = await supabase.functions.invoke('ask', { body: { ping: true } }); srv = !!data?.ready; } catch {}
      setServer(srv);
      let ok = false;
      try { ok = !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch {}
      setGpu(ok);
      if (srv) return;
      if (!ok) setMode('sources');
      else if (MODELS[store.get('lg.askmodel')]) start(store.get('lg.askmodel'));
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = useCallback(key => {
    setModel({ state: 'loading', key, progress: 0, text: 'Starting…' });
    if (!enginePromise || enginePromise.key !== key) {
      enginePromise = loadEngine(MODELS[key].id, p => setModel(m => m && m.state === 'loading' ? { ...m, progress: Math.round((p.progress || 0) * 100), text: p.text } : m));
      enginePromise.key = key;
    }
    enginePromise.then(e => { engine.current = e; store.set('lg.askmodel', key); setModel({ state: 'ready', key }); },
      err => { enginePromise = null; store.set('lg.askmodel', null); const m = String(err?.message || err); setModel({ state: 'error', key, text: /failed to fetch|network|load failed/i.test(m) ? 'The download was blocked or cut off. Some school and work networks block it, so try again on a home network. Find sources still works here.' : m }); setMode('sources'); });
  }, []);

  const update = (i, patch) => setMsgs(list => list.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  const ask = useCallback(async raw => {
    const q = raw.trim(); if (!q || busy) return;
    const findOnly = mode === 'sources' || /^(find |give me |show me )?sources?\b/i.test(q);
    let i;
    setMsgs(list => { i = list.length + 1; return [...list, { from: 'user', text: q }, { from: 'bot', text: '', state: 'searching' }]; });
    setBusy(true); stopped.current = false;
    try {
      const sources = await findSources(q, findOnly ? 5 : 3);
      if (!sources.length) { update(i, { state: 'done', text: 'I couldn\'t find any articles about that. Try different words, like a place name.' }); return; }
      if (!findOnly && server) {
        update(i, { state: 'writing', sources });
        const { data, error } = await supabase.functions.invoke('ask', { body: { question: q, sources: sources.map(s => ({ title: s.title, text: s.text })) } });
        let b = data; if (error) { try { b = await error.context.json(); } catch { b = {}; } }
        if (b?.text) { update(i, { state: 'done', text: b.text }); return; }
        if (model?.state !== 'ready') { update(i, { state: 'done', sources, list: true, text: (b?.message || 'Couldn’t write an answer right now.') + ' Here are articles that should help:' }); return; }
      }
      if (findOnly || model?.state !== 'ready') {
        update(i, { state: 'done', sources, list: true, text: findOnly ? 'Here are some articles about that:' : 'Here are articles that should answer it. Turn on written answers above to get a short answer with sources too.' });
        return;
      }
      update(i, { state: 'writing', sources });
      const stream = await engine.current.chat.completions.create({
        stream: true, temperature: 0.3, max_tokens: 450,
        messages: [{ role: 'system', content: prompt(sources) }, { role: 'user', content: q }],
      });
      let text = '';
      for await (const chunk of stream) {
        if (stopped.current) break;
        text += chunk.choices[0]?.delta?.content || '';
        update(i, { text });
      }
      update(i, { state: 'done', text: text.trim() || 'I couldn\'t write an answer. The sources below should help.' });
    } catch (e) {
      update(i, { state: 'done', text: 'Something went wrong: ' + (e?.message || e) + '. Try again in a moment.' });
    } finally { setBusy(false); }
  }, [busy, mode, model, server]);

  const stop = () => { stopped.current = true; try { engine.current?.interruptGenerate(); } catch {} };
  const ready = model?.state === 'ready';

  return (
    <Stack gap={5} className="ask-page">
      <Stack gap={1}>
        <Heading level={1}>Ask</Heading>
        <Text color="secondary">Ask a question about any place or topic and get a short answer with its sources, or just find articles to read.</Text>
      </Stack>

      {server === false && gpu === false && (
        <Banner status="info" title="Written answers need a newer browser"
          description="This browser can't run written answers. Use Chrome or Edge on a computer for those. Finding sources works everywhere." />
      )}

      {server === false && gpu && mode === 'answer' && !ready && (
        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={3}>Turn on written answers</Heading>
            <Text color="secondary">Answers are written right here in your browser, so it's free and your questions stay private. It downloads once, then it's saved for next time. Answers can be wrong, so check the sources.</Text>
            {model?.state === 'loading' ? (
              <Stack gap={1}>
                <ProgressBar label={`Downloading ${MODELS[model.key].name}`} value={model.progress} hasValueLabel />
                <Text size="sm" color="secondary">{model.progress < 100 ? 'Downloading… you can keep using the site in another tab.' : 'Getting ready…'}</Text>
              </Stack>
            ) : (
              <Stack direction="horizontal" gap={2} wrap="wrap">
                <Button variant="primary" label={`Quick (${MODELS.quick.size})`} onClick={() => start('quick')} />
                <Button variant="secondary" label={`Better (${MODELS.better.size})`} onClick={() => start('better')} />
              </Stack>
            )}
            {model?.state === 'error' && <Banner status="error" title="Couldn't start written answers" description={model.text} />}
          </Stack>
        </Card>
      )}

      <Card padding={0} className="ask-chat">
        <ChatMessageList align="top" isStreaming={busy} emptyState={
          <Stack gap={3} padding={5}>
            <Text color="secondary">Try one of these:</Text>
            <Stack direction="horizontal" gap={2} wrap="wrap">
              {EXAMPLES.map(e => <Button key={e} variant="secondary" size="sm" label={e} onClick={() => ask(e)} />)}
            </Stack>
          </Stack>
        }>
          {msgs.map((m, i) => m.from === 'user' ? (
            <ChatMessage key={i} sender="user"><ChatMessageBubble>{m.text}</ChatMessageBubble></ChatMessage>
          ) : m.state === 'searching' ? (
            <ChatSystemMessage key={i}>Looking for sources…</ChatSystemMessage>
          ) : (
            <ChatMessage key={i} sender="assistant">
              <ChatMessageBubble variant="ghost">
                <Stack gap={3}>
                  {m.text && <Markdown isStreaming={m.state === 'writing'} sources={Object.fromEntries((m.sources || []).map(s => [s.id, { title: s.title, url: s.url }]))} citationStyle="number">{m.text}</Markdown>}
                  {m.list ? <SourceCards sources={m.sources} /> : m.state === 'done' && <SourceList sources={m.sources} />}
                </Stack>
              </ChatMessageBubble>
            </ChatMessage>
          ))}
        </ChatMessageList>
        <div className="ask-composer">
          <ChatComposer onSubmit={ask} onStop={stop} isStopShown={busy && ready && mode === 'answer'}
            placeholder={mode === 'answer' ? 'Ask a question…' : 'What do you want sources about?'}
            footerActions={
              <Stack direction="horizontal" gap={1}>
                <ToggleButton size="sm" label="Answer" isPressed={mode === 'answer'} isDisabled={!server && gpu === false} onPressedChange={() => setMode('answer')}>Answer</ToggleButton>
                <ToggleButton size="sm" label="Find sources" isPressed={mode === 'sources'} onPressedChange={() => setMode('sources')}>Find sources</ToggleButton>
              </Stack>
            } />
        </div>
      </Card>
      {server && <Text size="sm" color="secondary">For written answers, your question and the articles are sent to Google to write the answer, and Google may use them to improve its services. Don’t type personal information. Answers can be wrong, so check the sources.</Text>}
      <Text size="sm" color="secondary">Articles from <a href="https://en.wikipedia.org" target="_blank" rel="noopener noreferrer">Wikipedia</a>, available under CC BY-SA 4.0.</Text>
    </Stack>
  );
}
