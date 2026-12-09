# College sports site: handoff

Written Dec 9, 2026. Contains nothing private. The repository is public.

## What it is and who it's for

A college sports site for fans, covering men's and women's basketball, football, baseball and softball in one product. Working name on the site is "Ratings Lab", a placeholder. The pitch is "built for the new era of college athletics".

**Goals**
- Every sport in one place, with its own ratings.
- Honest, graded betting analytics: every pick is tracked and the record is shown.
- Shareable and game-like, so fans spread it.
- A web app first, then the App Store using the same code.
- Eventually earn money: advertising, small subscriptions.

## Where it lives

| | |
|---|---|
| Repo | This repository. **Public.** Last commit Dec 8, 2026 (`a4f5216`). |
| Site | The Netlify site. Set to "do not index" but **opens without a login**: anyone with the link can see it. The address is kept out of this public repo. |
| Database | Supabase project "College Sports Data" (Pro plan, extra compute). Public tables are read-only to the site; the raw cache is locked. |
| Automation | GitHub Actions |
| Secrets | GitHub repository secrets: `DATABASE_URL`, `ODDS_API_KEY`, `CFBD_API_KEY` |

## Tech stack

- **Data layer** (repo root): TypeScript on Node, run with `tsx`. Talks to Postgres with `pg`. No framework.
- **Website** (`web/`): React 18, React Router, Vite, TypeScript. Fonts served from the site. Installable to a phone's Home Screen.
- **Simulations run in the browser** in background workers (playoff odds, tournament bracket).
- **Data sources:** ESPN's public JSON (unofficial) for basketball and football; NCAA.com through a public mirror for baseball and softball; CollegeFootballData for football opening lines; The Odds API for sportsbook prices.

## How the code is structured

### Data layer

| File | What it does |
|---|---|
| `src/cli.ts` | Every command: `migrate`, `ingest:*`, `daily`, `live`, `catchup`, `ratings`, `replay`, `predict`, `rate:history`, `snapshots`, `rollups`, `lines:*`, `props`, `export:*`, `status`. |
| `src/sports.ts` | The sport registry. Adding a sport is one entry. |
| `src/db.ts` | Database connection. |
| `src/espn.ts` | Polite ESPN client with a raw-response cache so nothing is fetched twice. |
| `src/ingest/teams.ts` | Teams, conferences, membership by season. |
| `src/ingest/games.ts` | Schedules and scores. |
| `src/ingest/boxscores.ts` | Team and player box scores, play-by-play. |
| `src/ingest/rosters.ts` | Official rosters. |
| `src/ingest/ncaa.ts` | Baseball and softball from NCAA.com. |
| `src/ingest/lines.ts` | Betting lines from ESPN and CollegeFootballData. |
| `src/ingest/oddsapi.ts` | Sportsbook prices from The Odds API. |
| `src/ingest/committee.ts` | The football playoff committee's rankings. |
| `src/ratings/efficiency.ts` | The first ratings method (opponent-adjusted efficiency). |
| `src/model/engine.ts` | The shared ratings and prediction engine. |
| `src/model/params.ts`, `tuned.json` | Settings per sport. |
| `src/model/backtest.ts`, `src/backtest.ts`, `src/tune.ts` | Testing the model on past seasons and tuning it. |
| `src/model/pack.ts` | Packs model output for the website. |
| `src/predictions.ts` | Game predictions. |
| `src/bets.ts` | The three kinds of picks and their grading. |
| `src/props.ts` | Player projections. |
| `src/export/edgePack.ts`, `playerPack.ts` | Research exports. |
| `db/migrations/0001` to `0022` | The database, in order: core tables, access rules, public views, stat roll-ups, odds, predictions, lines and bets, committee rankings, transfer portal, draft board, model reviews. |
| `docs/competitors-and-methodology.md` | Who else does this and how the ratings work. |

### Website (`web/`)

| Path | What it does |
|---|---|
| `src/main.tsx` | Routes. |
| `src/api.ts` | Reads from the database's public views. |
| `src/model.ts`, `src/sports.ts`, `src/hooks.ts` | Shared logic. |
| `src/components/` | `Shell` (navigation), `TeamProfile`, `TeamPicker`, `Top25`, `Charts`, `Bars`, `Lines`, `Projections`, `ShareCard`, `Since`. |
| `src/pages/` | 26 pages: `Home`, `SportHub`, `Today`, `Tonight`, `AllScores`, `Game`, `Matchup`, `Ratings`, `Team`, `School`, `Conference`, `Player`, `Leaders`, `Record`, `Bets`, `Playoff`, `PlayoffTeam`, `Bracket`, `Tournament`, `Ballot`, `Draft`, `Portal`, `Transfers`, `Lineup`, `About`, `Legal`. |
| `src/playoff/` | Football playoff simulation: `config`, `sim`, `tiebreak`, `pack`, `store`, `worker`. |
| `src/bracket/` | Basketball tournament simulation: `sim`, `pack`, `store`, `worker`. |
| `public/` | Manifest, service worker, redirects, `robots.txt`. |
| `netlify.toml` | Build command and publish folder (`dist`). |

### Automation (`.github/workflows/`)

| Workflow | When | What |
|---|---|---|
| Daily refresh | Every 3 hours at :15 | All five sports, then rebuilds the stats tables. Has an input to pull sportsbook prices now. |
| Game-day scores | Every 15 to 20 minutes on game days; hourly Tuesday and Wednesday | Live scores and the committee's new ranking. |
| Weekly model check | Mondays | Reviews how the model did. |
| Backfill history, Backfill a season, Rate history, Replay a season, Weekly snapshots, Betting lines backfill, Model research, Research export | Manual | One-off jobs. |

Order of the daily job: lines refresh, grade (spreads, totals, moneylines, closing-line value), model picks, best prices, projections.

## Commands

```
# data layer
cp .env.example .env      # set DATABASE_URL
npm install
npm run db:migrate
npx tsx src/cli.ts daily --sport=mbb --plays=1
npx tsx src/cli.ts status

# website
cd web && npm install && npm run dev
npm run build
```

**Deploy only from `web/`.** Deploying the repo root breaks the site.

## Key decisions and why

| Decision | Why |
|---|---|
| One engine for every sport, settings per sport | All sports in one product is the point. A new sport is one entry. |
| Cache every raw response | The source is unofficial. Parsers can be re-run without fetching again. |
| Ratings are table stakes; the difference is graded betting analytics | No public team-ratings model beats the closing line in men's basketball or football. Honest grading is rarer than ratings. |
| Three kinds of picks, each with its own record | "Best bets" only where an edge held up on held-out seasons; "best prices" against sharp books' fair odds; "leans" clearly labelled as untested. |
| Men's basketball spread leans removed | 50.6% over ten seasons. |
| Outside public projections rejected | They beat the closing line by too much to be honest pre-game numbers; most likely recorded after lines moved. |
| "Who's out?" is a what-if tool, not an injury report | There is no official availability feed. |
| Simulations run in the browser | No server cost, instant what-ifs. |
| Fonts served from the site, no visitor tracking | Keeps the privacy page true. |
| Company formation timed to first public launch, paid customer or trademark filing | No reason to pay earlier. |

## Model accuracy (walk-forward, held-out)

Picking winners: men's basketball 71.5%, women's 76.1%, football 70.7%, baseball 66.1%, softball 71.7%. Against the betting line the model trails the close by about 0.2 to 0.5 points in basketball and about 0.9 in football.

## What's done

Ratings and team pages for five sports; history to 2012 (box scores) and 2014 (play-by-play) for basketball and football, 2016 for baseball and softball scores; the Bets page with graded records; football playoff odds with what-ifs and tiebreakers; basketball tournament bracket simulation; transfer portal; draft board; Top 25 ballot; stat leaders; "Who's out?" lineup what-ifs; share pictures (player, team, matchup, final, who's out, Top 10); Terms and Privacy; link-preview tags; an audit at phone, tablet and desktop across 32 pages with no sideways scrolling; long tables loading in pages (football home from 6.0s to 1.5s).

## Known bugs and gaps

- **The site is reachable by anyone with the link** even though it is unlisted.
- Not tested on a real phone or during a live game.
- Tonight's games for basketball takes about 6 seconds to appear, because the tournament simulation is built first.
- Link previews use one site-wide picture. Per-page previews need a small server function.
- About 3,700 basketball games before Dec 6 sit unfinished in the feed (mostly never played or lower-division). Hidden from team pages but still in the database.
- Player props: full coverage costs too many credits on the free Odds API plan.
- The README's status table is out of date (it says football has not been run).
- ESPN's feeds are unofficial and can change without notice.

## Decisions only the owner can make before going public

1. **Name and domain.** The placeholder is drawn on every share picture.
2. Turn indexing on (two lines) once the name is set.
3. A contact email for the Terms page that isn't personal.
4. **Legal review.** Team logos and names are used without a licence, and the data feeds are unofficial. This is the biggest launch risk.
5. Whether to show betting lines at launch (state rules, age notice).
6. Visitor counting (none today).
7. Whether to pay for official availability data.
8. Whether the repo should stay public.
9. Framing: analytics site or picks service. A paid Odds API plan (about $30 a month) allows several pulls a day and props.

## Next steps

1. Name, domain, contact email.
2. Legal review of logos and data use.
3. Test on a real phone during live games.
4. Fix the slow Tonight page (show games first, simulate after).
5. Update the README.
6. Shareable ideas not built: weekly biggest movers, upset of the night, a fan's own Top 25 picture, "how they get in" path card, draft prospect card, conference race card, season in review per team, head-to-head player comparison.
7. Later: pick'em that is different from the many that exist; an App Store wrapper.
