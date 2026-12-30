#!/usr/bin/env python3
"""Lists the checks that never ran, from the output of idle.config.mjs. Usage: idle.py <IDLE_OUT file>"""
import json, pathlib, sys
rows = [json.loads(line) for line in open(sys.argv[1])]
app = pathlib.Path(__file__).resolve().parents[2] / "ss-assist-app"
def source(place):
    file, line, _ = place.rsplit(":", 2)
    return (app / file).read_text().split("\n")[int(line) - 1].strip()[:150]
loops = {k: v for r in rows for k, v in r["loops"].items()}
known = {(kind, place) for r in rows for kind, place in r["known"]}
hits = {h for r in rows for h in r["hits"]}
print(len(rows), "test files,", sum(k == "expect" for k, _ in known), "expects,", sum(k == "loop" for k, _ in known), "loops")
def show(title, places):
    print(f"\n{title}: {len(places)}")
    for p in sorted(places): print(" ", p, "|", source(p))
show("loops that had no item each time", [k for k, v in loops.items() if v["empty"] == v["runs"]])
show("loops that had no item some of the time", [k for k, v in loops.items() if 0 < v["empty"] < v["runs"]])
show("expects that never ran", [p for k, p in known if k == "expect" and p not in hits])
