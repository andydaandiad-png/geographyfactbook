import { useCallback, useEffect, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Table } from '@astryxdesign/core/Table';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { supabase } from '../../lib/supabase.js';
import { usePhone } from '../../lib/usePhone.js';

// Visitor numbers come from the site's own counter (Supabase functions site_range),
// so no Google sign-in is needed. Google Analytics still runs alongside it.
const RANGES = [
  // [value, label, window in seconds (null = all time), bar size in seconds, bar label]
  ['30m', 'Past 30 min', 1800, 60, 'minute'],
  ['1h', 'Past hour', 3600, 120, '2 minutes'],
  ['10h', 'Past 10 hours', 36000, 1800, '30 minutes'],
  ['1d', 'Past day', 86400, 3600, 'hour'],
  ['7d', 'Past week', 604800, 86400, 'day'],
  ['30d', 'Past month', 2592000, 86400, 'day'],
  ['1y', 'Past year', 31536000, 2592000, '30 days'],
  ['all', 'All time', null, 2592000, '30 days'],
];
const fmt = n => Number(n || 0).toLocaleString('en-US');
let names; try { names = new Intl.DisplayNames(['en'], { type: 'region' }); } catch {}
const country = cc => (cc === '??' ? 'Unknown' : names?.of(cc) || cc);
const pageName = p => p.replace(/^country-(..)$/, (_, c) => country(c.toUpperCase()) + ' (country)').replace(/-/g, ' ');
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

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

function barLabel(t, step) {
  const d = new Date(t);
  return step < 86400 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : step < 2592000 ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.toLocaleDateString([], { month: 'short', year: 'numeric' });
}

export default function Overview() {
  const [range, setRange] = useState(() => (RANGES.some(r => r[0] === store.get('lg.admrange')) ? store.get('lg.admrange') : '30d'));
  const phone = usePhone();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const R = RANGES.find(r => r[0] === range);
  const load = useCallback(async () => {
    setLoading(true);
    const { data: d, error: e } = await supabase.rpc('site_range', { secs: R[2], step: R[3] });
    setLoading(false);
    if (e) setError(e.message); else { setData({ ...d, range: R[0] }); setError(null); }
  }, [R]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const pick = v => { setRange(v); store.set('lg.admrange', v); };

  const refresh = <Button variant="secondary" size="sm" label="Refresh" isLoading={loading} onClick={load} />;
  const gaLink = <Button variant="tertiary" size="sm" label="Open Google Analytics" href="https://analytics.google.com/" target="_blank" rel="noreferrer" />;
  if (error) return <Banner status="error" title="Couldn't load visitor numbers" description={error} endContent={refresh} />;
  if (!data) return <Text color="secondary">Loading visitor numbers…</Text>;
  const series = data.series || [], max = Math.max(1, ...series.map(d => d.views));
  const W = Math.max(1, series.length) * 10;
  // the one chart on this page: page views over the chosen range, newest bar highlighted
  const last = series[series.length - 1];
  return (
    <Stack gap={4}>
      {phone ? (
        <select className="adm-select" aria-label="Time range" value={range} onChange={e => pick(e.target.value)}>
          {RANGES.map(r => <option key={r[0]} value={r[0]}>{r[1]}</option>)}
        </select>
      ) : <div className="range-pick">
        <SegmentedControl label="Time range" value={range} onChange={pick} size="sm">
          {RANGES.map(r => <SegmentedControlItem key={r[0]} value={r[0]} label={r[1]} />)}
        </SegmentedControl>
      </div>}

      <Card padding={phone ? 4 : 6} className="ov-spot">
        <Stack gap={4}>
          <Stack direction="horizontal" gap={6} wrap="wrap" vAlign="end">
            <Stack gap={1}>
              <Text color="secondary" size="sm">Page views, {R[1].toLowerCase()}</Text>
              <Heading level={1} className="stat-num">{fmt(data.views)}</Heading>
            </Stack>
            <Stack gap={1}>
              <Text color="secondary" size="sm">{phone ? 'Visitors' : `Visitors, ${R[1].toLowerCase()}`}</Text>
              <Heading level={3} className="stat-num">{fmt(data.users)}</Heading>
            </Stack>
            {data.robots != null && <Stack gap={1}>
              <Text color="secondary" size="sm">{phone ? 'Bots' : `Bots, ${R[1].toLowerCase()}`}</Text>
              <Heading level={3} className="stat-num">{fmt(data.robots)}</Heading>
            </Stack>}
          </Stack>
          {data.range === range && series.length ? (
            <Stack gap={1}>
              <svg viewBox={`0 0 ${W} 60`} width="100%" height={phone ? 180 : 220} role="img" aria-label={`Page views per ${R[4]}, ${R[1].toLowerCase()}`} preserveAspectRatio="none">
                {series.map((d, i) => <rect key={d.t} x={i * 10 + 1} width="8" y={60 - (d.views / max) * 58} height={Math.max(0.4, (d.views / max) * 58)} rx="1" className={d === last ? 'ov-bar on' : 'ov-bar'}><title>{`${barLabel(d.t, R[3])}: ${fmt(d.views)} views, ${fmt(d.users)} visitors`}</title></rect>)}
              </svg>
              <Stack direction={phone ? 'vertical' : 'horizontal'} hAlign={phone ? 'start' : 'between'}>
                <Text size="sm" color="secondary">{phone ? `From ${barLabel(series[0].t, R[3])}` : barLabel(series[0].t, R[3])}</Text>
                <Text size="sm" color="secondary">One bar per {R[4]}. The highlighted bar is the current {R[4]}.</Text>
              </Stack>
            </Stack>
          ) : <Text color="secondary" size="sm">Loading…</Text>}
        </Stack>
      </Card>

      <Stack direction="horizontal" gap={3} wrap="wrap" className="ov-stats">
        <Stat label="Active users right now" value={data.online} note="People on the site in the last 2 minutes, you included" isLive />
        <Stat label="Total page views ever" value={data.totalViews} note="By people, since counting started Dec 17, 2026" />
        <Stat label="Total visitors ever" value={data.totalUsers} note="People only, you included. An account counts once on all its devices." />
        {data.totalRobots != null && <Stat label="Bot visitors ever" value={data.totalRobots} note="Likely search engines and other robots. Not in the other numbers." />}
      </Stack>

      <Stack direction="horizontal" gap={3} wrap="wrap" className="ov-tables">
        <Card>
          <Stack gap={2}>
            <Heading level={3}>Top countries</Heading>
            {data.countries.length ? <Table idKey="country" density="compact" data={data.countries} columns={[{ key: 'country', header: 'Country', renderCell: r => country(r.country) }, { key: 'users', header: 'Visitors', align: 'end', renderCell: r => fmt(r.users) }]} /> : <Text color="secondary" size="sm">No visits in this time range.</Text>}
          </Stack>
        </Card>
        <Card>
          <Stack gap={2}>
            <Heading level={3}>Top pages</Heading>
            {data.pages.length ? <Table idKey="page" density="compact" data={data.pages} columns={[{ key: 'page', header: 'Page', renderCell: r => <a href={'#' + r.page}>{pageName(r.page)}</a> }, { key: 'views', header: 'Views', align: 'end', renderCell: r => fmt(r.views) }]} /> : <Text color="secondary" size="sm">No visits in this time range.</Text>}
          </Stack>
        </Card>
      </Stack>
      <Stack direction="horizontal" gap={3} vAlign="center" wrap="wrap">
        <Text color="secondary" size="sm">Updated {new Date(data.at).toLocaleTimeString()} · updates by itself every 15 seconds. Countries are guessed from each visitor's time zone.</Text>
        {refresh}{gaLink}
      </Stack>
    </Stack>
  );
}
