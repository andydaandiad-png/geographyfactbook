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
import { endProgress } from '../lib/progress.js';
import VerifiedName from './VerifiedName.jsx';
import '../gate.css';

const PIN = (
  <svg className="acct-mark" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M32 3C18.7 3 8 13.6 8 26.8 8 44.6 32 61 32 61s24-16.4 24-34.2C56 13.6 45.3 3 32 3z" fill="currentColor" />
    <circle cx="32" cy="26.5" r="12.5" fill="none" stroke="#fff" strokeWidth="3" />
  </svg>
);

// The sign-in / create-account form, used by the welcome screen and the popup.
function SignInForm({ startMode = 'up', onDone, autoFocus = true }) {
  const toast = useToast();
  const [mode, setMode] = useState(startMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!username || !password || busy) return;
    setError(''); setBusy(true);
    try {
      mode === 'in' ? await signIn(username, password) : await signUp(username, password);
      onDone?.();
      toast({ body: mode === 'in' ? `Signed in as ${username.toLowerCase()}` : `Account created: ${username.toLowerCase()}` });
    } catch (e) { setError(e.message); setBusy(false); }
  };

  return (
    <Stack gap={5}>
      <SegmentedControl label="Account" layout="fill" value={mode} onChange={v => { setMode(v); setError(''); }}>
        <SegmentedControlItem value="up" label="Create account" />
        <SegmentedControlItem value="in" label="Sign in" />
      </SegmentedControl>
      {error && <Banner status="error" title={error} />}
      <Stack gap={3}>
        <TextInput label="Username" value={username} onChange={setUsername} hasAutoFocus={autoFocus}
          description={mode === 'up' ? '3–20 letters, numbers or underscores. Don’t use your real name.' : undefined} />
        <TextInput label="Password" type="password" value={password} onChange={setPassword} onEnter={submit}
          description={mode === 'up' ? 'At least 8 characters. There’s no reset, so keep it safe.' : undefined} />
      </Stack>
      <Button variant="primary" size="lg" label={mode === 'in' ? 'Sign in' : 'Create account'} isLoading={busy}
        isDisabled={!username || !password} onClick={submit} />
    </Stack>
  );
}

// Shown instead of the site until you sign in. You stay signed in on this device until you sign out.
export function SignInGate() {
  return (
    <main className="gate" role="dialog" aria-modal="true" aria-label="Sign in">
      <Stack gap={6} className="gate-box">
        <Stack gap={2}>
          <Stack direction="horizontal" gap={2} vAlign="center">{PIN}<Text weight="medium">geographyfactbook</Text></Stack>
          <Heading level={1}>Sign in to keep going</Heading>
          <Text color="secondary">Studying, flashcards and Ask need a free account. No email needed. You sign in once on each device and stay signed in until you sign out.</Text>
        </Stack>
        <SignInForm startMode="up" />
        <Stack direction="horizontal" gap={2} wrap="wrap">
          <Button variant="secondary" label="Play a quiz first" href="#quizzes" />
          <Button variant="tertiary" label="Back to the map" href="#explore" />
        </Stack>
      </Stack>
    </main>
  );
}

export function SignInDialog({ isOpen, onOpenChange, startMode = 'in' }) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={420} purpose="form">
      <DialogHeader title="" onOpenChange={onOpenChange} />
      <Stack gap={5} paddingInline={2} paddingBlockEnd={2}>
        <Stack gap={1} hAlign="center">
          <Heading level={2}>{startMode === 'up' ? 'Keep playing for free' : 'Sign in'}</Heading>
          <Text color="secondary">{startMode === 'up' ? 'Make an account to save your XP and streak and play every quiz. No email needed.' : 'Your level, streak and decks follow you to any device.'}</Text>
        </Stack>
        {isOpen && <SignInForm startMode={startMode} onDone={() => onOpenChange(false)} />}
      </Stack>
    </Dialog>
  );
}

export function AccountMenu({ anchor, isOpen, onOpenChange, profile }) {
  const toast = useToast();
  const ref = useRef(null);
  ref.current = anchor;
  const out = async () => { onOpenChange(false); await endProgress(); await supabase.auth.signOut(); toast({ body: 'Signed out' }); };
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
