"""Local dev server for Dungeons of Drakmeir.

Serves the repo root on http://localhost:8000 with `Access-Control-Allow-Origin: *`,
which a sandboxed (origin null) iframe needs to load modules and JSON, the same
as Rool's host does.

It also imitates an *installed* Rool app: PUT to any file under /app/ is kept in
memory (never written to disk, so nothing lands in the shippable folder) and served
back on GET. Pass --no-put to imitate a Rool *shared link*, where writes are refused.

Usage:  python3 tools/serve.py [port] [--no-put]
Then open http://localhost:8000/tools/harness.html
Sprite Picker (dev only, tools/dev_api.py): http://localhost:8000/tools/sprite-picker.html
"""
import http.server
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dev_api  # noqa: E402


PUT_FILES = {}
ALLOW_PUT = "--no-put" not in sys.argv


class CorsHandler(http.server.SimpleHTTPRequestHandler):
    def do_OPTIONS(self):  # CORS preflight for PUT, as Rool's host answers for installed apps
        self.send_response(200 if ALLOW_PUT else 403)
        self.send_header("Access-Control-Allow-Methods", "GET, PUT")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_PUT(self):
        path = self.path.split("?")[0]
        if not ALLOW_PUT or not path.startswith("/app/"):
            self.send_response(403)
            self.end_headers()
            return
        length = int(self.headers.get("Content-Length", 0))
        PUT_FILES[path] = self.rfile.read(length)
        self.send_response(200)
        self.end_headers()

    def do_POST(self):
        if not dev_api.handle(self, "POST"):
            self.send_response(404)
            self.end_headers()

    def do_GET(self):
        if dev_api.handle(self, "GET"): return
        path = self.path.split("?")[0]
        if path in PUT_FILES:
            body = PUT_FILES[path]
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else 8000
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    # The Sprite Picker asks for hundreds of thumbnails at once; with the default queue of 5,
    # Windows refuses some connections and those images come out broken.
    http.server.ThreadingHTTPServer.request_queue_size = 128
    # On Windows, address reuse lets a second server start on a port that's still in use, and the
    # browser keeps talking to the old one. Refuse instead, so a busy port is a clear error.
    http.server.ThreadingHTTPServer.allow_reuse_address = False
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), CorsHandler)
    print(f"Serving on http://localhost:{port}/tools/harness.html")
    server.serve_forever()


if __name__ == "__main__":
    main()
