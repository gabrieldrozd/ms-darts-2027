"""Try DataSportsAPI on the World Championship within the free trial (100 requests in total, never refilled).

Key: DATASPORTSAPI_KEY in the environment or in .env at the repo root (gitignored). Every answer is saved
to raw/api/ and counted; the script refuses to go past BUDGET.

  python3 scripts/api_probe.py find                 # league id of the PDC World Championship
  python3 scripts/api_probe.py day 2026-12-15 ID    # that day's fixtures of league ID
  python3 scripts/api_probe.py match FIXTURE_ID     # fixture, statistics and events (3 requests)
  python3 scripts/api_probe.py live                 # darts matches in play now
"""
import json, os, sys, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "raw" / "api"
BASE = "https://api.datasportsapi.com/v2/"
BUDGET = 90  # of the trial's 100, the rest kept for a retry


def key():
    k = os.environ.get("DATASPORTSAPI_KEY")
    env = ROOT / ".env"
    if not k and env.exists():
        k = next((l.split("=", 1)[1].strip() for l in env.read_text().splitlines() if l.startswith("DATASPORTSAPI_KEY=")), None)
    if not k:
        sys.exit("no key: put DATASPORTSAPI_KEY=... into .env at the repo root")
    return k


def used():
    log = OUT / "log.jsonl"
    return sum(1 for _ in log.open()) if log.exists() else 0


def get(path, **params):
    if used() >= BUDGET:
        sys.exit(f"budget of {BUDGET} requests used up")
    url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + key(), "User-Agent": "ms-darts-2027/0.1"})
    t = datetime.now(timezone.utc)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            status, body = r.status, json.load(r)
    except urllib.error.HTTPError as e:
        status, body = e.code, json.loads(e.read() or b"{}")
    OUT.mkdir(parents=True, exist_ok=True)
    name = t.strftime("%m%d-%H%M%S-") + path.replace("/", "_")
    (OUT / (name + ".json")).write_text(json.dumps(body, ensure_ascii=False, indent=1))
    with (OUT / "log.jsonl").open("a") as f:
        f.write(json.dumps({"t": t.isoformat(), "url": url, "status": status, "file": name}) + "\n")
    print(f"[{used()}/{BUDGET}] {status} {path} → raw/api/{name}.json")
    return body


def short(fx):
    h, a, s = fx.get("homeTeam", {}), fx.get("awayTeam", {}), fx.get("status", {})
    hs, as_ = fx.get("homeScore", {}), fx.get("awayScore", {})
    return f"{fx.get('id')}  {fx.get('startTime', '')[:16]}  {h.get('name')} {hs.get('current', '')}:{as_.get('current', '')} {a.get('name')}  [{s.get('type')}]"


if __name__ == "__main__":
    cmd, args = (sys.argv[1:2] or ["?"])[0], sys.argv[2:]
    if cmd == "find":
        for hit in get("search", q="PDC World Championship").get("data", []):
            print(hit.get("type"), hit.get("id"), hit.get("name"), (hit.get("category") or {}).get("name", ""))
    elif cmd == "day":
        for fx in get("fixtures", date=args[0], league=args[1]).get("data", []):
            print(short(fx))
    elif cmd == "match":
        get(f"fixtures/{args[0]}"), get(f"fixtures/{args[0]}/statistics"), get(f"fixtures/{args[0]}/events")
    elif cmd == "live":
        for fx in get("livescores", sport="darts").get("data", []):
            print(short(fx))
    else:
        print(__doc__)
