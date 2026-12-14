// 인양사 해금 판정. 순수 모듈이다. 설계 CHARACTER_DESIGN 3.1, 3.4.
// save.chars를 읽고 고친다. save.js가 검증 끝에 applyUnlocks를 부른다.
import { CHARACTERS, CHARACTER_ORDER, UNLOCKS } from './kits.js';

// 해금 조건이 세는 값. 저장에서 바로 읽는다.
export function statValue(save, stat) {
  if (stat === 'clears') return save.stats ? save.stats.clears : 0;
  if (stat === 'deepBest') {
    let best = 0;
    const inf = save.infinite;
    if (inf) {
      for (const k of Object.keys(inf)) {
        const r = inf[k];
        if (r && typeof r.bestDepth === 'number' && r.bestDepth > best) best = r.bestDepth;
      }
    }
    return best;
  }
  const t = save.chars ? save.chars.tally : null;
  return t && typeof t[stat] === 'number' ? t[stat] : 0;
}

export function isUnlocked(save, id) {
  return save.chars.unlocked.indexOf(id) >= 0;
}

// 조건 진행. { have, need, done }. 조건이 없는 인양사(하람)는 done이 참이다.
export function unlockProgress(save, id) {
  const u = UNLOCKS[id];
  if (!u) return { have: 1, need: 1, done: true };
  const have = Math.min(statValue(save, u.stat), u.need);
  return { have, need: u.need, done: have >= u.need };
}

// 조건을 채운 인양사를 unlocked에 넣는다. ready가 아닌 인양사는 열지 않는다.
// 새로 열린 id 목록을 돌려준다. 여러 번 불러도 결과가 같다(두 번째부터 빈 목록).
export function applyUnlocks(save) {
  const opened = [];
  for (let i = 0; i < CHARACTER_ORDER.length; i++) {
    const id = CHARACTER_ORDER[i];
    if (!CHARACTERS[id].ready || isUnlocked(save, id)) continue;
    if (unlockProgress(save, id).done) {
      save.chars.unlocked.push(id);
      opened.push(id);
    }
  }
  return opened;
}

// 연출을 아직 안 본, 이미 열린 인양사 id 목록
export function unseenChars(save) {
  const out = [];
  for (let i = 0; i < CHARACTER_ORDER.length; i++) {
    const id = CHARACTER_ORDER[i];
    if (isUnlocked(save, id) && save.chars.seen.indexOf(id) < 0) out.push(id);
  }
  return out;
}
