# 🏄 Fantasy Surf League 2026

A fantasy surfing league web app for predicting WSL Championship Tour final rankings — men's Top 5 and women's Top 3 — and competing with friends throughout the season.

Backed by **Firebase Firestore** for real-time shared data — all participants, predictions, and admin overrides are synced instantly across every device.

---

## Live App

**[https://roeisarid1.github.io/surfing-fantasy-2026/](https://roeisarid1.github.io/surfing-fantasy-2026/)**

No installation or local server needed — just open the link in any browser.

---

## How It Works

### Adding Participants
Go to **Participants** → enter a name → click Add. Each person then clicks their name to enter their picks.

### Submitting Picks
- Select Men's Top 5 in predicted order (1st through 5th)
- Select Women's Top 3 in predicted order
- Click **Save Picks**
- You have **1 hour** to edit after saving. After that, picks are locked.

### Scoring
Your **5 men's + 3 women's picks** are scored against **every CT event**, then once more
against the **final WSL world rankings** (the Season Bonus). Points accumulate all season.
The exact tables live in [`js/scoring.js`](js/scoring.js) and on the app's **Rules** page.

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
- Once saved, picks can be edited for **1 hour**, then they lock for the season.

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
| `data/current-rankings-men.json` | Live men's CT standings |
| `data/current-rankings-women.json` | Live women's CT standings |
| `data/season-2026.json` | The full calendar plus per-event results |

Run it locally the same way:

```bash
node scripts/scrape-wsl.js          # current year
YEAR=2026 node scripts/scrape-wsl.js
```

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
Edit `data/current-rankings-men.json` and `data/current-rankings-women.json`:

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

If the 2026 CT roster changes, edit `data/surfers-men.json` or `data/surfers-women.json`:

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

Covers the scoring rules (tiers, the bonus, ties, the season race / summary) and the
scraper's season assembly (when the bonus completes, canceled events, results kept when
an event leaves the calendar). Run them before pushing a change to scoring or the scraper.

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
│   ├── firebase.js         # Firebase init + Firestore exports
│   ├── scoring.js          # Pure scoring + season race / summary
│   ├── chart.js            # Season race chart (plain SVG)
│   ├── events.js           # Season events (JSON + Firestore overrides)
│   ├── participants.js     # Firestore participant CRUD
│   ├── rankings.js         # Data provider (Firestore overrides → JSON fallback)
│   ├── router.js           # Hash-based router
│   ├── ui.js               # DOM helpers, toast, tables
│   └── app.js              # Views + bootstrap
├── tests/                  # node --test suites
├── data/
│   ├── surfers-men.json    # 2026 CT men roster
│   ├── surfers-women.json  # 2026 CT women roster
│   ├── current-rankings-men.json     # WSL standings (scraped)
│   ├── current-rankings-women.json   # WSL standings (scraped)
│   └── season-2026.json              # Calendar + per-event results (scraped)
└── README.md
```

---

## Tech Stack

- Plain HTML, CSS, and vanilla JavaScript — no framework, no build tools
- [Firebase Firestore](https://firebase.google.com/docs/firestore) for real-time shared state
- Hosted on GitHub Pages
