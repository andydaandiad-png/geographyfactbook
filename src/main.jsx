import './lib/router.js'; // first: settles the address before anything reads it
import { createRoot } from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import { Theme } from '@astryxdesign/core/theme';
import { themes, defaultThemeSlug } from './astryx-themes';
import * as d3 from 'd3';
import * as topojson from 'topojson-client';
import App from './App.jsx';

window.d3 = d3;
window.topojson = topojson;

createRoot(document.getElementById('root')).render(
  <Theme theme={themes[defaultThemeSlug]}>
    <App />
  </Theme>
);
