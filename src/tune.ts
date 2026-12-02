// Model research CLI.
//   export: pull seasons from the database into a data pack file (gzipped JSON).
//     npx tsx src/tune.ts export --sport=mbb --from=2012 --to=2026 --out=packs/mbb.json.gz
//   test:   walk-forward backtest of one setting over a pack, scored per season and on train/test splits.
//     npx tsx src/tune.ts test --pack=packs/mbb.json.gz --train=2013-2021 --test=2022-2026 [--priorGames=6 --regress=0.5 ...]
//   tune:   search settings on the training seasons only, then report how the winner does on the test seasons.
//     npx tsx src/tune.ts tune --pack=packs/mbb.json.gz --train=2013-2021 --test=2022-2026
//   review: the weekly self-check. Search for better settings on older seasons, then make them beat the settings in use
//           on the two newest seasons, game for game, by a wide margin. Writes a verdict; changes nothing itself.
//     npx tsx src/tune.ts review --pack=packs/mbb.json.gz --out=out/mbb-review.json
//   apply:  read the verdicts, update src/model/tuned.json for any that passed, and log every check to the database.
//     npx tsx src/tune.ts apply --dir=reviews
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { DEFAULT_PARAMS, type Params, type SportModel } from './model/engine.js';
import { walkForward, score, fitSd, type Pred, type SeasonResult } from './model/backtest.js';
import type { SeasonData } from './model/pack.js';

const args = Object.fromEntries(process.argv.slice(3).filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? '1']; }));
const cmd = process.argv[2];

interface Pack { sport: string; model: SportModel; seasons: SeasonData[] }
const range = (s: string) => { const [a, b] = s.split('-').map(Number); return (y: number) => y >= a && y <= (b ?? a); };
const pct = (x: number) => (x * 100).toFixed(1) + '%';
const f = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–');

async function exportPack() {
  const { SPORTS } = await import('./sports.js');
  const { loadSeason, sportModel } = await import('./model/pack.js');
  const { close } = await import('./db.js');
  const s = SPORTS[args.sport];
  const seasons: SeasonData[] = [];
  for (let y = Number(args.from); y <= Number(args.to); y++) {
    const d = await loadSeason(s, y);
    console.log(`${s.id} ${y}: ${d.games.length} games (${d.games.filter((g) => g.d1).length} D-I vs D-I), ${d.members.length} members, ${d.games.filter((g) => g.sp != null).length} with a line`);
    if (d.games.length) seasons.push(d);
  }
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, gzipSync(JSON.stringify({ sport: s.id, model: sportModel(s), seasons } satisfies Pack)));
  console.log(`wrote ${args.out}`);
  await close();
}

const load = (file: string): Pack => JSON.parse(gunzipSync(readFileSync(file)).toString());
const paramsFromArgs = (base: Params): Params => {
  const p = { ...base };
  for (const k of Object.keys(DEFAULT_PARAMS) as (keyof Params)[]) if (args[k] != null) p[k] = args[k] === 'inf' ? Infinity : Number(args[k]);
  return p;
};

function evaluate(pack: Pack, p: Params, isTrain: (y: number) => boolean, isTest: (y: number) => boolean) {
  const res = walkForward(pack.model, pack.seasons, p);
  const train = res.filter((r) => isTrain(r.season)).flatMap((r) => r.preds);
  const test = res.filter((r) => isTest(r.season)).flatMap((r) => r.preds);
  const sd = fitSd(train);
  return { res, sd, train: score(train, sd), test: score(test, sd) };
}

function printScore(label: string, s: ReturnType<typeof score>) {
  console.log(`${label.padEnd(8)} ${String(s.n).padStart(6)} games  winner ${pct(s.acc)}  margin miss ${f(s.mae)}  rmse ${f(s.rmse)}  bias ${f(s.bias)}  log loss ${f(s.logloss, 4)}`);
  if (s.market) console.log(`${''.padEnd(8)} vs market on ${s.market.n}: winner ${pct(s.market.modelAcc)} vs ${pct(s.market.marketAcc)}, margin miss ${f(s.market.modelMae)} vs ${f(s.market.marketMae)}, gap ${f(s.market.gap)}, against the spread ${pct(s.market.ats)} of ${s.market.atsN}`);
}

function report(pack: Pack, p: Params, ev: ReturnType<typeof evaluate>) {
  console.log(`\n${pack.sport}  settings ${JSON.stringify(p)}  fitted spread ${f(ev.sd)}`);
  printScore('train', ev.train); printScore('test', ev.test);
  console.log('\nseason   games  winner  miss   market-miss  vs-market');
  for (const r of ev.res) {
    if (!r.preds.length) continue;
    const s = score(r.preds, ev.sd);
    console.log(`${r.season}  ${String(s.n).padStart(6)}  ${pct(s.acc).padStart(6)}  ${f(s.mae).padStart(5)}  ${s.market ? f(s.market.marketMae).padStart(11) : '          –'}  ${s.market ? (s.market.modelMae - s.market.marketMae >= 0 ? '+' : '') + f(s.market.modelMae - s.market.marketMae) : '–'}`);
  }
  // Early season is where priors matter: weeks 0-3 vs the rest, test seasons.
  const testPreds = ev.res.flatMap((r) => r.preds);
  const early = testPreds.filter((x) => x.week <= 3), late = testPreds.filter((x) => x.week > 3);
  console.log(`\nfirst 4 weeks: ${pct(score(early, ev.sd).acc)} winners, miss ${f(score(early, ev.sd).mae)}   |   rest: ${pct(score(late, ev.sd).acc)}, miss ${f(score(late, ev.sd).mae)}`);
  console.log('calibration (test): ' + ev.test.calib.map((c) => `${Math.round(c.lo * 100)}-${Math.round(Math.min(1, c.hi) * 100)}%: said ${pct(c.predicted)}, won ${pct(c.won)} (${c.n})`).join(' | '));
}

async function main() {
  if (cmd === 'export') return exportPack();
  const pack = load(args.pack);
  const years = pack.seasons.map((s) => s.year).sort();
  const isTrain = range(args.train ?? `${years[1]}-${years[Math.floor(years.length * 0.65)]}`);
  const isTest = range(args.test ?? `${years[Math.floor(years.length * 0.65) + 1]}-${years[years.length - 1]}`);

  if (cmd === 'test') {
    const p = paramsFromArgs(DEFAULT_PARAMS);
    report(pack, p, evaluate(pack, p, isTrain, isTest));
    if (args.json) writeFileSync(args.json, JSON.stringify(evaluate(pack, p, isTrain, isTest).res.flatMap((r: SeasonResult) => r.preds as Pred[])));
    return;
  }

  if (cmd === 'tune') {
    // Coordinate search on TRAINING seasons only, objective = margin RMSE. Then score the winner on the test seasons.
    const grid: Record<keyof Params, number[]> = {
      priorGames: [1, 2, 3, 4, 6, 8, 12, 16],
      regress: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.75],
      halfLife: [Infinity, 120, 60, 40, 25],
      hcaWeight: [2000, 500, 100],
      cap: [Infinity, 0.8, 0.6, 0.45, 0.3],
    };
    const cache = new Map<string, number>();
    const obj = (p: Params) => {
      const key = JSON.stringify(p, (_, v) => (v === Infinity ? 'inf' : v));
      if (!cache.has(key)) {
        const res = walkForward(pack.model, pack.seasons.filter((s) => s.year <= Math.max(...years.filter(isTrain))), p);
        const tr = res.filter((r) => isTrain(r.season)).flatMap((r) => r.preds);
        cache.set(key, score(tr, fitSd(tr)).rmse);
      }
      return cache.get(key)!;
    };
    let best = { ...DEFAULT_PARAMS }, bestV = obj(best);
    console.log(`start ${JSON.stringify(best)} train rmse ${f(bestV, 3)}`);
    for (let round = 0; round < 3; round++) {
      let improved = false;
      for (const k of Object.keys(grid) as (keyof Params)[]) {
        for (const v of grid[k]) {
          const cand = { ...best, [k]: v };
          const val = obj(cand);
          if (val < bestV - 1e-4) { best = cand; bestV = val; improved = true; console.log(`  ${k}=${v} -> train rmse ${f(val, 3)}`); }
        }
      }
      if (!improved) break;
    }
    console.log(`\nbest on training seasons: ${JSON.stringify(best, (_, v) => (v === Infinity ? 'inf' : v))}`);
    console.log('\n=== defaults ===');
    report(pack, DEFAULT_PARAMS, evaluate(pack, DEFAULT_PARAMS, isTrain, isTest));
    console.log('\n=== tuned ===');
    report(pack, best, evaluate(pack, best, isTrain, isTest));
    if (args.out) writeFileSync(args.out, JSON.stringify({ sport: pack.sport, params: best, evaluated: cache.size }, (_, v) => (v === Infinity ? 'inf' : v)));
  }
}

// ---- The weekly self-check -------------------------------------------------------------------------------------
// Rules, in order, so a lucky week cannot change the model:
//   1. New settings are searched only on seasons older than the two newest. They never see the games they are judged on.
//   2. They must beat the settings in use on those two newest seasons, compared game by game (same games, both models).
//      The margin of improvement has to be at least 3 standard errors, and at least half a percent in size.
//   3. They must not be worse at calling win chances (log loss) and must be better in each of the two seasons.
//   4. One change per sport at most every 28 days.
// A drift flag is raised, separately, when this season's misses run well above past seasons at the same point.
const GATE = { z: 3, minGain: 0.005, minGames: 400, coolDays: 28, drift: 1.06 };
const enc = (p: Params) => JSON.parse(JSON.stringify(p, (_, v) => (v === Infinity ? 'inf' : v)));
const dec = (o: Record<string, unknown>): Partial<Params> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === 'inf' ? Infinity : Number(v)])) as Partial<Params>;

async function review() {
  const { paramsFor } = await import('./model/params.js');
  const pack = load(args.pack); const years = pack.seasons.filter((s) => s.games.length).map((s) => s.year).sort((a, b) => a - b);
  const hold = years.slice(-2), train = years.slice(1, -2).slice(-Number(args.window ?? 7));   // first season only warms the prior
  const isTrain = (y: number) => train.includes(y), isHold = (y: number) => hold.includes(y);
  const current = paramsFor(pack.sport);
  const grid: Record<keyof Params, number[]> = { priorGames: [1, 2, 3, 4, 6, 8, 12, 16], regress: [0.1, 0.2, 0.3, 0.4, 0.5], halfLife: [Infinity, 120, 60, 40], hcaWeight: [2000, 500, 100], cap: [Infinity, 0.8, 0.6, 0.45] };
  const trainSeasons = pack.seasons.filter((s) => s.year <= Math.max(...train)); const cache = new Map<string, number>();
  const obj = (p: Params) => { const key = JSON.stringify(enc(p)); if (!cache.has(key)) { const tr = walkForward(pack.model, trainSeasons, p).filter((r) => isTrain(r.season)).flatMap((r) => r.preds); cache.set(key, score(tr, fitSd(tr)).rmse); } return cache.get(key)!; };
  let best = { ...current }, bestV = obj(best);
  for (let round = 0; round < 2; round++) { let improved = false; for (const k of Object.keys(grid) as (keyof Params)[]) for (const v of grid[k]) { const cand = { ...best, [k]: v }; const val = obj(cand); if (val < bestV - 1e-4) { best = cand; bestV = val; improved = true; } } if (!improved) break; }
  const same = JSON.stringify(enc(best)) === JSON.stringify(enc(current));

  // Judge both on the two newest seasons, same games.
  const run = (p: Params) => { const res = walkForward(pack.model, pack.seasons, p); const tr = res.filter((r) => isTrain(r.season)).flatMap((r) => r.preds); return { sd: fitSd(tr), res }; };
  const A = run(current), B = same ? A : run(best);
  const predsOf = (x: typeof A, y?: number) => x.res.filter((r) => (y == null ? isHold(r.season) : r.season === y)).flatMap((r) => r.preds);
  const a = predsOf(A), bMap = new Map(predsOf(B).map((q) => [q.id, q])); const pairs = a.filter((q) => bMap.has(q.id)).map((q) => [q, bMap.get(q.id)!] as [Pred, Pred]);
  const d = pairs.map(([x, y]) => (x.actual - x.margin) ** 2 - (y.actual - y.margin) ** 2); const n = d.length, mean = d.reduce((s, v) => s + v, 0) / Math.max(1, n);
  const se = Math.sqrt(d.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, n - 1) / Math.max(1, n)), z = se > 0 ? mean / se : 0;
  const sA = score(pairs.map((x) => x[0]), A.sd), sB = score(pairs.map((x) => x[1]), B.sd);
  const perSeason = hold.map((y) => { const pa = predsOf(A, y), pb = predsOf(B, y); return { season: y, games: pa.length, current: pa.length ? score(pa, A.sd).rmse : null, candidate: pb.length ? score(pb, B.sd).rmse : null }; });
  const gain = sA.rmse > 0 ? 1 - sB.rmse / sA.rmse : 0;
  const reasons: string[] = [];
  if (same) reasons.push('the search found nothing better than the settings in use');
  else { if (n < GATE.minGames) reasons.push(`only ${n} recent games to judge on`); if (z < GATE.z) reasons.push(`improvement not clear enough (${z.toFixed(1)} standard errors, need ${GATE.z})`); if (gain < GATE.minGain) reasons.push(`improvement too small (${(gain * 100).toFixed(2)}%)`);
    if (sB.logloss > sA.logloss + 1e-4) reasons.push('worse at win chances'); if (perSeason.some((r) => r.games >= 150 && r.current != null && r.candidate != null && r.candidate >= r.current)) reasons.push('not better in both recent seasons'); }
  // Drift: this season against every earlier season, settings in use.
  // Compared over the same weeks of the season: early games always miss by more, so November is judged against past Novembers.
  const cur = hold[hold.length - 1], thisYear = predsOf(A, cur), upTo = thisYear.reduce((m, q) => Math.max(m, q.week), 0), earlier = A.res.filter((r) => r.season < cur && r.preds.length).flatMap((r) => r.preds).filter((q) => q.week <= upTo);
  const rNow = thisYear.length ? score(thisYear, A.sd).rmse : null, rLong = earlier.length ? score(earlier, A.sd).rmse : null;
  const drift = rNow != null && rLong != null && thisYear.length >= 300 && rNow > rLong * GATE.drift;
  const out = { sport: pack.sport, checkedAt: new Date().toISOString(), trainSeasons: train, judgedOn: hold, current: enc(current), candidate: enc(best), searched: cache.size,
    judged: { games: n, missCurrent: +sA.rmse.toFixed(3), missCandidate: +sB.rmse.toFixed(3), gainPct: +(gain * 100).toFixed(2), standardErrors: +z.toFixed(2), logLossCurrent: +sA.logloss.toFixed(4), logLossCandidate: +sB.logloss.toFixed(4), winnersCurrent: +sA.acc.toFixed(4), winnersCandidate: +sB.acc.toFixed(4), perSeason },
    pass: !same && reasons.length === 0, reasons, drift: { flagged: drift, thisSeason: rNow, longRun: rLong, games: thisYear.length } };
  console.log(JSON.stringify(out, null, 1));
  if (args.out) { mkdirSync(dirname(args.out), { recursive: true }); writeFileSync(args.out, JSON.stringify(out, null, 1)); }
}

async function apply() {
  const { readdirSync, existsSync } = await import('node:fs');
  const file = new URL('./model/tuned.json', import.meta.url); const tuned: Record<string, { params: Record<string, unknown>; adoptedAt: string; evidence: string }> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const reviews = readdirSync(args.dir, { recursive: true } as any).map(String).filter((f) => f.endsWith('-review.json')).map((f) => JSON.parse(readFileSync(`${args.dir}/${f}`, 'utf8')));
  let changed = 0; const rows: any[] = [];
  for (const r of reviews) {
    let adopted = false; const reasons: string[] = [...r.reasons];
    if (r.pass) { const last = tuned[r.sport]?.adoptedAt ? Date.parse(tuned[r.sport].adoptedAt) : 0; if (Date.now() - last < GATE.coolDays * 864e5) reasons.push(`settings changed within the last ${GATE.coolDays} days`); else {
      tuned[r.sport] = { params: r.candidate, adoptedAt: r.checkedAt, evidence: `Judged on ${r.judged.games} games from ${r.judgedOn.join(' and ')}: miss ${r.judged.missCurrent} -> ${r.judged.missCandidate} (${r.judged.standardErrors} standard errors), log loss ${r.judged.logLossCurrent} -> ${r.judged.logLossCandidate}.` }; adopted = true; changed++; } }
    console.log(`${r.sport}: ${adopted ? 'ADOPTED ' + JSON.stringify(r.candidate) : 'no change'}${reasons.length ? ' (' + reasons.join('; ') + ')' : ''}${r.drift.flagged ? ' | DRIFT: this season ' + r.drift.thisSeason?.toFixed(2) + ' vs long run ' + r.drift.longRun?.toFixed(2) : ''}`);
    rows.push({ r, adopted, reasons });
  }
  if (changed) writeFileSync(file, JSON.stringify(tuned, null, 1) + '\n');
  if (process.env.DATABASE_URL && rows.length) { const { q, close } = await import('./db.js');
    for (const { r, adopted, reasons } of rows) await q(`insert into model_reviews (sport_id, checked_at, adopted, in_use, candidate, judged, reasons, drift) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (sport_id, checked_at) do nothing`, [r.sport, r.checkedAt, adopted, JSON.stringify(r.current), JSON.stringify(r.candidate), JSON.stringify(r.judged), reasons, r.drift.flagged]);
    await close(); }
  console.log(changed ? `${changed} sport(s) changed; src/model/tuned.json updated` : 'no settings changed');
}

if (cmd === 'review') review().catch((e) => { console.error(e); process.exit(1); });
else if (cmd === 'apply') apply().catch((e) => { console.error(e); process.exit(1); });
else main().catch((e) => { console.error(e); process.exit(1); });
