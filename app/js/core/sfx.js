// Generated sound effects: short tones and noise bursts made with WebAudio, no files.
// Recipes: data/sounds.json. Plays on 'sfx' { name }; silent when Sound is off in Settings
// or before the first tap has unlocked audio.

import { EventBus } from './event-bus.js?v=0.18.20';
import { getAudioContext } from './audio.js?v=0.18.20';
import { getSettings } from './settings.js?v=0.18.20';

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

export function installSfx(soundData) {
  EventBus.on('sfx', ({ name }) => {
    const recipe = soundData.sounds[name];
    if (!recipe || getSettings()?.sound === false) return;
    // A recipe with 'notes' plays several tones, each starting 'at' ms in (a chime).
    if (recipe.notes) for (const n of recipe.notes) play(n, soundData.master, (n.at ?? 0) / 1000);
    else play(recipe, soundData.master);
  });
  // Every button press gets a soft click.
  document.addEventListener('click', (e) => { if (e.target.closest?.('button')) EventBus.emit('sfx', { name: 'click' }); }, true);
}
