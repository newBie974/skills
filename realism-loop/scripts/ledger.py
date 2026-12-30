#!/usr/bin/env python3
"""ledger.py — the memory of a realism loop: defects with an identity, who owns them, and when to stop.

A critic always fills its list: in the project this comes from, round 1 returned 47 defects and round 2
returned 45, with 12 grave ones each time, although the picture had clearly improved. Counting what
critics find never ends a loop. Following each defect by its id, from "reported" to "seen fixed on the
before/after pair", does. This tool keeps that record and applies the stop rules the same way every round.

  python3 ledger.py init --bar "no first-glance defect on the must views" --rounds 3 --owners realism/owners.json
  python3 ledger.py owners --root .                 check the ownership map: no file claimed twice
  python3 ledger.py add sheets/r1-*.md              take in critique sheets (their fenced json block) or .json files
  python3 ledger.py plan --top 6                    ranked work list per owner, light first
  python3 ledger.py request --from buildings --to ground --text "flatten the ground under each footprint"
  python3 ledger.py resolve Q1 --status done --note "seen on pair street-eye"
  python3 ledger.py verdict verdicts-r1.json        what the verifier saw on the before/after pairs
  python3 ledger.py stop                            continue, or stop and why (exit code says which)
  python3 ledger.py status --md                     the report, ready to paste

The ledger is one JSON file (default realism/ledger.json). Python 3 standard library only.
Exit codes of "stop": 0 continue, 10 bar reached, 11 budget spent, 12 dry round, 13 repair first.
Other commands: 0 done, 1 refused (the message says why), 2 bad usage.
"""
import argparse
import fnmatch
import glob
import json
import os
import re
import sys

# What breaks the illusion first, in the order two rounds of independent critics ranked it in the
# reference project (see REFERENCE.md, section 2). The order is a default, not a law: edit it for your scene.
CATEGORIES = ["bug", "light", "ground", "scale", "contact", "silhouette", "place", "material", "repetition", "seam", "lod"]
VERDICTS = {"fixed", "partly", "not-fixed", "not-reproduced", "overcorrected", "regressed", "wontfix"}
CLOSED = {"fixed", "not-reproduced", "wontfix"}
ORCH = "orchestrator"


def die(msg, code=1):
    print(f"ledger.py: {msg}", file=sys.stderr)
    sys.exit(code)


def load(path):
    if not os.path.isfile(path):
        die(f"no ledger at {path}: run 'init' first (or pass --ledger)")
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(path, led):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(led, f, indent=1, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)


def read_owners(path):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    owners = data.get("owners")
    if not isinstance(owners, list) or not owners:
        die(f"{path}: expected {{\"owners\": [{{\"key\": ..., \"files\": [...]}}], \"shared\": [...]}}")
    keys = [o.get("key") for o in owners]
    if any(not isinstance(k, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]*", k) for k in keys):
        die(f"{path}: every owner needs a lowercase \"key\" (letters, digits, dash)")
    if len(set(keys)) != len(keys) or ORCH in keys:
        die(f"{path}: owner keys must be unique and '{ORCH}' is reserved")
    for o in owners:
        if not isinstance(o.get("files"), list) or not o["files"]:
            die(f"{path}: owner '{o['key']}' needs a non-empty \"files\" list (paths or globs)")
        bad = [c for c in o.get("categories", []) if c not in CATEGORIES]
        if bad:
            die(f"{path}: owner '{o['key']}' lists unknown categories {bad}; known: {', '.join(CATEGORIES)}")
    return {"owners": owners, "shared": data.get("shared", [])}


def owner_keys(led):
    return [o["key"] for o in led["owners"]]


def owner_order(led):
    """Owners flagged "first" (light and tone mapping: every colour is judged through them) work before the others."""
    first = [o["key"] for o in led["owners"] if o.get("first")]
    return first + [k for k in owner_keys(led) if k not in first]


def route(led, owner, category):
    keys = owner_keys(led)
    if owner in keys:
        return owner, None
    for o in led["owners"]:
        if category in o.get("categories", []):
            return o["key"], f"owner '{owner}' unknown: routed to '{o['key']}' by category '{category}'"
    return ORCH, f"owner '{owner}' unknown and no owner declares category '{category}': left to the {ORCH}"


def rank_key(led, d):
    """Severity first, then what kills realism first, then how many viewpoints show it."""
    spread = len({x["view"] for x in led["defects"] if x["status"] == "open" and x["owner"] == d["owner"] and x["category"] == d["category"]})
    must = 1 if d["view"] in led.get("must_views", []) else 0
    return (-d["severity"], -must, CATEGORIES.index(d["category"]), -len(d["critics"]), -spread, d["id"])


def extract_json(path):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if path.lower().endswith(".json"):
        return json.loads(text)
    blocks = re.findall(r"```json\s*\n(.*?)\n```", text, flags=re.S)
    if not blocks:
        die(f"{path}: no fenced ```json block (the last section of the critique sheet)")
    try:
        return json.loads(blocks[-1])
    except json.JSONDecodeError as e:
        die(f"{path}: the json block does not parse: {e}")


# ------------------------------------------------------------------ commands
def cmd_init(a):
    if os.path.exists(a.ledger) and not a.force:
        die(f"{a.ledger} exists; a ledger is the memory of the loop, do not restart it lightly (--force to overwrite)")
    if a.rounds < 1:
        die("--rounds must be at least 1", 2)
    own = read_owners(a.owners)
    must = []
    if a.views:
        with open(a.views, encoding="utf-8") as f:
            must = [v["name"] for v in json.load(f) if v.get("must")]
    led = {"bar": a.bar, "max_rounds": a.rounds, "round": 1, "phase": "critique",
           "budget": {"triangles": a.budget_triangles, "calls": a.budget_calls, "fps_min": a.fps_min},
           "owners": own["owners"], "shared": own["shared"], "must_views": must,
           "defects": [], "requests": [], "rounds": []}
    save(a.ledger, led)
    print(f"ledger created: {a.ledger}")
    print(f"  bar: {a.bar}")
    print(f"  rounds: {a.rounds}   owners: {', '.join(owner_order(led))}   must views: {', '.join(must) or '(none flagged)'}")
    b = led["budget"]
    if b["triangles"] is None and b["calls"] is None:
        print("  WARN no geometry budget: every owner will add triangles and nobody owns the sum (--budget-triangles, --budget-calls)")


def cmd_owners(a):
    own = read_owners(a.owners) if a.owners else load(a.ledger)
    root = a.root
    files = []
    for base, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "dist", "build", "captures") and not d.startswith(".")]
        for n in names:
            files.append(os.path.relpath(os.path.join(base, n), root).replace(os.sep, "/"))
    claims, problems = {}, 0
    for o in own["owners"]:
        hits = set()
        for pat in o["files"]:
            m = {f for f in files if fnmatch.fnmatch(f, pat) or f == pat or f.startswith(pat.rstrip("/") + "/")}
            if not m:
                print(f"note  {o['key']}: '{pat}' matches no file yet (fine for files the owner will create)")
            hits |= m
        for f in hits:
            claims.setdefault(f, []).append(o["key"])
        print(f"{o['key']:<14} {len(hits)} file(s)" + ("   works first, alone" if o.get("first") else ""))
    for f, ks in sorted(claims.items()):
        if len(ks) > 1:
            problems += 1
            print(f"CLASH {f} is claimed by {' and '.join(ks)}: split the file or give it to one owner")
    shared = [f for f in files if any(fnmatch.fnmatch(f, p) or f == p for p in own.get("shared", []))]
    for f in shared:
        if f in claims:
            problems += 1
            print(f"CLASH {f} is both shared and owned by {claims[f][0]}")
    print(f"shared (only the {ORCH} edits them): {', '.join(sorted(shared)) or '(none listed)'}")
    if a.source:
        src = [f for f in files if any(fnmatch.fnmatch(f, p) for p in a.source)]
        orphans = [f for f in src if f not in claims and f not in shared]
        if orphans:
            print(f"UNOWNED {len(orphans)} file(s) match --source and belong to nobody: " + ", ".join(orphans[:12]) + (" ..." if len(orphans) > 12 else ""))
            print("        a defect in an unowned file has no one to fix it: give each to an owner or list it as shared")
    print("ownership map: " + ("OK, no file claimed twice" if not problems else f"{problems} clash(es)"))
    sys.exit(1 if problems else 0)


def cmd_add(a):
    led = load(a.ledger)
    if led["phase"] not in ("critique", "fix"):
        die(f"round {led['round']} is waiting for its verdict; run 'verdict' and 'stop' before adding new critiques")
    rnd, added, merged, notes = led["round"], 0, 0, []
    paths = [p for pat in a.files for p in (sorted(glob.glob(pat)) or [pat])]
    for path in paths:
        if not os.path.isfile(path):
            die(f"no such file: {path}")
        data = extract_json(path)
        for sheet in (data if isinstance(data, list) else [data]):
            critic = str(sheet.get("critic", "?"))
            for d in sheet.get("defects", []):
                view = d.get("view") or sheet.get("view")
                cat, sev = d.get("category"), d.get("severity")
                if cat not in CATEGORIES:
                    die(f"{path}: category '{cat}' unknown; use one of: {', '.join(CATEGORIES)}")
                if sev not in (1, 2, 3):
                    die(f"{path}: severity must be 1, 2 or 3 (got {sev!r})")
                if not view or not d.get("what"):
                    die(f"{path}: each defect needs a 'view' (on it or on the sheet) and a 'what'")
                owner, note = route(led, str(d.get("owner", "?")), cat)
                if note:
                    notes.append(f"{view}/{cat}: {note}")
                alike = [x for x in led["defects"] if x["status"] == "open" and x["view"] == view and x["category"] == cat and x["owner"] == owner]
                if any(x["round"] == rnd and f"[{critic}] {d['what']}" in f"[{x['critics'][0]}] {x['what']}" for x in alike):
                    merged += 1                            # the same sheet taken in twice: nothing new
                    continue
                # one critic who lists two defects of one kind on one frame means two things: never merge those.
                # Merged: the same kind of defect on the same frame for the same owner, from another critic or from a later round.
                same = next((x for x in alike if not (x["round"] == rnd and critic in x["critics"])), None)
                if same:
                    if critic not in same["critics"]:
                        same["critics"].append(critic)
                    same["severity"] = max(same["severity"], sev)
                    if same["round"] == rnd:
                        same["what"] += f" / [{critic}] {d['what']}"
                    else:                                  # an open defect reported again in a later round keeps its id: that is how progress is counted
                        same["history"].append({"round": rnd, "verdict": "reported-again", "seen": "", "note": f"[{critic}] {d['what']}"})
                    merged += 1
                    continue
                n = 1 + sum(1 for x in led["defects"] if x["round"] == rnd)
                led["defects"].append({"id": f"R{rnd}-{n:02d}", "round": rnd, "view": view, "category": cat, "severity": sev,
                                       "what": d["what"], "why": d.get("why", ""), "reference": d.get("reference", ""),
                                       "owner": owner, "hint": d.get("hint", ""), "critics": [critic], "status": "open",
                                       "targeted": [], "history": []})
                added += 1
            for v in sheet.get("views", []) or ([{"view": sheet["view"], "verdict": sheet["verdict"]}] if sheet.get("view") and sheet.get("verdict") else []):
                led.setdefault("view_verdicts", {}).setdefault(str(rnd), {}).setdefault(v["view"], []).append(v["verdict"])
    led["phase"] = "fix"
    save(a.ledger, led)
    print(f"round {rnd}: {added} defect(s) added, {merged} merged with a defect already open")
    for n in notes:
        print("  ROUTE " + n)
    if not added and not merged:
        print("  nothing added: an empty critique is suspicious, check that the critic saw the captures")


def cmd_plan(a):
    led = load(a.ledger)
    rnd = led["round"]
    opened = [d for d in led["defects"] if d["status"] == "open"]
    if not opened:
        print(f"round {rnd}: no open defect. Run 'stop'.")
        return
    lines, dropped = [], 0
    for key in owner_order(led) + [ORCH]:
        mine = sorted([d for d in opened if d["owner"] == key], key=lambda d: rank_key(led, d))
        asks = [q for q in led["requests"] if q["to"] == key and q["status"] == "open"]
        if not mine and not asks:
            continue
        first = any(o["key"] == key and o.get("first") for o in led["owners"])
        files = next((", ".join(o["files"]) for o in led["owners"] if o["key"] == key), "shared files")
        lines.append(f"\n## {key}" + ("  (works first, alone: every colour is judged through this)" if first else "") + f"\nfiles: {files}")
        for i, d in enumerate(mine):
            take = a.top is None or i < a.top
            if take and rnd not in d["targeted"] and not a.dry:
                d["targeted"].append(rnd)
            if not take:
                dropped += 1
            past = [h["verdict"] for h in d["history"] if h["verdict"] != "reported-again"]
            back = f" (open since round {d['round']}: {past[-1]})" if past else ""
            lines.append(f"{'-' if take else '  later'} {d['id']} sev {d['severity']} {d['category']:<10} [{d['view']}] {d['what']}{back}"
                         + (f"\n    why: {d['why']}" if d["why"] and take else "") + (f"\n    hint: {d['hint']}" if d["hint"] and take else ""))
        for q in asks:
            lines.append(f"- {q['id']} request from {q['from']}: {q['text']}" + (f" (about {q['defect']})" if q.get("defect") else ""))
    print(f"# Round {rnd} work list — bar: {led['bar']}\n" + "\n".join(lines))
    if dropped:
        print(f"\n{dropped} lower-ranked defect(s) left for a later round (--top {a.top}); they stay open in the ledger.")
    if not a.dry:
        save(a.ledger, led)


def cmd_request(a):
    led = load(a.ledger)
    keys = owner_keys(led) + [ORCH]
    if a.to not in keys or getattr(a, "from") not in keys:
        die(f"--from and --to must be owner keys: {', '.join(keys)}. A request to a name that is not a key reaches nobody.")
    if a.defect and not any(d["id"] == a.defect for d in led["defects"]):
        die(f"no defect {a.defect}")
    q = {"id": f"Q{len(led['requests']) + 1}", "round": led["round"], "from": getattr(a, "from"), "to": a.to, "text": a.text, "defect": a.defect, "status": "open", "note": ""}
    led["requests"].append(q)
    save(a.ledger, led)
    print(f"{q['id']} recorded: {q['from']} -> {q['to']}: {q['text']}")


def cmd_resolve(a):
    led = load(a.ledger)
    q = next((q for q in led["requests"] if q["id"] == a.id), None)
    if not q:
        die(f"no request {a.id}")
    q["status"], q["note"] = a.status, a.note or ""
    save(a.ledger, led)
    print(f"{q['id']} {a.status}" + (f": {a.note}" if a.note else ""))


def cmd_verdict(a):
    led = load(a.ledger)
    rnd = led["round"]
    data = extract_json(a.file)
    by_id = {d["id"]: d for d in led["defects"]}
    counts = {}
    for v in data.get("verdicts", []):
        d = by_id.get(v.get("id"))
        if not d:
            die(f"{a.file}: no defect {v.get('id')} in the ledger")
        if v.get("verdict") not in VERDICTS:
            die(f"{a.file}: verdict for {v['id']} must be one of {', '.join(sorted(VERDICTS))}")
        if v["verdict"] in ("fixed", "partly") and not v.get("seen"):
            die(f"{a.file}: {v['id']} is '{v['verdict']}' with no 'seen' (the capture that shows it). Nothing is fixed until it is seen.")
        d["history"].append({"round": rnd, "verdict": v["verdict"], "seen": v.get("seen", ""), "note": v.get("note", "")})
        if "severity" in v:                             # what is left of a defect that stays open, e.g. a first-glance defect now "partly": 2
            if v["severity"] not in (1, 2, 3):
                die(f"{a.file}: severity for {v['id']} must be 1, 2 or 3 (got {v['severity']!r})")
            if v["severity"] != d["severity"]:
                d["history"][-1]["note"] = (d["history"][-1]["note"] + f" (severity {d['severity']} -> {v['severity']})").strip()
                d["severity"] = v["severity"]
        d["status"] = "closed" if v["verdict"] in CLOSED else "open"
        counts[v["verdict"]] = counts.get(v["verdict"], 0) + 1
    targeted = [d for d in led["defects"] if rnd in d["targeted"]]
    judged = {v["id"] for v in data.get("verdicts", [])}
    unjudged = [d["id"] for d in targeted if d["id"] not in judged]
    for d in targeted:
        if d["id"] in unjudged:                         # a missing verdict is "not verified", never "fixed"
            d["history"].append({"round": rnd, "verdict": "not-fixed", "seen": "", "note": "no verdict from the verifier"})
    tids = {d["id"] for d in targeted}                  # the stop rules count targeted defects only: a verdict given
    tcounts = {}                                        # in passing to a defect nobody worked on is recorded, not counted
    for v in data.get("verdicts", []):
        if v["id"] in tids:
            tcounts[v["verdict"]] = tcounts.get(v["verdict"], 0) + 1
    new = 0
    for nd in data.get("new_defects", []):
        if nd.get("category") not in CATEGORIES or nd.get("severity") not in (1, 2, 3) or not nd.get("view") or not nd.get("what"):
            die(f"{a.file}: each new defect needs view, category, severity 1-3 and what")
        owner, _ = route(led, str(nd.get("owner", "?")), nd["category"])
        n = 1 + sum(1 for x in led["defects"] if x["id"].startswith(f"R{rnd}v-"))
        led["defects"].append({"id": f"R{rnd}v-{n:02d}", "round": rnd, "view": nd["view"], "category": nd["category"], "severity": nd["severity"],
                               "what": nd["what"], "why": nd.get("why", ""), "reference": "", "owner": owner, "hint": nd.get("hint", ""),
                               "critics": ["verifier"], "status": "open", "targeted": [], "history": []})
        new += 1
    m = data.get("measures", {})
    led["rounds"].append({"n": rnd, "targeted": [d["id"] for d in targeted], "counts": counts, "counts_targeted": tcounts, "unjudged": unjudged, "new_from_verifier": new,
                          "measures": m, "views": data.get("views", []), "bar_reached": bool(data.get("bar_reached")),
                          "not_verified": data.get("not_verified", []), "evidence": data.get("evidence", "")})
    led["phase"] = "verified"
    save(a.ledger, led)
    print(f"round {rnd} verdicts: " + (", ".join(f"{k} {n}" for k, n in sorted(counts.items())) or "none"))
    if unjudged:
        print(f"  {len(unjudged)} targeted defect(s) got no verdict and count as not fixed: {', '.join(unjudged)}")
    if new:
        print(f"  {new} new defect(s) introduced or uncovered by the fixes")


def decide(led):
    if not led["rounds"] or led["rounds"][-1]["n"] != led["round"]:
        return None, f"round {led['round']} has no verdict yet"
    r, b = led["rounds"][-1], led["budget"]
    m = r["measures"]
    guard = []
    if m.get("build_ok") is False:
        guard.append("the build fails")
    if m.get("tests_ok") is False:
        guard.append("the project's own checks fail")
    if m.get("errors"):
        guard.append(f"{m['errors']} page error(s)")
    if b.get("triangles") and m.get("triangles_max") and m["triangles_max"] > b["triangles"]:
        guard.append(f"{m['triangles_max']:,} triangles on the heaviest view, budget {int(b['triangles']):,}")
    if b.get("calls") and m.get("calls_max") and m["calls_max"] > b["calls"]:
        guard.append(f"{m['calls_max']} draw calls on the heaviest view, budget {int(b['calls'])}")
    if b.get("fps_min") and m.get("fps") is not None and m.get("fps_valid") and m["fps"] < b["fps_min"]:
        guard.append(f"{m['fps']} frames/s measured alone, floor {b['fps_min']}")
    opened = [d for d in led["defects"] if d["status"] == "open"]
    grave = [d for d in opened if d["severity"] == 3]
    last = r["n"] >= led["max_rounds"]
    if guard:
        return (13, "REPAIR FIRST: " + "; ".join(guard) + (". Rounds are spent: hand this to the human with the pair sheet." if last else ". The next round repairs this before any new realism work."))
    below = [v["view"] for v in r.get("views", []) if v.get("verdict") == "below" and v["view"] in led.get("must_views", [])]
    if not grave and not below and r["bar_reached"]:
        return 10, f"STOP, bar reached: no open first-glance defect, the verifier judges the must views at the bar. {len(opened)} finishing defect(s) stay listed."
    if last:
        return 11, f"STOP, budget spent ({led['max_rounds']} round(s)): {len(grave)} first-glance defect(s) and {len(opened) - len(grave)} lesser one(s) remain. Say so; do not call it done."
    n = len(r["targeted"])
    tc = r.get("counts_targeted", r["counts"])
    got = tc.get("fixed", 0) + 0.5 * tc.get("partly", 0)
    if n and got / n < 0.2:
        return 12, f"STOP, dry round: {got:g} of {n} targeted defects were seen fixed. Another identical round will not help: change the technique, the asset or the bar, with the human."
    if not n:
        return 12, "STOP, dry round: nothing was targeted."
    return 0, f"CONTINUE: {got:g} of {n} targeted defects seen fixed, {len(grave)} first-glance defect(s) still open, round {r['n']} of {led['max_rounds']}."


def cmd_stop(a):
    led = load(a.ledger)
    code, why = decide(led)
    if code is None:
        die(why)
    print(why)
    r = led["rounds"][-1]
    r["decision"] = why
    if code in (0, 13) and r["n"] < led["max_rounds"] and led["phase"] == "verified":
        led["round"] += 1
        led["phase"] = "critique"
        print(f"round {led['round']} is open: shoot, critique, 'add'.")
    save(a.ledger, led)
    sys.exit(code)


def cmd_status(a):
    led = load(a.ledger)
    opened = [d for d in led["defects"] if d["status"] == "open"]
    closed = [d for d in led["defects"] if d["status"] == "closed"]
    out = [f"# Realism loop — round {led['round']} of {led['max_rounds']} ({led['phase']})", f"Bar: {led['bar']}", ""]
    for r in led["rounds"]:
        m = r["measures"]
        num = ", ".join(f"{k} {v}" for k, v in m.items() if v is not None)
        tc = r.get("counts_targeted", r["counts"])
        extra = sum(r["counts"].values()) - sum(tc.values())
        out += [f"## Round {r['n']}", f"- targeted {len(r['targeted'])}: " + (", ".join(f"{k} {n}" for k, n in sorted(tc.items())) or "no verdict")
                + (f" (plus {extra} verdict(s) on defects that were not targeted)" if extra else ""),
                f"- new defects from the fixes: {r['new_from_verifier']}", f"- measures: {num or 'none'}",
                f"- evidence: {r.get('evidence') or '(none given)'}", f"- decision: {r.get('decision', '(run stop)')}"]
        if r.get("not_verified"):
            out.append("- not verified: " + "; ".join(r["not_verified"]))
        out.append("")
    out.append(f"## Still imperfect ({len(opened)} open)")
    for d in sorted(opened, key=lambda d: rank_key(led, d)):
        past = [h["verdict"] for h in d["history"] if h["verdict"] != "reported-again"]
        last = f" — last verdict: {past[-1]}" if past else ""
        out.append(f"- {d['id']} sev {d['severity']} {d['category']} [{d['view']}] ({d['owner']}) {d['what']}{last}")
    out += ["", f"## Seen fixed ({len(closed)})"]
    for d in closed:
        h = d["history"][-1]
        out.append(f"- {d['id']} {d['category']} [{d['view']}] {h['verdict']}" + (f", seen on {h['seen']}" if h.get("seen") else ""))
    asks = [q for q in led["requests"] if q["status"] == "open"]
    out += ["", f"## Requests between owners still open ({len(asks)})"] + [f"- {q['id']} {q['from']} -> {q['to']}: {q['text']}" for q in asks]
    if a.json:
        brief = lambda d: {k: d[k] for k in ("id", "view", "category", "severity", "what", "owner")}
        print(json.dumps({"round": led["round"], "phase": led["phase"], "bar": led["bar"], "budget": led["budget"], "open": len(opened),
                          "open_first_glance": sum(d["severity"] == 3 for d in opened), "closed": len(closed), "requests_open": len(asks),
                          "targeted": [brief(d) for d in led["defects"] if led["round"] in d["targeted"]],
                          "open_defects": [brief(d) for d in sorted(opened, key=lambda d: rank_key(led, d))],
                          "rounds": led["rounds"]}, indent=1, ensure_ascii=False))
    else:
        print("\n".join(out))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ledger", default="realism/ledger.json", help="ledger file (default realism/ledger.json)")
    sub = ap.add_subparsers(dest="cmd", metavar="command")
    p = sub.add_parser("init", help="create the ledger: the bar, the round budget, the owners")
    p.add_argument("--bar", required=True, help="the visual bar in one sentence, as agreed with the human")
    p.add_argument("--rounds", type=int, default=3, help="maximum number of rounds (default 3)")
    p.add_argument("--owners", required=True, help="ownership map (see assets/owners.example.json)")
    p.add_argument("--views", help="viewpoints file; views with \"must\": true are the ones the bar is judged on")
    p.add_argument("--budget-triangles", type=float, help="most triangles allowed on any view")
    p.add_argument("--budget-calls", type=float, help="most draw calls allowed on any view")
    p.add_argument("--fps-min", type=float, help="lowest frame rate accepted, measured alone on a calm machine")
    p.add_argument("--force", action="store_true", help="overwrite an existing ledger")
    p.set_defaults(fn=cmd_init)
    p = sub.add_parser("owners", help="check the ownership map against the files on disk")
    p.add_argument("--owners", help="ownership map to check (default: the one stored in the ledger)")
    p.add_argument("--root", default=".", help="project root (default .)")
    p.add_argument("--source", action="append", help="glob of files that must all have an owner or be shared, e.g. 'src/*.js' (repeatable)")
    p.set_defaults(fn=cmd_owners)
    p = sub.add_parser("add", help="take in critique sheets (.md with a json block) or .json files for the current round")
    p.add_argument("files", nargs="+")
    p.set_defaults(fn=cmd_add)
    p = sub.add_parser("plan", help="ranked work list per owner")
    p.add_argument("--top", type=int, help="target only the K highest-ranked defects per owner this round")
    p.add_argument("--dry", action="store_true", help="print without marking defects as targeted")
    p.set_defaults(fn=cmd_plan)
    p = sub.add_parser("request", help="record what one owner needs from another")
    p.add_argument("--from", required=True, dest="from", metavar="OWNER")
    p.add_argument("--to", required=True, metavar="OWNER")
    p.add_argument("--text", required=True)
    p.add_argument("--defect", help="id of the defect it serves")
    p.set_defaults(fn=cmd_request)
    p = sub.add_parser("resolve", help="close a request")
    p.add_argument("id")
    p.add_argument("--status", required=True, choices=["done", "declined"])
    p.add_argument("--note")
    p.set_defaults(fn=cmd_resolve)
    p = sub.add_parser("verdict", help="record what the verifier saw (json file, or .md with a json block)")
    p.add_argument("file")
    p.set_defaults(fn=cmd_verdict)
    p = sub.add_parser("stop", help="apply the stop rules to the last verified round")
    p.set_defaults(fn=cmd_stop)
    p = sub.add_parser("status", help="where the loop stands; --md is the report")
    p.add_argument("--md", action="store_true", help="markdown (the default output is already markdown)")
    p.add_argument("--json", action="store_true")
    p.set_defaults(fn=cmd_status)
    a = ap.parse_args()
    if not a.cmd:
        ap.print_help()
        sys.exit(2)
    a.fn(a)


if __name__ == "__main__":
    main()
