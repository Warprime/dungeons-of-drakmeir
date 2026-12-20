// Sound effects (data/sounds.json). A sound with 'files' plays recorded clips (CC0, docs/audio.md),
// taking the next one in turn each time so repeats vary without touching game randomness; the clips
// load once audio is unlocked. Without files (or until they load) the generated tone or noise burst
// plays instead. Plays on 'sfx' { name }; silent when Sound is off in Settings or before the first tap.

import { EventBus } from './event-bus.js?v=0.19.64';
import { getAudioContext } from './audio.js?v=0.19.64';
import { getSettings } from './settings.js?v=0.19.64';

let noiseBuffer = null;

function noise(ctx) {
  if (noiseBuffer) return noiseBuffer;
  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const ch = noiseBuffer.getChannelData(0);
  // Fixed pattern (not Math.random): sound never touches game randomness, and this needs none.
  let x = 12345;
  for (let i = 0; i < ch.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; ch[i] = (x / 0x3fffffff) - 1; }
  return noiseBuffer;
}

function play(recipe, master, offset = 0) {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  const t0 = ctx.currentTime + offset;
  const dur = recipe.ms / 1000;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(recipe.gain * master, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let source;
  if (recipe.wave === 'noise') {
    source = ctx.createBufferSource();
    source.buffer = noise(ctx);
  } else {
    source = ctx.createOscillator();
    source.type = recipe.wave;
    source.frequency.setValueAtTime(recipe.from, t0);
    source.frequency.exponentialRampToValueAtTime(Math.max(1, recipe.to), t0 + dur);
  }
  let node = source;
  if (recipe.filter) {
    const f = ctx.createBiquadFilter();
    f.type = recipe.filter.type;
    f.frequency.value = recipe.filter.freq;
    node.connect(f);
    node = f;
  }
  node.connect(gain).connect(ctx.destination);
  source.start(t0);
  source.stop(t0 + dur + 0.02);
}

// Recorded clips: decoded buffers by sound name, and which one plays next.
const clips = new Map();
const nextClip = new Map();
let loading = false;

function loadClips(soundData) {
  const ctx = getAudioContext();
  if (loading || !ctx) return;
  loading = true;
  for (const [name, recipe] of Object.entries(soundData.sounds)) {
    for (const file of recipe.files ?? []) {
      fetch(file)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(file))))
        .then((bytes) => new Promise((ok, fail) => ctx.decodeAudioData(bytes, ok, fail)))
        .then((buffer) => { if (!clips.has(name)) clips.set(name, []); clips.get(name).push(buffer); })
        .catch(() => { /* this clip stays silent; the generated sound covers it */ });
    }
  }
}

function playClip(name, recipe, master) {
  const ctx = getAudioContext();
  const list = clips.get(name);
  if (!ctx || ctx.state !== 'running' || !list?.length) return false;
  const i = (nextClip.get(name) ?? 0) % list.length;
  nextClip.set(name, i + 1);
  const source = ctx.createBufferSource();
  source.buffer = list[i];
  const gain = ctx.createGain();
  gain.gain.value = (recipe.volume ?? 0.5) * master;
  source.connect(gain).connect(ctx.destination);
  source.start();
  return true;
}

export function installSfx(soundData) {
  EventBus.on('audio:state', ({ state }) => { if (state === 'running') loadClips(soundData); });
  EventBus.on('sfx', ({ name }) => {
    const recipe = soundData.sounds[name];
    if (!recipe || getSettings()?.sound === false) return;
    if (recipe.files && playClip(name, recipe, soundData.master)) return;
    if (!recipe.wave && !recipe.notes) return;
    // A recipe with 'notes' plays several tones, each starting 'at' ms in (a chime).
    if (recipe.notes) for (const n of recipe.notes) play(n, soundData.master, (n.at ?? 0) / 1000);
    else play(recipe, soundData.master);
  });
  // Every button press gets a soft click.
  document.addEventListener('click', (e) => { if (e.target.closest?.('button')) EventBus.emit('sfx', { name: 'click' }); }, true);
}
