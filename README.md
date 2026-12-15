# geographyfactbook

Free geography atlas and study site at https://geographyfactbook.com

## Run it

```
npm install
npm run dev      # local dev server
npm run build    # builds to dist/
```

Pushing to `main` builds and deploys to GitHub Pages (`.github/workflows/deploy.yml`).

## Layout

- `src/` React app (Vite + Astryx design system). `AGENTS.md` has the Astryx conventions.
- `public/data/` atlas data (CIA World Factbook, GeoNames, Natural Earth).
- `public/legacy/` the original vanilla pages, mounted by `src/App.jsx` until each is ported to `src/pages/`.
