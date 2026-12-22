import { Stack } from '@astryxdesign/core/Stack';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { supabase } from '../lib/supabase.js';
import { useAccount } from '../lib/useAccount.js';
import { usePhone } from '../lib/usePhone.js';
import Overview from './admin/Overview.jsx';
import Accounts from './admin/Accounts.jsx';
import ManageAccount from './admin/ManageAccount.jsx';
import EditSite from './admin/EditSite.jsx';

// #admin → usage overview, #admin-accounts → manage accounts, #admin-account-<id> → one account
export default function Admin({ hash }) {
  const { loading, session, profile } = useAccount();
  const phone = usePhone();
  if (!supabase) return <Banner status="info" title="Accounts aren't switched on yet" />;
  if (loading) return <Text color="secondary">Loading…</Text>;
  if (!session) return <Banner status="warning" title="Sign in to continue" endContent={<Button size="sm" label="Sign in" onClick={() => document.getElementById('acctBtn')?.click()} />} />;
  if (!profile?.is_admin) return <Banner status="warning" title="Only verified admins can open this page" />;
  const one = hash.match(/^admin-account-([0-9a-f-]{36})$/)?.[1];
  const tab = hash === 'admin' ? 'overview' : hash === 'admin-edit' && profile.is_owner ? 'edit' : 'accounts';
  return (
    <Stack gap={5} className="adm">
      <Stack gap={1}>
        <Heading level={1}>Admin</Heading>
        <Text color="secondary">Signed in as {profile.username}{profile.is_owner ? ' · owner' : ''}</Text>
      </Stack>
      <TabList value={tab} onChange={v => { location.hash = v === 'overview' ? 'admin' : v === 'edit' ? 'admin-edit' : 'admin-accounts'; }} hasDivider>
        <Tab value="overview" label={phone ? 'Overview' : 'Usage overview'} />
        <Tab value="accounts" label={phone ? 'Accounts' : 'Manage accounts'} />
        {profile.is_owner && <Tab value="edit" label="Edit site" />}
      </TabList>
      {one ? <ManageAccount id={one} me={profile} /> : tab === 'overview' ? <Overview /> : tab === 'edit' ? <EditSite /> : <Accounts me={profile.id} />}
    </Stack>
  );
}
