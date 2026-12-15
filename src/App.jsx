import { useEffect, useState } from 'react';
import { Stack } from '@astryxdesign/core/Stack';
import legacyMarkup from './legacyMarkup.js';
import { loadLegacy } from './legacy.js';
import Account from './pages/Account.jsx';
import Admin from './pages/Admin.jsx';

// Pages ported to React. Everything else still runs from public/legacy until it is ported.
const PAGES = { account: Account, admin: Admin };
const current = () => decodeURIComponent(location.hash.slice(1));

export default function App() {
  const [hash, setHash] = useState(current);
  useEffect(() => {
    loadLegacy();
    const on = () => setHash(current());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const Page = PAGES[hash];
  useEffect(() => { document.body.classList.toggle('react-page', !!Page); if (Page) scrollTo(0, 0); }, [Page]);
  return (
    <>
      <div className="legacy-root" dangerouslySetInnerHTML={{ __html: legacyMarkup }} />
      {Page && <main className="react-main"><Stack paddingBlock={8} paddingInline={6} maxWidth={1200} className="react-wrap"><Page /></Stack></main>}
    </>
  );
}
