// Seeded random numbers. Every random draw in the engine comes from here, so a seed reproduces a game exactly.
export function hashSeed(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= 0x9e; h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.normal = () => { const u = Math.max(f(), 1e-9), v = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  f.weighted = (w) => { // w: {key: weight}
    const keys = Object.keys(w); let tot = 0;
    for (const k of keys) tot += Math.max(0, w[k]);
    let x = f() * tot;
    for (const k of keys) { x -= Math.max(0, w[k]); if (x <= 0) return k; }
    return keys[keys.length - 1];
  };
  return f;
}

export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// A 128-bit generator (sfc32) for shuffling. Its four state words come from hashing the seed with four salts, so a
// long random seed (see newSeed) reaches far more deck orders than one 32-bit number could. Still fully seeded:
// the same seed and parts always give the same shuffle, which is what resume and the Daily Challenge rely on.
export function rng128(...parts) {
  let a = hashSeed(...parts, 'a'), b = hashSeed(...parts, 'b'), c = hashSeed(...parts, 'c'), d = hashSeed(...parts, 'd') | 1;
  const f = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const u = (t + d) | 0;
    c = (c + u) | 0;
    return (u >>> 0) / 4294967296;
  };
  for (let i = 0; i < 16; i++) f();   // let the state mix before the first draw
  f.range = (lo, hi) => lo + (hi - lo) * f();
  return f;
}

// A fresh 128-bit match seed from the browser's cryptographic random source (Math.random as a fallback).
export function newSeed() {
  const w = new Uint32Array(4);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(w);
  else for (let i = 0; i < 4; i++) w[i] = Math.floor(Math.random() * 4294967296);
  return Array.from(w, (x) => x.toString(16).padStart(8, '0')).join('');
}
