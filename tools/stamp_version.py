"""Stamps the game version onto every file address inside app/, so browsers never mix old and
new files after an update (phones can't hard-refresh, and a half-old set of modules just hangs).

  import { x } from './core/rng.js'       ->  './core/rng.js?v=0.7.1'
  <script src="js/main.js">               ->  'js/main.js?v=0.7.1'
  <link href="css/main.css">              ->  'css/main.css?v=0.7.1'

The version comes from app/data/config.json "version". Run after changing it:
    python3 tools/stamp_version.py           (rewrites the files)
    python3 tools/stamp_version.py --check   (exit 1 if anything is unstamped or stale)
Every module must be imported with the same stamp, or the browser would load it twice.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "app")

IMPORT = re.compile(r"""((?:import|export)[^'"]*?from\s*['"])(\.{1,2}/[^'"?]+\.js)(\?v=[^'"]*)?(['"])""")
HTML_REF = re.compile(r"""((?:src|href)=")((?:js|css)/[^"?]+\.(?:js|css))(\?v=[^"]*)?(")""")


def stamp_text(text, pattern, version):
    stale = []

    def repl(m):
        if m.group(3) != f"?v={version}":
            stale.append(m.group(2))
        return f"{m.group(1)}{m.group(2)}?v={version}{m.group(4)}"

    return pattern.sub(repl, text), stale


def main():
    check = "--check" in sys.argv
    version = json.load(open(os.path.join(APP, "data", "config.json")))["version"]
    stale_files = []
    targets = [(os.path.join(APP, "index.html"), HTML_REF)]
    for dirpath, _, names in os.walk(os.path.join(APP, "js")):
        targets += [(os.path.join(dirpath, n), IMPORT) for n in names if n.endswith(".js")]
    # Every vendor file at every depth: a module imported both with and without ?v= loads twice,
    # and the copy nobody seeded makes caves random (rot/map/cellular.js -> rot/rng.js, fixed v0.10.0).
    for dirpath, _, names in os.walk(os.path.join(APP, "vendor")):
        targets += [(os.path.join(dirpath, n), IMPORT) for n in names if n.endswith(".js")]

    for path, pattern in targets:
        text = open(path, encoding="utf-8").read()
        new, stale = stamp_text(text, pattern, version)
        if stale:
            stale_files.append(os.path.relpath(path, ROOT))
            if not check:
                open(path, "w", encoding="utf-8").write(new)
    if check:
        if stale_files:
            print(f"Version stamps are missing or not v{version} in:\n  " + "\n  ".join(stale_files))
            print("Run: python3 tools/stamp_version.py")
            sys.exit(1)
        print(f"All file addresses stamped v{version}.")
    else:
        print(f"Stamped v{version} in {len(stale_files)} file(s).")


if __name__ == "__main__":
    main()
