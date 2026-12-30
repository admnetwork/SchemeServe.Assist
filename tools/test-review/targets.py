#!/usr/bin/env python3
"""targets.py <analysis.json> [heuristic]
Finds the tests that a review must read first. With no heuristic, it prints the count for each one. With a name, it prints
each place. A place is a candidate, not a finding: read the test before you judge it."""
import json, os, re, subprocess, sys

APP = os.path.join(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip(), "ss-assist-app")
files = json.load(open(sys.argv[1]))
hits = {}

def hit(name, file, line, note=""):
    hits.setdefault(name, []).append(f"{file}:{line} {note}".rstrip())

for f in files:
    path = f["file"]
    text = open(os.path.join(APP, path)).read()
    line_of = lambda at: text.count("\n", 0, at) + 1
    # The names that the test imports from the product, not from test/ or a package.
    product = set()
    for names, source in re.findall(r"import (?!type)\{([^}]*)\} from \"(\.[^\"]+)\"", text):
        if "/test/" not in source:
            product |= {n.split(" as ")[-1].strip() for n in names.split(",") if n.strip() and not n.strip().startswith("type ")}
    calls = lambda code: {n for n in re.findall(r"\b([a-z]\w*)\(", code) if n in product}
    guarded = re.search(r"\.length\)\.(toBeGreaterThan|toBe\(|toEqual)|not\.toHaveLength\(0\)|not\.toEqual\(\[\]\)", text)
    for t in f["tests"]:
        if t["each"] and t["dyn"] and not guarded:
            hit("computed-table", path, t["l"], t["eachArg"][:80])
        for e in t["exps"]:
            if e["m"] in ("toBe", "toEqual", "toStrictEqual", "toMatchObject") and calls(e["margs"]) - calls(e["arg"]):
                hit("computed-expected", path, e["l"], f"{e['arg'][:60]} == {e['margs'][:60]}")
            if e["m"] in ("toBe", "toEqual") and re.fullmatch(r"[A-Z][A-Z0-9_]*(\.\w+)*", e["arg"]) and re.match(r"[\"`]", e["margs"]):
                hit("constant-copy", path, e["l"], e["arg"])
        if path.startswith("src/worker/prompts/") and t["exps"] and all(e["m"] in ("toContain", "toMatch") for e in t["exps"]):
            hit("prompt-sentence", path, t["l"], t["title"][:80])
    if not guarded:
        # A loop over a list in the test itself always runs. A loop over a result can run zero times.
        for m in re.finditer(r"(for \(const [^\n]* of ([^\n]*)\) (\{\s*)?expect\(|\.forEach\(\([^)]*\) => (\{\s*)?expect\()", text):
            if m[2] and re.match(r"\[|[A-Z][A-Z0-9_]*$", m[2]):
                continue
            hit("loop-no-count", path, line_of(m.start()), (m[2] or "forEach")[:80])
    for m in re.finditer(r"(performance|Date)\.now\(\) - \w+\)\.toBeLess", text):
        hit("wall-time", path, line_of(m.start()))
    for m in re.finditer(r"setTimeout\(\s*\w+\s*,\s*([1-9]\d{2,})\s*\)", text):
        hit("real-wait", path, line_of(m.start()), m[1] + " ms")
    for m in re.finditer(r"from \"[^\"]+\.css\?raw\"", text):
        hit("css-text", path, line_of(m.start()))
    for m in re.finditer(r"import\.meta\.glob[^(]*\(([^;]*?)\{ ?query: \"\?raw\"", text, re.S):
        if "**" in m[1] and "!" not in m[1]:
            hit("reads-test-files", path, line_of(m.start()), " ".join(m[1].split())[:80])
    if f["env"] == "jsdom" and not re.search(r"\brender\w*\(|document\b|window\b|screen\.|DOMParser|localStorage|sessionStorage", text):
        hit("jsdom-not-needed", path, 1)

if len(sys.argv) > 2:
    print("\n".join(hits.get(sys.argv[2], [])))
else:
    for name in sorted(hits, key=lambda n: -len(hits[n])):
        print(f"{len(hits[name]):5} places in {len({h.split(':')[0] for h in hits[name]}):3} files  {name}")
