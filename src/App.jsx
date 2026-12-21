import { useEffect, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import legacyMarkup from './legacyMarkup.js';
import { loadLegacy } from './legacy.js';
import Admin from './pages/Admin.jsx';
import { SignInDialog, SignInGate, AccountMenu } from './components/AccountPopups.jsx';
import { supabase } from './lib/supabase.js';
import { useAccount, applyLevelGrant } from './lib/useAccount.js';
import { startProgress } from './lib/progress.js';
import { startTracking } from './lib/track.js';
import { startOverrides } from './lib/overrides.js';
import { page, nav } from './lib/router.js';
import EditMode from './components/EditMode.jsx';
import Ask from './pages/Ask.jsx';

// Pages ported to React. Everything else still runs from public/legacy until it is ported.
const pageFor = h => (/^admin(-accounts|-edit|-account-[0-9a-f-]{36})?$/.test(h) ? Admin : h === 'ask' ? Ask : null);
// Reading pages (home, map, countries, places, lessons) are open to everyone so search engines can find them.
// Studying, flashcards, Ask, the locker and admin need an account.
const needsAccount = h => /^(study|session|cards|deck|check|ask|locker|admin)(-|$)/.test(h);

export default function App() {
  const [hash, setHash] = useState(page);
  const [signIn, setSignIn] = useState(false); // false, 'in' or 'up'
  const [menu, setMenu] = useState(false);
  const [anchor, setAnchor] = useState(null);
  const { loading, session, profile } = useAccount();
  const [wasIn, setWasIn] = useState(false);

  // Visits are counted for everyone, signed in or not; the site itself loads only after sign-in.
  useEffect(() => { startTracking(); loadLegacy(); startOverrides(); }, []);
  useEffect(() => {
    if (session) { setWasIn(true); startProgress(session.user.id).then(() => applyLevelGrant(profile?.level_grant)); }
    else if (wasIn) location.reload(); // signed out: start again with a clean page
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => setHash(page());
    addEventListener('lg:nav', on);
    return () => removeEventListener('lg:nav', on);
  }, []);

  // Old #account links open the sign-in popup over the page you were on.
  useEffect(() => {
    if (hash !== 'account') return;
    nav('home', { replace: true });
    if (supabase) session ? setMenu(true) : setSignIn('in');
  }, [hash, session]);

  // The account button in the top bar: popup to sign in, or the account menu.
  useEffect(() => {
    const btn = document.getElementById('acctBtn'); if (!btn) return;
    setAnchor(btn);
    const click = e => { e.preventDefault(); if (!supabase) return; session ? setMenu(m => !m) : setSignIn('in'); };
    btn.addEventListener('click', click);
    const nav = document.getElementById('navAdmin'); if (nav) nav.hidden = !profile?.is_admin;
    applyLevelGrant(profile?.level_grant);
    btn.style.backgroundImage = profile?.avatar_url ? `url("${profile.avatar_url}")` : '';
    btn.classList.toggle('has-photo', !!profile?.avatar_url);
    const name = profile?.username;
    btn.classList.toggle('signed-in', !!name);
    btn.dataset.initial = name ? name[0].toUpperCase() : '';
    btn.setAttribute('aria-label', name ? `Account: ${name}` : 'Sign in');
    btn.title = name ? name : 'Sign in';
    return () => btn.removeEventListener('click', click);
  }, [session, profile, loading]);

  // The quizzes and daily game (public/legacy/app.js) read these classes and can ask for the sign-up popup.
  useEffect(() => { document.body.classList.toggle('guest', !!supabase && !loading && !session); }, [loading, session]);
  useEffect(() => { const up = () => setSignIn('up'); addEventListener('lg:signup', up); return () => removeEventListener('lg:signup', up); }, []);

  const Page = pageFor(hash);
  useEffect(() => { document.body.classList.toggle('react-page', !!Page); if (Page) scrollTo(0, 0); }, [Page]);
  const gated = !!supabase && !loading && !session && needsAccount(hash);
  useEffect(() => { document.body.classList.toggle('gated', gated); }, [gated]);
  return (
    <>
      <div className="legacy-root" dangerouslySetInnerHTML={{ __html: legacyMarkup }} />
      {Page && !gated && <main className="react-main"><Stack paddingBlock={8} paddingInline={6} maxWidth={1200} className="react-wrap"><Page hash={hash} /></Stack></main>}
      {gated && <SignInGate />}
      <SignInDialog isOpen={!!signIn} startMode={signIn || 'in'} onOpenChange={o => setSignIn(o && 'in')} />
      {profile?.is_owner && !Page && <EditMode />}
      {anchor && session && <AccountMenu anchor={anchor} isOpen={menu} onOpenChange={setMenu} profile={profile} />}
    </>
  );
}
