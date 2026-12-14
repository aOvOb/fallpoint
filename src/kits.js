// 캐릭터와 레벨 업 카드 표. 설계 SKILLS_LEVELUP_DESIGN 3장, 1.3.
// 순수 데이터 모듈이다. 다른 모듈을 import하지 않는다(data와 같은 층). 모듈 로드 때 한 번 깊은 동결한다.

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

export const CHARACTERS = deepFreeze({
  haram: {
    name: '하람', title: '인양사',
    base: { hp: 200, atk: 10, armor: 0, critChance: 0.05, critDamage: 1.5, moveSpeed: 7, regenPct: 0.005 },
    weapons: ['rifle', 'shotgun', 'rail'],   // 쓸 수 있는 무기 종류
    skills: ['shatter', 'orbital', 'dive'],  // 단추 A, B, C 순서. SKILLS의 id
    dash: 'dash',
    passive: null,                           // 나중에 { id, p }
    cards: null,                             // null이면 LEVEL_CARDS 전체
  },
});
export const DEFAULT_CHARACTER = 'haram';

export const CARD_CATEGORIES = deepFreeze(['attack', 'survival', 'mobility']);

// stat은 능력치 이름이다. value는 1장당 값이고 단위는 stats.js와 같다(Pct는 퍼센트, regenPct는 비율, 초는 초).
// atkLevel, hpLevel은 레벨 배수에 더하는 값이다. cap 0은 상한 없음.
export const LEVEL_CARDS = deepFreeze({
  edge:       { cat: 'attack',   name: '날 세우기',   desc: '공격력 +8%',               stat: 'atkLevel',         value: 0.08,  cap: 0 },
  overload:   { cat: 'attack',   name: '과충전',      desc: '스킬 피해 +12%',           stat: 'skillDmgPct',      value: 12,    cap: 5 },
  rapid:      { cat: 'attack',   name: '속사 조율',   desc: '공격 속도 +8%',            stat: 'atkSpdPct',        value: 8,     cap: 5 },
  plating:    { cat: 'survival', name: '겹판',        desc: '최대 체력 +8%',            stat: 'hpLevel',          value: 0.08,  cap: 0 },
  buffer:     { cat: 'survival', name: '충격 흡수',   desc: '받는 피해 -6%',            stat: 'dmgTakenPct',      value: 6,     cap: 5 },
  mend:       { cat: 'survival', name: '자가 수복',   desc: '체력 재생 초당 +0.2%',     stat: 'regenPct',         value: 0.002, cap: 4 },
  stride:     { cat: 'mobility', name: '가벼운 발',   desc: '이동 속도 +6%',            stat: 'moveSpdPct',       value: 6,     cap: 4 },
  thruster:   { cat: 'mobility', name: '추진기 정비', desc: '점멸 추진 대기시간 -10%',  stat: 'dashCdrPct',       value: 10,    cap: 4 },
  afterimage: { cat: 'mobility', name: '잔상',        desc: '점멸 추진 무적 +0.1초',    stat: 'dashInvulnBonus',  value: 0.1,   cap: 3 },
});
