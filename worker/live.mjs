// Live darts scores and match statistics for the page. The DataSportsAPI key stays here (a Worker secret).
// Only the scheduled run asks the API, once a minute (crons in wrangler.toml): one live-score call plus one statistics call per
// live World Championship match for at most MAX_MATCHES of them, one call for the day's fixtures and one statistics call for a
// finished match that has none yet, so at most 7 calls a minute against the plan's limit of 20, whatever the number of viewers.
// Viewers read the last result from KV; every run writes it, so `t` is the time of the last check
// (the crons give 900 runs a day, under the free plan's 1000 KV writes a day).
export const LEAGUE = 195852; // PDC World Championship in DataSportsAPI
const MAX_MATCHES = 4; // matches that get statistics; every live match gets its score
export const API = 'https://api.datasportsapi.com/v2/';

const slim = fx => ({
  id: fx.id, home: fx.home?.name, away: fx.away?.name,
  sets: [fx.homeScore?.current ?? 0, fx.awayScore?.current ?? 0],
  legs: [fx.homeScore?.periods || {}, fx.awayScore?.periods || {}], // legs won in each set: {period1: 3, period2: 1, ...}
  point: [fx.homeScore?.point ?? null, fx.awayScore?.point ?? null], // points still needed in the current leg
  serving: fx.serving ?? null, // 'home' | 'away': who is at the board
});
const STATS = ['threeDartAverage', 'thrown180', 'thrownOver140', 'thrownOver100', 'highestCheckout', 'checkoutsOver100', 'checkouts'];
export const slimStats = d => { // {key: [home, away]}; checkouts as [[hits, attempts], [hits, attempts]]
  const out = {};
  for (const g of d?.periods?.find(p => p.period === 'all')?.groups || []) for (const it of g.items || [])
    if (STATS.includes(it.key)) out[it.key] = it.kind === 'ratio' ? [[it.home?.value, it.home?.total], [it.away?.value, it.away?.total]] : [it.home?.value, it.away?.value];
  return out;
};

// a finished match: the final score lets the page fill the bracket before Wikipedia does; kept for the whole tournament
export const slimDone = fx => ({ id: fx.id, home: fx.home?.name, away: fx.away?.name, end: fx.endTime,
  sets: [fx.homeScore?.current ?? 0, fx.awayScore?.current ?? 0], legs: [fx.homeScore?.periods || {}, fx.awayScore?.periods || {}], stats: null });

async function api(env, path) {
  const r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + env.DATASPORTSAPI_KEY } });
  if (!r.ok) throw new Error('api ' + r.status);
  return r.json();
}

async function finished(env, now, done) {
  try {
    const have = new Set(done.map(d => d.id));
    // matches of earlier days, written once by worker/backfill.mjs under their own key: this run never writes it, so a stale
    // read of `live` (KV shows a write elsewhere only after up to a minute) cannot drop them
    for (const d of JSON.parse((await env.LIVE.get('old')) || '[]')) if (!have.has(d.id)) { done.push(d); have.add(d.id); }
    const day = new Date(now - 3 * 3600e3).toISOString().slice(0, 10); // the evening session ends after midnight UTC
    for (const fx of (await api(env, `fixtures?date=${day}&league=${LEAGUE}`)).data || [])
      if (fx.status?.type === 'finished' && !have.has(fx.id)) done.push(slimDone(fx));
    const todo = done.find(d => !d.stats); // one statistics call a run; a failed one is tried again next minute
    if (todo) try { todo.stats = slimStats((await api(env, `fixtures/${todo.id}/statistics`)).data); } catch { /* next run */ }
  } catch { /* keep what we had; the live scores still count */ }
  return done;
}

export async function refresh(env, now = Date.now()) {
  const prev = JSON.parse((await env.LIVE.get('live')) || 'null');
  let body;
  try {
    const live = (await api(env, 'livescores?sport=darts')).data || [];
    const matches = live.filter(fx => fx.league?.id === LEAGUE).map(slim);
    for (const [i, m] of matches.entries()) {
      if (i < MAX_MATCHES) try { m.stats = slimStats((await api(env, `fixtures/${m.id}/statistics`)).data); } catch { m.stats = null; }
      delete m.id;
    }
    body = { t: new Date(now).toISOString(), matches, done: await finished(env, now, prev?.done || []) };
  } catch (e) {
    body = { ...(prev || { t: null, matches: [] }), error: String(e.message || e) };
  }
  await env.LIVE.put('live', JSON.stringify(body));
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
