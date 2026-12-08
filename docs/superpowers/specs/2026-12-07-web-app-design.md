# Nostos web app — design

Status: approved · 2026-12-07 · design language, theme toggle and loading
progress added 2026-12-07

## Intent

Nostos today is a Python command-line tool: it reads a chat export and writes a
pre-generated HTML dashboard. Asking a new question (a different keyword, a
different chat) means running the command again, and it needs Python and a
terminal.

The web app makes Nostos something anyone can use from a link: open the page,
drop in a chat export, get the dashboard, and search for words live. It is meant
to be deployed publicly some day.

**The promise that makes Nostos worth trusting does not change: chat contents
never leave the user's device.** Everything is read and analysed inside the
browser tab. There is no backend.

## Goals (first version)

1. **Drop in a chat.** Drag and drop, or pick with a file dialog, any of:
   - a WhatsApp "Export chat" `.txt`, or the iPhone `.zip` that contains `_chat.txt`;
   - a Messenger or Instagram conversation: the conversation folder, or one or
     more `message_N.json` files selected together. Several files are merged into
     one conversation, ordered by N then by time, exactly like the CLI;
   - **a whole Facebook or Instagram download**: the `.zip` file(s) exactly as
     Meta delivers them, or the unzipped folder. The app lists the conversations
     inside and the user picks one (see "Choosing a conversation"). This is what
     makes Messenger and Instagram usable on a phone, where browsers can't pick
     folders.
   The platform is detected automatically.
2. **Dashboard.** The same headline numbers and charts as `nostos dashboard`
   (see "What to show").
3. **Live search.** A search box taking comma-separated words or phrases
   (`love, love you, love u`). Results update as the user types, showing the same
   content as `nostos search`.
4. **Makes no network requests after the page has loaded.** An open tab keeps
   working with the connection off. Reloading while offline is not required
   (no service worker in the first version).

## Non-goals (first version)

- Changing the Python package. It stays as it is today and keeps working; all new
  functionality is built only in the web app.
- Accounts, saving results (or the theme choice) between visits, sharing links
  to results.
- Comparing several conversations or analysing a whole account at once (one
  conversation is analysed at a time).
- Facebook's HTML export format (only JSON; the app explains how to re-request
  the download as JSON).
- Image export, the text/JSON report, CLI options such as `--unit`, `--max-gap`,
  `--window`, `--top`, a timezone picker (the browser's timezone is used).
- Translating the interface. English only.
- Setting up the actual deployment (see Constraints: it must be deployable).

## Anti-goals (failure even if it works)

- Any chat content, file name, participant name or derived statistic sent over the
  network: no uploads, no analytics, no error reporting service, no third-party
  scripts, fonts or CDNs.
- A first load so heavy that the site feels broken on a phone.
- Numbers that disagree with the Python version on the same export.

## Constraints

- **React + TypeScript**, built to static files that any static host can serve
  (Cloudflare Pages is the expected host). No server code.
- **Lives in `web/`** in this repository, next to the Python package.
- **The Python code is the specification.** Parsing rules (WhatsApp date-order
  detection, media placeholders, iPhone captions, Facebook text encoding repair,
  Instagram detection, reaction notices) and every statistic are ported from
  `src/nostos/`; its tests describe the expected behaviour.
- Must stay usable on chats of ~300,000 messages (the size the Python benchmark
  uses): parsing and analysis run off the main thread so the page never freezes.
- Accessible: keyboard-usable drop area and search, data tables behind each chart
  (as the Python dashboard has), light and dark themes that follow the system
  by default, with a toggle (see "Design language").

## Approaches considered

1. **Local app served by Python (`nostos app`).** Reuses all Python code, but needs
   an install; cannot be deployed as a public link. Rejected: the goal is a site
   anyone can open.
2. **Static site, analysis rewritten in TypeScript, runs in the browser.** Nothing
   to install, files never leave the device, fast and phone-friendly. Costs a
   one-time port of the loaders and analysis. **Chosen.**
3. **Static site running the existing Python in the browser (Pyodide).** No
   rewrite, but a 20–30 MB first download, slow on phones, and Polars may not run
   there at all. Rejected.
4. **Normal website with uploads to a server.** Breaks the privacy promise.
   Rejected outright.

Decided with the user: the web app becomes where Nostos grows; the CLI is frozen
as it is today rather than kept in step.

## How it works

```
files ──▶ detect platform ──▶ loader (WhatsApp | Messenger | Instagram)
                                   │
                                   ▼
                     Conversation { title, platform, participants, messages[] }
                                   │
              ┌────────────────────┼─────────────────────┐
              ▼                    ▼                     ▼
       dashboard analysis    keyword search        (all in a Web Worker)
              │                    │
              ▼                    ▼
       chart data + KPIs     chart data + KPIs ──▶ React UI renders charts
```

- **Message model** mirrors `src/nostos/schema.py`: timestamp, sender, text, kind
  (text, photo, video, audio, gif, sticker, share, call, other — use the exact
  set from `MessageKind`), plus whatever fields the analysis needs. Sorted oldest
  first.
- **Loaders** are ports of `src/nostos/loaders/` (`messenger.py`,
  `instagram.py`, `whatsapp.py`, `base.py` detection). WhatsApp times have no
  timezone and are read in the browser's timezone; Messenger/Instagram
  timestamps are UTC milliseconds shown in the browser's timezone.
- **Analysis** is a port of the functions in `src/nostos/analysis/` that the
  dashboard and search page use, plus the dashboard's per-chart choices in
  `dashboard_page()` (which charts split by person depends on the number of
  participants).
- **Worker boundary:** the worker receives the dropped files, returns the
  conversation summary and dashboard data, then answers search queries. Only plain
  data crosses the boundary; the UI holds no analysis logic.
- **Charts** use Plotly.js in a reduced bundle that includes bar, scatter and
  heatmap only, so the charts look and behave like the Python dashboard
  (hover, zoom, range buttons, end-of-line labels). Colours and layout are ported
  from `src/nostos/charts/theme.py` and `figures.py`.

## What to show

**Start screen:** title, one line on what Nostos does, the privacy promise in plain
words ("your chats never leave this device"), the drop area, and short
instructions for getting an export from each platform (adapted from the README's
"Get your chats").

**Choosing a conversation:** when the input holds more than one conversation (a
whole download, or an `inbox` folder), the app shows a list to pick from:
- One row per conversation folder (`inbox/<name>_<id>/`), across all dropped zips:
  Meta splits large downloads into several zips, and the user may drop them
  together. Archived and message-request folders are included and labelled.
- Each row shows the conversation's name and is searchable by name, so someone
  with hundreds of chats can find one. The list appears quickly using the folder
  name; the real title and participants (from `message_1.json`, with the text
  encoding repaired) fill in as they are read.
- Choosing a row opens its dashboard; a "Choose another chat" control returns to
  the list without dropping the files again.

These downloads can be several gigabytes, and phones have little memory. **The
app must never read a whole archive into memory:** it reads the zip's index, then
decompresses only the `message_N.json` files it needs (for the list, the first
file of each conversation; for the dashboard, the chosen conversation's files).
Photos, videos and other media in the download are never opened.

**Messenger or Instagram:** the CLI partly tells these apart by the folder they
sit in (`your_instagram_activity` vs `your_facebook_activity`), which a browser
often can't see. The app uses folder paths when the browser provides them, then
the content check from `looks_like_instagram`. Above the dashboard it shows which
platform it read the chat as, with a one-click switch to the other, because a
wrong guess changes the numbers (Instagram drops reaction notices).

**Dashboard** (same as `nostos dashboard`):
- Headline numbers: messages, days, typical reply time, words per message,
  busiest day.
- Charts, in this order: activity, monthly, share, rhythm, participants,
  response times, response trend, words, message kinds, top words. A chart that
  does not apply (e.g. share with one participant) is left out, as in Python.
- A "Data table" toggle under each chart.

**Search** (same as `nostos search`): a search box above or beside the dashboard.
When it has words, a results view shows:
- Headline numbers: messages mentioning it (and share of all), said most by (and
  share of their messages), first said (and by whom), last said, busiest day.
- When it was said, mentions per month by person, who said it most, each phrase
  by person, time of day.
- "No messages mention …" when nothing matches.
Matching is whole words and phrases, ignoring capitals (port `keyword_pattern`,
`filter_keywords`, `keyword_mentions`); a phrase inside a longer one counts for
both. Clearing the box returns to the dashboard.

**Errors** are shown in plain words with what to do next: unrecognised files,
an HTML (not JSON) Facebook export, an encrypted or empty WhatsApp file, files
from more than one conversation.

**Loading progress.** Opening a big download or a long chat takes seconds, so
the loading screen says what is happening and how far along it is: "Reading
your files (3 of 12)", then "Reading messages (120,000 so far)", then
"Working out the numbers". A bar fills when the total is known and moves
indeterminately when it is not.

## Design language

> Superseded for colours, shapes and charts by the themes design
> ([2026-12-08-themes-design.md](2026-12-08-themes-design.md)).

The web app keeps the Python dashboard's look and adds the logo's colour as a
single accent. **The data is the loud part; the brand appears only where the
user acts.**

**Principles**
- Quiet, warm-neutral surfaces, as in the Python dashboard. Charts keep their
  validated categorical palette (`charts/theme.py`).
- The accent (the logo's purple→magenta) marks what the user can act on or
  what is active: the wordmark, the primary button, the drop area while
  something is dragged over it, focus rings, links, the progress bar, chosen
  controls. **It never appears inside a chart**, where it could be mistaken for a
  participant's colour.
- One primary (accent-filled) button per screen at most.
- Plain, short copy in sentence case, speaking to the user as "you"; no
  technical terms (say "download", not "archive"; "chat", not "conversation
  folder").

**Colour.** Neutrals are the Python dashboard's (`page`, `surface`, `text`,
`text_secondary`, `muted`, `grid`, `axis`, `border` in `theme.py`). The accent
is taken from the logo (`#b014cf` → `#c71f92`) and lightened for dark mode so
that every pair meets WCAG AA:

| Token | Light | Dark | Used for |
|---|---|---|---|
| `accent` | `#b014cf` | `#cc5fe9` | primary button fill, links, focus ring, progress fill, active borders |
| `accent-hover` | `#9a12b5` | `#d77ff0` | primary button hover |
| `on-accent` | `#ffffff` | `#0b0b0b` | text on an accent fill |
| `accent-subtle` | `rgba(176,20,207,0.06)` | `rgba(204,95,233,0.12)` | drop area while dragging, selected row |
| `accent-gradient` | `#b014cf → #c71f92` | `#cc5fe9 → #e85bb3` | the "Nostos" wordmark and favicon only |
| `danger` | `#c62828` | `#ef7070` | error panel border and icon |

Contrast: `accent` on `surface` is 5.3:1 in both modes; `on-accent` on `accent`
is 5.5:1 (light) and 6.0:1 (dark).

**Type.** IBM Plex Sans (variable, weights 100–700), self-hosted from the site.
It covers Latin, Greek and Cyrillic, and browsers download only the scripts a
page uses (Latin 46 KB, Greek 20 KB). Its digits are equal-width, so numbers
line up in tiles and tables. Fallback: the Python dashboard's system stack.
Charts use the same font.

| Role | Size / line height | Weight |
|---|---|---|
| Wordmark (start screen) | 40 / 1.1 | 600, accent gradient |
| Page title (chat name) | 28 / 1.2 | 600 |
| KPI value | 26 / 1.25 | 600 |
| Card title | 16 / 1.4 | 600 |
| Body | 15 / 1.5 | 400 |
| Small (labels, subtitles, buttons) | 13 / 1.4 | 400, 500 for buttons |
| Note | 12 / 1.4 | 400 |

**Space and shape.** A 4 px scale: 4, 8, 12, 16, 24, 32, 48, 64. Radius 8 for
inputs and buttons, 12 for cards and the drop area, 999 for pills. Borders are
1 px `border`. Content is at most 1200 px wide (start screen 640 px), with
16 px side padding on phones. The card grid is the Python dashboard's (cards at
least 480 px, wide charts span the row).

**Components**
- *Primary button*: accent fill, `on-accent` text, radius 8, 40 px tall
  (44 px on touch screens).
- *Secondary button*: surface fill, 1 px border, `text-2` text, pill (the
  Python dashboard's toggle).
- *Drop area*: 2 px dashed `axis` border, radius 12, centred copy and the
  primary "Choose files" button. While dragging over: `accent` border,
  `accent-subtle` fill.
- *KPI tile, chart card, data table*: as in the Python dashboard.
- *Chat list row*: full-width button, name in body text, section headings in
  small `text-2`. Hover/focus: `accent-subtle` fill.
- *Search field*: 40 px tall, radius 8, border `axis`, focus ring.
- *Progress*: 4 px bar, radius 999, `grid` track, `accent` fill, label above.
- *Error panel*: surface card with a 4 px `danger` left border, message,
  then a secondary "Back" button.
- *Theme toggle*: secondary pill in the header, "Theme: Auto" → "Light" →
  "Dark" → "Auto". Auto follows the system. The choice lasts for the visit
  only.

**Focus and motion.** Every interactive element shows a 2 px `accent` outline
with 2 px offset on `:focus-visible`. Hover and drag states fade over 150 ms;
nothing else animates. With `prefers-reduced-motion`, nothing animates and the
indeterminate progress bar is shown static.

**Wordmark and favicon.** The start screen shows "Nostos" as text in the
accent gradient (no image). The favicon is an SVG "N" in white on the accent
gradient, radius 6 on a 32 × 32 square.

## Testing

- **Unit tests (Vitest)** for loaders and analysis, ported from the Python tests
  (`tests/test_loader.py`, `test_instagram_loader.py`, `test_whatsapp_loader.py`,
  `test_encoding.py`, `test_analysis.py`), using the same fixture messages.
- **Agreement with Python:** expected numbers generated by the Python package
  for shared fixtures (including the bundled `chats/example` and a chat from
  `benchmarks/generate_sample.py`) are committed as JSON, and the TypeScript
  results must match them. Regenerating these files is a documented script.
- **No network test:** a browser test loads the built site, drops a fixture chat,
  searches, and fails if any request is made after the page's own files loaded. The
  built site also ships a Content-Security-Policy that blocks outgoing
  connections.
- **Size check:** a 300,000-message generated chat loads and searches without
  freezing the page.
- **Download zips:** a generated test zip shaped like a Meta download (several
  conversations, split across two zips, with large dummy media files) lists its
  conversations and opens one, and the media entries are never decompressed.
- **Phones:** the drop/pick flow, the chat list and the dashboard are checked
  at phone width in the browser test.
- **Charts library loads lazily:** Plotly is fetched (from the site itself) only
  after a chat is opened, so the start page stays small.

## Left to the builder

- Project tooling within the constraints (Vite is the expected choice), folder
  layout inside `web/`, state management, styling approach.
- The zip library (no network; must read individual entries from a `File` without
  loading the whole archive, e.g. zip.js with a blob reader).
- Exact layout of the search box and results, as long as the content above is
  shown.
- The format of the agreement JSON and the script that writes it.
