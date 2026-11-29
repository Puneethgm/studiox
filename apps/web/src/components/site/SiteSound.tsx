'use client';

import { useEffect } from 'react';

// Soft UI "press" click, synthesised with Web Audio (no audio files). Three layers fired together:
// a tiny band-passed noise tap, a low triangle "body", and a bright FM sine "tick".
type Layer = {
  type: OscillatorType | 'noise';
  f?: [number, number];
  fm?: [number, number]; // [ratio, depth]
  bandpass?: [number, number]; // [frequency, Q]
  attack: number;
  decay: number;
  release: number;
  gain: number;
};

// Solid (ink) buttons: low, rounded "press".
const PRESS: Layer[] = [
  { type: 'noise', bandpass: [2100, 0.9], attack: 0, decay: 0.006, release: 0.003, gain: 0.124 },
  { type: 'triangle', f: [520, 430], attack: 0.001, decay: 0.038, release: 0.014, gain: 0.698 },
  { type: 'sine', f: [1220, 880], fm: [0.5, 35], attack: 0.001, decay: 0.018, release: 0.007, gain: 0.203 },
];

// Links, nav items and light/glass buttons: bright, crisp "ghost" tick.
const GHOST: Layer[] = [
  { type: 'noise', bandpass: [7200, 1.1], attack: 0, decay: 0.004, release: 0.002, gain: 0.25 },
  { type: 'sine', f: [2200, 1800], fm: [0.5, 42], attack: 0, decay: 0.014, release: 0.005, gain: 0.683 },
  { type: 'triangle', f: [320, 240], attack: 0, decay: 0.021, release: 0.008, gain: 0.25 },
];

const FLOOR = 1e-4;
let ctx: AudioContext | null = null;

function play(layers: Layer[]) {
  try {
    ctx ??= new AudioContext({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') void ctx.resume();
    const c = ctx;
    const t = c.currentTime;
    for (const l of layers) {
      const dur = l.attack + l.decay + l.release;
      const env = c.createGain();
      env.gain.setValueAtTime(FLOOR, t);
      if (l.attack > 0) env.gain.linearRampToValueAtTime(l.gain, t + l.attack);
      else env.gain.setValueAtTime(l.gain, t);
      env.gain.setTargetAtTime(FLOOR, t + l.attack, l.decay / 3);
      env.connect(c.destination);

      let src: AudioScheduledSourceNode;
      if (l.type === 'noise') {
        const buf = c.createBuffer(1, Math.ceil(c.sampleRate * (dur + 0.1)), c.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const n = c.createBufferSource();
        n.buffer = buf;
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        [bp.frequency.value, bp.Q.value] = l.bandpass!;
        n.connect(bp).connect(env);
        src = n;
      } else {
        const o = c.createOscillator();
        o.type = l.type;
        const [f0, f1] = l.f!;
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(f1, t + dur);
        if (l.fm) {
          const m = c.createOscillator();
          const mg = c.createGain();
          m.frequency.value = f0 * l.fm[0];
          mg.gain.value = l.fm[1];
          m.connect(mg).connect(o.frequency);
          m.start(t);
          m.stop(t + dur + 0.1);
        }
        o.connect(env);
        src = o;
      }
      src.start(t);
      src.stop(t + dur + 0.1);
      src.onended = () => env.disconnect();
    }
  } catch {
    /* audio unavailable: stay silent */
  }
}

/** Mount once per marketing page: plays a click when a link or button is clicked (on release). */
export function SiteSound() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const el = (e.target as Element | null)?.closest('a, button, [role="button"], summary, label');
      if (!el || el.matches(':disabled, [aria-disabled="true"]')) return;
      play(/\bbg-site-ink2?\b/.test(el.className.toString()) ? PRESS : GHOST);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
  return null;
}
