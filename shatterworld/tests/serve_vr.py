#!/usr/bin/env python3
# Local static server for the Shatterworld VR proof, with the two small JSON endpoints the game polls.
import json, os
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

class H(SimpleHTTPRequestHandler):
    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b))); self.send_header('Access-Control-Allow-Origin', '*'); self.end_headers()
        self.wfile.write(b)
    def do_OPTIONS(self): self._json(200, {})
    def do_GET(self):
        p = urlparse(self.path).path
        if p == '/api/saves': return self._json(200, {})
        if p == '/api/input': return self._json(200, {'n': 0, 'ev': []})
        if p.startswith('/offline/'):
            rel = p[len('/offline/'):]
            fp = os.path.join(os.path.dirname(ROOT), 'offline', rel)
            if os.path.isfile(fp):
                b = open(fp, 'rb').read()
                self.send_response(200); self.send_header('Content-Type', 'application/javascript')
                self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b); return
        if p == '/favicon.ico':
            self.send_response(204); self.end_headers(); return
        return super().do_GET()
    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n: self.rfile.read(n)
        return self._json(200, {'ok': True, 'n': 0, 'ev': []})
    def log_message(self, *a): pass

ThreadingHTTPServer(('127.0.0.1', 8144), H).serve_forever()
