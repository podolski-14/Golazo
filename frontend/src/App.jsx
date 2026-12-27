import { useCallback, useEffect, useMemo, useState } from 'react';

const LEAGUES = [
  { id: 'botola', name: 'Botola Pro', country: 'Morocco', flag: '🇲🇦' },
  { id: 'premier-league', name: 'Premier League', country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
  { id: 'la-liga', name: 'La Liga', country: 'Spain', flag: '🇪🇸' },
  { id: 'serie-a', name: 'Serie A', country: 'Italy', flag: '🇮🇹' },
  { id: 'bundesliga', name: 'Bundesliga', country: 'Germany', flag: '🇩🇪' },
  { id: 'ligue-1', name: 'Ligue 1', country: 'France', flag: '🇫🇷' },
  { id: 'champions-league', name: 'Champions League', country: 'Europe', flag: '🇪🇺' },
  { id: 'europa-league', name: 'Europa League', country: 'Europe', flag: '🇪🇺' },
  { id: 'championship', name: 'Championship', country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
];
const leagueInfo = new Map(LEAGUES.map((l) => [l.id, l]));

const todayCasa = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date());
const shift = (date, days) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const fmtTime = (iso) => iso ? new Intl.DateTimeFormat('fr-MA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Casablanca' }).format(new Date(iso)) : '—';
const fmtDay = (iso) => new Intl.DateTimeFormat('fr-MA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const fmtWeekday = (iso) => new Intl.DateTimeFormat('fr-MA', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const fmtDayNum = (iso) => new Intl.DateTimeFormat('fr-MA', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const lastName = (n) => { const p = String(n || '').split(' '); return p.length > 1 ? p.slice(1).join(' ') : n; };

function Logo({ team, size = 22 }) {
  const [broken, setBroken] = useState(false);
  if (team?.logo && !broken) {
    return <img className="logo" style={{ width: size, height: size }} src={team.logo} alt="" loading="lazy" onError={() => setBroken(true)} />;
  }
  return <span className="logo logo-fallback" style={{ width: size, height: size, fontSize: Math.max(8, size * 0.34) }}>{(team?.abbr || team?.name || team?.team || team?.short || '?').slice(0, 3)}</span>;
}

function LiveDot() { return <i className="pulse" aria-hidden="true" />; }

function StatusCell({ m }) {
  if (m.status === 'live') return <div className="st st-live"><span>{m.clock || `${m.minute ?? ''}'`}</span></div>;
  if (m.status === 'finished') return <div className="st st-ft"><span>{fmtTime(m.kickoff)}</span><small>FT</small></div>;
  return <div className="st"><span>{fmtTime(m.kickoff)}</span></div>;
}

function MatchRow({ m, onOpen, fav, onFav }) {
  const started = m.status !== 'scheduled';
  const loser = (side) => m.status === 'finished' && (m.home.winner || m.away.winner) && !m[side].winner;
  return (
    <div className={`row ${m.status === 'live' ? 'row-live' : ''}`} onClick={() => onOpen(m)} role="button" tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen(m)}>
      <StatusCell m={m} />
      <div className="teams">
        <span className={`team ${loser('home') ? 'dim' : ''}`}><Logo team={m.home} size={20} /><span className="tname">{m.home.name}</span></span>
        <span className={`team ${loser('away') ? 'dim' : ''}`}><Logo team={m.away} size={20} /><span className="tname">{m.away.name}</span></span>
      </div>
      <div className={`scores ${m.status === 'live' ? 'scores-live' : ''}`}>
        <span className={loser('home') ? 'dim' : ''}>{started ? m.home.score ?? '–' : ''}</span>
        <span className={loser('away') ? 'dim' : ''}>{started ? m.away.score ?? '–' : ''}</span>
      </div>
      <button className={`star ${fav ? 'on' : ''}`} aria-label="favorite"
        onClick={(e) => { e.stopPropagation(); onFav(m.id); }}>
        <svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
      </button>
    </div>
  );
}

function pitchLines(lineup) {
  const starters = lineup?.starters || [];
  if (!starters.length) return [];
  const gk = starters.filter((p) => p.position === 'G');
  const outfield = starters.filter((p) => p.position !== 'G');
  const shape = String(lineup.formation || '').split('-').map(Number).filter(Boolean);
  if (!shape.length || shape.reduce((a, b) => a + b, 0) !== outfield.length) {
    return [gk, outfield].filter((l) => l.length);
  }
  const sideRank = (p) => {
    const pos = p.position || '';
    if (/^(LB|LM|LW|LWB|AM-L|CF-L|CD-L|CM-L|DM-L)$/.test(pos)) return 0;
    if (/^(RB|RM|RW|RWB|AM-R|CF-R|CD-R|CM-R|DM-R)$/.test(pos)) return 2;
    return 1;
  };
  const lines = [gk];
  let i = 0;
  for (const n of shape) { lines.push(outfield.slice(i, i + n).sort((a, b) => sideRank(a) - sideRank(b))); i += n; }
  return lines;
}

function Pitch({ detail }) {
  const home = pitchLines(detail.lineups?.home);
  const away = pitchLines(detail.lineups?.away);
  if (!home.length && !away.length) return null;
  const renderSide = (lines, flip, cls) => (
    <div className={`half ${flip ? 'flip' : ''}`}>
      {lines.map((line, li) => (
        <div className="pline" key={li}>
          {line.map((p) => (
            <div className="pplayer" key={`${p.number}-${p.name}`}>
              <span className={`pnum ${cls}`}>{p.number ?? '–'}</span>
              <span className="pname">{lastName(p.name)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
  return (
    <div className="pitch-wrap">
      <div className="pitch-head">
        <span><Logo team={detail.home} size={18} /> {detail.home.short} <b>{detail.lineups?.home?.formation || ''}</b></span>
        <span><b>{detail.lineups?.away?.formation || ''}</b> {detail.away.short} <Logo team={detail.away} size={18} /></span>
      </div>
      <div className="pitch">
        <div className="pitch-lines" aria-hidden="true"><i className="box top" /><i className="circle" /><i className="box bottom" /></div>
        {renderSide(home, false, 'home')}
        <div className="halfway" />
        {renderSide(away, true, 'away')}
      </div>
    </div>
  );
}

function LineupList({ detail }) {
  const side = (team, lineup) => (
    <div className="lu-col">
      <h4><Logo team={team} size={20} /> <span>{team.name}</span> <span className="formation">{lineup?.formation || ''}</span></h4>
      {(lineup?.starters || []).map((p) => (
        <div className="lu-row" key={`s-${p.number}-${p.name}`}>
          <span className="lu-num">{p.number ?? '–'}</span>
          <span className="lu-name">{p.name}</span>
          <span className="lu-pos">{p.position || ''}</span>
        </div>
      ))}
      {(lineup?.subs || []).length > 0 && <div className="lu-sub-head">Substitutes</div>}
      {(lineup?.subs || []).map((p) => (
        <div className="lu-row sub" key={`b-${p.number}-${p.name}`}>
          <span className="lu-num">{p.number ?? '–'}</span>
          <span className="lu-name">{p.name}</span>
          <span className="lu-pos">{p.position || ''}</span>
        </div>
      ))}
      {!lineup?.starters?.length && <p className="muted">Lineup ba9i ma kharjat — katban ~1h 9bel l match.</p>}
    </div>
  );
  return <div className="lu-grid">{side(detail.home, detail.lineups?.home)}{side(detail.away, detail.lineups?.away)}</div>;
}

const evIcon = (e) => {
  const t = String(e.type || '').toLowerCase();
  if (e.scoring || t.includes('goal')) return <span className="ev-ic goal">⚽</span>;
  if (t.includes('second yellow')) return <span className="ev-ic card yr" />;
  if (t.includes('yellow')) return <span className="ev-ic card y" />;
  if (t.includes('red')) return <span className="ev-ic card r" />;
  if (t.includes('sub')) return <span className="ev-ic sub">⇄</span>;
  return <span className="ev-ic dot" />;
};

function Timeline({ detail }) {
  const evs = detail.events || [];
  if (!evs.length) return <p className="muted pad center">Ba9i ma kayn ta event.</p>;
  return (
    <div className="timeline">
      {evs.map((e) => {
        const isAway = e.team && e.team === detail.away.name;
        return (
          <div className={`tl-row ${isAway ? 'away' : 'home'}`} key={e.id}>
            <div className="tl-side">
              {!isAway && <div className="tl-card">{evIcon(e)}<div><b>{e.player || e.type}</b><small>{e.text || e.type}</small></div></div>}
            </div>
            <div className="tl-min">{e.minute || ''}</div>
            <div className="tl-side">
              {isAway && <div className="tl-card">{evIcon(e)}<div><b>{e.player || e.type}</b><small>{e.text || e.type}</small></div></div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function StatBars({ detail }) {
  const stats = detail.stats || [];
  if (!stats.length) return <p className="muted pad center">Stats ba9i ma kayninch.</p>;
  const num = (v) => parseFloat(String(v).replace('%', '').replace(',', '.')) || 0;
  return (
    <div className="stats">
      {stats.map((s) => {
        const h = num(s.home); const a = num(s.away); const tot = h + a || 1;
        const hw = h > a; const aw = a > h;
        return (
          <div className="stat" key={s.label}>
            <div className="stat-top"><b className={hw ? 'lead' : ''}>{s.home}</b><span>{s.label}</span><b className={aw ? 'lead away' : ''}>{s.away}</b></div>
            <div className="stat-bars">
              <div className="bar home"><i style={{ width: `${(h / tot) * 100}%` }} className={hw ? 'lead' : ''} /></div>
              <div className="bar away"><i style={{ width: `${(a / tot) * 100}%` }} className={aw ? 'lead' : ''} /></div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const zoneOf = (pos, total) => (pos <= 4 ? 'z-top' : pos > total - 3 && total > 6 ? 'z-low' : '');

function useStandings(leagueId) {
  const [state, setState] = useState({ rows: [], live: false, loading: true });
  useEffect(() => {
    if (!leagueId) return undefined;
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    const load = () => fetch(`https://golazo-4tbq.onrender.com/api/standings/${leagueId}`)
      .then((r) => r.json())
      .then((d) => alive && setState({ rows: d.standings || [], live: Boolean(d.live), loading: false }))
      .catch(() => alive && setState({ rows: [], live: false, loading: false }));
    load();
    const t = setInterval(load, 30000);
    return () => { alive = false; clearInterval(t); };
  }, [leagueId]);
  return state;
}

function StandingsTable({ rows, highlight = [], full = false }) {
  return (
    <table className={`table ${full ? 'full' : ''}`}>
      <thead><tr><th>#</th><th className="left">Équipe</th><th>J</th>{full && <><th>G</th><th>N</th><th>P</th></>}<th>DB</th><th>Pts</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          const hl = highlight.some((n) => n && (n === r.team || n === r.short || (r.tid && n === r.tid)));
          return (
            <tr key={r.id} className={`${r.liveMatch ? 'tr-live' : ''} ${hl ? 'tr-hl' : ''}`}>
              <td>
                <span className={`pos ${zoneOf(r.position, rows.length)}`}>{r.position}</span>
                {r.move > 0 && <i className="mv up">▲</i>}
                {r.move < 0 && <i className="mv down">▼</i>}
              </td>
              <td className="left">
                <span className="tcell"><Logo team={r} size={18} /><span>{r.short}</span>
                  {r.liveMatch && <em className={`lv lv-${r.liveMatch.result}`} title={`Live ${r.liveMatch.score} ${r.liveMatch.clock || ''}`}>{r.liveMatch.score}</em>}
                </span>
              </td>
              <td>{r.played ?? '–'}</td>
              {full && <><td>{r.won ?? '–'}</td><td>{r.drawn ?? '–'}</td><td>{r.lost ?? '–'}</td></>}
              <td className={r.gd > 0 ? 'pos-gd' : r.gd < 0 ? 'neg-gd' : ''}>{r.gd > 0 ? `+${r.gd}` : r.gd ?? '–'}</td>
              <td className="pts">{r.points ?? '–'}{r.liveMatch && r.liveMatch.delta > 0 && <sup>+{r.liveMatch.delta}</sup>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function LiveNote({ live }) {
  return live ? <div className="live-note"><LiveDot /> Classement en direct — calculé avec les scores actuels</div> : null;
}

function DetailStandings({ d }) {
  const st = useStandings(d.leagueId || d.league?.id);
  if (st.loading && !st.rows.length) return <div className="skeleton small">{Array.from({ length: 6 }).map((_, i) => <div key={i} />)}</div>;
  if (!st.rows.length) return <p className="muted pad center">Classement ma wslch.</p>;
  return <><LiveNote live={st.live} /><StandingsTable rows={st.rows} full highlight={[d.home.name, d.away.name, d.home.id, d.away.id]} /></>;
}

function LeagueStandings({ leagueId }) {
  const st = useStandings(leagueId);
  if (st.loading && !st.rows.length) return <div className="skeleton small">{Array.from({ length: 6 }).map((_, i) => <div key={i} />)}</div>;
  if (!st.rows.length) return <p className="muted pad center">Classement ma wslch.</p>;
  return <div className="inline-standings"><LiveNote live={st.live} /><StandingsTable rows={st.rows} full /></div>;
}

function Detail({ match, onClose }) {
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('summary');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const load = () => fetch(`https://golazo-4tbq.onrender.com/api/matches/${encodeURIComponent(match.id)}`)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((d) => alive && setDetail(d))
      .catch(() => alive && setError('Ma 9dernach njibou detail dyal l match.'));
    load();
    const t = setInterval(load, 30000);
    const esc = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => { alive = false; clearInterval(t); window.removeEventListener('keydown', esc); };
  }, [match.id, onClose]);
  const d = detail || match;
  const info = leagueInfo.get(d.leagueId || d.league?.id);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-hero">
          <button className="close" onClick={onClose} aria-label="close">✕</button>
          <div className="sheet-league">{info?.flag} {d.league.name}{d.statusDetail && d.statusDetail.startsWith('Round') ? ` · ${d.statusDetail}` : ''}</div>
          <div className="sheet-score">
            <div className="sheet-team"><Logo team={d.home} size={60} /><span>{d.home.name}</span></div>
            <div className="sheet-mid">
              <div className="sheet-nums">{d.status === 'scheduled' ? fmtTime(d.kickoff) : <>{d.home.score ?? '–'}<i>-</i>{d.away.score ?? '–'}</>}</div>
              <div className={`sheet-status ${d.status === 'live' ? 'live' : ''}`}>
                {d.status === 'live' ? <><LiveDot /> {d.clock || 'LIVE'}</> : d.status === 'finished' ? 'Terminé' : fmtDay(String(d.kickoff).slice(0, 10))}
              </div>
            </div>
            <div className="sheet-team"><Logo team={d.away} size={60} /><span>{d.away.name}</span></div>
          </div>
          {d.stadium && <div className="sheet-venue">🏟 {d.stadium}</div>}
        </div>
        <div className="tabs">
          {[['summary', 'Résumé'], ['lineups', 'Compositions'], ['stats', 'Statistiques'], ['table', 'Classement']].map(([id, label]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        <div className="sheet-body">
          {!detail && !error && <div className="skeleton small">{Array.from({ length: 4 }).map((_, i) => <div key={i} />)}</div>}
          {error && <p className="muted pad center">{error}</p>}
          {detail && tab === 'summary' && <Timeline detail={detail} />}
          {detail && tab === 'lineups' && (<><Pitch detail={detail} /><LineupList detail={detail} /></>)}
          {detail && tab === 'stats' && <StatBars detail={detail} />}
          {tab === 'table' && <DetailStandings d={d} />}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [date, setDate] = useState(todayCasa);
  const [data, setData] = useState({ matches: [], leagues: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [standingsLeague, setStandingsLeague] = useState('botola');
  const [openTable, setOpenTable] = useState(null);
  const [favorites, setFavorites] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem('kora-favorites') || '[]')); } catch { return new Set(); }
  });

  useEffect(() => { localStorage.setItem('kora-favorites', JSON.stringify([...favorites])); }, [favorites]);
  const closeDetail = useCallback(() => setSelected(null), []);
  const toggleFav = (id) => setFavorites((f) => { const n = new Set(f); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  useEffect(() => {
    let alive = true;
    const load = (first) => {
      if (first) setLoading(true);
      fetch(`https://golazo-4tbq.onrender.com/api/matches?date=${date}`)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then((d) => { if (alive) { setData(d); setError(''); setLoading(false); } })
        .catch(() => { if (alive) { setError('Backend ma jawbatch — t2akked belli START.bat khdam.'); setLoading(false); } });
    };
    load(true);
    const t = setInterval(() => load(false), 30000);
    return () => { alive = false; clearInterval(t); };
  }, [date]);

  const side = useStandings(standingsLeague);

  const liveCount = data.matches.filter((m) => m.status === 'live').length;
  const leagueMeta = useMemo(() => new Map((data.leagues || []).map((l) => [l.id, l])), [data.leagues]);

  const visible = useMemo(() => {
    let ms = data.matches;
    if (filter === 'live') ms = ms.filter((m) => m.status === 'live');
    else if (filter === 'fav') ms = ms.filter((m) => favorites.has(m.id));
    else if (filter !== 'all') ms = ms.filter((m) => m.leagueId === filter);
    if (query.trim()) {
      const q = query.toLowerCase();
      ms = ms.filter((m) => `${m.home.name} ${m.away.name}`.toLowerCase().includes(q));
    }
    return ms;
  }, [data.matches, filter, query, favorites]);

  const grouped = useMemo(() => {
    const showEmpty = filter === 'all' && !query.trim();
    return LEAGUES.map((league) => ({
      league,
      meta: leagueMeta.get(league.id),
      matches: visible.filter((m) => m.leagueId === league.id),
    })).filter((g) => g.matches.length || showEmpty)
      .sort((a, b) => (b.matches.length ? 1 : 0) - (a.matches.length ? 1 : 0));
  }, [visible, leagueMeta, filter, query]);

  const today = todayCasa();
  const dateStrip = [-3, -2, -1, 0, 1, 2, 3].map((o) => shift(date, o));

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-in">
          <a className="brand" href="/" aria-label="Golazo.ma"><img src="/logo.svg" alt="" width="34" height="34" /><span>Golazo<b>.ma</b></span></a>
          <div className="search-wrap">
            <svg viewBox="0 0 24 24" width="16" height="16"><path d="M10.5 3a7.5 7.5 0 015.9 12.1l4.2 4.2-1.4 1.4-4.2-4.2A7.5 7.5 0 1110.5 3zm0 2a5.5 5.5 0 100 11 5.5 5.5 0 000-11z" /></svg>
            <input className="search" placeholder="Qalleb 3la équipe…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <button className={`live-pill ${filter === 'live' ? 'on' : ''}`} onClick={() => setFilter(filter === 'live' ? 'all' : 'live')}>
            <LiveDot /> LIVE <b>{liveCount}</b>
          </button>
        </div>
      </header>

      <div className="layout">
        <aside className="rail">
          <div className="card">
            <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}><span>⚽ Tous les matchs</span><b>{data.matches.length}</b></button>
            <button className={filter === 'live' ? 'on' : ''} onClick={() => setFilter('live')}><span><LiveDot /> En direct</span><b>{liveCount}</b></button>
            <button className={filter === 'fav' ? 'on' : ''} onClick={() => setFilter('fav')}><span>★ Favoris</span><b>{favorites.size}</b></button>
          </div>
          <div className="card">
            <div className="rail-head">Compétitions</div>
            {LEAGUES.map((l) => (
              <button key={l.id} className={filter === l.id ? 'on' : ''} onClick={() => { setFilter(l.id); setStandingsLeague(l.id); }}>
                <span className="rl"><em>{l.flag}</em><span>{l.name}<small>{l.country}</small></span></span>
                <b>{leagueMeta.get(l.id)?.count || ''}</b>
              </button>
            ))}
          </div>
        </aside>

        <main className="main">
          <div className="datebar card">
            <button className="nav" onClick={() => setDate(shift(date, -1))} aria-label="previous day">‹</button>
            <div className="days">
              {dateStrip.map((d) => (
                <button key={d} className={`day ${d === date ? 'on' : ''}`} onClick={() => setDate(d)}>
                  <small>{d === today ? "Auj." : fmtWeekday(d)}</small>
                  <span>{fmtDayNum(d)}</span>
                </button>
              ))}
            </div>
            <button className="nav" onClick={() => setDate(shift(date, 1))} aria-label="next day">›</button>
            <label className="cal">📅<input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
          </div>

          <div className="chips">
            {[['all', 'Tous'], ['live', `Live${liveCount ? ` · ${liveCount}` : ''}`], ['fav', '★ Favoris'], ...LEAGUES.map((l) => [l.id, `${l.flag} ${l.name}`])].map(([id, label]) => (
              <button key={id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>{label}</button>
            ))}
          </div>

          {loading && <div className="skeleton">{Array.from({ length: 7 }).map((_, i) => <div key={i} />)}</div>}
          {error && <p className="error">{error}</p>}
          {!loading && !error && grouped.length === 0 && <div className="empty card">Ma kayn ta match b had l filter.</div>}

          {!loading && grouped.map(({ league, meta, matches }) => (
            <section className="league card" key={league.id}>
              <header className="league-head">
                <span className="league-flag">{league.flag}</span>
                <div className="league-title"><h2>{league.name}</h2><small>{league.country}</small></div>
                {matches.some((m) => m.status === 'live') && <span className="lh-live"><LiveDot /> Live</span>}
                <button className={`lh-link ${openTable === league.id ? 'on' : ''}`} onClick={() => { setOpenTable(openTable === league.id ? null : league.id); setStandingsLeague(league.id); }}>
                  Classement {openTable === league.id ? '▴' : '▾'}
                </button>
              </header>
              {matches.map((m) => (
                <MatchRow key={m.id} m={m} onOpen={setSelected} fav={favorites.has(m.id)} onFav={toggleFav} />
              ))}
              {openTable === league.id && <LeagueStandings leagueId={league.id} />}
              {matches.length === 0 && (
                <div className="empty-league">
                  <span>Ma kayn ta match had nhar{meta?.nextMatchday ? ` · prochaine journée ${fmtDay(meta.nextMatchday.date)} (${meta.nextMatchday.count} matchs)` : ''}</span>
                  {meta?.nextMatchday && <button onClick={() => setDate(meta.nextMatchday.date)}>Voir ›</button>}
                </div>
              )}
            </section>
          ))}
          <p className="foot">Données : ESPN · LiveScore · TheSportsDB — mise à jour automatique chaque 30 s{data.stale ? ' · ⚠ données en cache' : ''}</p>
        </main>

        <aside className="side">
          <div className="card standings">
            <div className="side-head">
              <h3>Classement</h3>
              <select value={standingsLeague} onChange={(e) => setStandingsLeague(e.target.value)}>
                {LEAGUES.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            <LiveNote live={side.live} />
            {side.loading && !side.rows.length ? <div className="skeleton small">{Array.from({ length: 8 }).map((_, i) => <div key={i} />)}</div>
              : side.rows.length ? <StandingsTable rows={side.rows} /> : <p className="muted pad center">Classement ma wslch.</p>}
          </div>
        </aside>
      </div>

      {selected && <Detail match={selected} onClose={closeDetail} />}
    </div>
  );
}
