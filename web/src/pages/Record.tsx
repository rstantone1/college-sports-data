import { useState } from 'react';
import { Link } from 'react-router-dom';
import { restAll } from '../api';
import { useAsync, fmtDate } from '../hooks';
import { Back, Loading, ErrorBox } from '../components/Shell';
import { pct } from '../model';
import { SPORTS, sportMeta } from '../sports';

// One row per sport, kind (live or replayed), confidence range and scored-or-pending, added up in the database.
interface Row { sport_id: string; kind: string; scored: boolean; bin: number; n: number; won: number | null; said: number | null; err: number | null; first_made: string }
const RANGES = [[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 0.95], [0.95, 1.01]];

// Every pick we made, scored against what happened. Live picks are written before tip and never edited.
// "Replayed" picks come from running the model week by week over a past season it had not seen.
export function RecordPage() {
  const [kindPick, setKind] = useState<'live' | 'replay' | null>(null);
  const [sport, setSport] = useState<string>('all');
  const data = useAsync(() => restAll<Row>('v_record_bins?select=*'), []);

  if (data.loading) return <Loading />;
  if (data.error) return <ErrorBox msg={data.error} />;
  const all = data.data ?? [];
  const kinds = new Set(all.map((r) => r.kind));
  // Until this season's picks have results, open on last season's replay so the page is never empty.
  const liveScored = all.some((r) => r.kind === 'live' && r.scored);
  const kind = kindPick ?? (liveScored || !kinds.has('replay') ? 'live' : 'replay');
  const rows = all.filter((r) => r.kind === kind && (sport === 'all' || r.sport_id === sport));
  const done = rows.filter((r) => r.scored);
  const sum = (rs: Row[], f: (r: Row) => number) => rs.reduce((a, r) => a + f(r), 0);
  const scored = { length: sum(done, (r) => r.n) };
  const pending = sum(rows.filter((r) => !r.scored), (r) => r.n);
  const right = sum(done, (r) => r.won ?? 0);
  const mae = scored.length ? sum(done, (r) => r.err ?? 0) / scored.length : 0;
  const bins = RANGES.map(([lo, hi], b) => { const x = done.filter((r) => r.bin === b); const n = sum(x, (r) => r.n);
    return { lo, hi, n, won: n ? sum(x, (r) => r.won ?? 0) / n : 0, said: n ? sum(x, (r) => r.said ?? 0) / n : 0 }; });
  const bySport = Object.keys(SPORTS).map((s) => { const x = done.filter((r) => r.sport_id === s); return { s, n: sum(x, (r) => r.n), w: sum(x, (r) => r.won ?? 0) }; }).filter((x) => x.n > 0);
  const first = done.length ? done.map((r) => r.first_made).sort()[0] : null;
  const inWords = (p: number) => { const n = Math.round(1 / Math.max(0.01, 1 - p)); return n >= 2 && n <= 20 ? `about ${n - 1} in ${n}` : ''; };

  return (
    <>
      <Back />
      <h1>Track record</h1>
      <p className="sub">Every pick is recorded before the game starts and never changed. Here's how they've done.</p>
      <div className="chips">
        <button className={`chip ${kind === 'live' ? 'on' : ''}`} onClick={() => setKind('live')}>This season</button>
        {kinds.has('replay') && <button className={`chip ${kind === 'replay' ? 'on' : ''}`} onClick={() => setKind('replay')}>Past seasons</button>}
        <span style={{ width: 8 }} />
        <button className={`chip ${sport === 'all' ? 'on' : ''}`} onClick={() => setSport('all')}>All sports</button>
        {Object.values(SPORTS).map((s) => <button key={s.id} className={`chip ${sport === s.id ? 'on' : ''}`} onClick={() => setSport(s.id)}>{s.short}</button>)}
      </div>
      <Link to="/bets" className="panel" style={{ display: 'block', marginBottom: 14 }}><b>Against the spread</b> <span className="muted sm">Our best bets, recorded before each game and graded after. ›</span></Link>
      {kind === 'replay' && <p className="muted sm">How these ratings would have picked every game in past seasons, using only what was known before each one.</p>}
      <ModelCheck />
      {kind === 'live' && first && <p className="muted sm">Tracking since {fmtDate(first, { month: 'long', day: 'numeric', year: 'numeric' })}.</p>}

      {!scored.length ? (
        <div className="panel empty">
          <p>{pending ? `We've made ${pending} picks so far. Waiting on the games.` : 'No results yet.'}</p>
          <p className="muted sm">Results show up here as soon as the games finish.</p>
        </div>
      ) : (
        <>
          <div className="cards" style={{ marginBottom: 16 }}>
            <div className="card"><div className="k">Games</div><div className="v">{scored.length.toLocaleString()}</div><div className="r">{pending ? `${pending} still to play` : 'all results in'}</div></div>
            <div className="card"><div className="k">Picked the winner</div><div className="v" style={{ color: 'var(--win)' }}>{pct(right / scored.length)}</div><div className="r">{right.toLocaleString()} of {scored.length.toLocaleString()}</div></div>
            <div className="card"><div className="k">Average miss</div><div className="v">{mae.toFixed(1)}</div><div className="r">points or runs off the final margin</div></div>
          </div>
          <div className="grid g2e">
            <div className="panel">
              <h3>How our win chances hold up</h3>
              <p className="muted sm">Games grouped by how sure we were. When we give a team a 70% chance, it should win about 70% of the time.</p>
              <table className="box">
                <thead><tr><th>Our win chance</th><th>Games</th><th>How often it won</th><th className="hide-sm">In words</th></tr></thead>
                <tbody>
                  {bins.filter((b) => b.n).map((b) => (
                    <tr key={b.lo}>
                      <td>{Math.round(b.lo * 100)}–{Math.min(100, Math.round(b.hi * 100))}% <span className="muted sm">(avg {pct(b.said)})</span></td>
                      <td>{b.n.toLocaleString()}</td>
                      <td className="num" style={{ color: Math.abs(b.won - b.said) < 0.05 ? 'var(--win)' : 'var(--gold)' }}>{pct(b.won)}</td>
                      <td className="hide-sm muted sm">{inWords(b.said)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="panel">
              <h3>By sport</h3>
              <table className="box">
                <thead><tr><th>Sport</th><th>Games</th><th>Picked winner</th></tr></thead>
                <tbody>{bySport.map((x) => <tr key={x.s}><td>{sportMeta(x.s).long}</td><td>{x.n.toLocaleString()}</td><td className="num">{pct(x.w / x.n)}</td></tr>)}</tbody>
              </table>
              <p className="muted sm" style={{ margin: '10px 0 0' }}>Games against teams from lower divisions don't count here. <Link to="/about" style={{ color: 'var(--cool)' }}>How the numbers work</Link></p>
            </div>
          </div>
        </>
      )}
    </>
  );
}

// The weekly self-check, in one line: when the model last tested itself and whether anything changed.
function ModelCheck() {
  const r = useAsync(() => restAll<{ sport_id: string; checked_at: string; adopted: boolean; drift: boolean }>('model_reviews?select=sport_id,checked_at,adopted,drift&order=checked_at.desc&limit=30').catch(() => []), []);
  const rows = r.data ?? []; if (!rows.length) return null;
  const seen = new Set<string>(); const now = rows.filter((x) => (seen.has(x.sport_id) ? false : (seen.add(x.sport_id), true)));   // the newest check for each sport
  const changed = now.filter((x) => x.adopted).map((x) => sportMeta(x.sport_id).long.toLowerCase()), drift = now.filter((x) => x.drift).map((x) => sportMeta(x.sport_id).long.toLowerCase());
  const lastChange = rows.find((x) => x.adopted);
  return (
    <p className="muted sm">
      The model tests itself every Monday against newer settings and only switches when they are clearly better on recent games. Last check {fmtDate(rows[0].checked_at, { month: 'long', day: 'numeric' })}: {changed.length ? `settings updated for ${changed.join(' and ')}` : 'no change needed'}
      {!changed.length && lastChange ? ` (last update ${fmtDate(lastChange.checked_at, { month: 'long', day: 'numeric' })})` : ''}.{drift.length ? ` Running below its usual accuracy in ${drift.join(' and ')} this season.` : ''}
    </p>
  );
}
