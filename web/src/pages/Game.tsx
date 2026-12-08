import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { rest, restAll, type Game } from '../api';
import { useAsync, useCtx, useRatings, distinctPair, fmtDate, fmtTime } from '../hooks';
import { Back, Loading, ErrorBox } from '../components/Shell';
import { FlowChart, ShotChart } from '../components/Charts';
import { predict, league, pct } from '../model';
import { LineCard } from '../components/Lines';
import { Projections } from '../components/Projections';
import { ShareButton, type Card } from '../components/ShareCard';

interface Play { sequence: number; period: number; clock: string; team_id: number | null; play_type: string; description: string; scoring_play: boolean; score_value: number; home_score: number; away_score: number; x: number | null; y: number | null; }
interface PLine { player_id: number; stat_group: string | null; team_id: number; starter: boolean; did_not_play: boolean; stats: Record<string, number>; players: { display_name: string } }

export function GamePage() {
  const { gameId } = useParams();
  const id = Number(gameId);
  const { sport, base, meta } = useCtx();
  const R = useRatings();
  const g = useAsync(() => rest<Game[]>(`v_games?id=eq.${id}`).then((r) => r[0]), [id]);
  const plays = useAsync(() => restAll<Play>(`plays?game_id=eq.${id}&order=sequence.asc&select=sequence,period,clock,team_id,play_type,description,scoring_play,score_value,home_score,away_score,x,y`), [id]);
  const box = useAsync(() => rest<PLine[]>(`game_player_stats?game_id=eq.${id}&select=player_id,stat_group,team_id,starter,did_not_play,stats,players(display_name)&order=starter.desc`), [id]);

  const game = g.data;
  const regPer = sport === 'wbb' ? 4 : 2, perLen = sport === 'wbb' ? 10 : 20;

  const flow = useMemo(() => {
    if (!plays.data) return [];
    const out: { t: number; m: number }[] = [];
    for (const p of plays.data) {
      const [mm, ss] = (p.clock ?? '0:0').split(':').map(Number);
      const left = (mm || 0) + (ss || 0) / 60;
      const t = p.period <= regPer ? (p.period - 1) * perLen + (perLen - left) : regPer * perLen + (p.period - regPer - 1) * 5 + (5 - left);
      if (Number.isFinite(t)) out.push({ t, m: (p.home_score ?? 0) - (p.away_score ?? 0) });
    }
    // Plays can arrive slightly out of order; draw them in game-clock order.
    return out.map((x, i) => ({ ...x, i })).sort((a, b) => a.t - b.t || a.i - b.i);
  }, [plays.data, regPer, perLen]);

  const shots = useMemo(() => {
    const m = new Map<number, { x: number; y: number; made: boolean; three: boolean }[]>();
    for (const p of plays.data ?? []) {
      if (p.x == null || p.y == null || !p.team_id) continue;
      if (!/\b(made|missed)\b/.test(p.description ?? '') || /free throw/i.test(p.description ?? '')) continue;
      if (!m.has(p.team_id)) m.set(p.team_id, []);
      m.get(p.team_id)!.push({ x: Number(p.x), y: Number(p.y), made: !!p.scoring_play, three: p.score_value === 3 });
    }
    return m;
  }, [plays.data]);

  if (g.loading || R.loading) return <Loading />;
  if (g.error || !game) return <ErrorBox msg={g.error ?? 'Game not found.'} />;

  const A0 = (R.data ?? []).find((r) => r.team_id === game.away_team_id);
  const [hc, ac] = distinctPair(game.home_color, game.away_color, A0?.alt_color);
  const byId = new Map((R.data ?? []).map((r) => [r.team_id, r]));
  const H = byId.get(game.home_team_id), A = byId.get(game.away_team_id);
  const pred = H && A ? predict(H, A, league(R.data!), game.neutral_site ? 0 : 1, sport) : null;
  const final = game.completed && game.home_score != null;
  const homeWon = final && game.home_score! > game.away_score!;
  // Unplayed games arrive with 0-0; only show a score once there is one.
  const started = final || ((game.home_score ?? 0) + (game.away_score ?? 0) > 0);

  const diamondSide = (teamId: number, name: string) => {
    const all = (box.data ?? []).filter((l) => l.team_id === teamId);
    const bat = all.filter((l) => l.stat_group === 'batting'), pit = all.filter((l) => l.stat_group === 'pitching');
    const v = (l: PLine, k: string) => Number(l.stats[k] ?? 0);
    const ipFmt = (x: number) => { const f = Math.floor(x + 1e-6); return `${f}.${Math.round((x - f) * 3)}`; };
    return (
      <div className="panel">
        <h3>{name}</h3>
        {!all.length && <p className="muted">Stats for this game aren't available.</p>}
        {bat.length > 0 && <div className="tblwrap"><table className="box">
          <thead><tr><th>Batter</th><th>AB</th><th>R</th><th>H</th><th>RBI</th><th>BB</th><th>K</th></tr></thead>
          <tbody>{bat.map((l, i) => <tr key={i}><td style={{ fontWeight: l.starter ? 700 : 500 }}><Link to={`${base}/player/${l.player_id}`}>{l.players?.display_name}</Link></td><td>{v(l, 'atBats')}</td><td>{v(l, 'runs')}</td><td>{v(l, 'hits')}</td><td>{v(l, 'rbi')}</td><td>{v(l, 'walks')}</td><td>{v(l, 'strikeouts')}</td></tr>)}</tbody>
        </table></div>}
        {pit.length > 0 && <div className="tblwrap" style={{ marginTop: 12 }}><table className="box">
          <thead><tr><th>Pitcher</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>BB</th><th>K</th></tr></thead>
          <tbody>{pit.map((l, i) => <tr key={i}><td style={{ fontWeight: 600 }}><Link to={`${base}/player/${l.player_id}`}>{l.players?.display_name}</Link></td><td>{ipFmt(v(l, 'inningsPitched'))}</td><td>{v(l, 'hitsAllowed')}</td><td>{v(l, 'runsAllowed')}</td><td>{v(l, 'earnedRunsAllowed')}</td><td>{v(l, 'walksAllowed')}</td><td>{v(l, 'strikeouts')}</td></tr>)}</tbody>
        </table></div>}
      </div>
    );
  };

  const cfbSide = (teamId: number, name: string) => {
    const all = (box.data ?? []).filter((l) => l.team_id === teamId && !l.did_not_play);
    const groups: [string, string, string[]][] = [
      ['passing', 'Passing', ['completions', 'passingAttempts', 'passingYards', 'passingTouchdowns', 'interceptions']],
      ['rushing', 'Rushing', ['rushingAttempts', 'rushingYards', 'rushingTouchdowns']],
      ['receiving', 'Receiving', ['receptions', 'receivingYards', 'receivingTouchdowns']],
      ['defensive', 'Defense', ['totalTackles', 'soloTackles', 'sacks', 'tacklesForLoss']],
    ];
    const short: Record<string, string> = { completions: 'CMP', passingAttempts: 'ATT', passingYards: 'YDS', passingTouchdowns: 'TD', interceptions: 'INT', rushingAttempts: 'CAR', rushingYards: 'YDS', rushingTouchdowns: 'TD', receptions: 'REC', receivingYards: 'YDS', receivingTouchdowns: 'TD', totalTackles: 'TKL', soloTackles: 'SOLO', sacks: 'SCK', tacklesForLoss: 'TFL' };
    return (
      <div className="panel">
        <h3>{name}</h3>
        {!all.length && <p className="muted">Stats show up once the game starts.</p>}
        {groups.map(([g, label, keys]) => {
          const rows = all.filter((l) => l.stat_group === g);
          if (!rows.length) return null;
          return (
            <div className="tblwrap" key={g} style={{ marginTop: 10 }}><table className="box">
              <thead><tr><th>{label}</th>{keys.map((k) => <th key={k}>{short[k]}</th>)}</tr></thead>
              <tbody>{rows.map((l, i) => <tr key={i}><td style={{ fontWeight: 600 }}><Link to={`${base}/player/${l.player_id}`}>{l.players?.display_name}</Link></td>{keys.map((k) => <td key={k}>{l.stats[k] ?? 0}</td>)}</tr>)}</tbody>
            </table></div>
          );
        })}
      </div>
    );
  };

  const side = (teamId: number, name: string) => {
    if (sport === 'cfb') return cfbSide(teamId, name);
    if (!meta.hoops) return diamondSide(teamId, name);
    const lines = (box.data ?? []).filter((l) => l.team_id === teamId && !l.did_not_play);
    const t = (k: string) => lines.reduce((a, l) => a + (Number(l.stats[k]) || 0), 0);
    return (
      <div className="panel">
        <h3>{name}</h3>
        <div className="tblwrap">
          <table className="box">
            <thead><tr><th>Player</th><th>MIN</th><th>PTS</th><th>FG</th><th>3P</th><th>FT</th><th>REB</th><th>AST</th><th className="hide-sm">STL</th><th className="hide-sm">BLK</th><th className="hide-sm">TO</th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: l.starter ? 700 : 500 }}><Link to={`${base}/player/${l.player_id}`}>{l.players?.display_name}</Link></td>
                  <td>{l.stats.minutes ?? '–'}</td><td style={{ fontWeight: 700 }}>{l.stats.points ?? 0}</td>
                  <td>{l.stats.fieldGoalsMade ?? 0}-{l.stats.fieldGoalsAttempted ?? 0}</td>
                  <td>{l.stats.threePointFieldGoalsMade ?? 0}-{l.stats.threePointFieldGoalsAttempted ?? 0}</td>
                  <td>{l.stats.freeThrowsMade ?? 0}-{l.stats.freeThrowsAttempted ?? 0}</td>
                  <td>{l.stats.rebounds ?? 0}</td><td>{l.stats.assists ?? 0}</td>
                  <td className="hide-sm">{l.stats.steals ?? 0}</td><td className="hide-sm">{l.stats.blocks ?? 0}</td><td className="hide-sm">{l.stats.turnovers ?? 0}</td>
                </tr>
              ))}
              {lines.length > 0 && (
                <tr className="tot"><td>Team</td><td></td><td>{t('points')}</td><td>{t('fieldGoalsMade')}-{t('fieldGoalsAttempted')}</td><td>{t('threePointFieldGoalsMade')}-{t('threePointFieldGoalsAttempted')}</td><td>{t('freeThrowsMade')}-{t('freeThrowsAttempted')}</td><td>{t('rebounds')}</td><td>{t('assists')}</td><td className="hide-sm">{t('steals')}</td><td className="hide-sm">{t('blocks')}</td><td className="hide-sm">{t('turnovers')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {!lines.length && <p className="muted">Stats show up once the game starts.</p>}
      </div>
    );
  };

  // The picture for sharing: the pick and two players to watch before the game, the score and its best lines after.
  const shareCard = async (): Promise<Card> => {
    const season = game.season_year, nm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const lines: string[] = [];
    const lead = (rows: { team_id: number; name: string; n: number; what: string }[], tid: number, k = 1) => rows.filter((r) => r.team_id === tid && r.n > 0).sort((a, b) => b.n - a.n).slice(0, k).map((r) => `${r.name}, ${r.what}`);
    try {
      if (final) {
        const b = (box.data ?? []).filter((l) => !l.did_not_play);
        const rows = meta.hoops ? b.map((l) => ({ team_id: l.team_id, name: l.players?.display_name, n: Number(l.stats.points) || 0, what: `${Number(l.stats.points) || 0} points` }))
          : sport === 'cfb' ? b.filter((l) => ['passing', 'rushing', 'receiving'].includes(l.stat_group ?? '')).map((l) => { const y = Number(l.stats[`${l.stat_group}Yards`]) || 0; return { team_id: l.team_id, name: l.players?.display_name, n: l.stat_group === 'passing' ? y * 0.5 : y, what: `${y} ${l.stat_group} yards` }; })
          : b.filter((l) => l.stat_group === 'batting').map((l) => ({ team_id: l.team_id, name: l.players?.display_name, n: (Number(l.stats.hits) || 0) + (Number(l.stats.rbi) || 0), what: `${Number(l.stats.hits) || 0} hits, ${Number(l.stats.rbi) || 0} RBI` }));
        for (const [tid, tn] of [[game.away_team_id, game.away_name], [game.home_team_id, game.home_name]] as const) { const l = lead(rows, tid); if (l.length) lines.push(`${tn}: ${l.join('; ')}`); }
      } else if (meta.hoops) {
        const r = await rest<{ team_id: number; display_name: string; gp: number; pts: number }[]>(`mv_player_season?team_id=in.(${game.home_team_id},${game.away_team_id})&season_year=eq.${season}&select=team_id,display_name,gp,pts&gp=gte.3`);
        const rows = r.map((x) => ({ team_id: x.team_id, name: x.display_name, n: x.pts / x.gp, what: `${(x.pts / x.gp).toFixed(1)} points a game` }));
        for (const [tid, tn] of [[game.away_team_id, game.away_name], [game.home_team_id, game.home_name]] as const) { const l = lead(rows, tid); if (l.length) lines.push(`Watch for ${tn}: ${l[0]}`); }
      } else if (sport === 'cfb') {
        const r = await rest<{ team_id: number; display_name: string; stat_group: string; totals: Record<string, number> }[]>(`mv_cfb_season?team_id=in.(${game.home_team_id},${game.away_team_id})&season_year=eq.${season}&stat_group=in.(passing,rushing,receiving)&select=team_id,display_name,stat_group,totals`);
        const rows = r.map((x) => { const y = Number(x.totals[`${x.stat_group}Yards`]) || 0; return { team_id: x.team_id, name: x.display_name, n: x.stat_group === 'passing' ? y * 0.5 : y, what: `${y.toLocaleString()} ${x.stat_group} yards` }; });
        for (const [tid, tn] of [[game.away_team_id, game.away_name], [game.home_team_id, game.home_name]] as const) { const l = lead(rows, tid); if (l.length) lines.push(`Watch for ${tn}: ${l[0]}`); }
      }
    } catch { /* the card still works without player lines */ }
    const when = `${fmtDate(game.start_time, { weekday: 'long', month: 'long', day: 'numeric' })}${game.neutral_site ? '' : ` at ${game.home_name}`}`;
    const rk = (r?: { rank: number }) => (r ? `No. ${r.rank} in our ratings` : undefined);
    const sides: Card['sides'] = final
      ? [{ name: game.away_name, logo: game.away_logo, color: ac, big: String(game.away_score), small: rk(A) }, { name: game.home_name, logo: game.home_logo, color: hc, big: String(game.home_score), small: rk(H) }]
      : [{ name: game.away_name, logo: game.away_logo, color: ac, big: pred ? pct(1 - pred.aWin) : '', small: pred ? 'chance to win' : rk(A) }, { name: game.home_name, logo: game.home_logo, color: hc, big: pred ? pct(pred.aWin) : '', small: pred ? 'chance to win' : rk(H) }];
    const fav = pred ? (pred.aWin >= 0.5 ? game.home_name : game.away_name) : null, by = pred ? Math.abs(pred.margin) : 0;
    const title = final ? `${homeWon ? game.home_name : game.away_name} wins${pred && (pred.aWin >= 0.5) !== homeWon ? ' the upset' : ''}` : fav ? `Our pick: ${fav} by ${meta.hoops || sport === 'cfb' ? Math.max(1, Math.round(by)) : by.toFixed(1)}` : `${game.away_name} at ${game.home_name}`;
    return { kind: 'versus', file: `${nm(game.away_name)}-${nm(game.home_name)}`, title, sub: final ? `Final, ${when}` : when, sides, lines };
  };

  return (
    <>
      <Back />
      <div style={{ margin: '0 0 12px' }}><ShareButton label={final ? 'Share the result' : 'Share this matchup'} card={shareCard} /></div>
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="muted sm" style={{ marginBottom: 8 }}>
          {fmtDate(game.start_time, { weekday: 'long', month: 'long', day: 'numeric' })} · {fmtTime(game.start_time)}
          {game.venue_name ? ` · ${game.venue_name}${game.venue_city ? `, ${game.venue_city}` : ''}` : ''}
          {game.attendance ? ` · ${game.attendance.toLocaleString()} fans` : ''}
          {game.notes ? ` · ${game.notes}` : ''}
        </div>
        <div className="gh">
          <Link to={`${base}/team/${game.away_team_id}`} className="gh-team" style={{ opacity: final && homeWon ? .6 : 1 }}>
            {game.away_logo && <img src={game.away_logo} alt="" width={64} height={64} />}
            <b>{game.away_name}</b>{A && <span className="muted">No. {A.rank}</span>}
          </Link>
          <div className="gh-mid">
            {started ? <div className="gh-score"><span style={{ opacity: final && homeWon ? .6 : 1 }}>{game.away_score}</span><i>-</i><span style={{ opacity: final && !homeWon ? .6 : 1 }}>{game.home_score}</span></div> : <div className="gh-at">{game.neutral_site ? 'vs' : 'at'}</div>}
            <div className="muted sm">{final ? 'Final' : started ? 'In progress' : fmtTime(game.start_time)}</div>
          </div>
          <Link to={`${base}/team/${game.home_team_id}`} className="gh-team" style={{ opacity: final && !homeWon ? .6 : 1 }}>
            {game.home_logo && <img src={game.home_logo} alt="" width={64} height={64} />}
            <b>{game.home_name}</b>{H && <span className="muted">No. {H.rank}</span>}
          </Link>
        </div>
        {pred && (
          <>
            <div className="prob" aria-label="Win probability using current ratings">
              <div style={{ flexBasis: `${(1 - pred.aWin) * 100}%`, background: ac }}>{pct(1 - pred.aWin)}</div>
              <div style={{ flexBasis: `${pred.aWin * 100}%`, background: hc, justifyContent: 'flex-end' }}>{pct(pred.aWin)}</div>
            </div>
            <p className="muted sm" style={{ textAlign: 'center', margin: 0 }}>
              Using today's ratings: {game.home_name} {meta.hoops || sport === 'cfb' ? Math.round(pred.aPts) : pred.aPts.toFixed(1)}, {game.away_name} {meta.hoops || sport === 'cfb' ? Math.round(pred.bPts) : pred.bPts.toFixed(1)}{meta.hoops ? ` in about ${Math.round(pred.poss)} possessions` : sport === 'cfb' ? '' : ' runs'}.
              {final && <> {(pred.aWin >= .5) === homeWon ? ' The favorite won.' : ' Upset.'}</>}
            </p>
          </>
        )}
      </div>

      <LineCard game={game} ourMargin={pred ? pred.margin : null} ourTotal={pred ? pred.aPts + pred.bPts : null} pointWord={meta.pointWord} />
      {meta.hoops && <Projections game={game} base={base} />}

      {meta.hoops && <div className="panel" style={{ marginBottom: 16 }}>
        <h3>How the game unfolded</h3>
        {plays.loading ? <Loading rows={3} /> : <FlowChart series={flow} homeColor={hc} awayColor={ac} homeName={game.home_name} awayName={game.away_name} />}
      </div>}

      {shots.size > 0 && (
        <div className="grid g2e" style={{ marginBottom: 16, display: 'grid' }}>
          <div className="panel"><h3>{game.away_name} shots</h3><ShotChart shots={shots.get(game.away_team_id) ?? []} color={ac} title={game.away_name} /></div>
          <div className="panel"><h3>{game.home_name} shots</h3><ShotChart shots={shots.get(game.home_team_id) ?? []} color={hc} title={game.home_name} /></div>
        </div>
      )}

      <div className="grid">
        {side(game.away_team_id, game.away_name)}
        {side(game.home_team_id, game.home_name)}
      </div>
    </>
  );
}
