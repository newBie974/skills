#!/usr/bin/env python3
"""Which bricks of the kit are installed here, and which tools the phases will need.

  find_bricks.py                         look next to this skill and in the usual skill folders
  find_bricks.py --skills-dir DIR        also look in DIR (repeatable)
  find_bricks.py --project DIR           also look in DIR/.claude/skills, DIR/.agents/skills, DIR/skills
  find_bricks.py --json                  machine-readable
  find_bricks.py --require NAME          exit 1 when that brick is not installed (repeatable)

For each phase it prints the brick and its folder, or says that the phase runs on the
fallback of REFERENCE.md section 3. A brick counts as installed when its SKILL.md and its main
script are both there; folders are searched up to two levels deep. Tools are only reported: nothing is installed or downloaded.

Exit codes: 0 reported, 1 a brick named with --require is missing or its name is unknown,
2 on a usage error. Python 3 standard library only.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.dirname(HERE)

# name, phases it serves, file that proves the folder is complete
BRICKS = [
    ('decision-ledger', 'all', 'scripts/ledger.py'),
    ('headless-game-qa', '3 to 9', 'scripts/shot.mjs'),
    ('real-place-world-data', '2', 'scripts/build_world.py'),
    ('threejs-world-runtime', '3', 'assets/starter/package.json'),
    ('model-from-reference', '4', 'scripts/turntable_shots.mjs'),
    ('realism-loop', '5', 'scripts/shots.mjs'),
    ('webgl-mobile-survival', '6', 'scripts/texture_budget.py'),
    ('guided-tour-mode', '7', 'assets/tour.js'),
    ('sourced-content-pages', '8', 'scripts/build_pages.mjs'),
    ('web-game-release', '9', 'scripts/verify_live.mjs'),
]

BROWSERS_MAC = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
]
BROWSERS_PATH = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
                 'microsoft-edge', 'brave-browser', 'chrome']


def roots(args):
    home = os.path.expanduser('~')
    out = [os.path.dirname(SKILL)]
    for d in args.skills_dir or []:
        out.append(d)
    for base in ([args.project] if args.project else []) + [os.getcwd()]:
        for sub in ('.claude/skills', '.agents/skills', 'skills'):
            out.append(os.path.join(base, sub))
    for sub in ('.claude/skills', '.agents/skills', '.codex/skills', '.config/agents/skills'):
        out.append(os.path.join(home, sub))
    for d in os.environ.get('SKILLS_PATH', '').split(os.pathsep):
        if d:
            out.append(d)
    seen, uniq = set(), []
    for d in out:
        r = os.path.realpath(d)
        if r not in seen and os.path.isdir(r):
            seen.add(r)
            uniq.append(r)
    return uniq


def subdirs(root):
    try:
        return [os.path.join(root, d) for d in sorted(os.listdir(root))
                if os.path.isdir(os.path.join(root, d)) and not d.startswith('.')
                and d != 'node_modules']
    except OSError:
        return []


def locate(name, proof, search):
    """Folder of a brick: <root>/<name>, or one or two levels down (a cloned repository
    of skills, a folder of synced skills)."""
    partial = None
    for root in search:
        cands = [os.path.join(root, name)]
        level1 = subdirs(root)[:200]
        cands += [os.path.join(d, name) for d in level1]
        for d in level1[:60]:
            cands += [os.path.join(e, name) for e in subdirs(d)[:60]]
        for c in cands:
            if os.path.isfile(os.path.join(c, 'SKILL.md')):
                if os.path.isfile(os.path.join(c, proof)):
                    return c, True
                partial = partial or c
    return partial, False


def run(cmd):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        return (r.stdout or r.stderr).strip().split('\n')[0]
    except Exception:
        return None


def tools():
    out = []
    v = sys.version_info
    out.append(('python3', '%d.%d.%d' % v[:3], v >= (3, 9), 'every script; 3.9 or later'))
    for mod, pipname in (('numpy', 'numpy'), ('PIL', 'Pillow'), ('scipy', 'scipy')):
        try:
            m = __import__(mod)
            out.append((pipname, getattr(m, '__version__', 'present'), True, 'world data, sheets, share card'))
        except Exception:
            out.append((pipname, None, False, 'world data, sheets, share card'))
    node = run(['node', '--version']) if shutil.which('node') else None
    ok = False
    if node:
        try:
            ok = int(node.lstrip('v').split('.')[0]) >= 22
        except ValueError:
            pass
    out.append(('node', node, ok, 'captures, scenario tests, pages, live check; 22 or later'))
    out.append(('npm', run(['npm', '--version']) if shutil.which('npm') else None,
                bool(shutil.which('npm')), 'installing three.js and Vite once (needs the network)'))
    browser = next((b for b in BROWSERS_MAC if os.path.isfile(b)), None)
    if not browser:
        browser = next((shutil.which(b) for b in BROWSERS_PATH if shutil.which(b)), None)
    out.append(('Chrome-family browser', browser, bool(browser),
                'seeing the game without a human; without it, use your own browser tool or hand the address over'))
    out.append(('git', run(['git', '--version']) if shutil.which('git') else None,
                bool(shutil.which('git')), 'release, when the code is published'))
    out.append(('curl', shutil.which('curl'), bool(shutil.which('curl')), 'world data downloads (optional)'))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--skills-dir', action='append', help='extra folder to search (repeatable)')
    ap.add_argument('--project', help='project root, to search its own skill folders')
    ap.add_argument('--json', action='store_true', help='print JSON')
    ap.add_argument('--no-tools', action='store_true', help='skip the tool report')
    ap.add_argument('--require', action='append', default=[], metavar='NAME',
                    help='exit 1 when this brick is not installed (repeatable)')
    args = ap.parse_args()

    search = roots(args)
    bricks = []
    for name, phases, proof in BRICKS:
        path, complete = locate(name, proof, search)
        bricks.append({'name': name, 'phases': phases, 'path': path, 'complete': complete,
                       'missing_file': None if complete or not path else proof})
    tl = [] if args.no_tools else [{'tool': t, 'found': f, 'ok': ok, 'used_for': why} for t, f, ok, why in tools()]

    have = {b['name'] for b in bricks if b['complete']}
    lacking = [r for r in args.require if r not in have]
    code = 1 if lacking else 0

    if args.json:
        print(json.dumps({'searched': search, 'bricks': bricks, 'tools': tl,
                          'required_missing': lacking}, indent=2))
        return code

    print('searched: ' + (', '.join(search) or 'nothing'))
    print()
    print('%-8s %-24s %s' % ('phase', 'brick', 'where'))
    n_ok = 0
    for b in bricks:
        if b['complete']:
            where = b['path']
            n_ok += 1
        elif b['path']:
            where = 'INCOMPLETE at %s (no %s): fallback in REFERENCE.md section 3' % (b['path'], b['missing_file'])
        else:
            where = 'not installed: fallback in REFERENCE.md section 3'
        print('%-8s %-24s %s' % (b['phases'], b['name'], where))
    print('\n%d of %d bricks installed. Missing ones are optional: each phase has a fallback in' % (n_ok, len(bricks)))
    print('REFERENCE.md section 3, shorter and less safe. Read a brick\'s own SKILL.md before using it.')
    if tl:
        print()
        for t in tl:
            mark = 'ok ' if t['ok'] else ('OLD' if t['found'] else 'NO ')
            print('%s %-22s %-28s %s' % (mark, t['tool'], (t['found'] or 'not found')[-28:], t['used_for']))
    if lacking:
        known = {b['name'] for b in bricks}
        print('find_bricks.py: required and not installed: ' + ', '.join(
            r + ('' if r in known else ' (not a brick of this kit)') for r in lacking), file=sys.stderr)
    return code


if __name__ == '__main__':
    sys.exit(main())
