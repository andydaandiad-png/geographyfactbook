import { useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Token } from '@astryxdesign/core/Token';
import { supabase, signIn, signUp } from '../lib/supabase.js';
import { useAccount } from '../lib/useAccount.js';

export default function Account() {
  const { loading, session, profile } = useAccount();
  const [mode, setMode] = useState('in');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!supabase) return <Banner status="info" title="Accounts are coming soon" description="Your progress is saved in this browser for now." />;
  if (loading) return <Text color="secondary">Loading…</Text>;

  if (session) {
    return (
      <Stack gap={4} maxWidth={560}>
        <Heading level={1}>Your account</Heading>
        <Card>
          <Stack gap={3}>
            <Stack direction="horizontal" gap={2} vAlign="center">
              <Heading level={3}>{profile?.username || 'Signed in'}</Heading>
              {profile?.is_admin && <Token label="Verified" color="green" size="sm" />}
            </Stack>
            <Text color="secondary">Your progress is saved in this browser.</Text>
            <Stack direction="horizontal" gap={2} wrap="wrap">
              {profile?.is_admin && <Button variant="primary" label="Open admin page" href="#admin" />}
              <Button variant="secondary" label="Sign out" onClick={() => supabase.auth.signOut()} />
            </Stack>
          </Stack>
        </Card>
      </Stack>
    );
  }

  const submit = async () => {
    setError(''); setBusy(true);
    try { mode === 'in' ? await signIn(username, password) : await signUp(username, password); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <Stack gap={4} maxWidth={440}>
      <Stack gap={1}>
        <Heading level={1}>{mode === 'in' ? 'Sign in' : 'Create an account'}</Heading>
        <Text color="secondary">Accounts are optional. Everything works without one.</Text>
      </Stack>
      <Card>
        <Stack gap={3}>
          {error && <Banner status="error" title={error} />}
          <TextInput label="Username" value={username} onChange={setUsername} isRequired
            description={mode === 'up' ? '3–20 letters, numbers or underscores. Don’t use your real name.' : undefined} />
          <TextInput label="Password" type="password" value={password} onChange={setPassword} onEnter={submit} isRequired
            description={mode === 'up' ? 'At least 8 characters. There’s no password reset, so remember it.' : undefined} />
          <Button variant="primary" label={mode === 'in' ? 'Sign in' : 'Create account'} isLoading={busy}
            isDisabled={!username || !password} onClick={submit} />
          <Button variant="ghost" label={mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}
            onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setError(''); }} />
        </Stack>
      </Card>
    </Stack>
  );
}
