// Looping ambient sounds that rise and fall with distance (the waterfall's rumble).
// Recipes: data/sounds.json "ambient". Plays on 'ambient' { name, level } (level 0..1, from
// game.js each turn); silent when Sound is off in Settings or before audio is unlocked.

import { EventBus } from './event-bus.js?v=0.19.40';
import { getAudioContext } from './audio.js?v=0.19.40';
import { getSettings } from './settings.js?v=0.19.40';

const loops = new Map(); // name -> { gain }

// Two seconds of filtered noise, looped: long enough that the loop isn't heard.
function loopBuffer(ctx) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  let x = 54321; // fixed pattern: sound never touches game randomness
  for (let i = 0; i < ch.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; ch[i] = (x / 0x3fffffff) - 1; }
  return buf;
}

function loopFor(ctx, name, recipe) {
  if (loops.has(name)) return loops.get(name);
  const source = ctx.createBufferSource();
  source.buffer = loopBuffer(ctx);
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = recipe.filter.type;
  filter.frequency.value = recipe.filter.freq;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start();
  const loop = { gain };
  loops.set(name, loop);
  return loop;
}

function setLevel(soundData, name, level) {
  const ctx = getAudioContext();
  const recipe = soundData.ambient?.[name];
  if (!ctx || ctx.state !== 'running' || !recipe) return;
  if (!loops.has(name) && level <= 0) return;
  const on = getSettings()?.sound !== false;
  const target = on ? Math.max(0, Math.min(1, level)) * recipe.gain * soundData.master : 0;
  const { gain } = loopFor(ctx, name, recipe);
  gain.gain.setTargetAtTime(target, ctx.currentTime, recipe.fadeSeconds ?? 0.4);
}

export function installAmbience(soundData) {
  EventBus.on('ambient', ({ name, level }) => setLevel(soundData, name, level));
  const hush = () => { for (const name of loops.keys()) setLevel(soundData, name, 0); };
  for (const e of ['run:starting', 'ui:mainMenu', 'player:died', 'player:won']) EventBus.on(e, hush);
}
