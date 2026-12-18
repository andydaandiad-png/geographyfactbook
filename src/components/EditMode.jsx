import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Switch } from '@astryxdesign/core/Switch';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Divider } from '@astryxdesign/core/Divider';
import { supabase } from '../lib/supabase.js';
import { keyOf, currentPage, pagePattern, saveOverride, removeOverrides, getOverrides, onOverrides, applyOverrides } from '../lib/overrides.js';

// Owner-only edit mode, switched on with the pencil button at the bottom right.
// Click anything on the page to select it, then change its text, hide it, move it, restyle it,
// or describe a bigger change. Saved edits show to every visitor straight away.

const Pencil = props => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>;
const INLINE = new Set(['B', 'I', 'EM', 'STRONG', 'SMALL', 'SPAN', 'BR', 'SUP', 'SUB', 'U', 'MARK']);
const textEditable = el => el && el.textContent.trim().length > 0 && el.textContent.length < 3000 && [...el.children].every(c => INLINE.has(c.tagName) && c.children.length === 0);
const SIZES = [['', 'Auto'], ['13px', 'S'], ['16px', 'M'], ['20px', 'L'], ['28px', 'XL'], ['40px', '2XL']];
const describe = el => {
  if (!el) return '';
  const t = el.textContent.trim().replace(/\s+/g, ' ');
  const kind = { A: 'Link', BUTTON: 'Button', IMG: 'Image', H1: 'Heading', H2: 'Heading', H3: 'Heading', P: 'Text', LI: 'List item', SECTION: 'Section', NAV: 'Menu', INPUT: 'Box' }[el.tagName] || 'Block';
  return `${kind}${t ? ': “' + (t.length > 40 ? t.slice(0, 38) + '…' : t) + '”' : ''}`;
};
const inUI = el => el.closest('#edit-ui, #edit-pencil');
const pickable = el => el && el.closest('.legacy-root') && !inUI(el) && !el.closest('svg *') ? (el.closest('svg') || el) : null;
const MODEL_KEY = 'lg.editmodel';

export default function EditMode() {
  const [on, setOn] = useState(() => { try { return sessionStorage.getItem('lg.editing') === '1'; } catch { return false; } });
  const [sel, setSel] = useState(null);
  const [scope, setScope] = useState('page');
  const [text, setText] = useState('');
  const [href, setHref] = useState('');
  const [src, setSrc] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [ask, setAsk] = useState('');
  const [askLog, setAskLog] = useState([]);
  const [usage, setUsage] = useState(null);
  const [, bump] = useState(0);
  const hover = useRef(null);
  const drag = useRef(null);

  useEffect(() => { try { sessionStorage.setItem('lg.editing', on ? '1' : ''); } catch {} document.body.classList.toggle('editing', on); if (!on) setSel(null); }, [on]);
  useEffect(() => { document.body.classList.toggle('show-hidden', on && showHidden); }, [on, showHidden]);
  useEffect(() => onOverrides(() => bump(n => n + 1)), []);
  useEffect(() => { const f = () => setSel(null); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);

  const pageFor = useCallback(el => {
    if (scope === 'site' || (el && el.closest('.top'))) return '*';
    return scope === 'all' ? pagePattern(currentPage()) : currentPage();
  }, [scope]);

  // fill the panel from the selected element
  useEffect(() => {
    document.querySelectorAll('.ov-selected').forEach(e => e.classList.remove('ov-selected'));
    if (!sel) return;
    sel.classList.add('ov-selected');
    setText(textEditable(sel) ? sel.textContent : '');
    setHref(sel.getAttribute('href') || '');
    setSrc(sel.getAttribute('src') || '');
    setMsg('');
    sel.draggable = true;
    return () => { sel.draggable = false; sel.classList.remove('ov-selected'); };
  }, [sel]);

  // pointer: hover outline, click to select, double-click to type in place, drag to move
  useEffect(() => {
    if (!on) return;
    const over = e => { const el = pickable(e.target); if (hover.current) hover.current.classList.remove('ov-hover'); hover.current = el; if (el) el.classList.add('ov-hover'); };
    const click = e => {
      if (inUI(e.target)) return;
      const el = pickable(e.target); if (!el) return;
      if (el.isContentEditable) return;
      e.preventDefault(); e.stopPropagation();
      setSel(el);
    };
    const dbl = e => {
      const el = pickable(e.target); if (!el || !textEditable(el)) return;
      e.preventDefault(); setSel(el);
      el.contentEditable = 'true'; el.focus();
      const done = async save => {
        el.contentEditable = 'false'; el.removeEventListener('keydown', key); el.removeEventListener('blur', blur);
        if (save && el.textContent.trim()) await run(() => saveOverride(pageFor(el), keyOf(el), 'text', { text: el.textContent }), 'Saved');
        else applyOverrides();
      };
      const key = ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); done(true); } if (ev.key === 'Escape') { ev.preventDefault(); done(false); } };
      const blur = () => done(true);
      el.addEventListener('keydown', key); el.addEventListener('blur', blur);
    };
    const key = e => {
      if (e.key === 'Escape' && !document.activeElement?.isContentEditable) setSel(null);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) { e.preventDefault(); undoLast(); }
    };
    const dstart = e => { if (e.target !== sel) return; drag.current = sel; e.dataTransfer.effectAllowed = 'move'; };
    const dover = e => {
      const d = drag.current; if (!d) return;
      let t = e.target; while (t && t.parentElement !== d.parentElement) t = t.parentElement;
      document.querySelectorAll('.ov-drop-before,.ov-drop-after').forEach(x => x.classList.remove('ov-drop-before', 'ov-drop-after'));
      if (!t || t === d) return;
      e.preventDefault();
      const r = t.getBoundingClientRect(), after = (r.width > r.height * 2 ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2);
      t.classList.add(after ? 'ov-drop-after' : 'ov-drop-before');
    };
    const ddrop = e => {
      const d = drag.current; drag.current = null; if (!d) return;
      const t = document.querySelector('.ov-drop-before,.ov-drop-after'); if (!t) return;
      e.preventDefault();
      const before = t.classList.contains('ov-drop-before') ? t : t.nextElementSibling === d ? d.nextElementSibling : t.nextElementSibling;
      t.classList.remove('ov-drop-before', 'ov-drop-after');
      moveBefore(d, before);
    };
    const dend = () => { drag.current = null; document.querySelectorAll('.ov-drop-before,.ov-drop-after').forEach(x => x.classList.remove('ov-drop-before', 'ov-drop-after')); };
    document.addEventListener('mouseover', over);
    document.addEventListener('click', click, true);
    document.addEventListener('dblclick', dbl, true);
    document.addEventListener('keydown', key);
    document.addEventListener('dragstart', dstart);
    document.addEventListener('dragover', dover);
    document.addEventListener('drop', ddrop);
    document.addEventListener('dragend', dend);
    return () => {
      if (hover.current) hover.current.classList.remove('ov-hover');
      document.removeEventListener('mouseover', over);
      document.removeEventListener('click', click, true);
      document.removeEventListener('dblclick', dbl, true);
      document.removeEventListener('keydown', key);
      document.removeEventListener('dragstart', dstart);
      document.removeEventListener('dragover', dover);
      document.removeEventListener('drop', ddrop);
      document.removeEventListener('dragend', dend);
    };
  }); // re-bound each render so handlers see current state

  async function run(fn, done) {
    setBusy(true); setMsg('');
    try { await fn(); setMsg(done); } catch (e) { setMsg('Couldn’t save: ' + (e.message || e)); }
    setBusy(false);
  }
  const moveBefore = (el, before) => run(() => saveOverride(pageFor(el), keyOf(el), 'move', { before: before ? keyOf(before) : null }), 'Moved');
  const up = () => { const p = sel?.previousElementSibling; if (p) moveBefore(sel, p); };
  const down = () => { const n = sel?.nextElementSibling; if (n) moveBefore(sel, n.nextElementSibling); };
  const styleNow = () => getOverrides().find(o => o.kind === 'style' && o.target === keyOf(sel) && o.page === pageFor(sel))?.value || {};
  const setStyle = patch => run(() => saveOverride(pageFor(sel), keyOf(sel), 'style', { ...styleNow(), ...patch }), 'Saved');
  const newest = list => [...list].sort((a, b) => ((a.updated_at || a.created_at) < (b.updated_at || b.created_at) ? 1 : -1));
  const undoLast = () => { const last = newest(pageEdits)[0]; if (last && !busy) run(() => removeOverrides([last.id]), 'Undone'); };
  const label = o => ({ text: `Text → “${(o.value.text || '').slice(0, 24)}”`, hide: 'Hidden', move: 'Moved', style: 'Style', href: 'Link changed', src: 'Image changed' }[o.kind]);
  const mine = sel ? getOverrides().filter(o => o.target === keyOf(sel)) : [];
  const pageEdits = getOverrides().filter(o => [currentPage(), pagePattern(currentPage())].includes(o.page));

  // describe a bigger change: the site editor gets the selected element so it can go straight to it
  async function sendAsk() {
    const q = ask.trim(); if (!q || busy) return;
    setBusy(true); setAsk(''); setAskLog(l => [...l, { me: true, t: q }]);
    let model = 'claude-haiku-5-5'; try { model = localStorage.getItem(MODEL_KEY) || model; } catch {}
    const ctx = sel ? `\n\nThe owner selected this element on page #${currentPage()} (${describe(sel)}). Its HTML starts: ${sel.outerHTML.slice(0, 600)}` : `\n\nThe owner is looking at page #${currentPage()}.`;
    let messages = [{ role: 'user', content: q + ctx + '\n\nWork fast: search for the exact text first, edit, then stop. Keep the summary to one sentence.' }], staged = {}, cost = 0, tin = 0, tout = 0;
    try {
      for (let i = 0; i < 10; i++) {
        const { data: r, error } = await supabase.functions.invoke('site-edit', { body: { messages, staged, model } });
        if (error || r?.error) { let b = {}; try { b = await error.context.json(); } catch {} throw new Error(r?.error || b.error || (b.setup ? 'Add your API key and GitHub token first (Admin → Edit site)' : error.message)); }
        messages = r.messages; staged = r.staged; cost += r.cost || 0;
        tin += (r.usage?.input_tokens || 0) + (r.usage?.cache_read_input_tokens || 0) + (r.usage?.cache_creation_input_tokens || 0); tout += r.usage?.output_tokens || 0;
        setUsage({ tin, tout, cost });
        if (r.done) { setAskLog(l => [...l, { t: r.text || 'Done.' }]); break; }
      }
      if (Object.keys(staged).length) {
        const { data: p, error } = await supabase.functions.invoke('site-edit', { body: { action: 'publish', staged, message: 'Edit mode: ' + q.slice(0, 120) } });
        if (error || p?.error) throw new Error(p?.error || error.message);
        setAskLog(l => [...l, { t: 'Published. Everyone sees it in about a minute — refresh then.' }]);
      }
    } catch (e) { setAskLog(l => [...l, { t: 'Stopped: ' + e.message }]); }
    setBusy(false);
  }

  return (
    <>
      <button id="edit-pencil" type="button" className={on ? 'on' : ''} aria-pressed={on} aria-label={on ? 'Turn off edit mode' : 'Turn on edit mode'} title={on ? 'Turn off edit mode' : 'Edit mode'} onClick={() => setOn(v => !v)}>
        {on ? <Icon icon="close" /> : <Pencil width="22" height="22" />}
      </button>
      {on && (
        <aside id="edit-ui" aria-label="Edit mode">
          <Stack gap={3}>
            <Stack direction="horizontal" gap={2} vAlign="center" hAlign="between">
              <Text weight="semibold">Edit mode</Text>
              <Switch label="Show hidden" value={showHidden} onChange={setShowHidden} size="sm" />
            </Stack>
            {!sel ? (
              <Text color="secondary" size="sm">Click anything on the page to select it. Double-click text to type over it. Drag a selected item to move it. Edits go live for everyone as soon as you save.</Text>
            ) : (
              <Stack gap={3}>
                <Stack direction="horizontal" gap={1} vAlign="center" hAlign="between">
                  <Text size="sm" weight="medium">{describe(sel)}</Text>
                  <Stack direction="horizontal" gap={1}>
                    <IconButton size="sm" variant="ghost" label="Select the box around it" tooltip="Select the box around it" icon={<Icon icon="chevronLeft" />} isDisabled={!pickable(sel.parentElement)} onClick={() => setSel(pickable(sel.parentElement))} />
                    <IconButton size="sm" variant="ghost" label="Deselect" icon={<Icon icon="close" />} onClick={() => setSel(null)} />
                  </Stack>
                </Stack>
                <SegmentedControl label="Where this edit applies" value={sel.closest('.top') ? 'site' : scope} onChange={setScope} size="sm" layout="fill" isDisabled={!!sel.closest('.top')}>
                  <SegmentedControlItem value="page" label="This page" />
                  <SegmentedControlItem value="all" label="All like it" />
                  <SegmentedControlItem value="site" label="Every page" />
                </SegmentedControl>

                {textEditable(sel) && (
                  <Stack gap={1}>
                    <TextArea label="Text" value={text} onChange={v => setText(v)} rows={2} size="sm" />
                    <Button size="sm" variant="primary" label="Save text" isDisabled={busy || !text.trim() || text === sel.textContent} onClick={() => run(() => saveOverride(pageFor(sel), keyOf(sel), 'text', { text }), 'Saved')} />
                  </Stack>
                )}
                {sel.tagName === 'A' && (
                  <Stack direction="horizontal" gap={1} vAlign="end">
                    <TextInput label="Link goes to" value={href} onChange={setHref} size="sm" />
                    <Button size="sm" label="Save" isDisabled={busy || !/^(https?:\/\/|#|mailto:)/i.test(href)} onClick={() => run(() => saveOverride(pageFor(sel), keyOf(sel), 'href', { href }), 'Saved')} />
                  </Stack>
                )}
                {sel.tagName === 'IMG' && (
                  <Stack direction="horizontal" gap={1} vAlign="end">
                    <TextInput label="Image address (https://…)" value={src} onChange={setSrc} size="sm" />
                    <Button size="sm" label="Save" isDisabled={busy || !/^https?:\/\//i.test(src)} onClick={() => run(() => saveOverride(pageFor(sel), keyOf(sel), 'src', { src }), 'Saved')} />
                  </Stack>
                )}

                <Stack direction="horizontal" gap={1} wrap="wrap">
                  <IconButton size="sm" label="Move up" tooltip="Move up / left" icon={<Icon icon="arrowUp" />} isDisabled={busy || !sel.previousElementSibling} onClick={up} />
                  <IconButton size="sm" label="Move down" tooltip="Move down / right" icon={<Icon icon="arrowDown" />} isDisabled={busy || !sel.nextElementSibling} onClick={down} />
                  <Button size="sm" variant="secondary" label={sel.classList.contains('ov-hidden') ? 'Unhide' : 'Hide'} isDisabled={busy} onClick={() => {
                    const h = mine.find(o => o.kind === 'hide');
                    run(() => (h ? removeOverrides([h.id]) : saveOverride(pageFor(sel), keyOf(sel), 'hide', {})), h ? 'Shown again' : 'Hidden');
                  }} />
                  <Button size="sm" variant="tertiary" label="Reset" isDisabled={busy || !mine.length} onClick={() => run(() => removeOverrides(mine.map(o => o.id)), 'Back to how it was')} />
                </Stack>

                <Stack gap={1}>
                  <Text size="sm" color="secondary">Style</Text>
                  <Stack direction="horizontal" gap={2} vAlign="center" wrap="wrap">
                    <label className="ov-color">Text <input type="color" value={styleNow().color || '#14201a'} onChange={e => setStyle({ color: e.target.value })} /></label>
                    <label className="ov-color">Fill <input type="color" value={styleNow().bg || '#ffffff'} onChange={e => setStyle({ bg: e.target.value })} /></label>
                    <Button size="sm" variant={styleNow().weight === '700' ? 'primary' : 'secondary'} label="Bold" onClick={() => setStyle({ weight: styleNow().weight === '700' ? '' : '700' })} />
                  </Stack>
                  <SegmentedControl label="Text size" value={styleNow().size || ''} onChange={v => setStyle({ size: v })} size="sm">
                    {SIZES.map(([v, n]) => <SegmentedControlItem key={n} value={v} label={n} />)}
                  </SegmentedControl>
                  <SegmentedControl label="Line up" value={styleNow().align || ''} onChange={v => setStyle({ align: v })} size="sm">
                    <SegmentedControlItem value="" label="Auto" />
                    <SegmentedControlItem value="left" label="Left" />
                    <SegmentedControlItem value="center" label="Center" />
                    <SegmentedControlItem value="right" label="Right" />
                  </SegmentedControl>
                </Stack>
              </Stack>
            )}
            {msg && <Text size="sm" color={msg.startsWith('Couldn') ? 'primary' : 'accent'}>{msg}</Text>}

            <Divider />
            <Stack gap={1}>
              <Text size="sm" color="secondary">Bigger change? Describe it{sel ? ' — it goes straight to what you selected' : ''}. Uses your API credit.</Text>
              {askLog.slice(-4).map((m, i) => <Text key={i} size="sm" color={m.me ? 'primary' : 'secondary'}>{m.me ? '› ' : ''}{m.t}</Text>)}
              <Stack direction="horizontal" gap={1} vAlign="end">
                <TextInput label="Describe a change" isLabelHidden placeholder={sel ? 'e.g. make this a big green button' : 'e.g. add a fun fact box here'} value={ask} onChange={setAsk} size="sm" isDisabled={busy} onKeyDown={e => { if (e.key === 'Enter') sendAsk(); }} />
                <Button size="sm" variant="primary" label={busy ? 'Working…' : 'Go'} isDisabled={busy || !ask.trim()} onClick={sendAsk} />
              </Stack>
              {usage && <Text size="sm" color="secondary">Last request: {usage.tin.toLocaleString()} tokens read, {usage.tout.toLocaleString()} written · about ${usage.cost.toFixed(3)}</Text>}
            </Stack>

            <Divider />
            <Stack direction="horizontal" gap={1} vAlign="center" hAlign="between">
              <Text size="sm" color="secondary">{pageEdits.length} edit{pageEdits.length === 1 ? '' : 's'} on this page</Text>
              <Stack direction="horizontal" gap={1}>
                <Button size="sm" variant="secondary" label="Undo" tooltip="Undo the newest edit (Ctrl+Z)" isDisabled={busy || !pageEdits.length} onClick={undoLast} />
                <Button size="sm" variant="tertiary" label="Reset page" isDisabled={busy || !pageEdits.length} onClick={() => { if (confirm('Remove every edit on this page?')) run(() => removeOverrides(pageEdits.map(o => o.id)), 'Page reset'); }} />
              </Stack>
            </Stack>
            {pageEdits.length > 0 && (
              <Stack gap={1} className="ov-history">
                {newest(pageEdits).slice(0, 8).map(o => (
                  <Stack key={o.id} direction="horizontal" gap={1} vAlign="center" hAlign="between">
                    <Text size="sm" color="secondary">{label(o)}{o.page !== currentPage() ? ` · ${o.page === '*' ? 'every page' : 'all like it'}` : ''}</Text>
                    <Button size="sm" variant="tertiary" label="Undo" isDisabled={busy} onClick={() => run(() => removeOverrides([o.id]), 'Undone')} />
                  </Stack>
                ))}
              </Stack>
            )}
          </Stack>
        </aside>
      )}
    </>
  );
}
