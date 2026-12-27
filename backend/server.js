import http from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const CACHE_MS = 50_000;
const BOTOLA_CACHE_MS = 20_000; // Botola live scores: refresh faster
const STANDINGS_CACHE_MS = 10 * 60_000;
const NEXT_CACHE_MS = 6 * 60 * 60_000;

const LEAGUES = [
  { id: 'premier-league', name: 'Premier League', country: 'England', code: 'eng.1' },
  { id: 'la-liga', name: 'La Liga', country: 'Spain', code: 'esp.1' },
  { id: 'serie-a', name: 'Serie A', country: 'Italy', code: 'ita.1' },
  { id: 'bundesliga', name: 'Bundesliga', country: 'Germany', code: 'ger.1' },
  { id: 'ligue-1', name: 'Ligue 1', country: 'France', code: 'fra.1' },
  { id: 'champions-league', name: 'Champions League', country: 'Europe', code: 'uefa.champions' },
  { id: 'europa-league', name: 'Europa League', country: 'Europe', code: 'uefa.europa' },
  { id: 'championship', name: 'Championship', country: 'England', code: 'eng.2' },
  // Botola: ESPN mar.1 returns 400, SofaScore/FotMob block with challenge.
  // TheSportsDB public test key works (eventsday/round full; table top-5 only,
  // so standings are computed from rounds).
  // v5: Botola matches/live minute/events/lineups/stats come from LiveScore's
  // public JSON (no key, no challenge). TheSportsDB stays as fallback + standings.
  { id: 'botola', name: 'Botola Pro', country: 'Morocco', source: 'thesportsdb', tsdbId: '4520',
    livescore: { ccd: 'morocco', scd: 'botola-pro' } },
];
const TSDB = 'https://www.thesportsdb.com/api/v1/json/123';
const leagueById = new Map(LEAGUES.map((l) => [l.id, l]));
const cache = new Map();

async function fetchJson(url, ttl = CACHE_MS) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return { data: hit.data, stale: false, at: hit.at };
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`source ${res.status}`);
    const data = await res.json();
    const at = Date.now();
    cache.set(url, { at, data });
    return { data, stale: false, at };
  } catch (err) {
    if (hit) return { data: hit.data, stale: true, at: hit.at };
    throw err;
  }
}

const scoreboardUrl = (league, yyyymmdd) =>
  `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.code}/scoreboard?dates=${yyyymmdd}`;

function statusOf(comp) {
  const state = comp?.status?.type?.state;
  if (state === 'in') return 'live';
  if (state === 'post') return 'finished';
  return 'scheduled';
}

function normalizeEvent(event, league, lastUpdated) {
  const comp = event?.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const home = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
  const away = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
  const status = statusOf(comp);
  const clock = comp?.status?.displayClock || '';
  const minute = status === 'live' ? Number(String(clock).match(/(\d+)/)?.[1]) || null : null;
  const team = (c) => ({
    name: c.team?.displayName || c.team?.name || '—',
    short: c.team?.shortDisplayName || c.team?.abbreviation || c.team?.displayName || '—',
    abbr: c.team?.abbreviation || null,
    logo: c.team?.logo || c.team?.logos?.[0]?.href || null,
    score: status === 'scheduled' || c.score === undefined ? null : Number(c.score),
    winner: Boolean(c.winner),
  });
  return {
    id: `${league.id}:${event.id}`,
    league: { id: league.id, name: league.name, country: league.country },
    leagueId: league.id,
    home: team(home),
    away: team(away),
    minute,
    clock: status === 'live' ? clock : null,
    statusDetail: comp?.status?.type?.shortDetail || null,
    status,
    kickoff: event.date || comp.date || null,
    stadium: comp.venue?.fullName || null,
    lastUpdated,
  };
}

function normalizeTsdb(e, league, lastUpdated) {
  const st = String(e.strStatus || 'NS');
  const status = st === 'FT' || st === 'AET' || st === 'PEN' ? 'finished'
    : ['NS', 'TBD', 'PST', 'CANC'].includes(st) ? 'scheduled' : 'live';
  const team = (side) => ({
    name: e[`str${side}Team`] || '—',
    short: e[`str${side}Team`] || '—',
    abbr: null,
    logo: e[`str${side}TeamBadge`] || null,
    score: status === 'scheduled' || e[`int${side}Score`] == null ? null : Number(e[`int${side}Score`]),
    winner: false,
  });
  const home = team('Home'); const away = team('Away');
  if (status === 'finished' && home.score != null && away.score != null) {
    home.winner = home.score > away.score; away.winner = away.score > home.score;
  }
  return {
    id: `${league.id}:${e.idEvent}`,
    league: { id: league.id, name: league.name, country: league.country },
    leagueId: league.id, home, away,
    minute: null, clock: status === 'live' ? st : null,
    statusDetail: e.intRound ? `Round ${e.intRound}` : st,
    status,
    kickoff: e.strTimestamp ? `${e.strTimestamp}Z` : null,
    stadium: e.strVenue || null, lastUpdated,
  };
}

// TheSportsDB eventsday lags badly for Botola (2026-12-27: Amal Tiznit-Raja
// showed NS/no score in eventsday while eventsround already had 1H 1-1, and a
// 4th match that day was missing from eventsday entirely). SofaScore has
// Botola but its public API returns 403 challenge to plain requests; we do
// not bypass that. So: merge eventsround over eventsday, preferring whichever
// copy is more advanced (live/finished status or a non-null score).
const tsdbRank = (e) => {
  const st = String(e?.strStatus || 'NS');
  const base = ['FT', 'AET', 'PEN'].includes(st) ? 4
    : ['2H', 'ET', 'BT', 'P'].includes(st) ? 3
    : ['HT'].includes(st) ? 2
    : ['1H'].includes(st) ? 1 : 0;
  return base * 10 + (e?.intHomeScore != null || e?.intAwayScore != null ? 5 : 0);
};
const tsdbSeason = (dateStr, sample) => sample?.strSeason || (() => {
  const d = new Date(`${dateStr}T12:00:00Z`); const y = d.getUTCFullYear();
  return d.getUTCMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
})();

async function tsdbRoundEvents(league, round, season, ttl = BOTOLA_CACHE_MS) {
  const { data } = await fetchJson(
    `${TSDB}/eventsround.php?id=${league.tsdbId}&r=${round}&s=${season}`, ttl);
  return data.events || [];
}

// Overlay the fresher round copy onto a day/lookup copy of the same event.
function mergeTsdb(dayEvent, roundEvent) {
  if (!roundEvent) return dayEvent;
  if (!dayEvent) return roundEvent;
  return tsdbRank(roundEvent) >= tsdbRank(dayEvent)
    ? { ...dayEvent, ...roundEvent } : { ...roundEvent, ...dayEvent };
}

// ---------- LiveScore (Botola) ----------
const LS = 'https://prod-public-api.livescore.com/v1/api/app';
const LS_IMG = 'https://lsm-static-prod.livescore.com/medium/';

// Casablanca UTC offset (hours) on a given date, so LiveScore's "day" matches ours.
function casaOffsetHours(dateStr) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Casablanca', hour: 'numeric', hourCycle: 'h23' }).formatToParts(d);
  const h = Number(parts.find((x) => x.type === 'hour').value);
  return h - 12;
}

// Esd = 20261227170000 in the requested offset -> ISO UTC
function lsKickoff(esd, offset) {
  const m = String(esd || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - offset * 3600_000;
  return new Date(t).toISOString();
}

function lsStatus(e) {
  const eps = String(e.Eps || '');
  if (e.Epr === 1 || /'$/.test(eps) || ['HT', 'ET', 'BT', 'Pen.'].includes(eps)) return 'live';
  if (e.Epr === 2 || ['FT', 'AET', 'AP'].includes(eps)) return 'finished';
  return 'scheduled';
}

function normalizeLs(e, league, offset, lastUpdated) {
  const status = lsStatus(e);
  const eps = String(e.Eps || '');
  const team = (t, sc) => ({
    id: t?.ID ? `ls${t.ID}` : null,
    name: t?.Nm || '—', short: t?.Nm || '—', abbr: t?.Abr || null,
    logo: t?.Img ? LS_IMG + t.Img : null,
    score: status === 'scheduled' || sc == null || sc === '' ? null : Number(sc),
    winner: false,
  });
  const home = team(e.T1?.[0], e.Tr1); const away = team(e.T2?.[0], e.Tr2);
  if (status === 'finished' && home.score != null && away.score != null) {
    home.winner = home.score > away.score; away.winner = away.score > home.score;
  }
  return {
    id: `${league.id}:ls${e.Eid}`,
    league: { id: league.id, name: league.name, country: league.country },
    leagueId: league.id, home, away,
    minute: status === 'live' ? Number(eps.match(/^(\d+)/)?.[1]) || null : null,
    clock: status === 'live' ? eps : null,
    statusDetail: status === 'scheduled' && eps !== 'NS' ? eps : (e.ErnInf ? `Round ${e.ErnInf}` : eps),
    status,
    kickoff: lsKickoff(e.Esd, offset),
    stadium: null, lastUpdated,
  };
}

async function lsLeagueMatches(league, date) {
  const offset = casaOffsetHours(date);
  const { data, stale, at } = await fetchJson(
    `${LS}/date/soccer/${date.replaceAll('-', '')}/${offset}?MD=1`, BOTOLA_CACHE_MS);
  const stages = (data.Stages || []).filter((st) =>
    st.Ccd === league.livescore.ccd && st.Scd === league.livescore.scd);
  const iso = new Date(at).toISOString();
  const matches = stages.flatMap((st) => st.Events || []).map((e) => normalizeLs(e, league, offset, iso));
  return { matches, stale, at };
}

const LS_INC = { 36: 'Goal', 37: 'Penalty goal', 38: 'Penalty missed', 39: 'Own goal', 43: 'Yellow card', 44: 'Red card', 45: 'Second yellow' };
const LS_STATS = [['Pss', 'Possession %'], ['Xg', 'xG'], ['Shon', 'Shots on target'], ['Shof', 'Shots off target'],
  ['Shbl', 'Blocked shots'], ['Cos', 'Corners'], ['Ofs', 'Offsides'], ['Fls', 'Fouls'], ['Ycs', 'Yellow cards'],
  ['Rcs', 'Red cards'], ['Crs', 'Crosses'], ['Ths', 'Throw-ins'], ['Gks', 'Goal kicks']];

async function lsMatchDetail(league, eid) {
  const q = `soccer/${encodeURIComponent(eid)}?locale=en`;
  const sb = await fetchJson(`${LS}/scoreboard/${q}`, BOTOLA_CACHE_MS);
  const e = sb.data;
  if (!e?.Eid) return null;
  const offset = 0; // scoreboard Esd is UTC
  const base = normalizeLs(e, league, offset, new Date(sb.at).toISOString());
  const opt = async (path) => { try { return (await fetchJson(`${LS}/${path}/${q}`, BOTOLA_CACHE_MS)).data || {}; } catch { return {}; } };
  const [inc, st, lu] = await Promise.all([opt('incidents'), opt('statistics'), opt('lineups')]);
  if (base.stadium == null && e.Venue?.Vnm) base.stadium = e.Venue.Vnm;

  const teamName = (nm) => (nm === 1 ? base.home.name : nm === 2 ? base.away.name : null);
  const events = [];
  for (const half of Object.keys(inc.Incs || {}).sort()) {
    for (const it of inc.Incs[half] || []) {
      const group = it.Incs?.length ? it.Incs : [it];
      const main = group.find((g) => LS_INC[g.IT]) || group[0];
      const assist = group.find((g) => g.IT === 63);
      if (!LS_INC[main.IT]) continue;
      const scoring = [36, 37, 39].includes(main.IT);
      events.push({
        id: `${main.ID || ''}-${main.Min}-${main.IT}-${events.length}`,
        minute: `${main.Min ?? ''}${main.MinEx ? `+${main.MinEx}` : ''}'`,
        type: LS_INC[main.IT],
        text: scoring && main.Sc ? `${main.Sc[0]}-${main.Sc[1]}${assist ? ` (assist ${assist.Pn})` : ''}` : null,
        player: main.Pn || null,
        team: teamName(main.Nm),
        scoring,
      });
    }
  }

  const stats = [];
  const sh = (st.Stat || []).find((x) => x.Tnb === 1); const sa = (st.Stat || []).find((x) => x.Tnb === 2);
  if (sh && sa) for (const [k, label] of LS_STATS) if (sh[k] != null && sa[k] != null) stats.push({ label, home: String(sh[k]), away: String(sa[k]) });

  const lineups = {};
  for (const side of lu.Lu || []) {
    const key = side.Tnb === 2 ? 'away' : 'home';
    const fp = (p) => String(p.Fp || '99:99').split(':').map(Number);
    const map = (p, starter) => ({
      name: p.Pn || [p.Fn, p.Ln].filter(Boolean).join(' ') || '—',
      number: p.Snu ?? null,
      position: p.Pos === 1 ? 'G' : (p.Pon || null),
      starter, formationPlace: 0,
    });
    const starters = (side.Ps || []).filter((p) => p.Fp && p.Pos !== 5 && p.Pos !== 10)
      .sort((a, b) => fp(a)[0] - fp(b)[0] || fp(a)[1] - fp(b)[1]).map((p) => map(p, true));
    const subs = (side.Ps || []).filter((p) => p.Pos === 5).map((p) => map(p, false));
    if (starters.length || subs.length) lineups[key] = { formation: side.Fo?.length ? side.Fo.join('-') : null, starters, subs };
  }
  return { ...base, events, lineups, stats, stale: sb.stale, lastUpdated: base.lastUpdated };
}

async function leagueMatches(league, date) {
  if (league.livescore) {
    try {
      const r = await lsLeagueMatches(league, date);
      if (r.matches.length) return r;
    } catch { /* fall back to TheSportsDB */ }
  }
  if (league.source === 'thesportsdb') {
    const { data, stale, at } = await fetchJson(
      `${TSDB}/eventsday.php?d=${date}&l=${league.tsdbId}`, BOTOLA_CACHE_MS);
    const dayEvents = data.events || [];
    const byId = new Map(dayEvents.map((e) => [String(e.idEvent), e]));
    // Rounds present that day; if eventsday is empty, we cannot know the
    // round, so nextMatchday scanning still relies on eventsday alone.
    const rounds = [...new Set(dayEvents.map((e) => e.intRound).filter(Boolean))];
    const season = tsdbSeason(date, dayEvents[0]);
    const roundEvents = (await Promise.all(rounds.map(async (r) => {
      try { return await tsdbRoundEvents(league, r, season); } catch { return []; }
    }))).flat();
    for (const re of roundEvents) {
      const id = String(re.idEvent);
      if (byId.has(id)) byId.set(id, mergeTsdb(byId.get(id), re));
      else if (re.dateEvent === date) byId.set(id, re); // missing from eventsday
    }
    const iso = new Date(at).toISOString();
    return { matches: [...byId.values()].map((e) => normalizeTsdb(e, league, iso)), stale, at };
  }
  const { data, stale, at } = await fetchJson(scoreboardUrl(league, date.replaceAll('-', '')));
  const iso = new Date(at).toISOString();
  return { matches: (data.events || []).map((e) => normalizeEvent(e, league, iso)), stale, at };
}

// For a league with no match on the chosen day (winter break etc.), find its
// next matchday so the UI can show it instead of silently hiding the league.
async function nextMatchday(league, fromDate) {
  const key = `next:${league.id}:${fromDate}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < NEXT_CACHE_MS) return hit.data;
  let result = null;
  for (let start = 1; start <= 45 && !result; start += 7) {
    const days = Array.from({ length: 7 }, (_, k) => {
      const d = new Date(`${fromDate}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + start + k);
      return d.toISOString().slice(0, 10);
    });
    const found = await Promise.all(days.map(async (iso) => {
      try {
        const r = await leagueMatches(league, iso);
        return r.matches.length ? { date: iso, count: r.matches.length } : null;
      } catch { return null; }
    }));
    result = found.find(Boolean) || null;
  }
  cache.set(key, { at: Date.now(), data: result });
  return result;
}

async function matchesForDate(date) {
  let stale = false;
  let lastAt = 0;
  const perLeague = await Promise.all(LEAGUES.map(async (league) => {
    try {
      const r = await leagueMatches(league, date);
      stale = stale || r.stale;
      lastAt = Math.max(lastAt, r.at);
      const next = r.matches.length ? null : await nextMatchday(league, date);
      return { league, matches: r.matches, next };
    } catch {
      return { league, matches: [], next: null, error: true };
    }
  }));
  const matches = perLeague.flatMap((p) => p.matches)
    .sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)));
  return {
    date,
    matches,
    leagues: perLeague.map((p) => ({
      id: p.league.id, name: p.league.name, country: p.league.country,
      count: p.matches.length, nextMatchday: p.next, error: Boolean(p.error),
    })),
    stale,
    lastUpdated: lastAt ? new Date(lastAt).toISOString() : new Date().toISOString(),
  };
}

async function matchDetail(id) {
  const [leagueId, eventId] = String(id).split(':');
  const league = leagueById.get(leagueId);
  if (!league || !eventId) return null;
  if (league.livescore && eventId.startsWith('ls')) return lsMatchDetail(league, eventId.slice(2));
  if (league.source === 'thesportsdb') {
    const { data, stale, at } = await fetchJson(
      `${TSDB}/lookupevent.php?id=${encodeURIComponent(eventId)}`, BOTOLA_CACHE_MS);
    let e = data.events?.[0];
    if (!e) return null;
    // lookupevent can lag like eventsday; overlay the round copy.
    if (e.intRound) {
      try {
        const roundEvents = await tsdbRoundEvents(league, e.intRound, tsdbSeason(e.dateEvent, e));
        e = mergeTsdb(e, roundEvents.find((r) => String(r.idEvent) === String(eventId)));
      } catch { /* keep lookup copy */ }
    }
    const base = normalizeTsdb(e, league, new Date(at).toISOString());
    let lineups = {};
    try {
      const lu = await fetchJson(`${TSDB}/lookuplineup.php?id=${encodeURIComponent(eventId)}`);
      const rows = lu.data.lineup || [];
      for (const side of ['home', 'away']) {
        const mine = rows.filter((r) => String(r.strHome || '').toLowerCase() === side
          || (side === 'home' ? r.idTeam === e.idHomeTeam : r.idTeam === e.idAwayTeam));
        if (mine.length) lineups[side] = {
          formation: mine[0].strFormation || null,
          starters: mine.filter((r) => r.strSubstitute !== 'Yes').map((r) => ({
            name: r.strPlayer || '—', number: r.intSquadNumber || null,
            position: r.strPosition || null, starter: true, formationPlace: 0,
          })),
          subs: mine.filter((r) => r.strSubstitute === 'Yes').map((r) => ({
            name: r.strPlayer || '—', number: r.intSquadNumber || null,
            position: r.strPosition || null, starter: false, formationPlace: 0,
          })),
        };
      }
    } catch { lineups = {}; }
    return { ...base, events: [], lineups, stats: [], stale, lastUpdated: base.lastUpdated };
  }
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.code}/summary?event=${encodeURIComponent(eventId)}`;
  const { data, stale, at } = await fetchJson(url);
  const lastUpdated = new Date(at).toISOString();
  const base = normalizeEvent({ ...(data.header || {}), id: eventId }, league, lastUpdated);

  const events = (data.keyEvents || []).map((e, i) => ({
    id: e.id || i,
    minute: e.clock?.displayValue || null,
    type: e.type?.text || e.text || 'Event',
    text: e.text || null,
    player: e.participants?.[0]?.athlete?.displayName || null,
    team: e.team?.displayName || null,
    scoring: Boolean(e.scoringPlay),
  }));

  const lineups = {};
  for (const roster of data.rosters || []) {
    const side = roster.homeAway === 'away' ? 'away' : 'home';
    const players = (roster.roster || []).map((p) => ({
      name: p.athlete?.displayName || p.athlete?.fullName || '—',
      number: p.jersey || null,
      position: p.position?.abbreviation || p.position?.name || null,
      starter: Boolean(p.starter),
      formationPlace: Number(p.formationPlace) || 0,
      subbedIn: Boolean(p.subbedIn),
      subbedOut: Boolean(p.subbedOut),
    }));
    lineups[side] = {
      formation: roster.formation || null,
      starters: players.filter((p) => p.starter).sort((a, b) => a.formationPlace - b.formationPlace),
      subs: players.filter((p) => !p.starter),
    };
  }

  const teams = data.boxscore?.teams || [];
  const homeStats = teams.find((t) => t.homeAway === 'home')?.statistics || teams[0]?.statistics || [];
  const awayStats = teams.find((t) => t.homeAway === 'away')?.statistics || teams[1]?.statistics || [];
  const awayByName = new Map(awayStats.map((s) => [s.name, s.displayValue]));
  const stats = homeStats
    .filter((s) => awayByName.has(s.name))
    .map((s) => ({ label: s.label || s.name, home: s.displayValue, away: awayByName.get(s.name) }));

  return { ...base, events, lineups, stats, stale, lastUpdated };
}

// Botola table from LiveScore (complete, updated after each match).
async function lsStandings(league) {
  const { data, stale, at } = await fetchJson(
    `${LS}/stage/soccer/${league.livescore.ccd}/${league.livescore.scd}/1?MD=1&locale=en`, 5 * 60_000);
  const st = (data.Stages || [])[0];
  const team = st?.LeagueTable?.L?.[0]?.Tables?.[0]?.team || [];
  if (!team.length) throw new Error('no table');
  const rows = team.map((r, i) => ({
    id: `ls${r.Tid}`, tid: `ls${r.Tid}`, position: r.rnk ?? i + 1, team: r.Tnm, short: r.Tnm,
    logo: r.Img ? LS_IMG + r.Img : null, played: r.pld, won: r.win, drawn: r.drw, lost: r.lst,
    gd: r.gd, points: r.pts, inLive: r.Ipr === 1, // Ipr=1: LiveScore already counts the live match
  }));
  return { league: { id: league.id, name: league.name }, standings: rows, stale, lastUpdated: new Date(at).toISOString() };
}

async function botolaStandings(league) {
  if (league.livescore) {
    try { return await lsStandings(league); } catch { /* fall back to TheSportsDB rounds */ }
  }
  const season = (() => { const d = new Date(); const y = d.getUTCFullYear();
    return d.getUTCMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`; })();
  const rounds = await Promise.all(Array.from({ length: 30 }, (_, i) => i + 1).map(async (r) => {
    try {
      const { data } = await fetchJson(`${TSDB}/eventsround.php?id=${league.tsdbId}&r=${r}&s=${season}`, STANDINGS_CACHE_MS);
      return data.events || [];
    } catch { return []; }
  }));
  const tab = new Map();
  for (const e of rounds.flat()) {
    if (e.strStatus !== 'FT' || e.intHomeScore == null || e.intAwayScore == null) continue;
    for (const [side, opp] of [['Home', 'Away'], ['Away', 'Home']]) {
      const name = e[`str${side}Team`];
      const row = tab.get(name) || { team: name, short: name, logo: e[`str${side}TeamBadge`] || null,
        played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 };
      const gf = Number(e[`int${side}Score`]); const ga = Number(e[`int${opp}Score`]);
      row.played += 1; row.gf += gf; row.ga += ga;
      if (gf > ga) { row.won += 1; row.points += 3; }
      else if (gf === ga) { row.drawn += 1; row.points += 1; }
      else row.lost += 1;
      tab.set(name, row);
    }
  }
  const rows = [...tab.values()]
    .sort((a, b) => b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.team.localeCompare(b.team))
    .map((r, i) => ({ id: r.team, position: i + 1, team: r.team, short: r.short, logo: r.logo,
      played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, gd: r.gf - r.ga, points: r.points }));
  return { league: { id: league.id, name: league.name }, standings: rows, stale: false, lastUpdated: new Date().toISOString() };
}

// ---------- live standings ----------
// Apply matches in progress to the table "as if they ended now":
// played +1, W/D/L, GD and points, then re-sort. Only LIVE matches are applied,
// because finished ones are already counted by the standings source.
const STOP = new Set(['us', 'fc', 'cf', 'sc', 'cs', 'ac', 'afc', 'club', 'de', 'du', 'el', 'al', 'the', 'city', 'united', 'utd', 'rs', 'ir', 'chabab', 'olympique']);
const normTokens = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
function findRow(rows, team) {
  if (team.id) { const byId = rows.find((r) => r.tid && r.tid === team.id); if (byId) return byId; }
  const names = [team.name, team.short].filter(Boolean).map((x) => x.toLowerCase());
  const exact = rows.find((r) => names.includes(String(r.team).toLowerCase()) || names.includes(String(r.short).toLowerCase()));
  if (exact) return exact;
  const want = normTokens(team.name);
  const key = want.filter((t) => !STOP.has(t));
  let best = null; let bestScore = 0;
  for (const r of rows) {
    const have = new Set([...normTokens(r.team), ...normTokens(r.short)]);
    const k = key.filter((t) => have.has(t)).length; // distinctive tokens shared
    const all = want.filter((t) => have.has(t)).length;
    const score = k * 10 + all;
    if (k > 0 && score > bestScore) { best = r; bestScore = score; }
  }
  return best;
}

async function liveStandings(leagueId) {
  const base = await standings(leagueId);
  if (!base) return null;
  const league = leagueById.get(leagueId);
  let live = [];
  try { live = (await leagueMatches(league, todayCasablanca())).matches.filter((m) => m.status === 'live'); } catch { live = []; }
  if (!live.length) return { ...base, live: false };
  const rows = base.standings.map((r) => ({ ...r, prevPosition: r.position }));
  for (const m of live) {
    const hs = m.home.score ?? 0; const as = m.away.score ?? 0;
    for (const [team, gf, ga] of [[m.home, hs, as], [m.away, as, hs]]) {
      const r = findRow(rows, team);
      if (!r || r.liveMatch) continue;
      const pts = gf > ga ? 3 : gf === ga ? 1 : 0;
      r.liveMatch = { id: m.id, score: `${hs}-${as}`, result: gf > ga ? 'W' : gf === ga ? 'D' : 'L', delta: pts, clock: m.clock };
      if (r.inLive) continue; // source already applied it
      r.played = (r.played ?? 0) + 1;
      if (gf > ga) r.won = (r.won ?? 0) + 1; else if (gf === ga) r.drawn = (r.drawn ?? 0) + 1; else r.lost = (r.lost ?? 0) + 1;
      r.gd = (r.gd ?? 0) + gf - ga;
      r.points = (r.points ?? 0) + pts;
      r.liveMatch = { id: m.id, score: `${hs}-${as}`, result: gf > ga ? 'W' : gf === ga ? 'D' : 'L', delta: pts, clock: m.clock };
    }
  }
  rows.sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || (b.gd ?? 0) - (a.gd ?? 0) || a.prevPosition - b.prevPosition);
  rows.forEach((r, i) => { r.position = i + 1; r.move = r.prevPosition - r.position; });
  return { ...base, standings: rows, live: true, lastUpdated: new Date().toISOString() };
}

async function standings(leagueId) {
  const league = leagueById.get(leagueId);
  if (!league) return null;
  if (league.source === 'thesportsdb') return botolaStandings(league);
  const url = `https://site.api.espn.com/apis/v2/sports/soccer/${league.code}/standings`;
  const { data, stale, at } = await fetchJson(url, STANDINGS_CACHE_MS);
  const entries =
    data.children?.[0]?.standings?.entries ||
    data.standings?.entries ||
    data.children?.flatMap((c) => c.standings?.entries || []) || [];
  const stat = (entry, names) => {
    const found = (entry.stats || []).find((s) => names.includes(s.name));
    return found ? Number(found.value ?? found.displayValue) : null;
  };
  const rows = entries.map((entry, i) => ({
    id: entry.team?.id || i,
    position: stat(entry, ['rank']) ?? i + 1,
    team: entry.team?.displayName || entry.team?.name || '—',
    short: entry.team?.shortDisplayName || entry.team?.abbreviation || entry.team?.displayName || '—',
    logo: entry.team?.logos?.[0]?.href || entry.team?.logo || null,
    played: stat(entry, ['gamesPlayed']),
    won: stat(entry, ['wins']),
    drawn: stat(entry, ['ties', 'draws']),
    lost: stat(entry, ['losses']),
    gd: stat(entry, ['pointDifferential']),
    points: stat(entry, ['points']),
  })).sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
  return { league: { id: league.id, name: league.name }, standings: rows, stale, lastUpdated: new Date(at).toISOString() };
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(body));
}

const todayCasablanca = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date());

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const path = decodeURIComponent(url.pathname);
    if (path === '/api/matches/live') {
      const result = await matchesForDate(todayCasablanca());
      return send(res, 200, { ...result, matches: result.matches.filter((m) => m.status === 'live') });
    }
    if (path === '/api/matches') {
      const date = url.searchParams.get('date') || todayCasablanca();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return send(res, 400, { error: 'date khasou ykoun YYYY-MM-DD' });
      return send(res, 200, await matchesForDate(date));
    }
    if (path.startsWith('/api/matches/')) {
      const detail = await matchDetail(path.slice('/api/matches/'.length));
      if (!detail) return send(res, 404, { error: 'match ma l9inahch' });
      return send(res, 200, detail);
    }
    if (path.startsWith('/api/standings/')) {
      const result = await liveStandings(path.slice('/api/standings/'.length));
      if (!result) return send(res, 404, { error: 'league ma l9inahach' });
      return send(res, 200, result);
    }
    if (path === '/api/health') return send(res, 200, { ok: true, version: 'v8', leagues: LEAGUES.map((l) => l.id) });
    return send(res, 404, { error: 'not found' });
  } catch (err) {
    return send(res, 502, { error: `source ma jawbatch: ${err.message}` });
  }
});

server.listen(PORT, () => console.log(`Golazo backend v8 khdam: http://localhost:${PORT}`));
