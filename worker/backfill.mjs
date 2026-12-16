// One-off: finished World Championship matches of past days, with statistics, into the Worker's KV; from 16.12 the Worker
// collects every day itself. Paced at 10 API calls a minute, so with the Worker's 7 the plan's limit of 20 holds.
//   node worker/backfill.mjs 2026-12-11 2026-12-15
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { LEAGUE, API, slimDone, slimStats } from './live.mjs';
const KEY = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/^DATASPORTSAPI_KEY=(.+)$/m)?.[1].trim();
const NS = '65fc642e8c6641239b0ad2b2a3264ab6'; // KV namespace LIVE, as in wrangler.toml
const kv = (...a) => execFileSync('npx', ['wrangler@4', 'kv', 'key', ...a, '--namespace-id', NS, '--remote'],
  { cwd: path.dirname(new URL(import.meta.url).pathname), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(p) {
  await sleep(6000);
  const r = await fetch(API + p, { headers: { Authorization: 'Bearer ' + KEY } });
  if (!r.ok) throw new Error(p + ' ' + r.status);
  return r.json();
}
const [from, to] = process.argv.slice(2);
if (!KEY || !from || !to) throw new Error('usage: node worker/backfill.mjs FROM TO (dates), key in .env');
const have = new Set(JSON.parse(kv('get', 'live')).done?.map(d => d.id) || []);
const add = [];
for (let d = new Date(from + 'T00:00:00Z'); d <= new Date(to + 'T00:00:00Z'); d = new Date(+d + 864e5))
  for (const fx of (await api(`fixtures?date=${d.toISOString().slice(0, 10)}&league=${LEAGUE}`)).data || [])
    if (fx.status?.type === 'finished' && !have.has(fx.id)) add.push(slimDone(fx));
for (const e of add) try { e.stats = slimStats((await api(`fixtures/${e.id}/statistics`)).data); } catch (err) { console.warn(e.home, '–', e.away, err.message); }
const cur = JSON.parse(kv('get', 'live')); // read again just before writing, so the Worker's newest minute stays
const ids = new Set((cur.done || []).map(d => d.id));
cur.done = [...add.filter(e => !ids.has(e.id)), ...(cur.done || [])];
const tmp = path.join(os.tmpdir(), 'ms-darts-live.json');
fs.writeFileSync(tmp, JSON.stringify(cur));
kv('put', 'live', '--path', tmp);
console.log(`added ${add.length} matches, ${add.filter(e => e.stats).length} with statistics; done now ${cur.done.length}`);
