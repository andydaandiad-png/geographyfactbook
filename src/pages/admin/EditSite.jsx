import { useEffect, useRef, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Markdown } from '@astryxdesign/core/Markdown';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { ChatMessageList, ChatMessage, ChatMessageBubble, ChatSystemMessage, ChatComposer } from '@astryxdesign/core/Chat';
import { supabase } from '../../lib/supabase.js';

// Owner only. Describe a change; the site-edit function (Supabase) has Claude find and edit
// the files on GitHub. Nothing goes live until Publish; the site redeploys in about a minute.
const KEY = 'lg.siteedit';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const save = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
const MAX_STEPS = 16;
// Which model does the editing. Cheaper models are fine for small changes.
const MODELS = [
  ['claude-haiku-5-5', 'Quick', 'Cheapest. Small text or color changes.'],
  ['claude-sonnet-5-5', 'Normal', 'About half the cost of Best. Most changes.'],
  ['claude-opus-5-5', 'Best', 'Most expensive. Big or tricky changes.'],
];
const VERB = { list_files: 'Looked at files in', search_file: 'Searched', read_file: 'Read', edit_file: 'Changed', create_file: 'Wrote' };

async function call(body) {
  const { data, error } = await supabase.functions.invoke('site-edit', { body });
  if (error) { let b = {}; try { b = await error.context.json(); } catch {} return { ...b, error: b.error || (b.setup ? null : error.message) }; }
  return data;
}

export default function EditSite() {
  const init = load();
  const [messages, setMessages] = useState(init?.messages || []);
  const [staged, setStaged] = useState(init?.staged || {});
  const [log, setLog] = useState(init?.log || []);
  const [title, setTitle] = useState(init?.title || '');
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(null);
  const [note, setNote] = useState(null);
  const [tokens, setTokens] = useState(init?.tokens || { in: 0, out: 0 });
  const [undoArm, setUndoArm] = useState(false);
  const stop = useRef(false);
  const [model, setModel] = useState(() => { try { const m = localStorage.getItem('lg.editmodel'); return MODELS.some(x => x[0] === m) ? m : 'claude-sonnet-5-5'; } catch { return 'claude-sonnet-5-5'; } });
  const pickModel = m => { setModel(m); try { localStorage.setItem('lg.editmodel', m); } catch {} };
  const [credit, setCredit] = useState(null);
  const [newBal, setNewBal] = useState(null);
  const [editBal, setEditBal] = useState(false);
  const loadCredit = () => supabase.rpc('api_credit').then(({ data }) => { if (data) setCredit(data); });
  useEffect(() => { loadCredit(); }, []);
  async function saveBalance() {
    if (newBal == null) return;
    const { error } = await supabase.rpc('set_api_balance', { amount: newBal });
    if (error) setNote({ status: 'error', title: 'Couldn\'t save', text: error.message }); else { setEditBal(false); loadCredit(); }
  }
  useEffect(() => { save({ messages, staged, log, title, tokens }); }, [messages, staged, log, title, tokens]);
  useEffect(() => { call({ action: 'status' }).then(r => { if (r?.setup) setSetup(r.missing); }); }, []);

  const files = Object.keys(staged);
  const add = item => setLog(l => [...l, item]);

  async function send(text) {
    const q = text.trim(); if (!q || busy) return;
    setNote(null); setBusy(true); stop.current = false;
    if (!title) setTitle(q.slice(0, 120));
    add({ from: 'user', text: q });
    let msgs = [...messages, { role: 'user', content: q }], st = staged, used = { ...tokens };
    for (let i = 0; i < MAX_STEPS && !stop.current; i++) {
      const r = await call({ messages: msgs, staged: st, model });
      if (r?.setup) { setSetup(r.missing); break; }
      if (r?.error) { add({ from: 'note', text: 'Stopped: ' + r.error }); break; }
      msgs = r.messages; st = r.staged;
      used = { in: used.in + (r.usage?.input_tokens || 0) + (r.usage?.cache_read_input_tokens || 0) + (r.usage?.cache_creation_input_tokens || 0), out: used.out + (r.usage?.output_tokens || 0) };
      setMessages(msgs); setStaged(st); setTokens(used);
      r.steps.forEach(s => add({ from: 'step', text: `${VERB[s.tool] || s.tool} ${s.label}`.trim() + (s.result.startsWith('Not changed') || s.result.startsWith('Error') ? ` – ${s.result}` : '') }));
      if (r.text && r.done) add({ from: 'bot', text: r.text });
      if (r.done) break;
      if (i === MAX_STEPS - 1) add({ from: 'note', text: 'Paused after many steps to save credit. Say "keep going" to continue.' });
    }
    if (stop.current) add({ from: 'note', text: 'Stopped.' });
    setBusy(false); loadCredit();
  }

  async function publish() {
    setBusy(true);
    const r = await call({ action: 'publish', staged, message: title ? `Admin edit: ${title}` : 'Admin edit' });
    setBusy(false);
    if (r?.error) { setNote({ status: 'error', title: 'Couldn\'t publish', text: r.error }); return; }
    setNote({ status: 'success', title: 'Published', text: 'The site updates in about a minute. Refresh the page after that to see it.' });
    clear();
  }
  function clear() { setMessages([]); setStaged({}); setLog([]); setTitle(''); }
  async function undo() {
    if (!undoArm) { setUndoArm(true); setTimeout(() => setUndoArm(false), 5000); return; }
    setUndoArm(false); setBusy(true);
    const r = await call({ action: 'undo' });
    setBusy(false);
    setNote(r?.error ? { status: 'error', title: 'Couldn\'t undo', text: r.error } : { status: 'success', title: 'Undone', text: `Put back the site from before "${r.undone}". Live in about a minute.` });
  }

  if (setup) return (
    <Banner status="info" title="Connect your Claude API key and GitHub first"
      description={`Add these secrets in Supabase (Edge Functions, then Secrets): ${setup.join(' and ')}. Then come back to this page.`}
      endContent={<Button size="sm" variant="secondary" label="Open Supabase secrets" href="https://supabase.com/dashboard/project/gsmujwibnrlvxknsosej/functions/secrets" target="_blank" rel="noreferrer" />} />
  );

  return (
    <Stack gap={4}>
      <Card>
        <Stack gap={2}>
          <Text color="secondary" size="sm">Claude API credit left</Text>
          {credit?.balance != null && !editBal ? (
            <Stack direction="horizontal" gap={3} vAlign="center" wrap="wrap">
              <Heading level={2} className="stat-num">${Math.max(0, credit.remaining).toFixed(2)}</Heading>
              <Text color="secondary" size="sm">${Number(credit.spentSince).toFixed(2)} used since you set ${Number(credit.balance).toFixed(2)} on {new Date(credit.setAt).toLocaleDateString()}</Text>
              <Button size="sm" variant="tertiary" label="Update balance" onClick={() => { setNewBal(Number(credit.remaining.toFixed(2))); setEditBal(true); }} />
            </Stack>
          ) : (
            <Stack gap={2}>
              <Text size="sm">Enter the balance shown on your <a href="https://platform.claude.com/spending/billing" target="_blank" rel="noreferrer">billing page</a>. Every edit's cost is taken off it.</Text>
              <Stack direction="horizontal" gap={2} vAlign="end" wrap="wrap">
                <NumberInput label="Balance in dollars" value={newBal} onChange={setNewBal} min={0} step={0.01} width={180} />
                <Button variant="primary" label="Save" isDisabled={newBal == null} onClick={saveBalance} />
                {editBal && <Button variant="tertiary" label="Cancel" onClick={() => setEditBal(false)} />}
              </Stack>
            </Stack>
          )}
          {credit && <Text size="sm">Tokens used so far: <b>{Number(credit.tokensIn || 0).toLocaleString()}</b> read, <b>{Number(credit.tokensOut || 0).toLocaleString()}</b> written, over {Number(credit.calls || 0).toLocaleString()} steps · ${Number(credit.spentTotal || 0).toFixed(2)} total</Text>}
          <Text color="secondary" size="sm">An estimate from list prices. Your billing page has the exact amount.</Text>
        </Stack>
      </Card>
      <Text color="secondary">Describe a change to the site in plain words. It finds the right files and makes the edit, then you review and publish. Only you can see this tab.</Text>
      {note && <Banner status={note.status} title={note.title} description={note.text} />}
      <Card padding={0} className="ask-chat">
        <ChatMessageList align="top" isStreaming={busy} emptyState={
          <Stack gap={2} padding={5}>
            <Text color="secondary">For example: "Make the Study button on the home page say Practice" or "Add a fun fact about Japan to the home page".</Text>
          </Stack>
        }>
          {!log.length && !busy ? null : <>{log.map((m, i) => m.from === 'user' ? (
            <ChatMessage key={i} sender="user"><ChatMessageBubble>{m.text}</ChatMessageBubble></ChatMessage>
          ) : m.from === 'bot' ? (
            <ChatMessage key={i} sender="assistant"><ChatMessageBubble variant="ghost"><Markdown>{m.text}</Markdown></ChatMessageBubble></ChatMessage>
          ) : <ChatSystemMessage key={i}>{m.text}</ChatSystemMessage>)}
          {busy && <ChatSystemMessage>Working…</ChatSystemMessage>}</>}
        </ChatMessageList>
        <div className="ask-composer">
          <ChatComposer onSubmit={send} onStop={() => { stop.current = true; }} isStopShown={busy} isDisabled={false} placeholder="Describe a change"
            footerActions={
              <SegmentedControl label="Model" value={model} onChange={pickModel} size="sm" isDisabled={busy}>
                {MODELS.map(([v, n]) => <SegmentedControlItem key={v} value={v} label={n} />)}
              </SegmentedControl>
            } />
          <Text color="secondary" size="sm">{MODELS.find(m => m[0] === model)[2]}</Text>
        </div>
      </Card>

      <Card>
        <Stack gap={3}>
          <Heading level={3}>Changes waiting to publish</Heading>
          {files.length ? <Text>{files.join(', ')}</Text> : <Text color="secondary" size="sm">None yet.</Text>}
          <Stack direction="horizontal" gap={2} wrap="wrap">
            <Button variant="primary" label="Publish" isDisabled={!files.length || busy} onClick={publish} />
            <Button variant="secondary" label="Discard and start over" isDisabled={busy || (!files.length && !log.length)} onClick={clear} />
            <Button variant="tertiary" label={undoArm ? 'Click again to undo the last published change' : 'Undo last published change'} isDisabled={busy} onClick={undo} />
          </Stack>
          <Text color="secondary" size="sm">Used this session: {tokens.in.toLocaleString()} tokens read, {tokens.out.toLocaleString()} written. Starting over after each change keeps it cheaper.</Text>
        </Stack>
      </Card>
    </Stack>
  );
}
