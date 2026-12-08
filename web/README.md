# Nostos web app

The browser version of Nostos: drop chat exports on the page and get the dashboard and
keyword search. All parsing and analysis run in a Web Worker on your device, and the
built page's Content-Security-Policy (`connect-src 'none'`) blocks network requests from
the page. The CSP is added at build time, so `npm run dev` runs without it; the built site
in `dist/` (and the e2e tests) have it.
How the code is layered is described in [../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).

## Develop

Needs Node 24. From this folder:

    npm install
    npm run dev          # dev server
    npm run build        # type-check, then build to dist/ (adds the CSP meta tag)
    npm run lint
    npm run typecheck
    npm test             # Vitest unit and agreement tests
    npm run e2e          # Playwright against the built site (vite preview)
    npm run fixtures     # build the zip fixtures by hand

Run `npm run build` before `npm run e2e`, which serves `dist/`. Install the browser once
with `npx playwright install --with-deps chromium`. The Playwright version is pinned in
`package.json`.

Playwright's global setup builds the zip fixtures into `test/generated/` (git-ignored). If
the repository's venv exists (`../.venv/bin/python`, or `../.venv/Scripts/python.exe` on
Windows) it also generates a 300,000-message chat in `test/generated/large` for
`e2e/large.spec.ts`. Without the venv that spec is skipped. CI runs lint, typecheck, test,
build and e2e (see `../.github/workflows/ci.yml`).

## Test data

`test/fixtures/` holds small exports in each supported format. `test/fixtures/sample`
is a synthetic Messenger export, regenerated from the repository root with:

    .venv/bin/python benchmarks/generate_sample.py web/test/fixtures/sample --messages 3000 --participants 3 --seed 0

`test/fixtures/sample10` has 10 participants, so it exercises folding into "Other" (more than 8
senders):

    .venv/bin/python benchmarks/generate_sample.py web/test/fixtures/sample10 --messages 3000 --participants 10 --seed 1

`test/expected/*.json` holds the Python package's numbers for each fixture (dashboard
and search KPIs and chart tables, in Europe/Athens). The agreement tests compare the
TypeScript output to them within 1e-9. Regenerate only when a Python fixture or the
Python analysis changes, from the repository root with the repo venv (on Windows use
`.venv\Scripts\python.exe`):

    .venv/bin/python web/scripts/expected.py

## Deploy

Cloudflare Pages: root directory `web`, build command `npm run build`, output directory
`dist`. `public/_headers` sets the same Content-Security-Policy and `Referrer-Policy:
no-referrer` as HTTP headers; the build also embeds the policy as a meta tag.

## Design

The reference is the "Design language" section of
[../docs/superpowers/specs/2026-12-07-web-app-design.md](../docs/superpowers/specs/2026-12-07-web-app-design.md).
Colours, shapes and fonts live only in `src/themes/*.ts`; a test fails on colour
literals anywhere else. `src/themes/types.ts` defines a theme (a light and a dark palette
plus a shape), `nostos.ts` is the default theme, `shared.ts` holds values common to
themes, and `css.ts` turns a palette into CSS variables. `test/design.test.tsx` checks
contrast for every theme and mode. The brand accent never appears inside a chart.

To add a theme, copy `src/themes/nostos.ts` to a new file, give it a new `id` and
`name`, change the palettes and shape, and add it to `THEMES` in `src/themes/index.ts`.
The theme picker appears once there is more than one theme; the choice is saved as
`nostos.appearance` (`themeId` and `mode` only).
