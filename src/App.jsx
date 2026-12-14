import { useEffect, useRef } from 'react';
import legacyMarkup from './legacyMarkup.js';
import { loadLegacy } from './legacy.js';

// Pages not yet ported to React run from the original code in public/legacy,
// mounted inside this component. Each page moves into src/pages as it is ported.
export default function App() {
  const ref = useRef(null);
  useEffect(() => { loadLegacy(); }, []);
  return <div ref={ref} className="legacy-root" dangerouslySetInnerHTML={{ __html: legacyMarkup }} />;
}
