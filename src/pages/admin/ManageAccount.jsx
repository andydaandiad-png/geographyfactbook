import { useCallback, useEffect, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Banner } from '@astryxdesign/core/Banner';
import { Token } from '@astryxdesign/core/Token';
import { Avatar } from '@astryxdesign/core/Avatar';
import { TextInput } from '@astryxdesign/core/TextInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Divider } from '@astryxdesign/core/Divider';
import { useToast } from '@astryxdesign/core/Toast';
import { supabase } from '../../lib/supabase.js';
import { PROFILE_FIELDS, profileChanged } from '../../lib/useAccount.js';
import VerifiedName, { roleOf } from '../../components/VerifiedName.jsx';

const BADGES = ['Founder', 'Early supporter', 'Top learner', 'Map master', 'Flag expert', 'Capital champ', 'Streak keeper', 'Helper', 'Tester', 'Moderator'];

export default function ManageAccount({ id, me }) {
  const toast = useToast();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [level, setLevel] = useState(null);
  const [avatar, setAvatar] = useState('');
  const [title, setTitle] = useState('');
  const [badges, setBadges] = useState([]);
  const [custom, setCustom] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('profiles').select(PROFILE_FIELDS).eq('id', id).maybeSingle();
    if (e || !data) { setError(e?.message || 'Account not found'); return; }
    setP(data); setLevel(data.level_grant); setAvatar(data.avatar_url || ''); setTitle(data.title || ''); setBadges(data.badges || []);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const upload = async f => {
    setFile(f); if (!f || Array.isArray(f)) return;
    setBusy(true); setError('');
    const ext = (f.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = `${id}/${Date.now()}.${ext}`;
    const { error: e } = await supabase.storage.from('avatars').upload(path, f, { upsert: true, contentType: f.type });
    if (e) setError(e.message); else setAvatar(supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl);
    setBusy(false);
  };

  const save = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('admin_update_profile', { target: id, new_level: level || null, new_avatar: avatar || null, new_title: title, new_badges: badges });
    setBusy(false);
    if (e) { setError(e.message); return; }
    toast({ body: `Saved ${p.username}` }); load(); profileChanged();
  };

  const setAdmin = async make => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('set_admin', { target: id, make_admin: make });
    setBusy(false);
    if (e) { setError(e.message); return; }
    toast({ body: make ? `${p.username} is now a verified admin` : `${p.username} is no longer an admin` }); load();
  };

  const toggleBadge = b => setBadges(bs => bs.includes(b) ? bs.filter(x => x !== b) : [...bs, b].slice(0, 12));
  const addCustom = () => { const b = custom.trim().slice(0, 24); if (b) { toggleBadge(b); setCustom(''); } };

  if (error && !p) return <Banner status="error" title={error} endContent={<Button size="sm" label="Back to accounts" href="#admin-accounts" />} />;
  if (!p) return <Text color="secondary">Loading account…</Text>;
  const meIsOwner = me?.is_owner;
  const preview = { ...p, avatar_url: avatar, title, badges };

  return (
    <Stack gap={5}>
      <Stack direction="horizontal"><Button variant="ghost" size="sm" label="All accounts" icon={<Icon icon="chevronLeft" />} href="#admin-accounts" /></Stack>
      <Card>
        <Stack direction="horizontal" gap={4} vAlign="center" wrap="wrap">
          <Avatar src={avatar || undefined} name={p.username} size={72} />
          <Stack gap={1}>
            <Heading level={2}><VerifiedName profile={preview} weight="inherit" /></Heading>
            <Stack direction="horizontal" gap={2} wrap="wrap" vAlign="center">
              <Token label={roleOf(p)} size="sm" color={p.is_owner ? 'blue' : p.is_admin ? 'green' : undefined} />
              {title && <Text color="secondary">{title}</Text>}
              {level && <Text color="secondary">· Level {level}</Text>}
            </Stack>
            {badges.length > 0 && <Stack direction="horizontal" gap={1} wrap="wrap">{badges.map(b => <Token key={b} label={b} size="sm" />)}</Stack>}
            <Text color="secondary" size="sm">Joined {new Date(p.created_at).toLocaleDateString()}{p.id === me?.id ? ' · this is you' : ''}</Text>
          </Stack>
        </Stack>
      </Card>

      {error && <Banner status="error" title={error} />}

      <Card>
        <Stack gap={4}>
          <Heading level={3}>Profile</Heading>
          <NumberInput label="Level" description="Lifts their level to at least this on the devices they sign in on. Leave empty for no change." value={level} onChange={v => setLevel(v || null)} min={1} max={999} />
          <Stack gap={2}>
            <FileInput label="Profile photo" description="PNG, JPG, WebP or GIF, up to 2 MB" accept="image/png,image/jpeg,image/webp,image/gif" maxSize={2097152} value={file} onChange={upload} isLoading={busy && !!file} />
            {avatar && <Button variant="ghost" size="sm" label="Remove photo" onClick={() => { setAvatar(''); setFile(null); }} />}
          </Stack>
          <TextInput label="Title" description="Shown under their name, e.g. Geography Wizard" value={title} onChange={v => setTitle(v.slice(0, 40))} />
          <Stack gap={2}>
            <Text weight="medium">Badges</Text>
            <Stack direction="horizontal" gap={1.5} wrap="wrap">
              {[...new Set([...BADGES, ...badges])].map(b => (
                <Button key={b} size="sm" variant={badges.includes(b) ? 'primary' : 'secondary'} label={b} icon={badges.includes(b) ? <Icon icon="check" /> : undefined} onClick={() => toggleBadge(b)} />
              ))}
            </Stack>
            <Stack direction="horizontal" gap={2} vAlign="end" className="adm-add">
              <TextInput label="Custom badge" value={custom} onChange={setCustom} onEnter={addCustom} placeholder="e.g. Quiz night winner" width={260} />
              <Button variant="secondary" label="Add" onClick={addCustom} isDisabled={!custom.trim()} />
            </Stack>
          </Stack>
          <Divider />
          <Stack direction="horizontal" gap={2} className="adm-save">
            <Button variant="primary" label="Save changes" onClick={save} isLoading={busy && !file} />
            <Button variant="ghost" label="Undo changes" onClick={load} />
          </Stack>
        </Stack>
      </Card>

      <Card>
        <Stack gap={3}>
          <Heading level={3}>Admin access</Heading>
          {p.is_owner ? <Text color="secondary">This is the owner account. It is always a verified admin.</Text>
            : !meIsOwner ? <Text color="secondary">Only the owner can add or remove admins.</Text>
            : p.is_admin ? (
              <Stack direction="horizontal" gap={3} vAlign="center" wrap="wrap">
                <Text>{p.username} is a verified admin and can open the admin page and manage accounts.</Text>
                <Button variant="destructive" label="Remove admin" onClick={() => setAdmin(false)} isLoading={busy} />
              </Stack>
            ) : (
              <Stack direction="horizontal" gap={3} vAlign="center" wrap="wrap">
                <Text>Making {p.username} an admin gives them the blue check, the admin page and account management.</Text>
                <Button variant="primary" label="Make verified admin" onClick={() => setAdmin(true)} isLoading={busy} />
              </Stack>
            )}
        </Stack>
      </Card>
    </Stack>
  );
}
