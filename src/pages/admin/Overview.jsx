import { useCallback, useEffect, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Table } from '@astryxdesign/core/Table';
import { supabase } from '../../lib/supabase.js';

const fmt = n => Number(n || 0).toLocaleString('en-US');

function Stat({ label, value, note, isLive }) {
  return (
    <Card>
      <Stack gap={1}>
        <Text color="secondary" size="sm">{isLive && <span className="live-dot" aria-hidden="true" />}{label}</Text>
        <Heading level={2} className="stat-num">{fmt(value)}</Heading>
        {note && <Text color="secondary" size="sm">{note}</Text>}
      </Stack>
    </Card>
  );
}

export default function Overview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    const { data: d, error: e } = await supabase.functions.invoke('ga-stats');
    if (e) { let msg = e.message; try { const b = await e.context.json(); msg = b.setup ? 'setup' : (b.error || msg); } catch {} setError(msg); }
    else { setData(d); setError(null); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  const gaLink = <Button variant="secondary" size="sm" label="Open Google Analytics" href="https://analytics.google.com/" target="_blank" rel="noreferrer" />;
  if (error === 'setup') return <Banner status="info" title="Google Analytics isn't connected yet" description="Add the GA_SA_KEY and GA_PROPERTY_ID secrets in Supabase to show visitor numbers here." endContent={gaLink} />;
  if (error) return <Banner status="error" title="Couldn't load Google Analytics" description={error} endContent={gaLink} />;
  if (!data) return <Text color="secondary">Loading visitor numbers…</Text>;
  const p = data.periods, max = Math.max(1, ...data.daily.map(d => d.users));
  return (
    <Stack gap={4}>
      <Stack direction="horizontal" gap={3} wrap="wrap">
        <Stat label="Online now" value={data.online} note="Active in the last 30 minutes" isLive />
        <Stat label="Users today" value={p.today.users} note={`${fmt(p.today.views)} page views`} />
        <Stat label="Last 7 days" value={p.last7.users} note={`${fmt(p.last7.sessions)} visits`} />
        <Stat label="Last 28 days" value={p.last28.users} note={`${fmt(p.last28.sessions)} visits`} />
        <Stat label="All time" value={p.allTime.users} note={`${fmt(p.allTime.views)} page views`} />
      </Stack>
      <Card>
        <Stack gap={2}>
          <Heading level={3}>Daily users, last 28 days</Heading>
          <svg viewBox={`0 0 ${Math.max(1, data.daily.length) * 10} 60`} width="100%" height="140" role="img" aria-label="Daily users chart" preserveAspectRatio="none">
            {data.daily.map((d, i) => <rect key={d.date} x={i * 10 + 1} width="8" y={60 - (d.users / max) * 58} height={(d.users / max) * 58} rx="1" className="ga-bar"><title>{`${d.date.slice(4, 6)}/${d.date.slice(6)}: ${d.users}`}</title></rect>)}
          </svg>
        </Stack>
      </Card>
      <Card>
        <Stack gap={2}>
          <Heading level={3}>Top countries, last 28 days</Heading>
          <Table idKey="country" density="compact" data={data.countries} columns={[{ key: 'country', header: 'Country' }, { key: 'users', header: 'Users', align: 'end', renderCell: r => fmt(r.users) }]} />
        </Stack>
      </Card>
      <Stack direction="horizontal" gap={3} vAlign="center" wrap="wrap">
        <Text color="secondary" size="sm">Updated {new Date(data.at).toLocaleTimeString()} · refreshes every 30 seconds</Text>
        {gaLink}
      </Stack>
    </Stack>
  );
}
