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
