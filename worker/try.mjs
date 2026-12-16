// Run two scheduled refreshes locally with the key from .env and an in-memory KV, then serve /live from it:
//   node worker/try.mjs
import fs from 'node:fs';
import worker, { refresh } from './live.mjs';
const key = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/^DATASPORTSAPI_KEY=(.+)$/m)?.[1].trim();
if (!key) throw new Error('no DATASPORTSAPI_KEY in .env');
const store = new Map(), writes = [];
const env = { DATASPORTSAPI_KEY: key, LIVE: { get: async k => store.get(k) ?? null, put: async (k, v) => { writes.push(k); store.set(k, v); } } };
const t0 = Date.now();
await refresh(env, t0);
await refresh(env, t0 + 1000); // a second later the score is usually the same: no second write
const r = await worker.fetch(new Request('https://x/live'), env);
console.log(r.status, 'writes:', writes.length, (await r.text()).slice(0, 900));
console.log('other path:', (await worker.fetch(new Request('https://x/other'), env)).status);
