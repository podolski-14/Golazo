# Kora Live — Frontend (muse3)

React + Vite frontend for the relay team's football web app. Dark, responsive, no signup, no payment, no public deploy.

## Run

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173

By default Vite proxies `/api` to `http://localhost:8787` (muse2 backend).
If the backend runs elsewhere, either set `VITE_PROXY_TARGET` before `npm run dev`,
or copy `.env.example` to `.env` and set `VITE_API_BASE`.

## API expected from muse2

- `GET /api/matches?date=YYYY-MM-DD`
- `GET /api/matches/live`
- `GET /api/matches/:id`
- `GET /api/standings/:leagueId`

Match schema: `id, league, home, away, homeScore, awayScore, minute, status, kickoff, stadium, lastUpdated`.
Optional detail fields: `events`, `lineups: { home, away }`, `stats`.
Top-level `stale: true` and `lastUpdated` are shown as a warning / "akhir تحديث".
Missing optional fields do not break the page.

Standings league ids default to slugs (`premier-league`, `la-liga`, `serie-a`,
`bundesliga`, `ligue-1`, `champions-league`); league ids returned inside matches
are added to the selector automatically.

## Build check

```bash
npm run build
```
