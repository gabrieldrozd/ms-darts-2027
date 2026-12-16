"""Build docs/data.json from the live Wikipedia page: draw, results, schedule, form and chances.

Run by GitHub Actions every few minutes. `python3 scripts/build.py [local.wiki]` uses a saved page instead.
"""
import json, sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import model, wiki

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data.json"
STATUS = ROOT / "docs" / "status.json"  # time of the last successful check; deployed, never committed
TOP = 16  # players kept in each history snapshot of title chances


def build(src):
    d = wiki.parse(src)
    wiki.selfcheck(d)
    fit = json.loads((ROOT / "data" / "model.json").read_text())
    pool = json.loads((ROOT / "data" / "form.json").read_text())
    k, prior, m = fit["k"], fit["prior"], fit["m"]

    ids = {wiki.key(s["name"]): i for i, s in enumerate(d["slots"])}
    sid = lambda name: ids.get(wiki.key(name)) if name else None

    # form: 2026 pool plus every average already thrown at this World Championship
    tot = {i: [pool.get(wiki.key(s["name"]), ["", 0.0, 0])[1], pool.get(wiki.key(s["name"]), ["", 0.0, 0])[2]]
           for i, s in enumerate(d["slots"])}
    for g in d["matches"]:
        for j in (0, 1):
            if (i := sid(g["p"][j])) is not None and g["avg"][j]:
                tot[i][0] += g["avg"][j]; tot[i][1] += 1
    form = {i: model.form_of(s, n, prior, m) for i, (s, n) in tot.items()}

    sched = {}
    for e in d["schedule"]:
        if all(e["p"]):
            sched[frozenset(wiki.key(n) for n in e["p"])] = e
    rounds = {}
    for e in d["schedule"]:
        r = rounds.setdefault(e["round"], {"days": [], "sessions": []})
        if e["day"] not in r["days"]:
            r["days"].append(e["day"])

    matches = []
    for g in d["matches"]:
        p = [sid(n) for n in g["p"]]
        e = sched.get(frozenset(wiki.key(n) for n in g["p"])) if all(g["p"]) else None
        row = {"r": g["round"], "p": p, "score": g["score"], "w": g["winner"], "avg": g["avg"]}
        if e:
            row.update({"no": e["no"], "day": e["day"], "gmt": e["gmt"], "order": e["order"], "sets": e["sets"]})
        if g["winner"] is not None and None not in p:  # chance before the match: its own averages left out
            f = [model.form_of(tot[x][0] - (g["avg"][j] or 0), tot[x][1] - (1 if g["avg"][j] else 0), prior, m)
                 for j, x in enumerate(p)]
            row["pre"] = round(model.match_p(f[0], f[1], g["round"], k), 4)
        matches.append(row)

    chances = model.reach(form, [{"winner": g["w"], "p": g["p"]} for g in matches], k)
    players = [{"name": s["display"], "country": s["country"], "seed": s["seed"], "q": s["q"],
                "form": round(form[i], 2), "n": tot[i][1]} for i, s in enumerate(d["slots"])]
    decided = sum(1 for g in matches if g["w"] is not None)
    return {
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "https://en.wikipedia.org/wiki/2027_PDC_World_Darts_Championship",
        "model": {"k": k, "prior": prior, "m": m, "sets": model.SETS_TO_WIN, "legs": model.LEGS_TO_WIN_SET},
        "players": players, "matches": matches, "rounds": rounds, "decided": decided,
        "title": {i: round(c[-1], 5) for i, c in chances.items()},
    }


def with_history(new):
    new = json.loads(json.dumps(new))  # tuples → lists, so it compares equal to the file read back
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    hist = old.get("history", [])
    if not hist or hist[-1]["decided"] != new["decided"]:
        top = sorted(new["title"].items(), key=lambda x: -x[1])[:TOP]
        hist.append({"t": new["updated"], "decided": new["decided"], "top": {str(i): p for i, p in top}})
    new["history"] = hist
    # unchanged results: keep the old timestamp so the file (and the deploy) only change when data does
    if old and old.get("model") == new["model"] and old.get("matches") == new["matches"]:
        return None
    return new


if __name__ == "__main__":
    src = Path(sys.argv[1]).read_text() if len(sys.argv) > 1 else wiki.fetch(2027)
    data = with_history(build(src))
    STATUS.write_text(json.dumps({"checked": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}))
    if data is None:
        print("no change")
    else:
        OUT.parent.mkdir(exist_ok=True)
        OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
        print(f"written: {data['decided']} decided, history {len(data['history'])}")
