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

// in-play chance: from 0:0 it equals the pre-match chance; a decided state gives 1 or 0; leading helps
{ const M = {k: .085, legs: 3, sets: {R1: 3, F: 7}};
  for (const [fa, fb] of [[95, 88], [88, 95], [90, 90]]) assert.ok(Math.abs(W.liveP(fa, fb, 'R1', M, [0, 0], [0, 0]) - W.matchP(fa, fb, 'R1', M)) < 1e-12, 'live from 0:0');
  assert.ok(W.liveP(90, 90, 'R1', M, [2, 2], [3, 0]) === 1 && W.liveP(90, 90, 'R1', M, [2, 2], [0, 3]) === 0, 'last set decided');
  assert.ok(W.liveP(90, 90, 'R1', M, [1, 0], [0, 0]) > .5 && W.liveP(90, 90, 'R1', M, [0, 1], [2, 0]) < .5, 'leading helps');
  assert.ok(Math.abs(W.liveP(90, 90, 'F', M, [3, 3], [1, 1]) - .5) < 1e-12, 'equal forms, equal score = 50%');
  console.log('liveP: ok'); }
