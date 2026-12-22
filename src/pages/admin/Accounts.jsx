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
import { usePhone } from '../../lib/usePhone.js';
import VerifiedName, { roleOf } from '../../components/VerifiedName.jsx';

export default function Accounts({ me }) {
  const phone = usePhone();
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [who, setWho] = useState('all');
  const [error, setError] = useState('');
  const [online, setOnline] = useState(new Set());
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('profiles').select(PROFILE_FIELDS).order('created_at', { ascending: true }).limit(1000);
    if (e) setError(e.message); else setRows(data);
  }, []);
  useEffect(() => { load(); }, [load]);
  // signed-in accounts seen on the site in the last 2 minutes
  useEffect(() => {
    const check = () => supabase.rpc('online_accounts').then(({ data }) => { if (data) setOnline(new Set(data.map(r => r.user_id))); });
    check(); const t = setInterval(check, 15000); return () => clearInterval(t);
  }, []);
  const shown = rows
    .filter(r => r.username.includes(q.trim().toLowerCase()))
    .filter(r => who === 'all' || (who === 'online' ? online.has(r.id) : who === 'admins' ? r.is_admin : !r.is_admin))
    .sort((a, b) => (b.id === me) - (a.id === me) || online.has(b.id) - online.has(a.id) || b.is_owner - a.is_owner || b.is_admin - a.is_admin);
  return (
    <Stack gap={3}>
      {error && <Banner status="error" title={error} />}
      <Stack direction="horizontal" gap={3} wrap="wrap" vAlign="center" className="adm-find">
        <TextInput label="Find an account" isLabelHidden placeholder="Search usernames" value={q} onChange={setQ} width={phone ? '100%' : 280} />
        <SegmentedControl label="Show" value={who} onChange={setWho} size="sm">
          <SegmentedControlItem value="all" label={`All ${rows.length}`} />
          <SegmentedControlItem value="admins" label={`Admins ${rows.filter(r => r.is_admin).length}`} />
          <SegmentedControlItem value="members" label="Members" />
          <SegmentedControlItem value="online" label={`Online ${rows.filter(r => online.has(r.id)).length}`} />
        </SegmentedControl>
      </Stack>
      {phone ? (
        <ul className="adm-people">
          {shown.map(r => (
            <li key={r.id}><a href={`#admin-account-${r.id}`}>
              <span className="adm-av"><Avatar src={r.avatar_url || undefined} name={r.username} size="md" />{online.has(r.id) && <span className="live-dot" role="img" aria-label="Online now" />}</span>
              <span className="adm-who">
                <span><VerifiedName profile={r} weight="medium" />{r.id === me && <Text color="secondary" size="sm"> (you)</Text>}</span>
                <Text color="secondary" size="sm">{[roleOf(r), r.title, r.badges?.length && `${r.badges.length} badge${r.badges.length === 1 ? '' : 's'}`].filter(Boolean).join(', ')}</Text>
              </span>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
            </a></li>
          ))}
        </ul>
      ) : <Table idKey="id" density="balanced" hasHover data={shown} columns={[
        { key: 'username', header: 'Account', renderCell: r => (
          <Stack direction="horizontal" gap={2} vAlign="center">
            <Avatar src={r.avatar_url || undefined} name={r.username} size="sm" />
            {online.has(r.id) && <span className="live-dot" role="img" aria-label="Online now" title="Online now" />}
            <VerifiedName profile={r} weight="medium" />
            {r.id === me && <Text color="secondary" size="sm">(you)</Text>}
          </Stack>) },
        { key: 'title', header: 'Title', renderCell: r => r.title ? <Text>{r.title}</Text> : <Text color="secondary">—</Text> },
        { key: 'badges', header: 'Badges', renderCell: r => r.badges?.length ? <Stack direction="horizontal" gap={1} wrap="wrap">{r.badges.slice(0, 3).map(b => <Token key={b} label={b} size="sm" />)}{r.badges.length > 3 && <Text color="secondary" size="sm">+{r.badges.length - 3}</Text>}</Stack> : <Text color="secondary">—</Text> },
        { key: 'role', header: 'Role', renderCell: r => <Token label={roleOf(r)} size="sm" color={r.is_owner ? 'blue' : r.is_admin ? 'green' : undefined} /> },
        { key: 'act', header: '', align: 'end', renderCell: r => <Button size="sm" variant="secondary" label="Manage" href={`#admin-account-${r.id}`} /> }
      ]} />}
      {!shown.length && rows.length > 0 && <Text color="secondary">No accounts match.</Text>}
    </Stack>
  );
}
