# 🏄 Fantasy Surf League

A fantasy surfing league for friends, following the WSL Championship Tour. From 2027: **season picks** for the final world ranking (the Season Bonus) plus **fresh picks before every event**. The 2026 season (one set of picks all year) stays in the app as an archive — pick the season in the top bar.

Backed by **Firebase Firestore** for real-time shared data — all participants, predictions, and admin overrides are synced instantly across every device.

---

## Live App

**[https://roeisarid1.github.io/surfing-fantasy-2026/](https://roeisarid1.github.io/surfing-fantasy-2026/)**

No installation or local server needed — just open the link in any browser.

---

## How It Works

### Adding Participants
Go to **Participants** → enter a name → click Add. Each person then clicks their name to enter their picks.

### Submitting Picks (2027 on)
- **Season picks** — the final world ranking, men's top 5 and women's top 3. Close with the first event.
- **Event picks** — that event's top 5 men and top 3 women, before every event.
- Picks close **12 hours before the event window opens** (00:00 UTC of the first day), or as soon as WSL
  starts the event — whichever comes first. Admin can set an exact time per event.
- Change them as often as you like until then. Saves carry the **server's** time; picks saved after the
  deadline are ignored by scoring.
- Forget an event and your previous picks carry over (first event: your season picks). Turn this off
  with `carryOver: false` in [`js/seasons.js`](js/seasons.js).

2026 ('classic'): one set of picks for the whole season, editable for 1 hour after the first save.

### Scoring
Event picks are scored against that event's results; season picks once, against the **final WSL
world rankings** (the Season Bonus). Points accumulate all season. The exact tables live in
[`js/scoring.js`](js/scoring.js) — the **Rules** page is generated from them.

### Starting a new season
1. Add it to `SEASONS` in [`js/seasons.js`](js/seasons.js) and set `CURRENT_SEASON`
   (and the `champion` of the season that just ended).
2. Set the same year as `CURRENT` in `index.html`'s prefetch script (a test checks they match).
3. Copy last season's `data/<year>/surfers-*.json` into the new folder as a starting pool, then
   run `node scripts/scrape-wsl.js`. From then on the 3-hourly job keeps it up to date and adds
   every new surfer in the rankings to the pool.

---

## Rules

### What you predict
- **Men:** top 5 surfers, in order (1st–5th)
- **Women:** top 3 surfers, in order (1st–3rd)

The same picks are used all season.

### Per-event points
Points depend on **which slot** you used (higher slots are worth more) and **how close**
the surfer finished to it.

**Men**

| Predicted | Exact | Off by 1 | Off by 2 | Off by 3+ |
|---|---|---|---|---|
| 1st | 10 | 7 | 5 | 3 |
| 2nd | 8 | 5 | 3 | 2 |
| 3rd & 4th | 7 | 4 | 2 | 1 |
| 5th | 5 | 2 | 1 | 1 |

**Women**

| Predicted | Exact | Off by 1 | Off by 2 |
|---|---|---|---|
| 1st | 8 | 5 | 3 |
| 2nd | 6 | 3 | 2 |
| 3rd | 5 | 2 | 1 |

A surfer who finishes outside the scoring places (men 9th+, women 5th+) scores 0.

**WSL tiers.** WSL results share placings (`1, 2, 3, 3, 5, 5, 5, 5, 9…`). Before measuring
distance, both the predicted slot and the actual finish are mapped to their tier:
1 → 1, 2 → 2, 3–4 → 3, 5–8 → 5 (men only). So a 4th-place pick scores like a 3rd-place
pick, and a surfer who finishes #6 is an exact hit for a 5th-place pick.

### Season Bonus (final world rankings)
After the last event, the final WSL rankings are scored once more as a "mega event" —
same idea, bigger numbers, and **no tiers** (rankings are unique):

| Men predicted | Exact | Off 1 | Off 2 | Off 3+ |
|---|---|---|---|---|
| 1st | 40 | 28 | 20 | 8 |
| 2nd | 32 | 20 | 12 | 4 |
| 3rd | 28 | 16 | 8 | 4 |
| 4th | 24 | 12 | 4 | 0 |
| 5th | 20 | 8 | 4 | 0 |

| Women predicted | Exact | Off 1 | Off 2 |
|---|---|---|---|
| 1st | 32 | 20 | 12 |
| 2nd | 24 | 12 | 4 |
| 3rd | 20 | 8 | 0 |

The bonus is scored automatically as soon as every event on WSL's calendar is completed
(or canceled — an event that disappears from the calendar before it runs is marked canceled).

### Deadlines & locking
- 2027 on: per event, see *Submitting Picks* above. 2026: editable for **1 hour** after the first save.

### What the app shows
- **Dashboard** — live top 5 during the season; once the bonus is scored, the champion,
  podium and season-in-numbers.
- **Leaderboard** — cumulative totals with rank movement, a *season race* chart and a
  points-by-event table. Tap a participant for their event-by-event breakdown.
- **Events** — every event with its top finishers and each participant's score.

---

## Firebase Integration

Participant data, predictions, and admin ranking overrides are stored in **Firebase Firestore**. This means:

- All users see the same data in real time — no refresh needed
- Picks and participants persist across devices and sessions
- Admin overrides update the leaderboard instantly for everyone

---

## Updating Rankings & Results

### Automatic (default)

A GitHub Action (`.github/workflows/update-rankings.yml`) runs every 3 hours, scrapes
worldsurfleague.com, and commits any changes to all three data files:

| File | Contents |
|---|---|
| `data/<year>/rankings-men.json` | Men's CT standings (empty until the season's first event) |
| `data/<year>/rankings-women.json` | Women's CT standings |
| `data/<year>/season.json` | The full calendar plus per-event results |
| `data/<year>/surfers-*.json` | The pick pool (only grows) |

Run it locally the same way:

```bash
node scripts/scrape-wsl.js          # the current season (js/seasons.js)
YEAR=2026 node scripts/scrape-wsl.js  # …plus another season
```

Before a season starts, WSL's rankings page for that year shows the *previous* season; the scraper
spots that and leaves the rankings empty until the first event runs.

You can also trigger it by hand from the repo's **Actions** tab.

#### Where the data comes from

Every WSL page involved is server-rendered, so no browser or API key is needed. Two
pages cover everything:

- **`/athletes/tour/{mct,wct}?year=YYYY`** — one row per athlete with rank, country and
  season points, *plus* one cell per calendar event holding that athlete's finish in it.
  So a single fetch yields both the standings and the whole per-event results matrix.
- **`/events/YYYY/ct?all=1`** — the calendar: event number, name, dates and status.

#### Tied placings

WSL awards ties: `1, 2, 3, 3, 5, 5, 5, 5, 9, …` — there is no unique 4th, and four
surfers share 5th. The scraper records those real placings, and `scoring.js` already
collapses them to the same tiers (`_wslTier`), so a "Top 5" list can show eight names.

#### Safety rails

- The parse must yield at least 20 men, 15 women and 8 events, or the run exits
  non-zero and writes nothing — a markup change on WSL's side becomes a failed
  workflow rather than silently emptied results.
- An event is only marked `completed` when WSL's schedule says **Completed** *and*
  results actually exist for it. That stops a half-finished event from scoring
  everyone a zero.
- An event still running is written with its partial placings but
  `completed: false`, so it shows live without touching the leaderboard.
- Event ids are pinned by an alias table in the scraper so Firestore admin
  overrides keyed to them keep working even when WSL renames or reorders events.
- Events that vanish from WSL's calendar are kept, with a warning.

---

**To manually override or update after each WSL event:**

### Option A: Admin Override (recommended)
1. Go to the **Admin** page in the app
2. Paste updated JSON into the Men or Women override boxes
3. Click Save — the leaderboard updates instantly for all users via Firestore

### Option B: Update JSON files by hand (fallback only)
Edit `data/<year>/rankings-men.json` and `data/<year>/rankings-women.json`:

```json
[
  { "rank": 1, "name": "John John Florence", "country": "USA", "points": 59800 },
  { "rank": 2, "name": "Filipe Toledo",       "country": "BRA", "points": 54300 }
]
```

Then commit and push to GitHub:
```bash
git add data/
git commit -m "Update rankings after [Event Name]"
git push
```

---

## Adding Surfers to the Roster

The scraper adds everyone in the standings to the pool automatically. To add someone by hand (e.g. a wildcard), edit `data/<year>/surfers-men.json` or `surfers-women.json`:

```json
[
  { "name": "Surfer Name", "country": "AUS" }
]
```

Country codes: `USA`, `AUS`, `BRA`, `RSA`, `JPN`, `ITA`, `FRA`, `PRT`, `CRI`, `MAR`

---

## Tests

```bash
node --test tests/
```

Covers the scoring rules (tiers, the bonus, ties, the season race / summary), per-event picks
(deadlines, carry-over, late saves), season-scoped data, and the scraper (when the bonus completes,
canceled events, stable event ids, last season's rankings not taken for a new one). Run them before pushing a change to scoring or the scraper.

---

## File Structure

```
surfing-fantasy-2026/
├── index.html              # App shell + nav
├── styles.css              # Surf theme styles
├── .github/workflows/
│   └── update-rankings.yml # 3-hourly scrape + commit of WSL data
├── scripts/
│   ├── scrape-wsl.js       # Writes the three data/ files
│   └── lib/wsl.js          # worldsurfleague.com fetching + parsing
├── js/
│   ├── seasons.js          # Which seasons exist + how each is played (also read by the scraper)
│   ├── picks.js            # Per-event picks: deadlines, which picks count
│   ├── data.js             # Read layer: Firestore REST + JSON, cached per season
│   ├── firebase.js         # Firebase SDK, loaded only for writes
│   ├── scoring.js          # Pure scoring + season race / summary
│   ├── chart.js            # Season race chart (plain SVG)
│   ├── events.js           # Admin event edits (per season)
│   ├── participants.js     # Participant + picks writes
│   ├── rankings.js         # Admin rankings overrides (per season)
│   ├── router.js           # Hash-based router
│   ├── ui.js               # DOM helpers, toast, tables
│   └── app.js              # Views + bootstrap
├── tests/                  # node --test suites
├── data/
│   ├── 2026/               # The 2026 archive
│   └── 2027/               # season.json, rankings-*.json, surfers-*.json
└── README.md
```

---

## Tech Stack

- Plain HTML, CSS, and vanilla JavaScript — no framework, no build tools
- [Firebase Firestore](https://firebase.google.com/docs/firestore) for real-time shared state
- Hosted on GitHub Pages
