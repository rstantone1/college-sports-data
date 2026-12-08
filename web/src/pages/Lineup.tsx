import { useMemo, useState } from 'react';
import { ShareButton, type Card } from '../components/ShareCard';
import { useParams } from 'react-router-dom';
import { rest, restAll, type Game } from '../api';
import { useAsync, useCtx, useRatings, teamColor, fmtDate } from '../hooks';
import { Back, Loading, ErrorBox } from '../components/Shell';
import { league, predict, normCdf, pct } from '../model';
import { sportMeta } from '../sports';

// "Who's out?": a team's lineup by production. Tap a player to sit him and see who steps in, how much of the
// team's production leaves with him, and, for the quarterback, what that has cost teams on the scoreboard.
interface Line { player_id: number; display_name: string; stat_group: string; games: number; totals: Record<string, number> }
interface Ros { player_id: number; position: string | null; jersey: string | null }
interface P { id: number; name: string; last: string; num: string; pos: string; pass: number; rush: number; rec: number; tkl: number; sacks: number; games: number }

// What a missing leader has cost, measured on our own picks: actual margin against the margin we expected, in games
// the team's leader at that spot sat out, 2025 and 2026 seasons. Only the quarterback shows a cost, and a soft one.
const STUDY = [
  { who: 'Leading passer', games: 217, cost: -1.8, se: 1.1 },
  { who: 'Leading receiver', games: 96, cost: -1.7, se: 1.6 },
  { who: 'Leading rusher', games: 156, cost: 0.2, se: 1.3 },
  { who: 'Leading tackler', games: 86, cost: 0.7, se: 1.7 },
];
const QB_COST = 1.8;

type Slot = { key: string; label: string; group: 'pass' | 'rush' | 'rec' | 'tkl'; pool: P[]; n: number };
const unit: Record<Slot['group'], string> = { pass: 'passing yards', rush: 'rushing yards', rec: 'receiving yards', tkl: 'tackles' };
const short: Record<Slot['group'], string> = { pass: 'pass yds', rush: 'rush yds', rec: 'rec yds', tkl: 'tackles' };

export function LineupPage() {
  const { sport, season } = useCtx(); const id = Number(useParams().teamId);
  const R = useRatings();
  const S = useAsync(() => rest<Line[]>(`mv_cfb_season?team_id=eq.${id}&season_year=eq.${season}`), [id, season]);
  const Ro = useAsync(() => restAll<Ros>(`rosters?team_id=eq.${id}&season_year=eq.${season}&select=player_id,position,jersey`), [id, season]);
  const G = useAsync(() => restAll<Game>(`v_games?season_year=eq.${season}&sport_id=eq.${sport}&or=(home_team_id.eq.${id},away_team_id.eq.${id})&order=start_time.asc`), [id, sport, season]);
  const [out, setOut] = useState<Set<number>>(new Set());

  const me = R.data?.find((r) => r.team_id === id);
  const model = useMemo(() => {
    if (!S.data) return null;
    const ros = new Map((Ro.data ?? []).map((r) => [r.player_id, r])); const by = new Map<number, P>();
    for (const l of S.data) {
      const r = ros.get(l.player_id); const parts = l.display_name.trim().split(' ');
      const p = by.get(l.player_id) ?? { id: l.player_id, name: l.display_name, last: parts.slice(1).join(' ') || parts[0], num: r?.jersey ?? '', pos: r?.position ?? '', pass: 0, rush: 0, rec: 0, tkl: 0, sacks: 0, games: 0 };
      const t = l.totals; p.games = Math.max(p.games, l.games);
      if (l.stat_group === 'passing') p.pass += t.passingYards ?? 0; else if (l.stat_group === 'rushing') p.rush += t.rushingYards ?? 0; else if (l.stat_group === 'receiving') p.rec += t.receivingYards ?? 0;
      else if (l.stat_group === 'defensive') { p.tkl += t.totalTackles ?? 0; p.sacks += t.sacks ?? 0; }
      by.set(l.player_id, p);
    }
    const all = [...by.values()]; const tot = { pass: 0, rush: 0, rec: 0, tkl: 0 }; for (const p of all) { tot.pass += Math.max(0, p.pass); tot.rush += Math.max(0, p.rush); tot.rec += p.rec; tot.tkl += p.tkl; }
    const top = (f: (p: P) => number, ok: (p: P) => boolean = () => true) => all.filter((p) => f(p) > 0 && ok(p)).sort((a, b) => f(b) - f(a));
    const is = (p: P, ...ps: string[]) => ps.includes(p.pos);
    const qb = top((p) => p.pass); const qbIds = new Set(qb.slice(0, 2).map((p) => p.id));
    const rb = top((p) => p.rush, (p) => !qbIds.has(p.id) && !is(p, 'WR', 'TE'));
    const te = top((p) => p.rec, (p) => is(p, 'TE'));
    const wr = top((p) => p.rec, (p) => !is(p, 'TE', 'RB', 'FB', 'QB') && !rb.slice(0, 1).includes(p));
    const dl = top((p) => p.tkl, (p) => is(p, 'DL', 'DT', 'DE', 'NT', 'EDGE')), lb = top((p) => p.tkl, (p) => is(p, 'LB')), db = top((p) => p.tkl, (p) => is(p, 'DB', 'CB', 'S'));
    const known = dl.length >= 3 && lb.length >= 2 && db.length >= 3;
    const offense: Slot[] = [{ key: 'WR', label: 'Receivers', group: 'rec', pool: wr, n: 3 }, { key: 'TE', label: 'Tight end', group: 'rec', pool: te, n: te.length ? 1 : 0 }, { key: 'QB', label: 'Quarterback', group: 'pass', pool: qb, n: 1 }, { key: 'RB', label: 'Running back', group: 'rush', pool: rb, n: 1 }];
    const defense: Slot[] = known ? [{ key: 'DL', label: 'Defensive line', group: 'tkl', pool: dl, n: 4 }, { key: 'LB', label: 'Linebackers', group: 'tkl', pool: lb, n: 3 }, { key: 'DB', label: 'Defensive backs', group: 'tkl', pool: db, n: 4 }]
      : [{ key: 'DEF', label: 'Leading tacklers', group: 'tkl', pool: top((p) => p.tkl), n: 11 }];
    return { offense: offense.filter((s) => s.n > 0 && s.pool.length), defense: defense.filter((s) => s.pool.length), tot };
  }, [S.data, Ro.data]);

  const next = useMemo(() => (G.data ?? []).find((g) => !g.completed && new Date(g.start_time).getTime() > Date.now() - 4 * 3600e3), [G.data]);
  const pick = useMemo(() => { if (!next || !me || !R.data) return null; const home = next.home_team_id === id; const opp = R.data.find((r) => r.team_id === (home ? next.away_team_id : next.home_team_id)); if (!opp) return null;
    const pr = predict(me, opp, league(R.data), (next.neutral_site ? 0 : home ? 1 : -1) as 1 | 0 | -1, sport); return { opp, home, pr }; }, [next, me, R.data, id, sport]);

  if (S.loading || R.loading) return <><Back /><Loading rows={8} /></>;
  if (S.error) return <><Back /><ErrorBox msg={S.error} /></>;
  if (!me || !model || (!model.offense.length && !model.defense.length)) return <><Back /><div className="panel empty"><p>No player stats for this team yet. The lineup fills in once games have been played.</p></div></>;

  const share = (p: P, g: Slot['group']) => (model.tot[g] > 0 ? Math.max(0, p[g]) / model.tot[g] : 0);
  const toggle = (pid: number) => setOut((o) => { const n = new Set(o); if (n.has(pid)) n.delete(pid); else n.add(pid); return n; });
  // For one position group: who lines up now. A sat starter's spot goes to the next player in production who is not out.
  const fill = (s: Slot) => { const starters = s.pool.slice(0, s.n); const bench = s.pool.slice(s.n).filter((p) => !out.has(p.id)); let b = 0;
    return starters.map((p) => (out.has(p.id) ? { p: bench[b++] ?? null, forP: p } : { p, forP: null as P | null })); };
  const sat = [...model.offense, ...model.defense].flatMap((s) => s.pool.slice(0, s.n).filter((p) => out.has(p.id)).map((p) => ({ p, s })));
  const qbOut = sat.some((x) => x.s.key === 'QB');
  const lost = (g: Slot['group']) => sat.filter((x) => x.s.group === g).reduce((a, x) => a + share(x.p, g), 0);
  const sd = sportMeta(sport).sd; const adj = pick && qbOut ? normCdf((pick.pr.margin - QB_COST) / sd) : null;
  const color = teamColor(me.color);

  const Spot = ({ s, f }: { s: Slot; f: { p: P | null; forP: P | null } }) => {
    const p = f.p; const sub = !!f.forP;
    return (
      <div className={`lu-spot ${sub ? 'sub' : ''}`}>
        {f.forP && <button className="lu-out" onClick={() => toggle(f.forP!.id)} aria-label={`Put ${f.forP.name} back in`}><s>{f.forP.last}</s><span>{pct(share(f.forP, s.group))} of {short[s.group]} out</span></button>}
        {p ? (
          <button className="lu-player" onClick={() => toggle(p.id)} aria-label={`Sit ${p.name}`}>
            <span className="lu-num">{p.num || s.key}</span>
            <b>{p.last}</b>
            <span className="lu-share">{pct(share(p, s.group))} {short[s.group]}</span>
            {sub && <span className="lu-tag">Next man up</span>}
          </button>
        ) : <div className="lu-player none"><b>No one left</b><span className="lu-share">with stats at this spot</span></div>}
      </div>
    );
  };
  const Row = ({ s }: { s: Slot }) => <div className="lu-row" data-n={s.n}><span className="lu-rowlabel">{s.label}</span><div className="lu-spots">{fill(s).map((f, i) => <Spot key={i} s={s} f={f} />)}</div></div>;

  return (
    <div className="lu" style={{ ['--tc' as any]: color }}>
      <Back />
      <h1>{me.short_name}: who's out?</h1>
      <p className="sub">Tap any player to sit him. You'll see who steps in, how much of the team's production leaves with him, and what it has meant on the scoreboard.</p>

      <div className={`panel lu-impact ${sat.length ? 'on' : ''}`} aria-live="polite">
        {!sat.length ? <p className="muted" style={{ margin: 0 }}>Everyone is in. Tap a player below to see what losing him would mean.</p> : <>
          <div className="lu-chips">{sat.map(({ p, s }) => <button key={p.id} className="lu-chip" onClick={() => toggle(p.id)}>{p.name} <span>{pct(share(p, s.group))} of {unit[s.group]}</span> <i aria-hidden>×</i></button>)}</div>
          <div className="lu-lost">{(['pass', 'rush', 'rec', 'tkl'] as const).filter((g) => lost(g) > 0).map((g) => <div key={g}><b>{pct(lost(g))}</b><span>of the team's {unit[g]} out</span></div>)}</div>
          {pick && next && (qbOut && adj != null
            ? <p className="lu-game">Next game, {pick.home ? 'vs' : next.neutral_site ? 'vs' : 'at'} {pick.opp.short_name} on {fmtDate(next.start_time, { month: 'short', day: 'numeric' })}: our win chance goes from <b>{pct(pick.pr.aWin)}</b> to <b className={adj < pick.pr.aWin ? 'dn' : ''}>{pct(adj)}</b> without the starting quarterback. That uses the average cost below, about two points; a great quarterback is worth more and a shaky one less.</p>
            : <p className="lu-game muted">Next game, {pick.home ? 'vs' : next.neutral_site ? 'vs' : 'at'} {pick.opp.short_name}: our win chance stays at <b>{pct(pick.pr.aWin)}</b>. Outside quarterback, losing one leader has not moved results enough to measure.</p>)}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <ShareButton label="Share this what-if" card={(): Card => ({ kind: 'stat', file: `${me.short_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-whos-out`, title: `${me.short_name} without ${sat.length === 1 ? sat[0].p.name : `${sat.length} players`}`, logo: me.logo_url, color, sub: 'A what-if, not an injury report', tiles: (['pass', 'rush', 'rec', 'tkl'] as const).filter((g) => lost(g) > 0).slice(0, 4).map((g) => ({ label: `Of the team's ${unit[g]}`, value: pct(lost(g)), sub: 'would be out' })), lines: [...(sat.length > 1 ? [`Sitting: ${sat.map((x) => x.p.name).join(', ')}`] : []), ...(pick && next && qbOut && adj != null ? [`Next game ${pick.home ? 'vs' : next.neutral_site ? 'vs' : 'at'} ${pick.opp.short_name}: win chance ${pct(pick.pr.aWin)} with him, ${pct(adj)} without.`] : [])] })} />
            <button className="lu-reset" onClick={() => setOut(new Set())}>Put everyone back</button>
          </div>
        </>}
      </div>

      <section className="hsec">
        <h2>Offense</h2>
        <div className="lu-field">
          {model.offense.map((s) => <Row key={s.key} s={s} />)}
          <div className="lu-row"><span className="lu-rowlabel">Offensive line</span><div className="lu-spots">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="lu-spot"><div className="lu-player none ol"><b>OL</b></div></div>)}</div></div>
        </div>
        <p className="muted sm">Offensive linemen are shown as blanks because the box score has no numbers for them.</p>
      </section>

      <section className="hsec">
        <h2>Defense</h2>
        <div className="lu-field">{model.defense.map((s) => <Row key={s.key} s={s} />)}</div>
      </section>

      <section className="hsec">
        <h2>What an absence has cost</h2>
        <p className="muted hsub">Every game from the last two seasons where a team's leader sat out, compared with the margin we expected going in.</p>
        <div className="panel">
          <div className="tblwrap"><table className="tbl">
            <thead><tr><th className="l">Missing</th><th>Games</th><th>Points vs. expected</th><th className="l">Read</th></tr></thead>
            <tbody>{STUDY.map((r) => <tr key={r.who}><td className="l"><b>{r.who}</b></td><td className="num">{r.games}</td><td className="num big">{r.cost > 0 ? '+' : ''}{r.cost.toFixed(1)}</td><td className="l muted">{Math.abs(r.cost) > 1.5 * r.se ? 'A real but small cost' : Math.abs(r.cost) > r.se ? 'Probably a small cost' : 'No measurable cost'}</td></tr>)}</tbody>
          </table></div>
          <p className="muted sm" style={{ margin: '10px 0 0' }}>These are averages over a few hundred games, so each is uncertain by a point or more. Teams that lose a leader for several games are also already rated lower by the time he misses the next one, which hides some of the cost.</p>
        </div>
      </section>

      <section className="hsec">
        <h2>How to read this</h2>
        <div className="panel draft-how">
          <p><b>It is a lineup by production, not a depth chart.</b> Each spot holds the player who has done the most there this season. The next man up is the next most productive player at that spot who is still available.</p>
          <p><b>It is not an injury report.</b> We do not carry the conferences' official availability reports yet, so nobody is marked out until you tap him.</p>
        </div>
      </section>
    </div>
  );
}
