// Results straight from Wikipedia, in the browser: the bracket part of scripts/wiki.py and the merge into data.json.
// Same rules as the Python parser; scripts/check_wiki_js.mjs checks both give the same matches.
const WikiDarts = (() => {
  const ROUNDS = ['R1', 'R2', 'R3', 'R4', 'QF', 'SF', 'F'];
  const off = r => { let o = 0; for (let k = 0; k < r; k++) o += 64 >> k; return o; };

  const cleanName = s => s.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/'''?/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
  const key = name => (name || '').normalize('NFKD').replace(/’/g, "'").replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/\p{M}/gu, '').toLowerCase().trim();

  function pdcflag(cell) { // -> [name, avg]
    const m = cell.match(/\{\{(?:#invoke:DartsRankings\|)?PDCFlag\|(.*?)\}\}/);
    if (!m) { const f = cell.match(/\{\{flagicon\|([A-Z]{3})\}\}\s*(.+)/); return f ? [cleanName(f[2]), null] : [null, null]; }
    let name = null, avg = null;
    m[1].split('|').forEach((part, i) => {
      const eq = part.indexOf('=');
      if (eq >= 0) {
        const k = part.slice(0, eq).trim(), v = part.slice(eq + 1).trim();
        if (k === 'txt') name = v || null; else if (k === 'avg') avg = v ? parseFloat(v) : null;
      } else if (i === 0 && part.trim()) name = part.trim();
    });
    return [name ? cleanName(name) : null, avg];
  }

  function bracketParams(block) {
    const p = new Map(), keys = [...block.matchAll(/\|\s*(RD\d)-(seed|team|score)0?(\d+)\s*=/g)];
    keys.forEach((k, n) => {
      const end = n + 1 < keys.length ? keys[n + 1].index : block.length;
      p.set(`${k[1]}-${k[2]}-${+k[3]}`, block.slice(k.index + k[0].length, end).split('\n')[0].trim());
    });
    return p;
  }

  function* blocks(wt, start) { // template bodies starting with `start`, balanced on {{ }}
    let i = 0;
    while ((i = wt.indexOf(start, i)) !== -1) {
      let depth = 0, j = i;
      while (j < wt.length) {
        if (wt.startsWith('{{', j)) { depth++; j += 2; }
        else if (wt.startsWith('}}', j)) { depth--; j += 2; if (depth === 0) break; }
        else j++;
      }
      yield wt.slice(i, j);
      i = j;
    }
  }

  const score = v => { v = cleanName(v || ''); return /^\d+$/.test(v) ? +v : null; };

  function parse(wt) { // -> {slots: 128 names, matches: 127 {p: [name, name], avg, score, w}}
    const secs = [...blocks(wt, '{{#invoke:bracket|16TeamBracket')];
    const fin = [...blocks(wt, '{{')].find(b => /^\{\{(#invoke:bracket\|)?8TeamBracket/.test(b));
    if (secs.length !== 8 || !fin) throw new Error(`bracket not found: ${secs.length} sections, final ${!!fin}`);
    const slots = [], entries = new Map();
    const put = (p, rd, rname, t, pos) => { const [name, avg] = pdcflag(p.get(`RD${rd}-team-${t}`) || ''); entries.set(rname + ':' + pos, [name, avg, score(p.get(`RD${rd}-score-${t}`))]); return name; };
    secs.forEach((body, s) => {
      const p = bracketParams(body);
      for (let rd = 1; rd <= 4; rd++) { const n = 16 >> (rd - 1); for (let t = 1; t <= n; t++) { const name = put(p, rd, ROUNDS[rd - 1], t, s * n + t - 1); if (rd === 1) slots.push(name); } }
    });
    const p = bracketParams(fin);
    for (let rd = 1; rd <= 3; rd++) for (let t = 1; t <= 8 >> (rd - 1); t++) put(p, rd, ROUNDS[rd + 3], t, t - 1);
    const matches = [];
    ROUNDS.forEach((rname, r) => { for (let i = 0; i < 64 >> r; i++) {
      const a = entries.get(rname + ':' + 2 * i) || [null, null, null], b = entries.get(rname + ':' + (2 * i + 1)) || [null, null, null];
      const w = a[2] != null && b[2] != null && a[2] !== b[2] ? (a[2] > b[2] ? 0 : 1) : null;
      matches.push({p: [a[0], b[0]], avg: [a[1], b[1]], score: [a[2], b[2]], w});
    } });
    // a later round may spell a player differently (16.12: "Robert Owen" in 1/32, "Rob Owen" in 1/64): take the name from the
    // match that feeds the place when the surname fits exactly one of its two players
    const last = n => key(n).split(/\s+/).pop();
    for (let r = 1; r < 7; r++) for (let i = 0; i < 64 >> r; i++) for (const j of [0, 1]) {
      const m = matches[off(r) + i], n = m.p[j], cands = matches[off(r - 1) + 2 * i + j].p.filter(Boolean);
      if (!n || cands.some(c => key(c) === key(n))) continue;
      const same = cands.filter(c => last(c) === last(n));
      if (same.length === 1) m.p[j] = same[0];
    }
    return {slots, matches, schedule: schedule(wt)};
  }

  function schedule(wt) { // the ==Schedule== tables: day, session (GMT), order, players, averages, score, legs per set
    const out = [], sec = wt.slice(wt.indexOf('==Schedule=='), wt.indexOf('==Draw=='));
    let day = null, session = null, rnd = null, order = 0, m;
    for (const line of sec.split('\n')) {
      if ((m = line.match(/\|title=\w+, (\d{1,2} \w+ \d{4})\}\}/))) day = m[1];
      else if ((m = line.match(/\|\+.*?(\d{2}:\d{2})/))) { session = m[1]; order = 0; }
      else if ((m = line.match(/^\|\s*'''(\d+)'''\s*\|\|(.*)/))) {
        let cells = m[2].split('||').map(c => c.trim()), r;
        if (cells.length && (r = cells[0].match(/^(?:rowspan="\d+"\s*\|\s*)?(\d|QF|SF|F)$/))) { rnd = /^\d$/.test(r[1]) ? 'R' + r[1] : r[1]; cells = cells.slice(1); }
        if (cells.length < 3) continue;
        const pl = c => { const a = cleanName(c).match(/(\d{2,3}\.\d{2})\s*$/); return [cleanName(c.replace(/\s*\d{2,3}\.\d{2}\s*$/, '')) || null, a ? parseFloat(a[1]) : null]; };
        const [[n1, a1], [n2, a2]] = [pl(cells[0]), pl(cells[2])], sc = cells[1].match(/dart score\|(\d+)\|(\d+)/);
        const sets = [...cells.slice(3).join(' ').matchAll(/dart score\|(\d+)\|(\d+)/g)].map(x => [+x[1], +x[2]]);
        order++;
        out.push({no: +m[1], round: rnd, day, gmt: session, order, p: [n1, n2], avg: [a1, a2], score: sc ? [+sc[1], +sc[2]] : null, sets});
      }
    }
    return out;
  }

  // chance that form a beats form b in round r (same maths as scripts/model.py)
  const binom = (n, k) => { let x = 1; for (let i = 1; i <= k; i++) x = x * (n - k + i) / i; return x; };
  const firstTo = (n, p) => { let s = 0; for (let j = 0; j < n; j++) s += binom(n - 1 + j, j) * p ** n * (1 - p) ** j; return s; };
  const matchP = (fa, fb, r, M) => firstTo(M.sets[r], firstTo(M.legs, 1 / (1 + Math.exp(-M.k * (fa - fb)))));
  // chance to win n first when a and b are already won (n won by either side = decided)
  const fromState = (n, a, b, p) => { if (a >= n) return 1; if (b >= n) return 0; let s = 0; for (let j = 0; j < n - b; j++) s += binom(n - a - 1 + j, j) * p ** (n - a) * (1 - p) ** j; return s; };
  // chance that form fa beats fb from the score in play: sets [a, b] and legs in the current set [c, d]
  // shortcut: the leg in progress counts like any other leg (from the forms); points left and who throws are not used, as in matchP
  const liveP = (fa, fb, r, M, [a, b], [c, d]) => {
    const leg = 1 / (1 + Math.exp(-M.k * (fa - fb))), set = firstTo(M.legs, leg), S = M.sets[r];
    const now = fromState(M.legs, c, d, leg);
    return now * fromState(S, a + 1, b, set) + (1 - now) * fromState(S, a, b + 1, set);
  };

  // one result into the draw: chance before the match, averages into each player's form, the winner into the next round
  function apply(D, idx, p, score, avg) {
    const g = D.matches[idx], M = D.model, w = score[0] > score[1] ? 0 : 1;
    let r = 0; while (idx >= off(r + 1)) r++;
    g.pre = Math.round(matchP(D.players[p[0]].form, D.players[p[1]].form, g.r, M) * 1e4) / 1e4;
    p.forEach((x, j) => { // the match's averages join each player's form, unless data.json counted them already
      const a = avg[j]; if (!a || (g.avg && g.avg[j])) return;
      const pl = D.players[x], sum = pl.form * (pl.n + M.m) - M.m * M.prior + a;
      pl.n += 1; pl.form = (sum + M.m * M.prior) / (pl.n + M.m);
    });
    Object.assign(g, {p, score, w, avg});
    if (r < 6) D.matches[off(r + 1) + ((idx - off(r)) >> 1)].p[(idx - off(r)) & 1] = p[w];
  }

  // data.json plus results Wikipedia has and data.json not yet; null when the page does not fit the draw
  function merge(base, wk, when) {
    if (wk.slots.length !== 128 || wk.slots.some((n, i) => key(n) !== key(base.players[i].name))) return null;
    const D = structuredClone(base), M = D.model, ids = new Map(D.players.map((p, i) => [key(p.name), i]));
    let added = 0;
    for (let r = 0; r < 7; r++) for (let i = 0; i < 64 >> r; i++) {
      const idx = off(r) + i, g = D.matches[idx], w = wk.matches[idx];
      if (g.w != null || w.w == null) continue;
      const p = w.p.map(n => ids.get(key(n)));
      if (p.some(x => x == null) || g.p.some((x, j) => x != null && x !== p[j])) continue;
      if (r > 0 && p.some((x, j) => { const c = D.matches[off(r - 1) + 2 * i + j]; return c.w == null || c.p[c.w] !== x; })) continue;
      apply(D, idx, p, w.score, w.avg);
      added++;
    }
    // schedule: day, session and legs per set for every match whose players are known (as scripts/build.py does)
    const sched = new Map(wk.schedule.filter(e => e.p[0] && e.p[1]).map(e => [e.p.map(key).sort().join('|'), e]));
    for (const g of D.matches) {
      if (g.p[0] == null || g.p[1] == null) continue;
      const e = sched.get(g.p.map(x => key(D.players[x].name)).sort().join('|'));
      if (e && (g.day !== e.day || g.gmt !== e.gmt || g.order !== e.order || JSON.stringify(g.sets) !== JSON.stringify(e.sets)))
        Object.assign(g, {no: e.no, day: e.day, gmt: e.gmt, order: e.order, sets: e.sets});
    }
    for (const e of wk.schedule) { const r = (D.rounds[e.round] ||= {days: [], sessions: []}); if (e.day && !r.days.includes(e.day)) r.days.push(e.day); }
    if (added) { D.decided += added; D.updated = when; D.live = added; }
    return D;
  }

  return {parse, merge, apply, key, matchP, liveP, off, ROUNDS};
})();
if (typeof module !== 'undefined') module.exports = WikiDarts;
