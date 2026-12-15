import { useCallback, useEffect, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Table } from '@astryxdesign/core/Table';
import { Token } from '@astryxdesign/core/Token';
import { Avatar } from '@astryxdesign/core/Avatar';
import { TextInput } from '@astryxdesign/core/TextInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { supabase } from '../../lib/supabase.js';
import { PROFILE_FIELDS } from '../../lib/useAccount.js';
import VerifiedName, { roleOf } from '../../components/VerifiedName.jsx';

export default function Accounts({ me }) {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [who, setWho] = useState('all');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('profiles').select(PROFILE_FIELDS).order('created_at', { ascending: true }).limit(1000);
    if (e) setError(e.message); else setRows(data);
  }, []);
  useEffect(() => { load(); }, [load]);
  const shown = rows
    .filter(r => r.username.includes(q.trim().toLowerCase()))
    .filter(r => who === 'all' || (who === 'admins' ? r.is_admin : !r.is_admin))
    .sort((a, b) => (b.id === me) - (a.id === me) || b.is_owner - a.is_owner || b.is_admin - a.is_admin);
  return (
    <Stack gap={3}>
      {error && <Banner status="error" title={error} />}
      <Stack direction="horizontal" gap={3} wrap="wrap" vAlign="center">
        <TextInput label="Find an account" isLabelHidden placeholder="Search usernames" value={q} onChange={setQ} width={280} />
        <SegmentedControl label="Show" value={who} onChange={setWho} size="sm">
          <SegmentedControlItem value="all" label={`All ${rows.length}`} />
          <SegmentedControlItem value="admins" label={`Admins ${rows.filter(r => r.is_admin).length}`} />
          <SegmentedControlItem value="members" label="Members" />
        </SegmentedControl>
      </Stack>
      <Table idKey="id" density="balanced" hasHover data={shown} columns={[
        { key: 'username', header: 'Account', renderCell: r => (
          <Stack direction="horizontal" gap={2} vAlign="center">
            <Avatar src={r.avatar_url || undefined} name={r.username} size="sm" />
            <VerifiedName profile={r} weight="medium" />
            {r.id === me && <Text color="secondary" size="sm">(you)</Text>}
          </Stack>) },
        { key: 'title', header: 'Title', renderCell: r => r.title ? <Text>{r.title}</Text> : <Text color="secondary">—</Text> },
        { key: 'badges', header: 'Badges', renderCell: r => r.badges?.length ? <Stack direction="horizontal" gap={1} wrap="wrap">{r.badges.slice(0, 3).map(b => <Token key={b} label={b} size="sm" />)}{r.badges.length > 3 && <Text color="secondary" size="sm">+{r.badges.length - 3}</Text>}</Stack> : <Text color="secondary">—</Text> },
        { key: 'role', header: 'Role', renderCell: r => <Token label={roleOf(r)} size="sm" color={r.is_owner ? 'blue' : r.is_admin ? 'green' : undefined} /> },
        { key: 'act', header: '', align: 'end', renderCell: r => <Button size="sm" variant="secondary" label="Manage" href={`#admin-account-${r.id}`} /> }
      ]} />
    </Stack>
  );
}
