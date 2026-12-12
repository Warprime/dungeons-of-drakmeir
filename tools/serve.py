"""Local dev server for Dungeons of Drakmeir.

Serves the repo root on http://localhost:8000 with `Access-Control-Allow-Origin: *`,
which a sandboxed (origin null) iframe needs to load modules and JSON, the same
as Rool's host does.

Usage:  python3 tools/serve.py [port]
Then open http://localhost:8000/tools/harness.html
"""
import http.server
import os
import sys


class CorsHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), CorsHandler)
    print(f"Serving on http://localhost:{port}/tools/harness.html")
    server.serve_forever()


if __name__ == "__main__":
    main()
