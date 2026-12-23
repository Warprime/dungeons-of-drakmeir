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

# Game logic (js/game, js/core) must give the same result in every browser, or daily dungeons
# differ between players and the server's replay check fails (docs/replay-check-plan.md).
LOGIC_DIRS = ("js/game/", "js/core/")
LOGIC_RULES = [
    (r"Math\.(sin|cos|tan|atan2?|asin|acos|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt|sinh|cosh|tanh)\b",
     "game logic must use js/core/exact-math.js (browsers differ in the last digit)"),
    (r"\*\*", "game logic must use pow() from js/core/exact-math.js, not **"),
    (r"localeCompare|toLocale|\bIntl\.", "game logic must not depend on the player's language (replays must match everywhere)"),
]
LOGIC_SKIP = {"js/core/exact-math.js"}

SKIP_SUFFIXES = {".png", ".jpg", ".webp", ".ogg", ".mp3", ".wav"}


def duplicate_keys():
    """A key written twice in one JSON object: the second silently replaces the first (v0.19.90's
    text.log shotHits broke every player shot that didn't kill). Returns the number found."""
    import json
    found = 0
    for path in sorted((APP / "data").rglob("*.json")):
        dups = []
        def hook(pairs):
            seen = set()
            for k, _ in pairs:
                if k in seen:
                    dups.append(k)
                seen.add(k)
            return dict(pairs)
        json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=hook)
        for k in dups:
            found += 1
            print(f"{path.relative_to(APP.parent)}: key \"{k}\" is written twice in one object; the second replaces the first")
    return found


def main():
    hits = 0
    for path in sorted(APP.rglob("*")):
        if not path.is_file() or path.suffix in SKIP_SUFFIXES:
            continue
        for lineno, line in enumerate(path.read_text(errors="ignore").splitlines(), 1):
            if line.strip().startswith(("//", "/*", "*")):
                continue  # comments may mention forbidden APIs
            rel = path.relative_to(APP).as_posix()
            logic = rel.startswith(LOGIC_DIRS) and rel.endswith(".js") and rel not in LOGIC_SKIP
            for pattern, why in RULES + (LOGIC_RULES if logic else []):
                if re.search(pattern, line):
                    hits += 1
                    print(f"{path.relative_to(APP.parent)}:{lineno}: {why}\n    {line.strip()}")
    hits += duplicate_keys()
    if hits:
        print(f"\n{hits} sandbox problem(s) found.")
        return 1
    print("Sandbox check passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
