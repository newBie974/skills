#!/usr/bin/env python3
"""Phase log of an idea-to-game project: where it stands, on what evidence.

  phases.py init   [--idea "one line"]    create BRIEF.md, DECISIONS.md, captures/ if missing
  phases.py status                        brief check, phase table, order warnings, next step
  phases.py mark N --status built --evidence captures/sheet.jpg [--note "..."]
  phases.py report                        skeleton of an honest report, from the log

Statuses: todo, built (the evidence exists), shown (the human was pointed at it),
accepted (they said yes: --note quotes them, given on that command), skipped (--note says why).
`mark` refuses built, shown or accepted without evidence: a file that exists and is not
empty, or an http(s) address (recorded, not opened). Several pieces: separate with ";".

Options: --project DIR (default: current directory). The log is the last table of BRIEF.md
and can be edited by hand.
Exit codes: 0 ok, 1 brief incomplete or evidence missing, 2 usage or file error,
3 a decision in DECISIONS.md needs a human.
Python 3 standard library only.
"""
import argparse
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, '..', 'assets', 'BRIEF.template.md')
STATUSES = ('todo', 'built', 'shown', 'accepted', 'skipped')
DONE = ('shown', 'accepted', 'skipped')

# number, name, brick, exit criterion, evidence the human is shown
PHASES = [
    (1, 'brief', 'this skill',
     'BRIEF.md has no placeholder left; the start questions are answered or recorded',
     'BRIEF.md'),
    (2, 'world data', 'real-place-world-data',
     'the world folder validates and someone who knows the place has seen the top-down preview',
     'captures/world-preview.png'),
    (3, 'walkable world', 'threejs-world-runtime',
     'the whole area walks at true scale, the scenario test passes, the viewpoints are frozen, '
     'the human has walked it (and opened it on a phone if phones are in the brief)',
     'captures/sheet.jpg and the address to walk'),
    (4, 'landmarks', 'model-from-reference',
     'each mandatory landmark has its sheet and a verdict line; what still differs is listed',
     'captures/turntable/<name>-sheet.jpg, one per landmark'),
    (5, 'realism', 'realism-loop',
     'the sentence of the brief is reached on the must views, or the agreed rounds are spent; '
     'build, scenario test and budgets still pass',
     'captures/realism/pairs-<A>-<B>.jpg'),
    (6, 'phones', 'webgl-mobile-survival',
     'textures counted against a budget, tier chosen before loading, touch controls pass in '
     'emulation, and the human has answered the device test',
     'the address opened on a real phone, and what came back'),
    (7, 'non-player modes', 'guided-tour-mode',
     'the tour plays to its end card alone and from a direct link, every shot shows its '
     'subject, and the saved game of a player is untouched',
     'captures/tour-sheet.jpg (every stop and the end card), and the direct link'),
    (8, 'text pages', 'sourced-content-pages',
     'every page passed the second, independent check; every source opens; the human has '
     'read the review sheet; labels inside the game say the same as the pages',
     'content/REVIEW.md'),
    (9, 'release', 'web-game-release',
     'the public address serves the build just made, the scenario test passes there, the '
     'share card was looked at, credits are complete',
     'the live address, and captures/share-review.jpg'),
]

LEDGER = """# Decisions

The agent reads this file first on every run and writes here what it assumed or needs.
You can edit any line: set `status` to `confirmed` or `changed` and put what you want in
`chosen`.

## Decisions

| id | decision | chosen | status | evidence | undo |
|---|---|---|---|---|---|

## Standing permissions

Things the agent may do without asking again. Only the human adds lines here.

| id | allowed action | scope | granted |
|---|---|---|---|
"""


def die(msg, code=2):
    print('phases.py: ' + msg, file=sys.stderr)
    sys.exit(code)


def cells(line):
    parts = re.split(r'(?<!\\)\|', line.strip())
    return [p.strip().replace('\\|', '|') for p in parts[1:-1]]


def esc(text):
    return re.sub(r'\s+', ' ', text or '').strip().replace('|', '\\|')


def read_brief(project):
    path = os.path.join(project, 'BRIEF.md')
    if not os.path.isfile(path):
        die('no BRIEF.md in %s (run: phases.py init)' % os.path.abspath(project))
    with open(path, encoding='utf-8') as f:
        return path, f.read().split('\n')


def find_log(lines):
    """Index of each phase row in the log table: {number: line index}."""
    start = None
    for i, line in enumerate(lines):
        if line.strip().lower().startswith('## phase log'):
            start = i
    if start is None:
        die('BRIEF.md has no "## Phase log" section (copy it from assets/BRIEF.template.md)')
    rows = {}
    for i in range(start, len(lines)):
        m = re.match(r'\|\s*(\d+)\s*\|', lines[i])
        if m:
            rows[int(m.group(1))] = i
    if not rows:
        die('the phase log has no rows')
    return start, rows


def read_log(lines):
    start, rows = find_log(lines)
    log = {}
    for n, i in rows.items():
        c = cells(lines[i]) + [''] * 5
        log[n] = {'name': c[1], 'status': c[2] or 'todo', 'evidence': c[3], 'note': c[4]}
    return start, rows, log


def check_evidence(project, evidence):
    """Return (ok, missing[], urls[]) for a ';'-separated evidence cell."""
    missing, urls = [], []
    items = [e.strip().strip('`') for e in evidence.split(';') if e.strip()]
    for e in items:
        if re.match(r'https?://', e):
            urls.append(e)
            continue
        p = e if os.path.isabs(e) else os.path.join(project, e)
        if not (os.path.isfile(p) and os.path.getsize(p) > 0):
            missing.append(e)
    return (bool(items) and not missing), missing, urls


def brief_findings(lines, log_start):
    body = lines[:log_start]
    text = '\n'.join(body)
    out = []
    left = re.findall(r'\{\{\s*([A-Z_0-9]+)', text)
    if left:
        out.append('%d placeholder(s) left: %s' % (len(left), ', '.join(dict.fromkeys(left))))
    in_landmarks, n_landmarks = False, 0
    for line in body:
        if line.startswith('## '):
            in_landmarks = line.lower().startswith('## mandatory landmarks')
        elif in_landmarks and line.startswith('|') and '---' not in line:
            c = cells(line)
            if c and c[0].lower() != 'landmark' and '{{' not in c[0] and c[0]:
                n_landmarks += 1
    if not left and n_landmarks == 0:
        out.append('no mandatory landmark listed: say "none" in the brief if that is the choice')
    m = re.search(r'\*\*The sentence we stop on:\*\*\s*(.*)', text)
    if m and '{{' not in m.group(1) and len(m.group(1).strip()) < 25:
        out.append('the realism bar is too short to be checked: write a sentence someone can '
                   'answer yes or no to, in front of the captures')
    return out, n_landmarks


def ledger_open(project):
    path = os.path.join(project, 'DECISIONS.md')
    needs, assumed = [], 0
    if not os.path.isfile(path):
        return None, needs, assumed
    with open(path, encoding='utf-8') as f:
        for line in f:
            if not re.match(r'\|\s*D\d+', line):
                continue
            c = cells(line) + [''] * 6
            status = c[3].lower()
            if status == 'needs-human':
                needs.append((c[0], c[1], c[4]))
            elif status == 'assumed':
                assumed += 1
    return path, needs, assumed


def order_warnings(log, brief_text, needs):
    s = lambda n: log.get(n, {}).get('status', 'todo')
    started = lambda n: s(n) != 'todo' and s(n) != 'skipped'
    w = []
    if s(1) == 'todo' and any(started(n) for n in range(3, 10)):
        w.append('work is past the walkable world and the brief was never finished: the bar, '
                 'the landmarks and the devices exist only in the conversation')
    if s(2) not in DONE and any(started(n) for n in range(4, 10)):
        w.append('landmarks or later phases started before anyone who knows the place saw the '
                 'map preview (phase 2): a missing street is cheap to fix now, not later')
    if started(5) and s(3) not in DONE:
        w.append('realism started before the human walked the crude world (phase 3): polish '
                 'on a world that may be wrong')
    if started(5) and s(4) == 'todo':
        w.append('realism started with no landmark modelled (phase 4): critics will rank the '
                 'missing landmarks first, every round')
    phones = re.search(r'phone|mobile|t[ée]l[ée]phone', brief_text, re.I)
    if started(9) and phones and s(6) != 'accepted':
        w.append('release started and no real phone is confirmed (phase 6 is "%s"): the '
                 'report must say "not run on a device"' % s(6))
    if started(9) and needs:
        w.append('release started with %d decision(s) waiting for the human' % len(needs))
    if started(8) and s(9) in DONE:
        w.append('text pages changed after the release: rebuild, deploy and verify again')
    return w


def cmd_init(args):
    project = args.project
    os.makedirs(project, exist_ok=True)
    made = []
    brief = os.path.join(project, 'BRIEF.md')
    if not os.path.exists(brief):
        if not os.path.isfile(TEMPLATE):
            die('template not found: ' + os.path.normpath(TEMPLATE))
        with open(TEMPLATE, encoding='utf-8') as f:
            text = f.read()
        if args.idea:
            text = re.sub(r'\{\{IDEA:[^}]*\}\}', lambda m: esc(args.idea), text, count=1)
        with open(brief, 'w', encoding='utf-8') as f:
            f.write(text)
        made.append('BRIEF.md')
    ledger = os.path.join(project, 'DECISIONS.md')
    if not os.path.exists(ledger):
        with open(ledger, 'w', encoding='utf-8') as f:
            f.write(LEDGER)
        made.append('DECISIONS.md')
    cap = os.path.join(project, 'captures')
    if not os.path.isdir(cap):
        os.makedirs(cap)
        made.append('captures/')
    ignore = os.path.join(project, '.gitignore')
    have = open(ignore, encoding='utf-8').read() if os.path.exists(ignore) else ''
    add = [l for l in ('captures/', '.world-cache/', 'node_modules/', 'dist/')
           if l not in have.split('\n') and l.rstrip('/') not in have.split('\n')]
    if add:
        with open(ignore, 'a', encoding='utf-8') as f:
            f.write(('' if have.endswith('\n') or not have else '\n') + '\n'.join(add) + '\n')
        made.append('.gitignore (+%s)' % ' '.join(add))
    print('created: ' + (', '.join(made) if made else 'nothing, everything was already there'))
    print('next: fill BRIEF.md from the idea, record what you assumed in DECISIONS.md, then')
    print('      phases.py mark 1 --status built --evidence BRIEF.md')
    return 0


def cmd_status(args):
    project = args.project
    path, lines = read_brief(project)
    start, rows, log = read_log(lines)
    findings, n_landmarks = brief_findings(lines, start)
    lpath, needs, assumed = ledger_open(project)
    code = 0

    print('BRIEF.md: ' + ('complete, %d mandatory landmark(s)' % n_landmarks if not findings
                          else 'incomplete'))
    for f in findings:
        print('  - ' + f)
    if findings:
        code = 1

    print()
    print('%-2s %-17s %-9s %s' % ('#', 'phase', 'status', 'evidence'))
    for n, name, brick, crit, ev in PHASES:
        row = log.get(n)
        if not row:
            print('%-2d %-17s %-9s %s' % (n, name, '?', 'row missing from the log'))
            continue
        status = row['status'] if row['status'] in STATUSES else row['status'] + ' (unknown status)'
        extra = ''
        if row['status'] in ('built', 'shown', 'accepted'):
            ok, missing, urls = check_evidence(project, row['evidence'])
            if missing:
                extra = '   MISSING: ' + ', '.join(missing)
                code = max(code, 1)
            elif not row['evidence']:
                extra = '   NO EVIDENCE'
                code = max(code, 1)
            elif urls:
                extra = '   (address not opened by this tool)'
        print('%-2d %-17s %-9s %s%s' % (n, name, status, row['evidence'] or '-', extra))

    warns = order_warnings(log, '\n'.join(lines[:start]), needs)
    if warns:
        print('\norder:')
        for w in warns:
            print('  ! ' + w)

    print()
    if lpath is None:
        print('DECISIONS.md: missing (run: phases.py init)')
    else:
        print('DECISIONS.md: %d waiting for the human, %d assumed' % (len(needs), assumed))
        for did, what, ev in needs:
            print('  - %s %s%s' % (did, what, '   [' + ev + ']' if ev else ''))
        if needs:
            code = 3

    st = lambda n: log.get(n, {}).get('status', 'todo')
    to_show = [p for p in PHASES if st(p[0]) == 'built']
    nxt = next((p for p in PHASES if st(p[0]) == 'todo'), None)
    print()
    if to_show:
        print('to show the human, in one message (then mark each "shown"):')
        for n, name, brick, crit, ev in to_show:
            print('  phase %d, %s: %s' % (n, name, log[n]['evidence'] or ev))
    if nxt is None and not to_show:
        print('next: every phase is shown, accepted or skipped. Write the report (phases.py report).')
    elif nxt is not None:
        n, name, brick, crit, ev = nxt
        print('next: phase %d, %s (brick: %s)' % (n, name, brick))
        print('  exit when: ' + crit)
        print('  evidence to show: ' + ev)
    return code


def cmd_mark(args):
    project = args.project
    path, lines = read_brief(project)
    start, rows, log = read_log(lines)
    n = args.phase
    if n not in rows:
        die('no phase %d in the log' % n)
    row = log[n]
    status = args.status
    keep = status != 'todo'          # back to todo: the old evidence no longer stands
    evidence = args.evidence if args.evidence is not None else (row['evidence'] if keep else '')
    note = args.note if args.note is not None else (row['note'] if keep else '')
    if status in ('built', 'shown', 'accepted'):
        if not evidence.strip():
            die('phase %d cannot be "%s" without --evidence: a capture, a sheet, a file or an '
                'address the human can judge' % (n, status), 1)
        ok, missing, urls = check_evidence(project, evidence)
        if missing:
            die('evidence not found or empty: %s (paths are relative to the project)'
                % ', '.join(missing), 1)
        if n == 1:
            findings, _ = brief_findings(lines, start)
            if any('placeholder' in f for f in findings):
                die('the brief still has placeholders: ' + findings[0], 1)
    # the note of an earlier status (a test count, a remark of yours) is not the human's yes
    fresh = (args.note or '').strip()
    if status == 'accepted' and not fresh and row['status'] != 'accepted':
        die('"accepted" needs --note with what the human said (their words, or the date and '
            'the channel). Without an answer the status is "shown".', 1)
    if status == 'skipped' and not fresh and row['status'] != 'skipped':
        die('"skipped" needs --note saying why, and who decided', 1)
    lines[rows[n]] = '| %d | %s | %s | %s | %s |' % (n, row['name'] or PHASES[n - 1][1], status,
                                                    esc(evidence), esc(note))
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))
    print('phase %d (%s): %s -> %s' % (n, row['name'], row['status'], status))
    if status == 'built':
        print('built is not done: show the evidence to the human, then mark it "shown".')
    return 0


def cmd_report(args):
    project = args.project
    path, lines = read_brief(project)
    start, rows, log = read_log(lines)
    lpath, needs, assumed = ledger_open(project)
    verified, unverified, human = [], [], []
    for n, name, brick, crit, ev in PHASES:
        row = log.get(n, {'status': 'todo', 'evidence': '', 'note': ''})
        st = row['status']
        if st == 'accepted':
            verified.append('%s: accepted by the human ("%s"). Evidence: %s' % (name, row['note'], row['evidence']))
        elif st == 'shown':
            verified.append('%s: evidence produced and shown, no answer yet. Evidence: %s' % (name, row['evidence']))
            human.append('%s: look at %s and say whether it passes' % (name, row['evidence']))
        elif st == 'built':
            ok, missing, urls = check_evidence(project, row['evidence'])
            (verified if ok else unverified).append(
                '%s: built%s. Evidence: %s' % (name, '' if ok else ', EVIDENCE MISSING', row['evidence'] or 'none'))
            human.append('%s: not shown yet (%s)' % (name, row['evidence'] or ev))
        elif st == 'skipped':
            unverified.append('%s: skipped (%s)' % (name, row['note']))
        else:
            unverified.append('%s: not started' % name)
    for did, what, ev in needs:
        human.append('%s %s%s' % (did, what, ' [' + ev + ']' if ev else ''))
    print('## Verified, with the evidence')
    print('\n'.join('- ' + v for v in verified) or '- nothing yet')
    print('\n## Not verified, and why')
    print('\n'.join('- ' + v for v in unverified) or '- nothing')
    print('- (add by hand: what no tool of yours can judge, such as feel, sound, a real phone)')
    print('\n## Needs the human')
    print('\n'.join('- ' + v for v in human) or '- nothing')
    if assumed:
        print('\n%d assumed decision(s) to skim in DECISIONS.md.' % assumed)
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--project', default='.', help='project root (default: current directory)')
    sub = ap.add_subparsers(dest='cmd')
    p = sub.add_parser('init', help='create BRIEF.md, DECISIONS.md and captures/ if missing')
    p.add_argument('--idea', help='the idea, in the words of the human')
    sub.add_parser('status', help='brief check, phase table, order warnings, next step')
    p = sub.add_parser('mark', help='change the status of a phase')
    p.add_argument('phase', type=int)
    p.add_argument('--status', required=True, choices=STATUSES)
    p.add_argument('--evidence', help='file(s) or address(es), ";" between several')
    p.add_argument('--note', help='what the human said, or why it was skipped')
    sub.add_parser('report', help='skeleton of an honest report')
    args = ap.parse_args()
    if not args.cmd:
        ap.print_help()
        return 2
    return {'init': cmd_init, 'status': cmd_status, 'mark': cmd_mark, 'report': cmd_report}[args.cmd](args)


if __name__ == '__main__':
    sys.exit(main())
