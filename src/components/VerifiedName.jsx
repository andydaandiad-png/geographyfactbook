import { Text } from '@astryxdesign/core/Text';

// Blue check after verified (admin) usernames. Usernames only allow a–z, 0–9 and _,
// so nobody can fake the check with an emoji in their name.
export function VerifiedCheck({ title = 'Verified admin' }) {
  return (
    <svg className="vcheck" viewBox="0 0 24 24" role="img" aria-label={title}>
      <title>{title}</title>
      <path fill="#1d9bf0" d="M12 1.5l2.6 1.9 3.2-.2 1 3.1 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3.1-3.2-.2L12 22.5l-2.6-1.9-3.2.2-1-3.1L2.6 15.8l1-3.1-1-3.1 2.6-1.9 1-3.1 3.2.2z" />
      <path fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="M7.5 12.3l3 3 6-6.3" />
    </svg>
  );
}

export default function VerifiedName({ profile, weight = 'semibold', size }) {
  if (!profile) return null;
  return (
    <Text weight={weight} size={size} className="vname">
      {profile.username}{profile.is_admin && <VerifiedCheck title={profile.is_owner ? 'Verified owner' : 'Verified admin'} />}
    </Text>
  );
}

export const roleOf = p => p?.is_owner ? 'Owner' : p?.is_admin ? 'Admin' : 'Member';
