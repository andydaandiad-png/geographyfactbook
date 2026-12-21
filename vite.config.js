import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import { places } from './scripts/places.mjs';

const countries = JSON.parse(fs.readFileSync(new URL('./public/data/countries.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react()],
  base: '/',
  define: { __PLACES__: JSON.stringify(places(countries)), __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  build: { outDir: 'dist', emptyOutDir: true }
});
