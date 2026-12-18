import { useCallback, useEffect, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Table } from '@astryxdesign/core/Table';
import { supabase } from '../../lib/supabase.js';

// Visitor numbers come from the site's own counter (Supabase function site_stats),
// so no Google sign-in is needed. Google Analytics still runs alongside it.
const fmt = n => Number(n || 0).toLocaleString('en-US');
let names; try { names = new Intl.DisplayNames(['en'], { type: 'region' }); } catch {}
const country = cc => (cc === '??' ? 'Unknown' : names?.of(cc) || cc);
const pageName = p => p.replace(/^country-(..)$/, (_, c) => country(c.toUpperCase()) + ' (country)').replace(/-/g, ' ');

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
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const { data: d, error: e } = await supabase.rpc('site_stats');
    setLoading(false);
    if (e) setError(e.message); else { setData(d); setError(null); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const refresh = <Button variant="secondary" size="sm" label="Refresh" isLoading={loading} onClick={load} />;
  const gaLink = <Button variant="tertiary" size="sm" label="Open Google Analytics" href="https://analytics.google.com/" target="_blank" rel="noreferrer" />;
  if (error) return <Banner status="error" title="Couldn't load visitor numbers" description={error} endContent={refresh} />;
  if (!data) return <Text color="secondary">Loading visitor numbers…</Text>;
  const p = data.periods, max = Math.max(1, ...data.daily.map(d => d.users));
  return (
    <Stack gap={4}>
      <Stack direction="horizontal" gap={3} wrap="wrap">
        <Stat label="Online now" value={data.online} note="On the site in the last 2 minutes" isLive />
        <Stat label="Visitors today" value={p.today.users} note={`${fmt(p.today.views)} page views`} />
        <Stat label="Last 7 days" value={p.last7.users} note={`${fmt(p.last7.views)} page views`} />
        <Stat label="Last 28 days" value={p.last28.users} note={`${fmt(p.last28.views)} page views`} />
        <Stat label="All time" value={p.allTime.users} note={`${fmt(p.allTime.views)} page views`} />
      </Stack>
      <Card>
        <Stack gap={2}>
          <Heading level={3}>Daily visitors, last 28 days</Heading>
          <svg viewBox={`0 0 ${Math.max(1, data.daily.length) * 10} 60`} width="100%" height="140" role="img" aria-label="Daily visitors chart" preserveAspectRatio="none">
            {data.daily.map((d, i) => <rect key={d.date} x={i * 10 + 1} width="8" y={60 - (d.users / max) * 58} height={Math.max(0.5, (d.users / max) * 58)} rx="1" className="ga-bar"><title>{`${d.date.slice(4, 6)}/${d.date.slice(6)}: ${d.users} visitors, ${d.views} views`}</title></rect>)}
          </svg>
        </Stack>
      </Card>
      <Stack direction="horizontal" gap={3} wrap="wrap" className="ov-tables">
        <Card>
          <Stack gap={2}>
            <Heading level={3}>Top countries, last 28 days</Heading>
            {data.countries.length ? <Table idKey="country" density="compact" data={data.countries} columns={[{ key: 'country', header: 'Country', renderCell: r => country(r.country) }, { key: 'users', header: 'Visitors', align: 'end', renderCell: r => fmt(r.users) }]} /> : <Text color="secondary" size="sm">No visits yet.</Text>}
          </Stack>
        </Card>
        <Card>
          <Stack gap={2}>
            <Heading level={3}>Top pages, last 28 days</Heading>
            {data.pages.length ? <Table idKey="page" density="compact" data={data.pages} columns={[{ key: 'page', header: 'Page', renderCell: r => <a href={'#' + r.page}>{pageName(r.page)}</a> }, { key: 'views', header: 'Views', align: 'end', renderCell: r => fmt(r.views) }]} /> : <Text color="secondary" size="sm">No visits yet.</Text>}
          </Stack>
        </Card>
      </Stack>
      <Stack direction="horizontal" gap={3} vAlign="center" wrap="wrap">
        <Text color="secondary" size="sm">Updated {new Date(data.at).toLocaleTimeString()} · updates by itself every 15 seconds. Countries are guessed from each visitor's time zone. Counting started Dec 17, 2026.</Text>
        {refresh}{gaLink}
      </Stack>
    </Stack>
  );
}
