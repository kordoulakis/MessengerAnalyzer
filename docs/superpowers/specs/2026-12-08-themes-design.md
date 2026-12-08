# Themes and Nivo charts — design

Date: 2026-12-08. Builds on the web app (`docs/superpowers/specs/2026-12-07-web-app-design.md`,
branch `feature/web-app`). Work happens on `feature/themes`, branched from `feature/web-app`.

## Intent

The web app looks quiet and a little dated: grey surfaces, one blue line, blue heatmaps, and
Plotly's scientific styling. The owner wants it **happier and more colourful**, and wants to be
able to offer **several looks (themes)** over time.

This change does two things:

1. It turns the look into a **theme**: one object holding colours (for light and dark) and
   shapes. The app can hold several themes, and adding one later is a single, test-checked
   addition.
2. It ships **one new theme**, in light and dark, and redraws every chart with **Nivo**
   instead of Plotly so the theme's shapes (pill bars, dot heatmap, rounded ring) are possible.

Further themes (for example a candy or a quiet one) are designed later, one at a time. They
are not part of this change.

## The first theme

Chosen by the owner from mock-ups as a mix of two directions: "bright charts on a calm page"
(A) and "candy" (C). Reference screenshots of the light and dark mock-ups were shown to the
owner in the session that produced this document. The builder recreates them from this
description.

**From A:** the calm, warm off-white page; a plain header (no coloured banner); vivid colours
for each participant; a warm heatmap scale (pale cream → yellow → orange → coral → magenta →
plum).

**From C:** pastel-tinted headline-number tiles with coloured numbers; rounded cards; pill-shaped
(fully rounded) bars with small gaps between stacked segments; the weekly heatmap drawn as dots;
a ring chart with rounded segment ends; bolder card titles.

Its starting values come from the mock-ups. The builder may adjust any value to pass the
contrast checks (see Accessibility), keeping the hue family.

| Role | Light | Dark |
|---|---|---|
| page | `#f9f9f7` | `#0d0d0d` |
| surface (cards) | `#fcfcfb` | `#1a1a19` |
| text | `#0b0b0b` | `#f0efec` |
| text-2 | `#52514e` | `#c3c2b7` |
| grid | `#ebeae4` | `#2c2c2a` |
| card border | `rgba(11,11,11,0.08)` + 2 px bottom shadow `rgba(11,11,11,0.04)` | `rgba(255,255,255,0.08)` |
| people (first three slots) | `#7c4dff` violet, `#ff6b4a` coral, `#00b894` green | `#9b7bff`, `#ff7a5c`, `#1fd1a0` |
| daily bars behind the average | `#e6deff` | `#2a2540` (dimmer than the mock) |
| average line | `#7c4dff` | `#a98cff` |
| heatmap scale (7 steps, low → high) | `#fff3e6 #ffe08a #ffb547 #ff8243 #f2545b #c2337a #7b2a8c` | `#26221e #4a3420 #7a4a1c #b8661a #f08a24 #ff6b4a #ff5fa2` |
| tiles (bg / number), in order: messages, days, reply, words, busiest | `#efe9ff/#5b2fd6`, `#ffe9e3/#c4401f`, `#dff7ee/#06805f`, `#fff1d6/#9a5b00`, `#ffe6f0/#b8285f` | `#241c40/#bba6ff`, `#3a201a/#ff9c84`, `#0f2f28/#52e0b6`, `#352a12/#ffcf6e`, `#3a1a2b/#ff8fc2` |

The mock-ups only used three participants. **People slots 4–8 and "Other"** are the builder's
to choose: vivid, in the same spirit (e.g. sky blue, sunflower, pink, teal, brown-orange), each
distinct from its neighbours and from the brand accent, with a neutral grey for "Other".

The brand accent tokens (`accent`, `accent-hover`, `on-accent`, `accent-subtle`,
`accent-gradient`, `danger`) keep their current values and roles, and are shared by all themes
unless a theme overrides them. **The accent still never appears inside a chart.**

**Shapes** for this theme: card radius 20, control radius 8 (unchanged), tile radius 20, bar
corner radius 6 with 1.5 px gap between stacked segments, heatmap cells drawn as circles, ring
corner radius 8, card title weight 700, headline numbers weight 700.

## Goals

- **Theme model.** A theme is data: `id`, display `name`, a `light` and a `dark` palette, and
  `shape` settings. Palettes hold every role in the table above (neutrals, people slots + other,
  context and line colours, sequential scale, five tile pairs). Shapes hold card/tile radius,
  bar radius, segment gap, heatmap cell shape (`square` | `circle`), ring corner radius, and
  title/number weights. The page reads the theme through CSS custom properties; charts read the
  same object. Colours live only in theme files (this replaces the current rule "only
  `ui/tokens.ts` and `charts/theme.ts`").
- **Theme registry.** All themes are listed in one place. The app ships with one theme now. The
  registry and the UI must work unchanged when a second theme is added.
- **Choosing.** The existing Auto / Light / Dark toggle stays. A theme picker appears **only
  when the registry holds more than one theme**; with one theme it is not shown.
- **Remembering.** The chosen theme id and mode (auto/light/dark) are saved in the browser
  (`localStorage`) and restored on the next visit. Only those two values are stored, never any
  chat data. An unknown or missing theme id falls back to the default theme; storage that is
  unavailable or throws is ignored (the app works as if nothing was saved). This reverses the
  first spec's non-goal "saving the theme choice between visits", at the owner's request.
- **Every chart redrawn with Nivo**, keeping what each shows today:
  - activity: daily counts as faint bars or a thin line, the 30-day average as a thicker line
    with a soft gradient fill below; the 3m / 1y / All buttons stay (they trim the shown date
    range) and stay hidden on narrow screens as today.
  - monthly, share: stacked pill bars by participant (share as 100 %).
  - rhythm: dot heatmap, days × hours, with a colour legend.
  - participants: **ring chart** ("Who talks most", share of all messages, % on each segment,
    names outside) when the chat has at most 5 series after folding; otherwise the ranked
    horizontal bar chart as today. The chart's title and subtitle follow what is drawn.
  - response times, response trend, words, message kinds, top words, keywords: same chart
    types as today (grouped bars, lines with end labels and gaps kept, ranked horizontal
    bars), in the theme's colours and shapes.
- **Hover details stay.** Each chart's tooltip says what today's Plotly hover says (same
  numbers, same formatting, same wording), styled for the theme.
- **Data tables stay** under every chart, unchanged.
- **Colour slots stay fixed across charts** (a person keeps their colour everywhere; "Other"
  gets the neutral), as today via `ChartData.kept`.
- **Chart library loads lazily**, only after a chat is opened, as Plotly does now.
- **Theme or mode changes re-colour everything in place**, without losing the open chat,
  search query or scroll position.

## Non-goals

- Designing or shipping any second theme.
- A theme editor or user-made themes.
- Changing any number, data shape (`ChartData`), analysis code, or the Python package.
- Changing the CLI's or Python dashboard's look.
- New charts other than the ring (which replaces the participants bar for small chats).

## Anti-goals (failure even if it works)

- Numbers that disagree with today's (the agreement tests with Python must still pass).
- A chart losing information it shows today: hover details, data table, range buttons, end
  labels, gaps in trend lines, folded "Other".
- Rounded shapes hiding small values (a 1-message segment must still be visible).
- Colour as the only way to tell people apart (legends and labels stay).
- The accent colour inside a chart.
- Anything from a chat written to storage.
- A slower page with big chats (the 300,000-message e2e responsiveness check must still pass).

## Constraints

- Existing global constraints still bind: no network requests to other origins, CSP
  (`connect-src 'none'`), all work on-device, strict TypeScript, colours only in theme files
  (enforced by test).
- Chat text (names, words, keywords) must render as text, never as markup. Nivo renders through
  React/SVG text, so the Plotly-specific escaping (`plotlyText`) goes away; tests must still
  show that a name like `<a href="https://x">Ana</a> %{y}` renders literally.
- `prefers-reduced-motion`: charts do not animate.
- Plotly and its build workaround (`define: { global: "globalThis" }` in `vite.config.ts`, if
  only Plotly needs it) are removed once nothing uses them.

## Accessibility

Checked by test for **every theme in the registry**, both modes:
- text and text-2 on surface ≥ 4.5:1; tile number on its tile background ≥ 4.5:1;
- each people colour and "Other" against surface ≥ 3:1 (non-text contrast);
- the highest heatmap step against surface ≥ 3:1;
- existing accent checks unchanged.

Charts keep legends and visible labels, so no information depends on colour alone.

## Approaches considered

1. **Themes as data, charts switched to Nivo** — chosen. One theme object feeds CSS variables
   and the charts; Nivo can draw pill bars, dot heatmaps and rounded rings, and its default
   look is the softest of the libraries compared (Plotly, Nivo, ECharts, Observable Plot were
   rendered side by side). Cost: rewriting the chart layer once; rebuilding the range buttons.
2. **Same theme objects, keep Plotly** — rejected: rounded bars and dot heatmaps need
   workarounds, and the result never looks as soft as the chosen mock-up.
3. **Themes in CSS only** — rejected: shapes (dots vs squares, pill bars) cannot live in CSS,
   and contrast checks would need a browser.

## Decided by the owner

- More colour, "happier"; the A + C mix; dark version as mocked.
- Several themes possible; ship one (light + dark) now; design others later.
- Approach 1 and Nivo.
- Remember theme and mode between visits.
- The ring replaces the participants bar for small chats.

## Calls made by the author (owner may revise)

- Ring for chats with at most 5 series; bar above that.
- Theme picker hidden while only one theme exists.
- The theme id `default`, display name "Nostos".
- Charts animate gently on first draw and on theme change (Nivo's default spring), except with
  reduced motion. This relaxes the first spec's "nothing else animates" for charts only.
- Daily bars in dark mode dimmer than the mock (`#2a2540`).
- The heatmap scale has 7 steps (today's has 8); the number of steps is part of the theme.
- The saved theme and mode are applied before the first render, so the page does not flash
  the wrong theme on load (within the CSP: no inline script).
- Light-mode coral and green as mocked are likely below 3:1 on the surface; they are darkened
  just enough to pass, keeping their hue.

## Left to the builder

- People slots 4–8 and "Other" colours (within the rules above).
- Roles the table leaves out (`muted`, `axis`, dark-mode card shadow): carried over from the
  current tokens or chosen to match.
- Chunk naming for the lazy chart library, and updating e2e checks that refer to Plotly.
- Exact Nivo components and props, custom layers (end labels, range trimming), tooltip styling.
- How the theme reaches React (context or props) and how CSS variables are generated.
- Storage key name and format.
- Small value adjustments needed to pass contrast.
- Updating the first spec's Design language section and `web/README.md`'s Design section to
  point at the theme files.
