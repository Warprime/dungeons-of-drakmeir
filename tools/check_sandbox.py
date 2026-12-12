"""Scans app/ for patterns that break in the Rool sandbox. Exit code 1 on any hit.

Usage: python3 tools/check_sandbox.py
"""
import pathlib
import re
import sys

APP = pathlib.Path(__file__).resolve().parent.parent / "app"

RULES = [
    (r"XMLHttpRequest", "XMLHttpRequest is blocked; use fetch()"),
    (r"(src|href)\s*=\s*[\"']\s*(https?:)?//", "absolute/CDN URL; vendor the file and use a relative path"),
    (r"@import", "CSS @import is blocked"),
    (r"\bsrcset\b", "srcset is blocked"),
    (r"importScripts", "importScripts is blocked"),
    (r"type\s*:\s*[\"']module[\"']", "module workers are blocked"),
    (r"serviceWorker", "service workers are blocked"),
    (r"SharedArrayBuffer", "SharedArrayBuffer is unavailable"),
    (r"indexedDB", "IndexedDB is denied"),
    (r"clipboard\.writeText", "clipboard.writeText is blocked; use execCommand('copy') + visible fallback"),
    (r"requestPointerLock", "pointer lock is refused"),
    (r"createElement\(\s*[\"'](script|link)[\"']", "JS-injected scripts/stylesheets are blocked"),
    (r"Math\.random", "use the seeded RNG (js/core/rng.js), not Math.random"),
    (r"href\s*=\s*[\"'][^\"'#]*\.html", "links to other HTML pages are blocked"),
]

SKIP_SUFFIXES = {".png", ".jpg", ".webp", ".ogg", ".mp3", ".wav"}


def main():
    hits = 0
    for path in sorted(APP.rglob("*")):
        if not path.is_file() or path.suffix in SKIP_SUFFIXES:
            continue
        for lineno, line in enumerate(path.read_text(errors="ignore").splitlines(), 1):
            if line.strip().startswith(("//", "/*", "*")):
                continue  # comments may mention forbidden APIs
            for pattern, why in RULES:
                if re.search(pattern, line):
                    hits += 1
                    print(f"{path.relative_to(APP.parent)}:{lineno}: {why}\n    {line.strip()}")
    if hits:
        print(f"\n{hits} sandbox problem(s) found.")
        return 1
    print("Sandbox check passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
