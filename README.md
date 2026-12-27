# Kora Live — web app b7al SofaScore

Matchat, scores live (delay ~50 secondes b sabab cache), details (events / lineups / stats),
standings, recherche w favorites. Data: ESPN public JSON, bla API key, bla scraping dyal SofaScore.
Botola ma kaynach f had source daba.

## Kifax tkhaddemha (Windows)

1. Extract zip.
2. Double-click `START.bat` — ghadi y7al backend (port 8787) w frontend (port 5173).
   Awal marra ghadi ydir `npm install` f frontend bo7dou.
3. 7al http://localhost:5173

## Manuel

```bash
cd backend && node server.js          # http://localhost:8787, zero dependencies
cd frontend && npm install && npm run dev   # http://localhost:5173
```

Leagues: Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Champions League.

## v2
- Design jdid: league rail, logos dyal teams, standings b logos.
- Kol league katban dima; ila ma kayn ta match (winter break), kayban next matchday w bouton bach tmchi lih.
- Click 3la match kay7al Lineups lowel: pitch b formation + starting XI + substitutes.
- Tzadou Europa League w Championship.

## v4
- Botola scores: TheSportsDB `eventsday` kayt2akhar (match kayban NS bla natija),
  donc backend kayjib `eventsround` w kaykhalletou fou9 eventsday — natija w status
  l live kaybanou. Matchat na9sin men eventsday kaytzadou men round.
- Cache Botola 20s (kan 50s).
- SofaScore 3ndha Botola walakin API dyalha kayrja3 403 challenge; ma kandirouch bypass.

## v5
- Botola daba katji men LiveScore public JSON (bla key, bla challenge): daqiqa live (51'),
  events (goals + assists, cartons), stadium, w lineups/stats ila kaynin f source.
- Ila LiveScore ma jawbach, backend kayrja3 l TheSportsDB bo7dou (fallback).
- Classement Botola ba9i kayt7seb men TheSportsDB rounds.
- Note: LiveScore API machi officielle — ila bdlou format, khass ytbdl `lsLeagueMatches` / `lsMatchDetail`.

## v6 — design jdid
- Theme dark professionnel (Inter font), header sticky, LIVE pill, date bar b les jours.
- Cards dyal les compétitions b drapeaux, live rows b ligne 7mra, star favoris SVG.
- Fenêtre dyal match: hero b score kbir, Résumé (timeline home/away b icônes goals/cartons), Compositions (terrain), Statistiques (bars).
- Classement b zones (top 4 / relégation) w DB mlouna.
- Responsive: mobile kayban chips + bottom sheet.
- Refresh automatique chaque 30s.

## v7 — Golazo.ma
- Smiya jdida: Golazo.ma (golazo.ma ma 3endouch DNS f 27/12/2026, ghaliban mazal 7orr — t2akked 3nd registrar .ma).
- Logo SVG jdid (frontend/public/logo.svg) + favicon + title.
- Classement: kaybanou les équipes kamlin (16 Botola, 20 PL...), ma b9ach maqtou3 b scroll.

## v8 — classement live
- /api/standings/:id kayzid les matchs live "b7al ila salaw daba": J +1, G/N/P, DB w points, w kay3awed ytrteb (move ▲▼).
- Botola classement daba men LiveScore (kamel, 16 équipe); TheSportsDB ghir fallback.
- Frontend: classement kayt3awed kol 30s, lignes live mlounin b score (2-0) w +3.
- "Classement ▾" f kol compétition kay7el tableau kamel (J G N P DB Pts) f wast l page.
- Tab "Classement" f fenêtre dyal match, b les deux équipes highlighted.
