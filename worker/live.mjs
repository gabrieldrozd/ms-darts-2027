// Live darts scores for the page. The DataSportsAPI key stays here (a Worker secret); the API is asked at most once
// a minute per running copy of the Worker, whatever the number of viewers.
const LEAGUE = 195852; // PDC World Championship in DataSportsAPI
const TTL = 55_000;
let last = { t: 0, body: null };

const slim = fx => ({
  id: fx.id, home: fx.home?.name, away: fx.away?.name, start: fx.startTime, status: fx.status?.description,
  sets: [fx.homeScore?.current ?? 0, fx.awayScore?.current ?? 0],
  legs: [fx.homeScore?.periods || {}, fx.awayScore?.periods || {}], // legs won in each set: {period1: 3, period2: 1, ...}
  point: [fx.homeScore?.point ?? null, fx.awayScore?.point ?? null], // points still needed in the current leg
  serving: fx.serving ?? null, // 'home' | 'away': who is at the board
});

export default {
  async fetch(req, env) {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=30' };
    if (new URL(req.url).pathname !== '/live') return new Response('{"error":"not found"}', { status: 404, headers });
    if (!last.body || Date.now() - last.t > TTL) {
      const r = await fetch('https://api.datasportsapi.com/v2/livescores?sport=darts', { headers: { Authorization: 'Bearer ' + env.DATASPORTSAPI_KEY } });
      if (!r.ok) return new Response(JSON.stringify({ error: 'api ' + r.status, t: last.body?.t ?? null, matches: last.body?.matches ?? [] }), { status: 502, headers });
      const j = await r.json();
      last = { t: Date.now(), body: { t: new Date().toISOString(), matches: (j.data || []).filter(fx => fx.league?.id === LEAGUE).map(slim) } };
    }
    return new Response(JSON.stringify(last.body), { headers });
  },
};
