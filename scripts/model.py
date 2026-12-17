"""Win chances from player form (three-dart average): leg -> set -> match -> whole bracket.

Same maths as the page (docs/app.js). `python3 scripts/model.py` builds data/form.json and fits data/model.json.
"""
import json, math, re, sys
from math import comb
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import wiki

ROOT = Path(__file__).resolve().parent.parent
SETS_TO_WIN = {"R1": 3, "R2": 3, "R3": 4, "R4": 4, "QF": 5, "SF": 6, "F": 7}
LEGS_TO_WIN_SET = 3
# 2026 PDC events whose Wikipedia draws carry match averages (checked 16.12.2026; Matchplay and Euro Champs have none)
FORM_PAGES = ["2026_Players_Championship_Finals", "2026_Grand_Slam_of_Darts", "2026_UK_Open",
              "2026_World_Grand_Prix_(darts)", "2026_PDC_World_Darts_Championship"]


def first_to(n, p):
    """Chance to win n units before the opponent does, each unit won with p."""
    return sum(comb(n - 1 + j, j) * p ** n * (1 - p) ** j for j in range(n))


def match_p(fa, fb, rnd, k):
    # shortcut: no throw advantage and no two-clear-legs rule in the deciding set; both are symmetric enough here
    leg = 1 / (1 + math.exp(-k * (fa - fb)))
    return first_to(SETS_TO_WIN[rnd], first_to(LEGS_TO_WIN_SET, leg))


def form_of(s, n, prior, m):
    return (s + m * prior) / (n + m)


def reach(slots_form, matches, k, forced=None):
    """Probability that each first-round slot wins each round. matches: 127 dicts in tree order
    (round, i, winner 0/1/None, p ids). forced: {match_index: slot_id} for 'what if'. Returns {slot: [p_win_R1..p_win_F]}."""
    forced = forced or {}
    dist = [{s: 1.0} for s in range(128)]  # who stands in each position of the current round
    out = {s: [] for s in range(128)}
    idx = 0
    for r, rnd in enumerate(wiki.ROUNDS):
        nxt = []
        for i in range(len(dist) // 2):
            m, a, b = matches[idx], dist[2 * i], dist[2 * i + 1]
            win = {}
            fixed = forced.get(idx)
            if m["winner"] is not None and m["p"][m["winner"]] is not None:
                fixed = m["p"][m["winner"]]
            if fixed is not None:
                win = {fixed: 1.0}
            else:
                for x, px in a.items():
                    for y, py in b.items():
                        pxy = match_p(slots_form[x], slots_form[y], rnd, k)
                        win[x] = win.get(x, 0) + px * py * pxy
                        win[y] = win.get(y, 0) + px * py * (1 - pxy)
            nxt.append(win)
            idx += 1
        for s in out:
            out[s].append(next((w[s] for w in nxt if s in w), 0.0))
        dist = nxt
    return out


def form_sources():
    """{key: [name, sum, count]} over all match averages on FORM_PAGES, plus per-match averages for leave-one-out."""
    acc = {}
    for title in FORM_PAGES:
        raw = ROOT / "raw" / (re.sub(r"[^\w]", "_", title) + ".wiki")
        if not raw.exists():
            raw.write_text(wiki.fetch_title(title))
        for m in re.finditer(r"\{\{(?:#invoke:DartsRankings\|)?PDCFlagR?\|.*?\}\}", raw.read_text()):
            name, _, avg = wiki.pdcflag(m.group(0))
            if name and avg:
                e = acc.setdefault(wiki.key(name), [name, 0.0, 0])
                e[1] += avg; e[2] += 1
    return acc


def calibrate(acc, games):
    """Grid search k, prior, m on played World Championship matches, each judged with its own averages left out."""
    best = None
    # prior and m stay in a sane range: the fit keeps pushing them to the edge (unknown players lose a lot),
    # but at 82/5 it is within ~1 log-likelihood point of the edge values (checked 16.12.2026)
    for k in [x / 1000 for x in range(20, 201, 5)]:
        for prior in range(82, 89):
            for m in (1, 2, 3, 4, 5):
                ll = 0.0
                for g in games:
                    f = []
                    for j in (0, 1):
                        _, s, n = acc.get(g["k"][j], ["", 0.0, 0])
                        own = g["avg"][j] if g["own"] else 0  # remove this match's own average when it is in the pool
                        f.append(form_of(s - (own or 0), n - (1 if own else 0), prior, m))
                    p = match_p(f[0], f[1], g["round"], k)
                    ll += math.log(max(1e-9, p if g["winner"] == 0 else 1 - p))
                if best is None or ll > best[0]:
                    best = (ll, k, prior, m)
    return {"k": best[1], "prior": best[2], "m": best[3], "loglik": round(best[0], 2), "games": len(games)}


def games_of(data, in_pool):
    out = []
    for g in data["matches"]:
        if g["winner"] is None or None in g["p"]:
            continue
        out.append({"k": [wiki.key(n) for n in g["p"]], "avg": g["avg"], "round": g["round"],
                    "winner": g["winner"], "own": in_pool})
    return out


if __name__ == "__main__":
    acc = form_sources()
    (ROOT / "data" / "form.json").write_text(json.dumps(acc, ensure_ascii=False, indent=0))
    wc26 = json.loads((ROOT / "data" / "wc2026.json").read_text())
    wc27 = json.loads((ROOT / "data" / "wc2027.json").read_text())
    games = games_of(wc26, True) + games_of(wc27, False)
    fit = calibrate(acc, games)
    # self-check: chances are symmetric and a much stronger player is a clear favourite
    assert abs(match_p(95, 90, "R1", fit["k"]) + match_p(90, 95, "R1", fit["k"]) - 1) < 1e-9
    assert match_p(100, 85, "F", fit["k"]) > 0.9
    (ROOT / "data" / "model.json").write_text(json.dumps(fit, indent=1))
    print(json.dumps(fit))
