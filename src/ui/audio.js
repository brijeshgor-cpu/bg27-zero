// Small synthesised sounds (Web Audio) and vibration. Silent until the first tap, as browsers require.
let ctx = null, on = true;
export const setSound = (v) => { on = v; };
function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(f, dur = 0.08, type = 'triangle', vol = 0.12, at = 0) {
  if (!on) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
export const sfx = {
  unlock: () => ac(),
  play: () => { tone(520, 0.07); tone(780, 0.06, 'triangle', 0.08, 0.04); },
  draw: () => tone(260, 0.09, 'sine', 0.1),
  action: () => { tone(400, 0.08, 'square', 0.06); tone(300, 0.1, 'square', 0.05, 0.06); },
  call: () => { tone(660, 0.08); tone(880, 0.12, 'triangle', 0.1, 0.07); },
  penalty: () => { tone(220, 0.16, 'sawtooth', 0.06); try { navigator.vibrate && navigator.vibrate(60); } catch (e) { /* ignore */ } },
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.14, 'triangle', 0.1, i * 0.09)),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.16, 'sine', 0.08, i * 0.1)),
};
sfx.turn = () => { tone(587, 0.1, 'sine', 0.09); tone(880, 0.16, 'sine', 0.09, 0.1); try { navigator.vibrate && navigator.vibrate(25); } catch (e) { /* ignore */ } };
