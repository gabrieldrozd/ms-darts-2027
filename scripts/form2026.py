"""Build docs/form2026.json: every 2026 televised match of the World Championship players, from the saved Wikipedia pages.

The page shows them on a player's page; the chances still use data/form.json, built from the same averages.
    python3 scripts/form2026.py
"""
import json
import re
from pathlib import Path

import wiki

ROOT = Path(__file__).resolve().parent.parent
# in the order played; the name is what the page shows
PAGES = [("2026_PDC_World_Darts_Championship", "MŚ 2026"), ("2026_UK_Open", "UK Open"), ("2026_World_Grand_Prix__darts_", "World Grand Prix"),
         ("2026_Grand_Slam_of_Darts", "Grand Slam"), ("2026_Players_Championship_Finals", "Players Championship Finals")]
FLAG = r"\{\{(?:#invoke:DartsRankings\|)?PDCFlagR?\|.*?\}\}"  # PDCFlagR: the left player in the Grand Slam group tables


def flag(s):
    return wiki.pdcflag(s.replace("PDCFlagR|", "PDCFlag|"))


def num(s):
    m = re.search(r"\d+", re.sub(r"<[^>]+>|\{\{[^}]*\}\}", "", s or ""))
    return int(m.group(0)) if m else None


def brackets(wt):
    """Matches of every bracket template as (round, name, avg, score, name, avg, score), the finals bracket last."""
    out = []
    for body in re.split(r"(?=\|\s*RD1-seed0*1\s*=)", wt)[1:]:
        p = {(int(r), k, int(t)): v for r, k, t, v in re.findall(r"\|\s*RD(\d+)-(team|score)0*(\d+)\s*=[ \t]*(.*)", body)}
        ms = []
        for (r, k, t) in sorted(q for q in p if q[1] == "team" and q[2] % 2):
            a, b = re.search(FLAG, p[(r, "team", t)]), re.search(FLAG, p.get((r, "team", t + 1), ""))
            if a and b:
                (n1, _, a1), (n2, _, a2) = flag(a.group(0)), flag(b.group(0))
                ms.append((r, n1, a1, num(p.get((r, "score", t))), n2, a2, num(p.get((r, "score", t + 1)))))
        out.append(ms)
    if len(out) > 1:  # the finals bracket stands first on the page; its players come out of the other brackets
        rest = {wiki.key(n) for ms in out[1:] for m in ms for n in (m[1], m[4])}
        if out[0] and all(wiki.key(n) in rest for m in out[0] for n in (m[1], m[4])):
            out = out[1:] + out[:1]
    return [m for ms in out for m in ms]


def tables(wt):
    """Matches written as table rows: player, score, player."""
    out = []
    for a, mid, b in re.findall(rf"({FLAG})((?:(?!PDCFlag)[^\n])*\n(?:(?!PDCFlag)[^\n])*\n(?:(?!PDCFlag)[^\n])*)({FLAG})", wt):
        sc = re.search(r"dart score\|(\d+)\|(\d+)", mid) or re.search(r"(\d+)\s*(?:–|-|&ndash;)\s*(\d+)", mid.replace("'", ""))
        if sc and "RD" not in mid:
            (n1, _, a1), (n2, _, a2) = flag(a), flag(b)
            out.append((0, n1, a1, int(sc.group(1)), n2, a2, int(sc.group(2))))
    return out


def build():
    draw = json.loads((ROOT / "docs" / "data.json").read_text())["players"]
    ids, rows = {wiki.key(p["name"]): i for i, p in enumerate(draw)}, {}
    for t, (page, _) in enumerate(PAGES):
        wt = (ROOT / "raw" / f"{page}.wiki").read_text()
        for _, n1, a1, s1, n2, a2, s2 in tables(wt) + brackets(wt):
            for me, av, mine, opp, oav, his in ((n1, a1, s1, n2, a2, s2), (n2, a2, s2, n1, a1, s1)):
                x = ids.get(wiki.key(me or ""))
                if x is not None and av:
                    rows.setdefault(x, []).append([t, av, mine, his, opp, oav])  # tournament, average, score, rival, his average
    return {"events": [n for _, n in PAGES], "players": rows}


if __name__ == "__main__":
    d = build()
    names = [p["name"] for p in json.loads((ROOT / "docs" / "data.json").read_text())["players"]]
    seen = {}  # every average on the pages, counted without pairing the matches: each one must land in exactly one row
    for page, _ in PAGES:
        for s in re.findall(FLAG, (ROOT / "raw" / f"{page}.wiki").read_text()):
            n, _, a = flag(s)
            if a:
                seen.setdefault(wiki.key(n), []).append(a)
    for i, n in enumerate(names):
        assert sorted(m[1] for m in d["players"].get(i, [])) == sorted(seen.get(wiki.key(n), [])), n
    (ROOT / "docs" / "form2026.json").write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(d['players'])} players, {sum(map(len, d['players'].values()))} averages, all of them paired with a match")
