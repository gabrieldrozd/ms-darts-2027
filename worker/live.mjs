// Live darts scores and match statistics for the page. The DataSportsAPI key stays here (a Worker secret).
// Only the scheduled run asks the API, once a minute (crons in wrangler.toml): one live-score call plus one statistics call per
// live World Championship match, at most MAX_MATCHES, so at most 5 calls a minute against the plan's limit of 20, whatever
// the number of viewers. Viewers read the last result from KV.
const LEAGUE = 195852; // PDC World Championship in DataSportsAPI
const MAX_MATCHES = 4;
const HEARTBEAT = 15 * 60e3; // rewrite an unchanged result this often, so the page can tell a quiet spell from a stalled one
const API = 'https://api.datasportsapi.com/v2/';

const slim = fx => ({
  id: fx.id, home: fx.home?.name, away: fx.away?.name,
  sets: [fx.homeScore?.current ?? 0, fx.awayScore?.current ?? 0],
  legs: [fx.homeScore?.periods || {}, fx.awayScore?.periods || {}], // legs won in each set: {period1: 3, period2: 1, ...}
  point: [fx.homeScore?.point ?? null, fx.awayScore?.point ?? null], // points still needed in the current leg
  serving: fx.serving ?? null, // 'home' | 'away': who is at the board
});
const STATS = ['threeDartAverage', 'thrown180', 'thrownOver140', 'thrownOver100', 'highestCheckout', 'checkouts'];
const slimStats = d => { // {key: [home, away]}; checkouts as [[hits, attempts], [hits, attempts]]
  const out = {};
  for (const g of d?.periods?.find(p => p.period === 'all')?.groups || []) for (const it of g.items || [])
    if (STATS.includes(it.key)) out[it.key] = it.kind === 'ratio' ? [[it.home?.value, it.home?.total], [it.away?.value, it.away?.total]] : [it.home?.value, it.away?.value];
  return out;
};

async function api(env, path) {
  const r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + env.DATASPORTSAPI_KEY } });
  if (!r.ok) throw new Error('api ' + r.status);
  return r.json();
}

export async function refresh(env, now = Date.now()) {
  const prev = JSON.parse((await env.LIVE.get('live')) || 'null');
  let body;
  try {
    const live = (await api(env, 'livescores?sport=darts')).data || [];
    const matches = live.filter(fx => fx.league?.id === LEAGUE).slice(0, MAX_MATCHES).map(slim);
    for (const m of matches) {
      try { m.stats = slimStats((await api(env, `fixtures/${m.id}/statistics`)).data); } catch { m.stats = null; }
      delete m.id;
    }
    body = { t: new Date(now).toISOString(), matches };
  } catch (e) {
    body = { ...(prev || { t: null, matches: [] }), error: String(e.message || e) };
  }
  // KV allows 1000 writes a day on the free plan: write only on a change or on the heartbeat
  const same = prev && JSON.stringify(prev.matches) === JSON.stringify(body.matches) && prev.error === body.error;
  if (!same || now - Date.parse(prev.t || 0) > HEARTBEAT) await env.LIVE.put('live', JSON.stringify(body));
  return body;
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(refresh(env)); },
  async fetch(req, env) {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (new URL(req.url).pathname !== '/live') return new Response('{"error":"not found"}', { status: 404, headers });
    return new Response((await env.LIVE.get('live')) || '{"t":null,"matches":[]}', { headers });
  },
};
