"""Parse a 'YYYY PDC World Darts Championship' Wikipedia page (wikitext) into tournament data."""
import json, re, sys, unicodedata, urllib.parse, urllib.request

UA = "ms-darts-2027/0.1 (personal bracket page)"
ROUNDS = ["R1", "R2", "R3", "R4", "QF", "SF", "F"]


def fetch_title(title):
    url = "https://en.wikipedia.org/w/index.php?" + urllib.parse.urlencode({"title": title, "action": "raw"})
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
        return r.read().decode("utf-8")


def fetch(year):
    return fetch_title(f"{year}_PDC_World_Darts_Championship")


def clean_name(s):
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", s)  # [[Link|Name]] -> Name
    s = re.sub(r"'''?", "", s)
    s = re.sub(r"<[^>]+>", "", s)
    return s.replace("&nbsp;", " ").strip()


def key(name):
    """Match names across the page: 'Sebastian Białecki' == 'Sebastian Bialecki', ’ == '."""
    s = unicodedata.normalize("NFKD", name or "").replace("’", "'").replace("ł", "l").replace("Ł", "L")
    return "".join(c for c in s if not unicodedata.combining(c)).lower().strip()


# shortcut: players the page lists without a country code; extend if the self-check names another one
EXTRA_COUNTRIES = {"jurjen van der velde": ("Jurjen van der Velde", "NED")}


def countries(wt):
    out = dict(EXTRA_COUNTRIES)
    for m in re.finditer(r"\{\{flagathlete\|(.+?)\|([A-Z]{3})\}\}", wt):
        name = clean_name(m.group(1))
        out[key(name)] = (name, m.group(2))
    return out


def pdcflag(cell):
    """{{PDCFlag|Name|avg=..}} or {{PDCFlag|txt=Name|flag=POL|avg=..}} -> (name, flag, avg)."""
    m = re.search(r"\{\{(?:#invoke:DartsRankings\|)?PDCFlagR?\|(.*?)\}\}", cell)  # PDCFlagR: the left player in group tables
    if not m:  # irregular form: {{flagicon|IRL}} [[Name]]
        f = re.search(r"\{\{flagicon\|([A-Z]{3})\}\}\s*(.+)", cell)
        return (clean_name(f.group(2)), f.group(1), None) if f else (None, None, None)
    name = flag = avg = None
    for i, part in enumerate(m.group(1).split("|")):
        k, _, v = part.partition("=")
        if _:
            v = v.strip()
            if k.strip() == "txt": name = v or None
            elif k.strip() == "flag": flag = v or None
            elif k.strip() == "avg": avg = float(v) if v else None
        elif i == 0 and part.strip():
            name = part.strip()
    return (clean_name(name) if name else None), flag, avg


def bracket_params(block):
    p = {}
    keys = list(re.finditer(r"\|\s*(RD\d)-(seed|team|score)0?(\d+)\s*=", block))
    for k, nxt in zip(keys, keys[1:] + [None]):
        val = block[k.end(): nxt.start() if nxt else len(block)].split("\n")[0]
        p[(k.group(1), k.group(2), int(k.group(3)))] = val.strip()
    return p


def blocks(wt, start):
    """Yield bracket template bodies that start with `start`, balanced on {{ }}."""
    i = 0
    while (i := wt.find(start, i)) != -1:
        depth, j = 0, i
        while j < len(wt):
            if wt.startswith("{{", j): depth += 1; j += 2
            elif wt.startswith("}}", j):
                depth -= 1; j += 2
                if depth == 0: break
            else: j += 1
        yield wt[i:j]
        i = j


def score(v):
    v = clean_name(v)
    return int(v) if v.isdigit() else None


def draw(wt):
    """Return slots (128 first-round entries in bracket order) and matches keyed by (round, index)."""
    secs = list(blocks(wt, "{{#invoke:bracket|16TeamBracket"))
    fin = next(b for b in blocks(wt, "{{") if re.match(r"\{\{(#invoke:bracket\|)?8TeamBracket", b))
    assert len(secs) == 8, f"expected 8 sections, got {len(secs)}"
    slots, entries = [], {}  # entries[(round, pos)] = (name, avg, score)
    for s, body in enumerate(secs):
        p = bracket_params(body)
        for rd, rname in enumerate(ROUNDS[:4], 1):
            n = 16 >> (rd - 1)
            for t in range(1, n + 1):
                name, flag, avg = pdcflag(p.get((f"RD{rd}", "team", t), ""))
                pos = s * n + t - 1
                entries[(rname, pos)] = (name, avg, score(p.get((f"RD{rd}", "score", t), "")))
                if rd == 1:
                    seed = clean_name(p.get(("RD1", "seed", t), ""))
                    slots.append({"name": name, "flag": flag, "seed": int(seed) if seed.isdigit() else None,
                                  "q": seed == "Q"})
    p = bracket_params(fin)
    for rd, rname in enumerate(ROUNDS[4:], 1):
        for t in range(1, (8 >> (rd - 1)) + 1):
            name, flag, avg = pdcflag(p.get((f"RD{rd}", "team", t), ""))
            entries[(rname, t - 1)] = (name, avg, score(p.get((f"RD{rd}", "score", t), "")))
    matches = []
    for r, rname in enumerate(ROUNDS):
        for i in range(64 >> r):
            a, b = entries.get((rname, 2 * i), (None,) * 3), entries.get((rname, 2 * i + 1), (None,) * 3)
            win = None
            if a[2] is not None and b[2] is not None and a[2] != b[2]:
                win = 0 if a[2] > b[2] else 1
            matches.append({"round": rname, "i": i, "p": [a[0], b[0]], "avg": [a[1], b[1]],
                            "score": [a[2], b[2]], "winner": win})
    # a later round may spell a player differently (16.12: "Robert Owen" in 1/32, "Rob Owen" in 1/64): take the name from the
    # match that feeds the place when the surname fits exactly one of its two players
    for r in range(1, len(ROUNDS)):
        o, po = sum(64 >> k for k in range(r)), sum(64 >> k for k in range(r - 1))
        for i in range(64 >> r):
            for j in (0, 1):
                n, cands = matches[o + i]["p"][j], [c for c in matches[po + 2 * i + j]["p"] if c]
                if n and key(n) not in [key(c) for c in cands]:
                    same = [c for c in cands if key(c).split()[-1] == key(n).split()[-1]]
                    if len(same) == 1:
                        matches[o + i]["p"][j] = same[0]
    return slots, matches


def schedule(wt):
    out, day, session, rnd, order = [], None, None, None, 0
    sec = wt[wt.find("==Schedule=="):wt.find("==Draw==")]
    for line in sec.split("\n"):
        if m := re.search(r"\|title=\w+, (\d{1,2} \w+ \d{4})\}\}", line):
            day = m.group(1)
        elif m := re.search(r"\|\+.*?(\d{2}:\d{2})", line):
            session, order = m.group(1), 0
        elif m := re.match(r"\|\s*'''(\d+)'''\s*\|\|(.*)", line):
            cells = [c.strip() for c in m.group(2).split("||")]
            if cells and (r := re.match(r'(?:rowspan="\d+"\s*\|\s*)?(\d|QF|SF|F)$', cells[0])):
                rnd = r.group(1) if r.group(1) in ("QF", "SF", "F") else "R" + r.group(1)
                cells = cells[1:]  # round cell appears on the first row of a table
            if len(cells) < 3:
                continue

            def pl(c):
                avg = re.search(r"(\d{2,3}\.\d{2})\s*$", clean_name(c))
                name = clean_name(re.sub(r"\s*\d{2,3}\.\d{2}\s*$", "", c))
                return (name or None), (float(avg.group(1)) if avg else None)

            (n1, a1), (n2, a2) = pl(cells[0]), pl(cells[2])
            sc = re.search(r"dart score\|(\d+)\|(\d+)", cells[1])
            sets = [tuple(map(int, x)) for x in re.findall(r"dart score\|(\d+)\|(\d+)", " ".join(cells[3:]))]
            order += 1
            out.append({"no": int(m.group(1)), "round": rnd, "day": day, "gmt": session, "order": order,
                        "p": [n1, n2], "avg": [a1, a2],
                        "score": [int(sc.group(1)), int(sc.group(2))] if sc else None, "sets": sets})
    return out


def parse(wt):
    slots, matches = draw(wt)
    ctry = countries(wt)
    for s in slots:
        name, code = ctry.get(key(s["name"]), (s["name"], None))
        s["country"] = s.pop("flag") or code
        s["display"] = name  # spelling with diacritics from the qualifier list
    return {"slots": slots, "matches": matches, "schedule": schedule(wt)}


def selfcheck(d, need_countries=True):
    names = [s["name"] for s in d["slots"]]
    assert len(names) == 128 and len(set(names)) == 128 and all(names), "128 unique first-round players"
    assert len(d["matches"]) == 127, "127 matches in the tree"
    missing = [s["name"] for s in d["slots"] if not s["country"]]
    assert not need_countries or not missing, f"no country for {missing}"
    assert sum(1 for s in d["slots"] if s["seed"]) == 32, "32 seeds"
    for m in d["matches"]:  # a winner must appear in the next round
        if m["winner"] is not None and m["round"] != "F":
            r = ROUNDS.index(m["round"]) + 1
            nxt = d["matches"][sum(64 >> k for k in range(r)) + m["i"] // 2]
            assert nxt["p"][m["i"] % 2] in (m["p"][m["winner"]], None), f"winner not carried: {m}"


if __name__ == "__main__":
    year = sys.argv[1]
    src = open(sys.argv[2]).read() if len(sys.argv) > 2 else fetch(year)
    data = parse(src)
    selfcheck(data, need_countries=year != "2026")
    json.dump(data, sys.stdout, ensure_ascii=False, indent=1)
