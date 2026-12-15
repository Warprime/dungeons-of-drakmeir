"""Builds the Rool upload: dist/dungeons-of-drakmeir.zip, holding one folder named after the
app's slug with exactly the contents of app/.

Runs the pre-share checks first (a Rool share is public the moment it's sent and nobody
reviews it), and refuses to build if any fail:
  - the sandbox linter (tools/check_sandbox.py)
  - rool-app.json present, slug lower-case/digits/hyphens and <= 30 chars
  - icon.png square 256 px; card.png exactly 1200x630 and under 1 MiB
  - "dynamic" matches reality (true only if the code writes with fetch PUT)
  - no stray files (notes, source maps, saves, OS junk) and no secrets or local paths

Usage:  python3 tools/package.py
"""
import json
import os
import re
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "app")
DIST = os.path.join(ROOT, "dist")

ALLOWED_EXT = {".html", ".css", ".js", ".json", ".png", ".jpg", ".webp", ".ogg", ".mp3", ".wav", ".woff2"}
STRAY_NAMES = {"save.json", ".DS_Store", "Thumbs.db", "desktop.ini"}
SECRET_PATTERNS = [
    (r"(?i)api[_-]?key\s*[:=]", "API key"),
    (r"(?i)secret\s*[:=]", "secret"),
    (r"(?i)password\s*[:=]", "password"),
    (r"(?i)bearer\s+[a-z0-9._-]{16,}", "bearer token"),
    (r"-----BEGIN [A-Z ]*PRIVATE KEY-----", "private key"),
    (r"(?i)\b(ghp|gho|github_pat)_[A-Za-z0-9_]{20,}", "GitHub token"),
    (r"(?i)\bsk-[A-Za-z0-9]{20,}", "API secret key"),
    (r"[A-Za-z]:\\\\?Users\\\\?", "Windows user path"),
    (r"/(home|Users)/[A-Za-z0-9_.-]+/", "local user path"),
]


def fail(errors):
    print("Package NOT built:")
    for e in errors:
        print("  -", e)
    sys.exit(1)


def png_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def main():
    errors = []
    lint = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "check_sandbox.py")], capture_output=True, text=True)
    if lint.returncode != 0:
        errors.append("sandbox check failed:\n" + lint.stdout + lint.stderr)
    stamps = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "stamp_version.py"), "--check"], capture_output=True, text=True)
    if stamps.returncode != 0:
        errors.append(stamps.stdout.strip())

    manifest_path = os.path.join(APP, "rool-app.json")
    manifest = json.load(open(manifest_path)) if os.path.exists(manifest_path) else None
    if not manifest:
        fail(["app/rool-app.json is missing"])
    slug = manifest.get("slug", "")
    if not re.fullmatch(r"[a-z0-9-]{1,30}", slug):
        errors.append(f"slug '{slug}' must be lower-case letters, digits and hyphens, at most 30 characters")
    if not os.path.exists(os.path.join(APP, "index.html")):
        errors.append("app/index.html is missing")

    icon = png_size(os.path.join(APP, manifest.get("icon", "icon.png")))
    if icon is None or icon[0] != icon[1] or icon[0] != 256:
        errors.append(f"icon must be a square 256 px PNG (found {icon})")
    card_path = os.path.join(APP, "card.png")
    card = png_size(card_path) if os.path.exists(card_path) else None
    if card != (1200, 630):
        errors.append(f"card.png must be exactly 1200x630 (found {card})")
    elif os.path.getsize(card_path) >= 1024 * 1024:
        errors.append("card.png must be under 1 MiB")

    # While sprites are switched off, the sprite sheets are work in progress: leave them out.
    sprites = json.load(open(os.path.join(APP, "data", "sprites.json")))
    skip_files = set()
    if not sprites.get("enabled"):
        skip_files = {os.path.normpath(os.path.join(APP, s["file"].split("?")[0])) for s in sprites.get("sheets", {}).values()}

    files = []
    writes_put = False
    for dirpath, dirnames, filenames in os.walk(APP):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for name in filenames:
            path = os.path.join(dirpath, name)
            rel = os.path.relpath(path, APP).replace(os.sep, "/")
            if os.path.normpath(path) in skip_files:
                continue
            ext = os.path.splitext(name)[1].lower()
            is_license = name.upper().startswith("LICENSE")  # third-party notices must ship with the code
            if name in STRAY_NAMES or name.startswith(".") or (ext not in ALLOWED_EXT and not is_license):
                errors.append(f"stray file would be published: app/{rel}")
                continue
            if ext in {".html", ".css", ".js", ".json"}:
                text = open(path, encoding="utf-8").read()
                for pattern, label in SECRET_PATTERNS:
                    if re.search(pattern, text):
                        errors.append(f"possible {label} in app/{rel}")
                if ext == ".js" and re.search(r"method:\s*'PUT'", text):
                    writes_put = True
            files.append((path, rel))

    if bool(manifest.get("dynamic")) != writes_put:
        errors.append(f"rool-app.json dynamic is {manifest.get('dynamic')} but the code {'does' if writes_put else 'does not'} write with fetch PUT")

    if errors:
        fail(errors)

    os.makedirs(DIST, exist_ok=True)
    out = os.path.join(DIST, f"{slug}.zip")
    total = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for path, rel in sorted(files, key=lambda f: f[1]):
            z.write(path, f"{slug}/{rel}")
            total += os.path.getsize(path)
    print(f"Built {os.path.relpath(out, ROOT)}: {len(files)} files, {total / 1024:.0f} KB unpacked, "
          f"{os.path.getsize(out) / 1024:.0f} KB zipped. All pre-share checks passed.")


if __name__ == "__main__":
    main()
