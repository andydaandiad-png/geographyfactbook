import { useCallback, useEffect, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Table } from '@astryxdesign/core/Table';
import { Token } from '@astryxdesign/core/Token';
import { TextInput } from '@astryxdesign/core/TextInput';
import { supabase } from '../lib/supabase.js';
import { useAccount } from '../lib/useAccount.js';

const fmt = n => Number(n || 0).toLocaleString('en-US');

function Stat({ label, value, note }) {
  return (
    <Card>
      <Stack gap={1}>
        <Text color="secondary" size="sm">{label}</Text>
        <Heading level={2}><Text hasTabularNumbers color="inherit">{fmt(value)}</Text></Heading>
        {note && <Text color="secondary" size="sm">{note}</Text>}
      </Stack>
    </Card>
  );
}

function Analytics() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    const { data: d, error: e } = await supabase.functions.invoke('ga-stats');
    if (e) { let msg = e.message; try { const b = await e.context.json(); msg = b.error || msg; if (b.setup) msg = 'setup'; } catch {} setError(msg); }
    else { setData(d); setError(null); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  if (error === 'setup') return <Banner status="info" title="Google Analytics isn't connected yet" description="Add the GA_SA_KEY and GA_PROPERTY_ID secrets in Supabase to show visitor numbers here." />;
  if (error) return <Banner status="error" title="Couldn't load Google Analytics" description={error} />;
  if (!data) return <Text color="secondary">Loading visitor numbers…</Text>;
  const p = data.periods;
  const max = Math.max(1, ...data.daily.map(d => d.users));
  return (
    <Stack gap={4}>
      <Stack direction="horizontal" gap={3} wrap="wrap">
        <Stat label="Online now" value={data.online} note="Active in the last 30 minutes" />
        <Stat label="Users today" value={p.today.users} note={`${fmt(p.today.views)} page views`} />
        <Stat label="Users, last 7 days" value={p.last7.users} note={`${fmt(p.last7.sessions)} visits`} />
        <Stat label="Users, last 28 days" value={p.last28.users} note={`${fmt(p.last28.sessions)} visits`} />
        <Stat label="Users, all time" value={p.allTime.users} note={`${fmt(p.allTime.views)} page views`} />
      </Stack>
      <Card>
        <Stack gap={2}>
          <Heading level={3}>Daily users, last 28 days</Heading>
          <svg viewBox={`0 0 ${data.daily.length * 10} 60`} width="100%" height="120" role="img" aria-label="Daily users chart" preserveAspectRatio="none">
            {data.daily.map((d, i) => <rect key={d.date} x={i * 10 + 1} width="8" y={60 - (d.users / max) * 58} height={(d.users / max) * 58} rx="1" fill="var(--color-background-accent, currentColor)"><title>{`${d.date.slice(4, 6)}/${d.date.slice(6)}: ${d.users}`}</title></rect>)}
          </svg>
        </Stack>
      </Card>
      <Card>
        <Stack gap={2}>
          <Heading level={3}>Top countries, last 28 days</Heading>
          <Table idKey="country" density="compact" data={data.countries} columns={[{ key: 'country', header: 'Country' }, { key: 'users', header: 'Users', align: 'end', renderCell: r => fmt(r.users) }]} />
        </Stack>
      </Card>
      <Text color="secondary" size="sm">Updated {new Date(data.at).toLocaleTimeString()} · refreshes every 30 seconds</Text>
    </Stack>
  );
}

function Accounts({ me }) {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('profiles').select('id, username, is_admin, created_at').order('created_at', { ascending: false }).limit(500);
    if (e) setError(e.message); else setRows(data);
  }, []);
  useEffect(() => { load(); }, [load]);
  const toggle = async (r) => {
    setError('');
    const { error: e } = await supabase.rpc('set_admin', { target: r.id, make_admin: !r.is_admin });
    if (e) setError(e.message); else load();
  };
  const shown = rows.filter(r => r.username.includes(q.trim().toLowerCase()));
  return (
    <Stack gap={3}>
      {error && <Banner status="error" title={error} />}
      <TextInput label="Find an account" isLabelHidden placeholder="Search usernames" value={q} onChange={setQ} />
      <Table idKey="id" density="compact" data={shown} columns={[
        { key: 'username', header: 'Username' },
        { key: 'created_at', header: 'Joined', renderCell: r => new Date(r.created_at).toLocaleDateString() },
        { key: 'is_admin', header: 'Status', renderCell: r => r.is_admin ? <Token label="Verified" color="green" size="sm" /> : <Text color="secondary" size="sm">Member</Text> },
        { key: 'act', header: '', align: 'end', renderCell: r => r.id === me ? <Text color="secondary" size="sm">You</Text> :
          <Button size="sm" variant={r.is_admin ? 'secondary' : 'primary'} label={r.is_admin ? 'Remove verification' : 'Verify'} onClick={() => toggle(r)} /> }
      ]} />
      <Text color="secondary" size="sm">{fmt(rows.length)} accounts · verified accounts can open this page and verify others</Text>
    </Stack>
  );
}

export default function Admin() {
  const { loading, session, profile } = useAccount();
  if (!supabase) return <Banner status="info" title="Accounts aren't switched on yet" />;
  if (loading) return <Text color="secondary">Loading…</Text>;
  if (!session) return <Banner status="warning" title="Sign in to continue" endContent={<Button size="sm" label="Sign in" onClick={() => document.getElementById('acctBtn')?.click()} />} />;
  if (!profile?.is_admin) return <Banner status="warning" title="Only verified accounts can open this page" description="Ask a verified account to verify you." />;
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Heading level={1}>Admin</Heading>
        <Text color="secondary">Visitors from Google Analytics, and who can open this page</Text>
      </Stack>
      <Stack gap={3}><Heading level={2}>Visitors</Heading><Analytics /></Stack>
      <Stack gap={3}><Heading level={2}>Accounts</Heading><Accounts me={session.user.id} /></Stack>
    </Stack>
  );
}
