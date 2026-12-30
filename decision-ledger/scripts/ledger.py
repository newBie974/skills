#!/usr/bin/env python3
"""Decision ledger: a plain Markdown file the agent and the human both edit.

  ledger.py init                       create DECISIONS.md if missing
  ledger.py add --decision "..." --chosen "..." [--status assumed] [--evidence "..."] [--undo "..."]
  ledger.py set D3 --status confirmed [--chosen "..."]
  ledger.py status [--strict]          print what is open; exit 3 if a line needs a human
  ledger.py permit --action "..." --scope "..."   record a standing permission the human gave
  ledger.py list                       print every decision

Options: --file PATH (default: DECISIONS.md in the current directory).
Exit codes: 0 ok, 2 usage or file error, 3 a decision needs a human
(with --strict, also when a decision is still only assumed).
Python 3 standard library only.
"""
import argparse, datetime, os, re, sys

STATUSES = ("assumed", "confirmed", "changed", "needs-human")
DEC_COLS = ["id", "decision", "chosen", "status", "evidence", "undo"]
PERM_COLS = ["id", "allowed action", "scope", "granted"]
TEMPLATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "DECISIONS.template.md")
FALLBACK = """# Decisions

The agent reads this file first on every run and writes here what it assumed or needs.
You can edit any line: set `status` to `confirmed` or `changed` and put what you want in
`chosen`. Answering in chat works too; the agent copies your answer here.

## Decisions

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|

## Standing permissions

Things the agent may do without asking again. Only the human adds lines here. A permission
covers exactly its scope, nothing next to it.

| id | allowed action | scope | granted |
|---|---|---|---|
"""


def die(msg, code=2):
    print("ledger: " + msg, file=sys.stderr)
    sys.exit(code)


def cell(text):
    """One table cell: single line, pipes escaped."""
    return re.sub(r"\s+", " ", str(text or "")).strip().replace("|", "\\|")


def split_row(line):
    parts = re.split(r"(?<!\\)\|", line.strip())
    if parts and parts[0].strip() == "":
        parts = parts[1:]
    if parts and parts[-1].strip() == "":
        parts = parts[:-1]
    return [p.strip().replace("\\|", "|") for p in parts]


def is_sep(line):
    return bool(re.match(r"^\s*\|?\s*:?-{3,}", line))


class Ledger:
    def __init__(self, path):
        self.path = path
        if not os.path.exists(path):
            die("no ledger at %s (run: ledger.py init)" % path)
        with open(path, encoding="utf-8") as f:
            self.lines = f.read().split("\n")

    def table(self, first_cols):
        """Return (header_index, rows) for the table whose header starts with first_cols.
        rows is a list of (line_index, cells)."""
        want = [c.lower() for c in first_cols]
        for i, line in enumerate(self.lines):
            if line.strip().startswith("|") and [c.lower() for c in split_row(line)][: len(want)] == want:
                rows, j = [], i + 1
                while j < len(self.lines) and self.lines[j].strip().startswith("|"):
                    if not is_sep(self.lines[j]):
                        rows.append((j, split_row(self.lines[j])))
                    j += 1
                return i, rows
        return None, []

    def decisions(self):
        _, rows = self.table(DEC_COLS[:2])
        out = []
        for idx, c in rows:
            c = (c + [""] * len(DEC_COLS))[: len(DEC_COLS)]
            out.append((idx, dict(zip(DEC_COLS, c))))
        return out

    def next_id(self, prefix, rows):
        n = 0
        for _, c in rows:
            m = re.match(prefix + r"(\d+)$", (c[0] if isinstance(c, list) else c.get("id", "")).strip())
            if m:
                n = max(n, int(m.group(1)))
        return "%s%d" % (prefix, n + 1)

    def append(self, first_cols, cells):
        head, rows = self.table(first_cols)
        if head is None:
            die("table '| %s |' not found in %s" % (" | ".join(first_cols), self.path))
        at = (rows[-1][0] if rows else head + 1) + 1
        self.lines.insert(at, "| " + " | ".join(cell(c) for c in cells) + " |")

    def save(self):
        with open(self.path, "w", encoding="utf-8") as f:
            f.write("\n".join(self.lines))


def cmd_init(a):
    if os.path.exists(a.file):
        print("already there: " + a.file)
        return 0
    text = FALLBACK
    if os.path.exists(TEMPLATE):
        with open(TEMPLATE, encoding="utf-8") as f:
            text = f.read()
    with open(a.file, "w", encoding="utf-8") as f:
        f.write(text)
    print("created " + a.file)
    return 0


def cmd_add(a):
    if a.status not in STATUSES:
        die("status must be one of: " + ", ".join(STATUSES))
    led = Ledger(a.file)
    _, rows = led.table(DEC_COLS[:2])
    did = led.next_id("D", rows)
    led.append(DEC_COLS[:2], [did, a.decision, a.chosen, a.status, a.evidence, a.undo])
    led.save()
    print(did)
    return 0


def cmd_set(a):
    led = Ledger(a.file)
    for idx, d in led.decisions():
        if d["id"].strip().lower() == a.id.lower():
            if a.status:
                if a.status not in STATUSES:
                    die("status must be one of: " + ", ".join(STATUSES))
                d["status"] = a.status
            if a.chosen is not None:
                d["chosen"] = a.chosen
            if a.evidence is not None:
                d["evidence"] = a.evidence
            led.lines[idx] = "| " + " | ".join(cell(d[c]) for c in DEC_COLS) + " |"
            led.save()
            print("%s -> %s" % (d["id"], d["status"]))
            return 0
    die("no decision with id " + a.id)


def show(d):
    line = "  %s  %s" % (d["id"], d["decision"])
    if d["chosen"]:
        line += "\n        chosen:   " + d["chosen"]
    if d["evidence"]:
        line += "\n        evidence: " + d["evidence"]
    if d["undo"]:
        line += "\n        undo:     " + d["undo"]
    return line


def cmd_status(a):
    led = Ledger(a.file)
    ds = [d for _, d in led.decisions()]
    unknown = [d for d in ds if d["status"] not in STATUSES]
    need = [d for d in ds if d["status"] == "needs-human"]
    assumed = [d for d in ds if d["status"] == "assumed"]
    if need:
        print("NEEDS A HUMAN (%d) - each one blocks only its own branch" % len(need))
        for d in need:
            print(show(d))
    if assumed:
        print("ASSUMED (%d) - reversible defaults, to skim" % len(assumed))
        for d in assumed:
            print(show(d))
    for d in unknown:
        print("  ? %s has an unknown status '%s' (use: %s)" % (d["id"], d["status"], ", ".join(STATUSES)))
    settled = len(ds) - len(need) - len(assumed) - len(unknown)
    print("%d decision(s): %d need a human, %d assumed, %d settled" % (len(ds), len(need), len(assumed), settled))
    if need or (a.strict and (assumed or unknown)):
        return 3
    return 0


def cmd_list(a):
    led = Ledger(a.file)
    for _, d in led.decisions():
        print("%-4s %-12s %s -> %s" % (d["id"], d["status"], d["decision"], d["chosen"]))
    _, perms = led.table(PERM_COLS[:2])
    for _, c in perms:
        c = (c + [""] * 4)[:4]
        print("%-4s %-12s %s [%s]" % (c[0], "permission", c[1], c[2]))
    return 0


def cmd_permit(a):
    led = Ledger(a.file)
    _, rows = led.table(PERM_COLS[:2])
    pid = led.next_id("P", rows)
    led.append(PERM_COLS[:2], [pid, a.action, a.scope, a.granted or datetime.date.today().isoformat()])
    led.save()
    print(pid)
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--file", default="DECISIONS.md", help="path of the ledger (default: DECISIONS.md)")
    sub = p.add_subparsers(dest="cmd")
    sub.add_parser("init", help="create the ledger if missing")
    s = sub.add_parser("add", help="record a decision")
    s.add_argument("--decision", required=True)
    s.add_argument("--chosen", default="")
    s.add_argument("--status", default="assumed")
    s.add_argument("--evidence", default="")
    s.add_argument("--undo", default="")
    s = sub.add_parser("set", help="change the status or the choice of a decision")
    s.add_argument("id")
    s.add_argument("--status")
    s.add_argument("--chosen")
    s.add_argument("--evidence")
    s = sub.add_parser("status", help="what is open; exit 3 if a human is needed")
    s.add_argument("--strict", action="store_true", help="also fail while decisions are only assumed")
    sub.add_parser("list", help="every decision and permission")
    s = sub.add_parser("permit", help="record a standing permission the human gave")
    s.add_argument("--action", required=True)
    s.add_argument("--scope", required=True)
    s.add_argument("--granted", help="date, default today")
    a = p.parse_args()
    if not a.cmd:
        p.print_help()
        return 2
    return {"init": cmd_init, "add": cmd_add, "set": cmd_set, "status": cmd_status, "list": cmd_list, "permit": cmd_permit}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
