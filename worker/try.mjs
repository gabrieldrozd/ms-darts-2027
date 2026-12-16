// Run the Worker locally with the key from .env: node worker/try.mjs
import fs from 'node:fs';
import worker from './live.mjs';
const key = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/^DATASPORTSAPI_KEY=(.+)$/m)?.[1].trim();
if (!key) throw new Error('no DATASPORTSAPI_KEY in .env');
const r = await worker.fetch(new Request('https://x/live'), { DATASPORTSAPI_KEY: key });
console.log(r.status, r.headers.get('access-control-allow-origin'), await r.text());
const nf = await worker.fetch(new Request('https://x/other'), {});
console.log('other path:', nf.status);
