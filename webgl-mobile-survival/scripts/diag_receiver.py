#!/usr/bin/env python3
"""Receive the breadcrumb lines of a phone on your computer.

The page that uses assets/diag.js posts every breadcrumb line to the host that
served it, on the port given by ?diagto=PORT. This script is the other end: it
appends each line to a log file, with the time and the address of the sender.
When the phone kills the page, the last line in the log is the step it reached.

    # computer and phone on the same Wi-Fi; the dev server must listen on the network too
    python3 diag_receiver.py --lan --port 5281 --log captures/device.log
    # it prints the address to open on the phone, for example
    #   http://192.168.1.20:5173/?diagto=5281
    tail -f captures/device.log

Without --lan it listens on 127.0.0.1 only (a desktop browser on this machine).
Stop it with Ctrl-C. It accepts text lines only, at most 2 KB each, and stops
writing once the log reaches --max-mb (default 5), so a stray client on the
network cannot fill the disk. It works over plain http: a page served over
https cannot post here, which is why the parameter is ignored on a public site.

Python 3.8+ standard library only.
"""
import argparse
import http.server
import os
import socket
import sys
import time


def lan_address():
    """Best guess of this machine's address on the local network. Sends nothing."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1))       # a UDP socket only picks a route, no packet leaves
        return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()


def main():
    ap = argparse.ArgumentParser(description='Append the breadcrumb lines posted by assets/diag.js (?diagto=PORT) to a log file.')
    ap.add_argument('--port', type=int, default=5281, help='port to listen on (default 5281)')
    ap.add_argument('--log', default='captures/device.log', help='file to append to (default captures/device.log)')
    ap.add_argument('--lan', action='store_true', help='listen on the local network, so that a phone can reach it')
    ap.add_argument('--page-port', type=int, default=5173, help='port of your dev server, only used in the printed address (default 5173)')
    ap.add_argument('--max-mb', type=float, default=5.0, help='stop writing when the log reaches this size (default 5)')
    a = ap.parse_args()

    os.makedirs(os.path.dirname(os.path.abspath(a.log)), exist_ok=True)
    limit = int(a.max_mb * 1e6)

    class Handler(http.server.BaseHTTPRequestHandler):
        def reply(self, code=200, body=b'', kind='text/plain; charset=utf-8'):
            self.send_response(code)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Allow-Headers', '*')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            n = min(int(self.headers.get('content-length') or 0), 2048)
            text = self.rfile.read(n).decode('utf-8', 'replace')
            text = ''.join(c if c.isprintable() else ' ' for c in text).strip()
            if text and (not os.path.exists(a.log) or os.path.getsize(a.log) < limit):
                with open(a.log, 'a', encoding='utf-8') as f:
                    f.write('%s %s  %s\n' % (time.strftime('%H:%M:%S'), self.client_address[0], text))
            self.reply(204)

        def do_GET(self):                       # open it in a browser to read the last lines
            tail = b''
            if os.path.exists(a.log):
                with open(a.log, 'rb') as f:
                    f.seek(max(0, os.path.getsize(a.log) - 8000))
                    tail = f.read()
            self.reply(200, tail)

        def do_OPTIONS(self):
            self.reply(204)

        def log_message(self, *args):
            pass

    host = '0.0.0.0' if a.lan else '127.0.0.1'
    try:
        server = http.server.ThreadingHTTPServer((host, a.port), Handler)
    except OSError as e:
        sys.exit('diag_receiver.py: cannot listen on %s:%d (%s)' % (host, a.port, e))
    shown = lan_address() if a.lan else '127.0.0.1'
    print('listening on %s:%d, appending to %s' % (host, a.port, a.log))
    print('open on the %s:  http://%s:%d/?diagto=%d' % ('phone' if a.lan else 'browser', shown, a.page_port, a.port))
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
