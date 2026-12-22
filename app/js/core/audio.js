// Audio unlock. Browsers (and Rool) start audio suspended until a user gesture.
// Call unlockAudio() from the first pointerdown.

import { EventBus } from './event-bus.js?v=0.19.80';

let context = null;

export function getAudioContext() {
  return context;
}

export async function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) {
    EventBus.emit('audio:unavailable');
    return null;
  }
  context ??= new Ctx();
  if (context.state !== 'running') {
    try { await context.resume(); } catch { /* reported below */ }
  }
  EventBus.emit('audio:state', { state: context.state, sampleRate: context.sampleRate });
  return context;
}

// Placeholder confirmation blip until real sound data exists.
export function playBlip() {
  if (!context || context.state !== 'running') return;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = 'square';
  osc.frequency.value = 440;
  gain.gain.setValueAtTime(0.08, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.12);
  osc.connect(gain).connect(context.destination);
  osc.start();
  osc.stop(context.currentTime + 0.12);
}
