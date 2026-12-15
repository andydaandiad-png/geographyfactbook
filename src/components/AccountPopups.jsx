import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Popover } from '@astryxdesign/core/Popover';
import { Stack } from '@astryxdesign/core/Stack';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Token } from '@astryxdesign/core/Token';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Divider } from '@astryxdesign/core/Divider';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { useToast } from '@astryxdesign/core/Toast';
import { supabase, signIn, signUp } from '../lib/supabase.js';
import VerifiedName from './VerifiedName.jsx';

const PIN = (
  <svg className="acct-mark" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M32 3C18.7 3 8 13.6 8 26.8 8 44.6 32 61 32 61s24-16.4 24-34.2C56 13.6 45.3 3 32 3z" fill="currentColor" />
    <circle cx="32" cy="26.5" r="12.5" fill="none" stroke="#fff" strokeWidth="3" />
  </svg>
);

export function SignInDialog({ isOpen, onOpenChange, startMode = 'in' }) {
  const toast = useToast();
  const [mode, setMode] = useState(startMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (isOpen) { setMode(startMode); setError(''); setPassword(''); } }, [isOpen, startMode]);

  const submit = async () => {
    if (!username || !password || busy) return;
    setError(''); setBusy(true);
    try {
      mode === 'in' ? await signIn(username, password) : await signUp(username, password);
      onOpenChange(false);
      toast({ body: mode === 'in' ? `Welcome back, ${username.toLowerCase()}` : `Account created. Welcome, ${username.toLowerCase()}` });
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={420} purpose="form">
      <DialogHeader title="" onOpenChange={onOpenChange} />
      <Stack gap={5} paddingInline={2} paddingBlockEnd={2}>
        <figure className="acct-hero" aria-hidden="true">
          <svg className="topo" viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor" strokeWidth="1.2">
            {[0, 1, 2, 3, 4, 5].map(i => <ellipse key={i} cx="200" cy="74" rx={34 + i * 30} ry={14 + i * 11} transform={`rotate(${-6 + i * 2} 200 74)`} />)}
            {[0, 1, 2].map(i => <ellipse key={'b' + i} cx="60" cy="20" rx={20 + i * 18} ry={10 + i * 8} />)}
            {[0, 1, 2].map(i => <ellipse key={'c' + i} cx="360" cy="110" rx={18 + i * 16} ry={9 + i * 7} />)}
          </svg>
          <span className="acct-shadow" />
          {PIN}
        </figure>
        <Stack gap={1} hAlign="center">
          <Heading level={2}>{mode === 'in' ? 'Welcome back' : 'Join geographyfactbook'}</Heading>
          <Text color="secondary">{mode === 'in' ? 'Sign in to pick up where you left off' : 'Free, and no email needed'}</Text>
        </Stack>
        <SegmentedControl label="Account" layout="fill" value={mode} onChange={v => { setMode(v); setError(''); }}>
          <SegmentedControlItem value="in" label="Sign in" />
          <SegmentedControlItem value="up" label="Create account" />
        </SegmentedControl>
        {error && <Banner status="error" title={error} />}
        <Stack gap={3}>
          <TextInput label="Username" value={username} onChange={setUsername} hasAutoFocus
            description={mode === 'up' ? '3–20 letters, numbers or underscores. Don’t use your real name.' : undefined} />
          <TextInput label="Password" type="password" value={password} onChange={setPassword} onEnter={submit}
            description={mode === 'up' ? 'At least 8 characters. There’s no reset, so keep it safe.' : undefined} />
        </Stack>
        <Button variant="primary" size="lg" label={mode === 'in' ? 'Sign in' : 'Create account'} isLoading={busy}
          isDisabled={!username || !password} onClick={submit} />
        <Text color="secondary" size="sm" className="acct-note">Accounts are optional. Everything works without one.</Text>
      </Stack>
    </Dialog>
  );
}

export function AccountMenu({ anchor, isOpen, onOpenChange, profile }) {
  const toast = useToast();
  const ref = useRef(null);
  ref.current = anchor;
  const out = async () => { onOpenChange(false); await supabase.auth.signOut(); toast({ body: 'Signed out' }); };
  return (
    <Popover anchorRef={ref} isOpen={isOpen} onOpenChange={onOpenChange} placement="below" alignment="end" width={280}
      label="Account" hasLightDismiss hasEscapeDismiss presentation="adaptive"
      content={
        <Stack gap={3} padding={1}>
          <Stack direction="horizontal" gap={3} vAlign="center">
            <Avatar src={profile?.avatar_url || undefined} name={profile?.username || '?'} size="lg" />
            <Stack gap={0.5}>
              <VerifiedName profile={profile} />
              <Text color="secondary" size="sm">{profile?.title || (profile?.is_owner ? 'Owner' : profile?.is_admin ? 'Admin' : 'Member')}</Text>
            </Stack>
          </Stack>
          {profile?.badges?.length > 0 && <Stack direction="horizontal" gap={1} wrap="wrap">{profile.badges.map(b => <Token key={b} label={b} size="sm" />)}</Stack>}
          <Divider />
          <Stack gap={1}>
            {profile?.is_admin && <Button variant="ghost" label="Admin" href="#admin" onClick={() => onOpenChange(false)} />}
            <Button variant="ghost" label="Locker and level" href="#locker" onClick={() => onOpenChange(false)} />
            <Button variant="ghost" label="Sign out" onClick={out} />
          </Stack>
        </Stack>
      } />
  );
}
