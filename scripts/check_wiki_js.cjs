// Self-check of docs/wiki.js: the browser parser must read the bracket exactly like scripts/wiki.py,
// and merge must rebuild a result taken out of data.json.
//   node scripts/check_wiki_js.cjs 2027 raw/wc2027.wiki [docs/data.json]
const assert = require('assert'), fs = require('fs'), {execFileSync} = require('child_process');
const W = require('../docs/wiki.js');
const [year, file, data] = process.argv.slice(2);
const wt = fs.readFileSync(file, 'utf8');

const py = JSON.parse(execFileSync('python3', ['scripts/wiki.py', year, file], {maxBuffer: 1 << 26}));
const js = W.parse(wt);
assert.deepStrictEqual(js.slots, py.slots.map(s => s.name), 'first-round names');
py.matches.forEach((m, i) => assert.deepStrictEqual(js.matches[i], {p: m.p, avg: m.avg, score: m.score, w: m.winner}, `match ${i}`));
assert.deepStrictEqual(js.schedule, py.schedule, 'schedule');
console.log(`parser: ${year} same as Python, ${js.matches.filter(m => m.w != null).length} results, ${js.schedule.length} scheduled`);

if (data) {
  const base = JSON.parse(fs.readFileSync(data, 'utf8'));
  const same = W.merge(base, js, 'x');
  assert.strictEqual(same.live, undefined, 'nothing new when data.json is current');
  assert.deepStrictEqual(same.matches, base.matches, 'schedule fields agree with data.json');
  assert.deepStrictEqual(same.rounds, base.rounds, 'round days agree with data.json');
  // take one decided first-round match out of data.json, as if GitHub had not seen it yet
  const idx = base.matches.findIndex((m, i) => i < 64 && m.w != null && m.avg.every(Boolean) && base.matches[64 + (i >> 1)].w == null);
  const orig = base.matches[idx], old = structuredClone(base), M = base.model;
  orig.p.forEach((x, j) => { const pl = old.players[x], sum = pl.form * (pl.n + M.m) - M.m * M.prior - orig.avg[j];
    pl.n -= 1; pl.form = (sum + M.m * M.prior) / (pl.n + M.m); });
  Object.assign(old.matches[idx], {w: null, score: [null, null], avg: [null, null]}); delete old.matches[idx].pre;
  old.matches[64 + (idx >> 1)].p[idx & 1] = null; old.decided -= 1;
  const D = W.merge(old, js, 'now');
  const g = D.matches[idx];
  assert.deepStrictEqual([g.w, g.score, g.avg], [orig.w, orig.score, orig.avg], 'result rebuilt');
  assert.strictEqual(D.matches[64 + (idx >> 1)].p[idx & 1], orig.p[orig.w], 'winner carried to the next round');
  assert.ok(Math.abs(g.pre - orig.pre) < 0.005, `pre ${g.pre} vs ${orig.pre}`);
  orig.p.forEach(x => assert.ok(Math.abs(D.players[x].form - base.players[x].form) < 0.02 && D.players[x].n === base.players[x].n, 'form rebuilt'));
  assert.strictEqual(D.decided, base.decided);
  console.log(`merge: match ${idx} rebuilt, pre ${g.pre} vs ${orig.pre}`);
}
