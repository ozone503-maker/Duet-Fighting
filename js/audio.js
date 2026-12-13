// Every sound is synthesized live: no audio files to load.
let ctx = null, master = null, crowd = null;
export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor(); master.connect(comp); comp.connect(ctx.destination);
    startCrowd();
  } catch { ctx = null; }
}
function noiseBuf(sec = 1) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
let NB = null;
function noise(t, dur, f0, f1, q, gain, type = 'bandpass') {
  NB = NB || noiseBuf(1);
  const s = ctx.createBufferSource(); s.buffer = NB;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
function tone(t, dur, f0, f1, gain, type = 'sine') {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function startCrowd() {
  NB = NB || noiseBuf(1);
  const s = ctx.createBufferSource(); s.buffer = noiseBuf(3); s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 0.6;
  crowd = ctx.createGain(); crowd.gain.value = 0.03;
  s.connect(f); f.connect(crowd); crowd.connect(master); s.start();
}
export const sfx = {
  swing(heavy) { if (!ctx) return; const t = ctx.currentTime; noise(t, heavy ? 0.22 : 0.14, 2200, 500, 1.2, heavy ? 0.35 : 0.22); },
  hit(heavy, zone) {
    if (!ctx) return; const t = ctx.currentTime;
    tone(t, heavy ? 0.28 : 0.18, zone === 'high' ? 160 : 110, 40, heavy ? 0.9 : 0.6);
    noise(t, 0.12, 3000, 800, 0.8, heavy ? 0.7 : 0.45);
    tone(t, 0.06, 900, 300, 0.25, 'square');
    if (crowd) { crowd.gain.cancelScheduledValues(t); crowd.gain.setValueAtTime(heavy ? 0.12 : 0.07, t); crowd.gain.exponentialRampToValueAtTime(0.03, t + 1.2); }
  },
  block() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.08, 520, 260, 0.35, 'triangle'); noise(t, 0.06, 4000, 2000, 2, 0.3); },
  bell(times = 1) {
    if (!ctx) return; const t = ctx.currentTime;
    for (let i = 0; i < times; i++) for (const [f, g] of [[880, 0.4], [1320, 0.2], [2210, 0.12]]) tone(t + i * 0.35, 1.4, f, f * 0.995, g);
  },
  ko() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.8, 90, 30, 1); noise(t, 0.5, 1200, 200, 0.7, 0.6); if (crowd) { crowd.gain.setValueAtTime(0.25, t); crowd.gain.exponentialRampToValueAtTime(0.03, t + 3); } },
};
export function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch { /* not supported */ } }
