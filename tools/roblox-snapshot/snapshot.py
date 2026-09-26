#!/usr/bin/env python3
"""
roblox-snapshot - build REAL week-over-week Roblox CCU/visits history for a watchlist.

Phase-3 "remaining" piece for AI-Analyzes-Roblox-Trends: the public games API gives a
point-in-time snapshot only, so week-over-week GROWTH needs repeated snapshots over time.
Run this on a FIXED daily schedule (same UTC hour) to accumulate that history; the Trend
Scan / roblox-trend-researcher can then read REAL growth instead of tracker estimates.

stdlib only (urllib) - no pip install, safe on the Google Drive mount.

Usage:
  py snapshot.py snapshot                 # fetch now, append to history.csv, print summary + any growth
  py snapshot.py report                   # read history.csv, print WoW growth (no fetch)
  py snapshot.py report --days 7 --window 5 9
Options:
  --watchlist PATH   (default: watchlist.json next to this script)
  --history   PATH   (default: history.csv next to this script)

Data discipline (mirrors the skill's hardening):
  * `visits` is cumulative and time-of-day INDEPENDENT -> visits-growth is the robust WoW signal.
  * `playing` (live CCU) is a point-in-time read and time-of-day SENSITIVE -> only trust its
    week-over-week % when the two snapshots were taken at a similar UTC hour (hour-gap small).
"""
import argparse
import csv
import json
import os
import sys
from datetime import datetime, timezone
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_WATCHLIST = os.path.join(HERE, "watchlist.json")
DEFAULT_HISTORY = os.path.join(HERE, "history.csv")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) roblox-snapshot/1.0 (+AI-Analyzes-Roblox-Trends)"
FIELDS = ["timestamp_utc", "universeId", "name", "playing", "visits", "favoritedCount", "created", "genre"]


def fetch_json(url, timeout=30):
    req = Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def resolve_universe(place_id):
    url = "https://apis.roblox.com/universes/v1/places/%s/universe" % place_id
    return fetch_json(url).get("universeId")


def fetch_games(universe_ids):
    """Batch-fetch stats. Returns {universeId: gameObj}. Chunks of 50 per the API limit."""
    out = {}
    for i in range(0, len(universe_ids), 50):
        chunk = universe_ids[i:i + 50]
        url = "https://games.roblox.com/v1/games?universeIds=" + ",".join(str(u) for u in chunk)
        for g in fetch_json(url).get("data", []):
            out[g["id"]] = g
    return out


def load_watchlist(path):
    with open(path, encoding="utf-8") as f:
        wl = json.load(f)
    return wl.get("games", []) if isinstance(wl, dict) else wl


def cmd_snapshot(args):
    games = load_watchlist(args.watchlist)
    resolved = []  # (universeId, fallback_name)
    for g in games:
        uid, name = g.get("universeId"), g.get("name", "")
        if not uid and g.get("placeId"):
            try:
                uid = resolve_universe(g["placeId"])
            except (URLError, HTTPError, ValueError) as e:
                print("  ! could not resolve placeId %s (%s): %s" % (g.get("placeId"), name, e))
                continue
        if uid:
            resolved.append((int(uid), name))
    if not resolved:
        print("No resolvable games in watchlist.")
        return 1

    uids = [u for u, _ in resolved]
    name_by_uid = {u: n for u, n in resolved}
    try:
        stats = fetch_games(uids)
    except (URLError, HTTPError, ValueError) as e:
        print("API fetch failed: %s" % e)
        return 2

    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = []
    for uid in uids:
        g = stats.get(uid)
        if not g:
            print("  ! no API data for universeId %s (%s)" % (uid, name_by_uid.get(uid)))
            continue
        rows.append({
            "timestamp_utc": ts,
            "universeId": uid,
            "name": g.get("name") or name_by_uid.get(uid, ""),
            "playing": int(g.get("playing") or 0),
            "visits": int(g.get("visits") or 0),
            "favoritedCount": int(g.get("favoritedCount") or 0),
            "created": g.get("created", ""),
            "genre": g.get("genre", ""),
        })

    write_header = not os.path.exists(args.history)
    with open(args.history, "a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        if write_header:
            w.writeheader()
        for r in rows:
            w.writerow(r)

    print("Snapshot %s - wrote %d rows to %s" % (ts, len(rows), args.history))
    print("%-34s%14s%16s" % ("GAME", "CCU(playing)", "VISITS"))
    for r in sorted(rows, key=lambda x: -x["playing"]):
        print("%-34s%14s%16s" % ((r["name"] or "")[:33], "{:,}".format(r["playing"]), "{:,}".format(r["visits"])))

    report(args.history, args.days, args.window, quiet_if_insufficient=True)
    return 0


def parse_ts(s):
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def read_history(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        raw = list(csv.DictReader(f))
    rows = []
    for i, r in enumerate(raw, start=2):  # +2: data starts on line 2 (header is line 1)
        try:  # skip-and-note malformed rows instead of aborting the whole report
            r["_ts"] = parse_ts(r["timestamp_utc"])
            r["universeId"] = int(r["universeId"])
        except (ValueError, TypeError, KeyError):
            print("  ! skipping malformed history row %d" % i)
            continue
        for k in ("playing", "visits", "favoritedCount"):
            try:
                r[k] = int(r[k])
            except (ValueError, TypeError):
                r[k] = None
        rows.append(r)
    return rows


def report(path, days=7, window=(5, 9), quiet_if_insufficient=False):
    rows = read_history(path)
    if not rows:
        print("No history yet.")
        return
    lo, hi = window
    by_uid = {}
    for r in rows:
        by_uid.setdefault(int(r["universeId"]), []).append(r)

    lines = []
    for uid, rs in by_uid.items():
        rs.sort(key=lambda x: x["_ts"])
        latest = rs[-1]
        latest_t = latest["_ts"].timestamp()
        cands = [r for r in rs[:-1] if lo * 86400 <= (latest_t - r["_ts"].timestamp()) <= hi * 86400]
        if not cands:
            continue
        prior = min(cands, key=lambda r: abs((latest_t - r["_ts"].timestamp()) - days * 86400))
        dt_days = (latest_t - prior["_ts"].timestamp()) / 86400.0
        hg = abs(latest["_ts"].hour - prior["_ts"].hour)
        hg = min(hg, 24 - hg)

        def pct(new, old):
            if new is None or old is None:      # missing data -> n/a (don't crash)
                return None
            if old == 0:                        # real 0 -> N is a breakout, not n/a
                return float("inf") if new > 0 else 0.0
            return (new - old) / old * 100.0

        lines.append((latest["name"], dt_days, hg, prior["playing"], latest["playing"],
                      pct(latest["playing"], prior["playing"]), pct(latest["visits"], prior["visits"])))

    if not lines:
        msg = ("(WoW growth available after ~%d-%d days of daily snapshots.)" % (lo, hi)
               if quiet_if_insufficient else
               "\nNot enough history for a ~%dd comparison yet (need snapshots %d-%d days apart). Keep running daily." % (days, lo, hi))
        print(msg)
        return

    def _i(v):  # crash-proof int formatter (a row may carry None)
        return "{:,}".format(v) if isinstance(v, int) else "n/a"

    def _p(v, dec):  # crash-proof pct formatter; inf -> a real 0->N breakout
        if v is None:
            return "n/a"
        if v == float("inf"):
            return "NEW"
        return ("%+." + str(dec) + "f") % v

    def _sortkey(x):  # sort by visits-growth desc; inf top, missing bottom
        v = x[6]
        return -1e18 if v is None else (1e18 if v == float("inf") else v)

    print("\n=== Week-over-week (~%dd) growth ===" % days)
    print("visits % is the robust signal (cumulative). CCU(playing) % is time-of-day sensitive - trust only when hourD is small.")
    print("%-30s%6s%6s%10s%10s%8s%9s" % ("GAME", "Ddays", "hourD", "CCU was", "CCU now", "CCU %", "visits %"))
    for name, dt, hg, was, now, cg, vg in sorted(lines, key=_sortkey, reverse=True):
        print("%-30s%6.1f%6d%10s%10s%8s%9s" % ((name or "")[:29], dt, hg,
              _i(was), _i(now), _p(cg, 1), _p(vg, 2)))


def main():
    # Game names carry emoji ("99 Nights in the Forest" + a flashlight). A redirected Windows stdout
    # (Task Scheduler, a pipe) defaults to cp1252 and would crash the summary print after
    # history.csv is already written. reconfigure() is Python 3.7+.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(description="Build real week-over-week Roblox CCU/visits history.")
    p.add_argument("cmd", choices=["snapshot", "report"])
    p.add_argument("--watchlist", default=DEFAULT_WATCHLIST)
    p.add_argument("--history", default=DEFAULT_HISTORY)
    p.add_argument("--days", type=int, default=7)
    p.add_argument("--window", type=int, nargs=2, default=[5, 9])
    a = p.parse_args()
    if a.cmd == "snapshot":
        return cmd_snapshot(a)
    report(a.history, a.days, a.window)
    return 0


if __name__ == "__main__":
    sys.exit(main() or 0)
