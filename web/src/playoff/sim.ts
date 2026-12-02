// The playoff simulator. Plays the rest of the season thousands of times: every remaining game, each conference's
// title game, the committee's final ranking, the field under this year's rules, and the bracket through the title.
// Pure functions on plain arrays so it runs the same in a web worker or a test script.
//
// Every run reuses the same random draws for the same game, so changing one pick changes the answer because of the
// pick and not because the dice were re-rolled. That keeps "what this result does to everyone else" stable.
import type { Format, Committee } from './config';
import { topTwo, stepsFor, type Step, type Table } from './tiebreak';

// How a team reached its title game: on record alone, or by the tiebreaker step that separated it.
export const HOW: (Step | 'record')[] = ['record', 'h2h', 'common', 'placed', 'oppPct', 'wins', 'rating'];

export interface PTeam {
  id: number; name: string; abbr: string; logo: string | null; color: string | null;
  conf: number;            // index into Pack.confs, -1 for independents
  power: boolean;          // power-conference team (or Notre Dame) in the committee's eyes
  nd: boolean;
  w: number; l: number; cw: number; cl: number;
  wab: number;             // wins above what a bubble team would have against the same schedule
  pr: number;              // points better than an average team on a neutral field
  bub: number;             // a bubble team's chance to beat this team on a neutral field
  cfp: number | null;      // the committee's latest ranking
  anchor: number;          // how far the committee has this team from where its resume alone would put it
  fresh: number;           // losses since the committee last ranked
  ourRank: number;
}
export interface PGame {
  key: string;             // game id, stable across runs
  id: number; date: number; week: number;
  h: number; a: number;    // team indexes; -1 = an opponent outside FBS
  neutral: boolean; conf: boolean;
  p: number;               // home team's chance to win
  bubH: number; bubA: number;   // a bubble team's chance to win in the home / away team's place
  live?: { hs: number; as: number; detail: string; p0: number };   // p0: the home team's chance before kickoff
}
export interface PConf { name: string; teams: number[]; power: boolean; title: boolean; set?: [number, number]; seat?: number }   // seat: one title-game team is announced, the other is not
export interface Pack {
  season: number; teams: PTeam[]; games: PGame[]; confs: PConf[];
  h2h: Record<string, number>;   // "lowIdx-highIdx" -> winner index, for conference games already played
  newWins?: [number, number][];   // [winner, loser] for results since the committee last ranked
  hca: number; sd: number;       // home edge in points, spread of results in points
  releasesLeft: number;          // committee rankings still to come, including the final one
  format: Format; committee: Committee;
}

export type Locks = Record<string, number>;   // game key -> winning team index; "t:<conf index>" -> champion index
export interface Opts { runs: number; locks: Locks; chaos?: number; seed?: number; force?: { team: number; mode: 'winout' | 'loseone' }; keep?: boolean; noise?: boolean; focus?: number[] }

export interface Result {
  runs: number; rare: boolean;                 // rare: the picks describe something that almost never happens
  make: Float32Array; bye: Float32Array; host: Float32Array; auto: Float32Array; titleGame: Float32Array; confChamp: Float32Array;
  reach: Float32Array[];                       // reach[r][team]: got to round r of the bracket (0 = first games after byes ... last = won it all)
  seeds: Float32Array;                         // teams x field size
  expW: Float32Array;
  outcomes?: Uint8Array; made?: Uint8Array;    // per run: who won each game (1 = home), who made the field
  seedRun?: Uint8Array; champRun?: Int16Array; // per run: each team's seed (0 = out), each conference's champion
  tgHow: Float32Array;                         // teams x HOW.length: share of seasons each team reached its title game that way
  pairRun?: Int16Array;                        // per run: the two teams in each conference's title game
  lev?: { teams: number[]; games: number[]; d: Float32Array; impact: Float32Array };
}

// Small fast seeded generator (mulberry32).
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function normCdf(z: number) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp((-z * z) / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
// Chaos: 1 = our real win chances; above 1 favorites win more often; toward 0 every game drifts to a coin flip.
const bend = (p: number, k: number) => (k === 1 ? p : 1 / (1 + Math.pow((1 - p) / Math.max(1e-9, p), k)));
const bracketOrder = (n: number): number[] => { let o = [1]; while (o.length < n) { const m = o.length * 2 + 1; o = o.flatMap((s) => [s, m - s]); } return o; };

export function simulate(pack: Pack, o: Opts): Result {
  const { teams, games, confs, format: F, committee: C } = pack;
  const T = teams.length, G = games.length, N = o.runs, k = o.chaos ?? 1, size = F.size;
  const make = new Float32Array(T), bye = new Float32Array(T), host = new Float32Array(T), auto = new Float32Array(T), titleGame = new Float32Array(T), confChamp = new Float32Array(T), expW = new Float32Array(T);
  const rounds = Math.round(Math.log2(F.byes * 2)) + 1;      // 12 teams: quarterfinal, semifinal, final, champion
  const reach = Array.from({ length: rounds + 1 }, () => new Float32Array(T));
  const seeds = new Float32Array(T * size);
  const outcomes = o.keep ? new Uint8Array(N * G) : undefined, made = o.keep ? new Uint8Array(N * T) : undefined;
  const seedRun = o.keep ? new Uint8Array(N * T) : undefined, champRun = o.keep ? new Int16Array(N * confs.length) : undefined;
  const tgHow = new Float32Array(T * HOW.length), pairRun = o.keep ? new Int16Array(N * confs.length * 2).fill(-1) : undefined, howRun = new Int8Array(confs.length * 2);
  // Each conference's own table: who has beaten whom so far, and the conference games still to come.
  const tables = confs.map((cf) => { const n = cf.teams.length, loc = new Map(cf.teams.map((t, i) => [t, i])); const beat0 = new Uint8Array(n * n), played0 = new Uint8Array(n * n);
    for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) { const a = cf.teams[x], b = cf.teams[y], win = pack.h2h[a < b ? `${a}-${b}` : `${b}-${a}`]; if (win == null) continue; played0[x * n + y] = played0[y * n + x] = 1; if (win === a) beat0[x * n + y] = 1; else beat0[y * n + x] = 1; }
    const left: [number, number, number][] = []; games.forEach((g, i) => { if (g.conf && loc.has(g.h) && loc.has(g.a)) left.push([i, loc.get(g.h)!, loc.get(g.a)!]); });
    const tb: Table = { n, beat: new Uint8Array(n * n), played: new Uint8Array(n * n), cw: new Float32Array(n), cl: new Float32Array(n), wins: new Float32Array(n), rating: new Float32Array(n) };
    return { beat0, played0, left, tb, steps: stepsFor(cf.name) }; });
  const lock = games.map((g) => (g.key in o.locks ? o.locks[g.key] : -1));
  // The committee is harder to call the more football is still to be played; once the user has settled the games,
  // what's left is only the committee's own unpredictability.
  const open = G ? lock.filter((x) => x < 0).length / G : 0, s0 = C.noise(1), sN = C.noise(pack.releasesLeft);
  const cliff = C.cliff; const beta = C.beta, lam = C.carry(pack.releasesLeft), sig = o.noise === false ? 0 : sN <= s0 ? sN : Math.sqrt(s0 * s0 + (sN * sN - s0 * s0) * open);
  const tLock = confs.map((_, i) => (`t:${i}` in o.locks ? o.locks[`t:${i}`] : -1));
  const pk = games.map((g) => bend(g.p, k));
  const neutralP = (a: number, b: number) => bend(normCdf((teams[a].pr - teams[b].pr) / pack.sd), k);
  const homeP = (a: number, b: number) => bend(normCdf((teams[a].pr - teams[b].pr + pack.hca) / pack.sd), k);
  const mine = o.force ? games.map((g, i) => (g.h === o.force!.team || g.a === o.force!.team ? i : -1)).filter((i) => i >= 0) : [];
  // Lose exactly one: which one, weighted by how likely that exact season is.
  const loseW = mine.map((i) => { const g = games[i]; const pw = g.h === o.force!.team ? pk[i] : 1 - pk[i]; return (1 - pw) / Math.max(1e-6, pw); });
  const loseTot = loseW.reduce((a, b) => a + b, 0);

  const w = new Float32Array(T), l = new Float32Array(T), cw = new Float32Array(T), cl = new Float32Array(T), wab = new Float32Array(T), score = new Float32Array(T), fresh = new Float32Array(T);
  const res = new Uint8Array(G), champ = new Int16Array(confs.length), pair = new Int16Array(confs.length * 2), order = new Int16Array(T), isAuto = new Uint8Array(T), field = new Int16Array(size);
  const bOrder = bracketOrder(F.byes * 2);
  const lastWeek = pack.releasesLeft <= 1 && teams.some((t) => t.cfp != null), playing = new Uint8Array(T);
  const beatFixed = new Map<number, number>(), gameOf = new Map<number, number>(); const pk2 = (x: number, y: number) => (x < y ? x * T + y : y * T + x);
  for (const [wn, ls] of pack.newWins ?? []) beatFixed.set(pk2(wn, ls), wn);
  games.forEach((g, gi) => { if (g.h >= 0 && g.a >= 0) gameOf.set(pk2(g.h, g.a), gi); });
  let done = 0, tries = 0; const maxTries = N * 12;
  while (done < N && tries < maxTries) {
    const r = rng((o.seed ?? 20261) + tries * 7919); tries++;
    for (let i = 0; i < T; i++) { const t = teams[i]; w[i] = t.w; l[i] = t.l; cw[i] = t.cw; cl[i] = t.cl; wab[i] = t.wab; fresh[i] = t.fresh ?? 0; }
    let loser = -1;
    if (o.force?.mode === 'loseone' && mine.length) { let x = r() * loseTot; loser = mine[mine.length - 1]; for (let j = 0; j < mine.length; j++) { x -= loseW[j]; if (x <= 0) { loser = mine[j]; break; } } } else if (o.force) r();
    // Regular season.
    for (let i = 0; i < G; i++) {
      const g = games[i], u = r();
      let hw = lock[i] >= 0 ? lock[i] === g.h : u < pk[i];
      if (o.force && (g.h === o.force.team || g.a === o.force.team) && lock[i] < 0) { const win = o.force.mode === 'winout' || i !== loser; hw = (g.h === o.force.team) === win; }
      res[i] = hw ? 1 : 0;
      if (g.h >= 0) { if (hw) w[g.h]++; else { l[g.h]++; fresh[g.h]++; } wab[g.h] += (hw ? 1 : 0) - g.bubH; if (g.conf) { if (hw) cw[g.h]++; else cl[g.h]++; } }
      if (g.a >= 0) { if (hw) { l[g.a]++; fresh[g.a]++; } else w[g.a]++; wab[g.a] += (hw ? 0 : 1) - g.bubA; if (g.conf) { if (hw) cl[g.a]++; else cw[g.a]++; } }
    }
    // Conference title games: the two best conference records, with ties settled by the league's own published order.
    let ok = true;
    for (let c = 0; c < confs.length; c++) {
      const cf = confs[c], u = r(); champ[c] = -1;
      if (!cf.title || cf.teams.length < 2) continue;
      let a = -1, b = -1;
      if (cf.set) { a = cf.set[0]; b = cf.set[1]; }
      else {
        const tc = tables[c], tb = tc.tb, n = tb.n; tb.beat.set(tc.beat0); tb.played.set(tc.played0);
        for (const [gi, x, y] of tc.left) { tb.played[x * n + y] = tb.played[y * n + x] = 1; if (res[gi]) tb.beat[x * n + y] = 1; else tb.beat[y * n + x] = 1; }
        for (let x = 0; x < n; x++) { const i = cf.teams[x]; tb.cw[x] = cw[i]; tb.cl[x] = cl[i]; tb.wins[x] = w[i]; tb.rating[x] = wab[i]; }
        const top = topTwo(tb, tc.steps); a = cf.teams[top.a]; b = cf.teams[top.b];
        howRun[2 * c] = top.howA ? HOW.indexOf(top.howA) : 0; howRun[2 * c + 1] = top.howB ? HOW.indexOf(top.howB) : 0;
        if (cf.seat != null && a !== cf.seat && b !== cf.seat) { b = a; a = cf.seat; howRun[2 * c + 1] = howRun[2 * c]; howRun[2 * c] = 0; }
      }
      const forced = tLock[c] >= 0 ? tLock[c] : o.force?.mode === 'winout' && (a === o.force.team || b === o.force.team) ? o.force.team : -1;
      if (tLock[c] >= 0 && a !== tLock[c] && b !== tLock[c]) { ok = false; break; }
      const aw = forced >= 0 ? forced === a : u < neutralP(a, b);
      const win = aw ? a : b, lose = aw ? b : a;
      w[win]++; l[lose] += C.titleLoss; wab[win] += 1 - teams[lose].bub; wab[lose] -= C.titleLoss * teams[win].bub; champ[c] = win;
      pair[2 * c] = a; pair[2 * c + 1] = b;
    }
    if (!ok) continue;   // a picked champion didn't reach its title game in this run: not part of the scenario
    for (let c = 0; c < confs.length; c++) if (champ[c] >= 0) { titleGame[pair[2 * c]]++; titleGame[pair[2 * c + 1]]++; if (!confs[c].set) { tgHow[pair[2 * c] * HOW.length + howRun[2 * c]]++; tgHow[pair[2 * c + 1] * HOW.length + howRun[2 * c + 1]]++; } if (pairRun) { pairRun[(done * confs.length + c) * 2] = pair[2 * c]; pairRun[(done * confs.length + c) * 2 + 1] = pair[2 * c + 1]; } }
    // The committee: resume score, pulled toward where they already have the team, plus the noise they've shown.
    if (lastWeek) { playing.fill(0); for (let c = 0; c < confs.length; c++) if (champ[c] >= 0) { playing[pair[2 * c]] = 1; playing[pair[2 * c + 1]] = 1; } }
    for (let i = 0; i < T; i++) {
      const t = teams[i]; const u1 = r(), u2 = r();
      const z = sig && (!lastWeek || playing[i]) ? Math.sqrt(-2 * Math.log(Math.max(1e-12, u1))) * Math.cos(6.283185307 * u2) : 0;   // in the last week only teams that play can move
      score[i] = beta[0] * wab[i] + beta[1] * (t.pr / 10) + beta[2] * l[i] + (t.power ? beta[3] + beta[5] * l[i] : 0) + lam * t.anchor + sig * z - C.freshLoss * fresh[i] - (l[i] >= cliff.from ? cliff.per * (l[i] - cliff.from + 1) : 0);
      order[i] = i;
    }
    for (let c = 0; c < confs.length; c++) if (champ[c] >= 0) score[champ[c]] += beta[4];
    order.sort((x, y) => score[y] - score[x]);
    // Head-to-head: when two teams sit next to each other and the lower one won their game, the committee usually
    // puts the winner ahead. Only for results it has not ranked yet; older ones are already in its ranking.
    for (let q = 0; q < Math.min(T - 1, 30); q++) {
      const u = order[q], v = order[q + 1]; if (score[u] - score[v] >= C.h2h) continue;
      const key = pk2(u, v); let win = beatFixed.get(key) ?? -1; const gi = gameOf.get(key); if (gi != null) win = res[gi] ? games[gi].h : games[gi].a;
      for (let c = 0; c < confs.length; c++) if (champ[c] >= 0 && ((pair[2 * c] === u && pair[2 * c + 1] === v) || (pair[2 * c] === v && pair[2 * c + 1] === u))) win = champ[c];
      if (win === v) { order[q] = v; order[q + 1] = u; q++; }
    }
    // The field. Automatic bids first (they're in wherever they're ranked), then the best of the rest.
    isAuto.fill(0);
    let bestOther = -1;
    for (let c = 0; c < confs.length; c++) { const ch = champ[c]; if (ch < 0) continue; if (confs[c].power && F.autoPower) isAuto[ch] = 1; else if (!confs[c].power && (bestOther < 0 || score[ch] > score[bestOther])) bestOther = ch; }
    if (!F.autoPower) { // older rule: the N highest-ranked champions, any conference
      const chs = Array.from(champ).filter((x) => x >= 0).sort((x, y) => score[y] - score[x]).slice(0, F.autoOther); for (const ch of chs) isAuto[ch] = 1;
    } else if (bestOther >= 0 && F.autoOther > 0) isAuto[bestOther] = 1;
    let nAuto = 0; for (let i = 0; i < T; i++) nAuto += isAuto[i];
    let n = 0, atLarge = size - nAuto;
    for (let j = 0; j < T && n < size; j++) { const i = order[j]; if (isAuto[i]) field[n++] = i; else if (atLarge > 0) { field[n++] = i; atLarge--; } }
    // Bracket. Seeds follow the ranking; the top seeds sit out the first round, which is played at the better seed's home.
    const alive = new Int16Array(F.byes * 2);    // slot -> team, in bracket order by bye seed
    for (let s = 0; s < size; s++) { const i = field[s]; make[i]++; seeds[i * size + s]++; if (isAuto[i]) auto[i]++; if (s < F.byes) bye[i]++; else if (s < F.byes * 2) host[i]++; if (made) made[done * T + i] = 1; if (seedRun) seedRun[done * T + i] = s + 1; }
    for (let j = 0; j < F.byes; j++) {            // first round: seed byes+1+j hosts seed size-j, winner meets bye seed byes-j
      const hi = field[F.byes + j], lo = field[size - 1 - j], u = r();
      const win = u < homeP(hi, lo) ? hi : lo, byeSeed = F.byes - j;
      const slot = bOrder.indexOf(byeSeed);       // bye seed's slot; its opponent sits in the paired slot
      alive[slot] = field[byeSeed - 1]; alive[slot ^ 1] = win;
    }
    let cur: Int16Array = alive, rd = 0;
    for (let i = 0; i < cur.length; i++) reach[0][cur[i]]++;
    while (cur.length > 1) { const nx = new Int16Array(cur.length / 2); for (let i = 0; i < nx.length; i++) { const a = cur[2 * i], b = cur[2 * i + 1]; nx[i] = r() < neutralP(a, b) ? a : b; } rd++; for (let i = 0; i < nx.length; i++) reach[rd][nx[i]]++; cur = nx; }
    for (let c = 0; c < confs.length; c++) if (champ[c] >= 0) confChamp[champ[c]]++;
    for (let i = 0; i < T; i++) expW[i] += w[i];
    if (outcomes) outcomes.set(res, done * G);
    if (champRun) champRun.set(champ, done * confs.length);
    done++;
  }
  const div = (a: Float32Array) => { for (let i = 0; i < a.length; i++) a[i] /= Math.max(1, done); };
  [make, bye, host, auto, titleGame, confChamp, expW, seeds, tgHow, ...reach].forEach(div);
  const out: Result = { runs: done, rare: done < Math.min(N, 300), make, bye, host, auto, titleGame, confChamp, reach, seeds, expW, outcomes: outcomes?.subarray(0, done * G), made: made?.subarray(0, done * T), seedRun: seedRun?.subarray(0, done * T), champRun: champRun?.subarray(0, done * confs.length), tgHow, pairRun: pairRun?.subarray(0, done * confs.length * 2) };
  if (o.keep && done > 200) out.lev = leverage(pack, out, lock, o.focus);
  return out;
}

// What each undecided game does to each contender: chance to make the field if the home team wins, minus if it loses.
function leverage(pack: Pack, r: Result, lock: number[], focus?: number[]) {
  const T = pack.teams.length, G = pack.games.length, N = r.runs, out = r.outcomes!, made = r.made!;
  const teams = focus ?? Array.from({ length: T }, (_, i) => i).filter((i) => r.make[i] > 0.004 && r.make[i] < 0.996).sort((a, b) => Math.abs(r.make[a] - 0.5) - Math.abs(r.make[b] - 0.5)).slice(0, 36);
  const games = Array.from({ length: G }, (_, i) => i).filter((i) => lock[i] < 0);
  const d = new Float32Array(games.length * teams.length), impact = new Float32Array(games.length);
  const nH = new Float64Array(games.length), mH = new Float64Array(games.length * teams.length), mA = new Float64Array(games.length * teams.length);
  for (let s = 0; s < N; s++) {
    const ob = s * G, mb = s * T;
    for (let gi = 0; gi < games.length; gi++) { const hw = out[ob + games[gi]]; if (hw) nH[gi]++; const row = gi * teams.length; for (let ti = 0; ti < teams.length; ti++) if (made[mb + teams[ti]]) { if (hw) mH[row + ti]++; else mA[row + ti]++; } }
  }
  for (let gi = 0; gi < games.length; gi++) { const h = nH[gi], a = N - h; const row = gi * teams.length; if (h < 120 || a < 120) continue;
    // Keep only swings bigger than the dice could produce on their own.
    for (let ti = 0; ti < teams.length; ti++) { const v = mH[row + ti] / h - mA[row + ti] / a; const pool = (mH[row + ti] + mA[row + ti]) / N; const se = Math.sqrt(pool * (1 - pool) * (1 / h + 1 / a)); if (Math.abs(v) > 2.8 * se && Math.abs(v) >= 0.015) { d[row + ti] = v; impact[gi] += Math.abs(v); } } }
  return { teams, games, d, impact };
}

// The single most likely version of the picks: every undecided game goes to the favorite, no committee noise.
export interface Chalk { seeds: number[]; auto: boolean[]; champs: number[] }
export function chalk(pack: Pack, locks: Locks): Chalk {
  const full: Locks = { ...locks };
  for (const g of pack.games) if (!(g.key in full)) full[g.key] = g.p >= 0.5 ? g.h : g.a;
  const r = simulate(pack, { runs: 1, locks: full, chaos: 60, noise: false, seed: 1 });
  const size = pack.format.size, seeds: number[] = new Array(size).fill(-1), auto: boolean[] = new Array(size).fill(false);
  for (let i = 0; i < pack.teams.length; i++) for (let s = 0; s < size; s++) if (r.seeds[i * size + s] > 0.5) { seeds[s] = i; auto[s] = r.auto[i] > 0.5; }
  return { seeds, auto, champs: pack.confs.map((_, c) => pack.teams.findIndex((_, i) => r.confChamp[i] > 0.5 && pack.teams[i].conf === c)) };
}

// The field as the committee has it today: its latest ranking, with the better-ranked team in each title game counted
// as that league's champion. No games played. Teams it has not ranked follow in order of their seasons.
export function asRanked(pack: Pack): Chalk | null {
  const { teams, confs, format: F } = pack; if (!teams.some((t) => t.cfp != null)) return null;
  const C = pack.committee, val = teams.map((t) => C.beta[0] * t.wab + C.beta[1] * (t.pr / 10) + C.beta[2] * t.l + (t.power ? C.beta[3] + C.beta[5] * t.l : 0) + t.anchor);
  const order = teams.map((_, i) => i).sort((a, b) => (teams[a].cfp ?? 99) - (teams[b].cfp ?? 99) || val[b] - val[a]); const pos = new Map(order.map((i, k) => [i, k]));
  const champs = confs.map((cf) => { const pool = cf.set ?? cf.teams; if (!cf.title || !pool.length) return -1; return [...pool].sort((a, b) => pos.get(a)! - pos.get(b)!)[0]; });
  const isAuto = new Set<number>(); let bestOther = -1;
  confs.forEach((cf, c) => { const ch = champs[c]; if (ch < 0) return; if (cf.power && F.autoPower) isAuto.add(ch); else if (!cf.power && (bestOther < 0 || pos.get(ch)! < pos.get(bestOther)!)) bestOther = ch; });
  if (!F.autoPower) champs.filter((x) => x >= 0).sort((a, b) => pos.get(a)! - pos.get(b)!).slice(0, F.autoOther).forEach((x) => isAuto.add(x)); else if (bestOther >= 0 && F.autoOther > 0) isAuto.add(bestOther);
  const seeds: number[] = [], auto: boolean[] = []; let atLarge = F.size - isAuto.size;
  for (const i of order) { if (seeds.length >= F.size) break; if (isAuto.has(i)) { seeds.push(i); auto.push(true); } else if (atLarge > 0) { seeds.push(i); auto.push(false); atLarge--; } }
  return { seeds, auto, champs };
}
