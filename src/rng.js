// 시드 난수 생성기(mulberry32). 순수 모듈.

export function createRng(seed) {
  let s = (seed | 0) >>> 0;
  const rng = {
    next() {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    range(min, max) {
      return min + rng.next() * (max - min);
    },
    int(min, max) {
      return min + Math.floor(rng.next() * (max - min + 1));
    },
    chance(p) {
      return rng.next() < p;
    },
    pick(arr) {
      return arr[Math.floor(rng.next() * arr.length)];
    },
    weighted(weights) {
      let total = 0;
      for (let i = 0; i < weights.length; i++) total += weights[i];
      if (!(total > 0)) return -1;
      let r = rng.next() * total;
      let last = -1;
      for (let i = 0; i < weights.length; i++) {
        const w = weights[i];
        if (w <= 0) continue;
        last = i;
        if (r < w) return i;
        r -= w;
      }
      return last;
    },
    weightedKeys(obj, keys) {
      let total = 0;
      for (let i = 0; i < keys.length; i++) total += obj[keys[i]];
      if (!(total > 0)) return null;
      let r = rng.next() * total;
      let last = null;
      for (let i = 0; i < keys.length; i++) {
        const w = obj[keys[i]];
        if (w <= 0) continue;
        last = keys[i];
        if (r < w) return last;
        r -= w;
      }
      return last;
    },
  };
  return rng;
}
