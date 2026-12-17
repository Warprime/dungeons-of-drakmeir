// Detects where the game is running and what the device can do.
// Decides save mode: Rool shared link (codes), Rool installed (PUT file), Pixel Crown (storage).

function detectHost() {
  const host = location.hostname || '';
  if (host.endsWith('pixelcrowngames.com')) return 'pixelcrown';
  if (typeof window.rool !== 'undefined' || window.origin === 'null') return 'rool';
  if (host === 'localhost' || host === '127.0.0.1') return 'local';
  return 'web';
}

function testLocalStorage() {
  try {
    const key = '__drakmeir_probe__';
    localStorage.setItem(key, '1');
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// Did the player come here from pixelcrowngames.com? (config.json "pixelCrown"). True for the game's
// own Pixel Crown host, a ?from=pixelcrown link, or a pixelcrowngames.com referrer; remembered for the
// browser session so it survives reloads. Always false in Rool.
export function cameFromPixelCrown(cfg, host = detectHost()) {
  if (host === 'rool') return false;
  if (host === 'pixelcrown') return true;
  let came = new URLSearchParams(location.search).get(cfg.param) === cfg.value;
  try { came ||= new URL(document.referrer).hostname.endsWith(cfg.referrerHost); } catch { /* no referrer */ }
  try {
    if (came) sessionStorage.setItem(cfg.sessionKey, '1');
    else came = sessionStorage.getItem(cfg.sessionKey) === '1';
  } catch { /* storage blocked */ }
  return came;
}

export function detectPlatform() {
  const host = detectHost();
  return {
    host,
    origin: window.origin,
    touch: matchMedia('(pointer: coarse)').matches,
    hover: matchMedia('(hover: hover)').matches,
    dpr: window.devicePixelRatio || 1,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    localStorage: testLocalStorage(),
    roolHooks: typeof window.rool !== 'undefined' ? Object.keys(window.rool) : null,
    // Final save mode is decided in Phase 6 once installed-vs-shared detection is tested.
    saveMode: host === 'pixelcrown' ? 'storage' : host === 'rool' ? 'code-or-file' : 'storage',
  };
}
