#!/usr/bin/env python3
"""Watch the memory of a browser's page and GPU processes while a page loads, and report the peak.

The JavaScript heap is a small part of what a WebGL page costs. Decoded images,
vertex buffers and everything sent to the graphics card live outside it, and a
phone judges the whole. What kills a page is also the highest point reached
while loading, not where it settles. This script samples, about once per second
(the macOS footprint tool can take longer), the heaviest process of each kind
and prints the series, the peak and the end.

    python3 proc_peak.py --browser safari --seconds 40      # start it, then load the page
    python3 proc_peak.py --browser chrome --seconds 40 --filter my-test-profile
    python3 proc_peak.py --match 'page=WebKit.WebContent' --match 'gpu=WebKit.GPU' --seconds 30

On macOS the figure is the physical footprint (the `footprint` tool), which is
what the system holds against the process and includes graphics memory. `ps`
reports far less for a WebGL page there. The tool also knows the highest value
a process ever reached, printed when it is above every sample: a spike between
two samples, or an earlier page in the same process. On Linux the figure is the
proportional set size when /proc allows it, else the resident size.

Read the result as a comparison between two versions of your page on the same
machine: did the peak go down? It is not what a phone will measure. A desktop
has more memory, another GPU, and reclaims later.

Use a browser window that holds only the page under test: the "heaviest page
process" is otherwise somebody else's tab. --filter keeps the processes whose
command line contains a text, for example the name of a throwaway profile
folder given to Chrome with --user-data-dir (the GPU process carries that path
too; the DevTools port appears on the main process only and matches nothing
useful). Restart the browser between two versions: the GPU process is shared
by every page and its lifetime peak would carry over.

Python 3.8+ standard library. macOS and Linux; not written for Windows.
"""
import argparse
import os
import re
import subprocess
import sys
import time

PRESETS = {
    'safari': [('page', r'com\.apple\.WebKit\.WebContent'), ('gpu', r'com\.apple\.WebKit\.GPU')],
    'chrome': [('page', r'--type=renderer'), ('gpu', r'--type=gpu-process')],
}
HAS_FOOTPRINT = sys.platform == 'darwin' and os.path.exists('/usr/bin/footprint')


def processes():
    """[(pid, resident bytes, command line)] of the other processes: this script and its parent shells are left out."""
    out = subprocess.run(['ps', '-axo', 'pid=,ppid=,rss=,command='], capture_output=True, text=True).stdout
    rows, parent = [], {}
    for line in out.splitlines():
        parts = line.strip().split(None, 3)
        if len(parts) == 4 and parts[0].isdigit():
            parent[int(parts[0])] = int(parts[1])
            rows.append((int(parts[0]), int(parts[2]) * 1024, parts[3]))
    mine, pid = set(), os.getpid()
    while pid and pid not in mine:          # the command line of a parent shell contains our own arguments
        mine.add(pid)
        pid = parent.get(pid, 0)
    return [r for r in rows if r[0] not in mine]


def footprints(pids):
    """{pid: (footprint bytes, peak bytes)} from the macOS footprint tool."""
    if not pids:
        return {}
    out = subprocess.run(['/usr/bin/footprint', '-f', 'bytes', '--noCategories'] + [str(p) for p in pids],
                         capture_output=True, text=True).stdout
    res, pid = {}, None
    for line in out.splitlines():
        m = re.search(r'\[(\d+)\]:.*Footprint:\s*(\d+)\s*B', line)
        if m:
            pid = int(m.group(1))
            res[pid] = [int(m.group(2)), int(m.group(2))]
            continue
        m = re.search(r'phys_footprint_peak:\s*(\d+)\s*B', line)
        if m and pid in res:
            res[pid][1] = int(m.group(1))
    return {k: tuple(v) for k, v in res.items()}


def pss(pid):
    """Proportional set size on Linux, or None."""
    try:
        with open('/proc/%d/smaps_rollup' % pid) as f:
            for line in f:
                if line.startswith('Pss:'):
                    return int(line.split()[1]) * 1024
    except OSError:
        pass
    return None


def sample(groups, needle, use_footprint):
    """{group name: (bytes of the heaviest matching process, its lifetime peak or 0, pid)}."""
    rows = [r for r in processes() if not needle or needle in r[2]]
    matched = {name: [r for r in rows if rx.search(r[2])] for name, rx in groups}
    fp = footprints(sorted({r[0] for rs in matched.values() for r in rs})) if use_footprint else {}
    res = {}
    for name, rs in matched.items():
        best = (0, 0, 0)
        for pid, rss, _ in rs:
            if pid in fp:
                size, peak = fp[pid]
            else:
                size, peak = (pss(pid) or rss), 0
            if size > best[0]:
                best = (size, peak, pid)
        res[name] = best
    return res


def main():
    ap = argparse.ArgumentParser(
        description='Sample the memory of the heaviest page and GPU process of a browser and report the peak.',
        epilog='A comparison tool for two versions of a page on one machine. It does not predict a phone.')
    ap.add_argument('--browser', choices=sorted(PRESETS), help='preset process patterns')
    ap.add_argument('--match', action='append', default=[], metavar='NAME=REGEX',
                    help='a process group of your own, matched against the command line (repeatable)')
    ap.add_argument('--filter', default='', metavar='TEXT', help='only processes whose command line contains this text')
    ap.add_argument('--seconds', type=int, default=30, help='how long to sample (default 30)')
    ap.add_argument('--interval', type=float, default=1.0, help='seconds between samples (default 1)')
    ap.add_argument('--rss', action='store_true', help='use the resident size from ps even where a better figure exists')
    ap.add_argument('--quiet', action='store_true', help='print only the summary line')
    a = ap.parse_args()

    groups = []
    for m in a.match:
        name, sep, rx = m.partition('=')
        if not sep:
            ap.error('bad --match %r, expected NAME=REGEX' % m)
        groups.append((name, re.compile(rx)))
    if a.browser:
        groups += [(n, re.compile(rx)) for n, rx in PRESETS[a.browser]]
    if not groups:
        ap.error('give --browser or at least one --match')

    use_fp = HAS_FOOTPRINT and not a.rss
    unit = 'physical footprint' if use_fp else ('proportional or resident size' if sys.platform.startswith('linux') else 'resident size (ps)')
    names = [n for n, _ in groups]
    series = {n: [] for n in names}
    life = {n: 0 for n in names}
    seen = set()
    t_end = time.time() + a.seconds
    while time.time() < t_end:
        t0 = time.time()
        got = sample(groups, a.filter, use_fp)
        for n in names:
            size, peak, pid = got[n]
            series[n].append(size)
            if pid:
                seen.add(pid)
                life[n] = max(life[n], peak)
        time.sleep(max(0.0, a.interval - (time.time() - t0)))

    if not seen:
        print('no matching process: is the browser running, and is --filter right?')
        return 1
    mb = lambda b: int(round(b / 1e6))
    if not a.quiet:
        print('MB per sample (%s), heaviest process of each kind: %s' % (unit, '/'.join(names)))
        print(' '.join('/'.join(str(mb(series[n][i])) for n in names) for i in range(len(series[names[0]]))))
    parts = []
    for n in names:
        s = series[n]
        text = '%s: peak %d MB, end %d MB' % (n, mb(max(s)), mb(s[-1]))
        if mb(life[n]) > mb(max(s)):
            text += ' (lifetime peak of that process: %d MB)' % mb(life[n])
        parts.append(text)
    print(' | '.join(parts))
    return 0


if __name__ == '__main__':
    sys.exit(main())
