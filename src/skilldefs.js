// 스킬 id로 찾는 통합 표. data.js의 SKILLS(하람)와 kits.js의 KIT_SKILLS(새 인양사)를 한 번 합친다.
// 순수 모듈이다(rng, mathx, pool과 같은 층). 모듈 로드 때 한 번 만들고 동결한다.
import { SKILLS } from './data.js';
import { KIT_SKILLS } from './kits.js';

export const SKILL_DEFS = Object.freeze({ ...SKILLS, ...KIT_SKILLS });

// 스킬의 조준 방식. 표에 aim이 없으면 point(기존 하람 스킬), 이동기와 활공은 none이다.
export function aimKindOf(id) {
  const d = SKILL_DEFS[id];
  if (!d) return 'none';
  if (d.aim) return d.aim;
  return d.aimRange !== undefined || d.reach !== undefined ? 'point' : 'none';
}
