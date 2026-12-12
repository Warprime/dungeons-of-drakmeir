# Rool Sandbox Rules

Every rule in this file is mandatory for any code that ships in the app folder. The game runs in a sandboxed iframe whose origin is `null`.

## Folder shape
```
index.html        entry point
rool-app.json     {"slug","name","description","dynamic","icon"}
icon.png          256×256
card.png          1200×630
js/ css/ data/ assets/   referenced by relative paths only
```
**Everything in the folder is public when shared.** No design docs, keys, source maps with local paths, or dev-only files.

## Never use
- CDN or absolute-URL scripts and stylesheets. Vendor every library into the folder.
- `XMLHttpRequest`, or any library that uses it internally (e.g. Phaser's loader, Howler).
- `<script>` or `<link>` elements created from JS.
- CSS `@import`, `srcset`.
- Module workers, `importScripts`, service workers, `SharedArrayBuffer`.
- Links to other HTML files. The game is a single page.
- IndexedDB (denied).
- `navigator.clipboard.writeText` (blocked by the permissions policy).
- Pointer lock (refused). Fullscreen is unreliable, and unavailable on iOS.

## Safe to use
- `<script src="js/…">` with relative paths, classic scripts or ES modules with relative imports.
- `fetch()` for relative files (JSON data, images, audio).
- `fetch()` to external hosts that send `Access-Control-Allow-Origin: *`. Use `text/plain` bodies to avoid preflight requests, and never send credentials.
- Canvas 2D, WebGL, WebAudio (resume the `AudioContext` on the first `pointerdown`).
- `document.execCommand('copy')` for copy buttons, plus a visible, selectable text fallback.
- localStorage, for the current session only (it is wiped on reload in shared/preview mode).
- Installed app only: `fetch("save.json", {method: "PUT"})` writes into the app folder.

## Mobile
- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`
- Pad the HUD with `env(safe-area-inset-*)`.
- Use `100dvh`, `touch-action: none`, `overscroll-behavior: none`, `user-select: none`.
- Cap `devicePixelRatio` at 2.
- Keep the first load in single-digit MB.

## Testing
Test every build in the local sandbox harness (iframe `sandbox="allow-scripts"`, no `allow-same-origin`) before uploading. Test in the Rool iOS/Android app as well as mobile browsers; they are separate targets.
