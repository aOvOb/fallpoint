// 시드 난수 생성기(mulberry32). 순수 모듈.

// 32비트 정수 섞기(murmur3 마무리). 판 시드에서 테마와 배치 번호를 뽑을 때 쓴다. 전투 난수(createRng)와 따로라 전투 난수 순서를 바꾸지 않는다.
export function mix32(x) {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B);
  h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
  return (h ^ (h >>> 16)) >>> 0;
}

export const ARRANGE_COUNT = 4; // 같은 테마 안에서 지형 요소 위치를 다시 뽑는 배치 번호의 수(0~3)

// 자리(slot)마다 테마 A, B 중 무엇을 쓸지(0 또는 1). 판 시드로만 정한다.
export function themePick(seed, slot) {
  return (mix32((seed | 0) + Math.imul(0x9E3779B1, slot + 1)) >>> 7) & 1;
}

// 깊이(depth)에서 쓸 배치 번호 0~3. 원정과 심층 낙하가 같은 식을 쓴다.
export function arrangementOf(seed, depth) {
  return (mix32((seed | 0) ^ Math.imul(depth, 0x85EBCA6B)) >>> 11) % ARRANGE_COUNT;
}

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
