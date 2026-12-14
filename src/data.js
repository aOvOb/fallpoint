// 게임 데이터 표. 설계 2.2 그대로. 기획 4, 5, 6, 7, 8.2, 9, 12.7 표를 옮겼다.
// 모든 표는 모듈 로드 때 한 번 깊은 동결한다.

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

export const RARITY = deepFreeze({ COMMON: 0, UNCOMMON: 1, RARE: 2, EPIC: 3, LEGENDARY: 4, SET: 5 });
export const RARITY_RANK = deepFreeze([0, 1, 2, 3, 4, 4]); // "희귀도가 낮은 것" 비교와 최소 희귀도 판정
export const RARITIES = deepFreeze([ // 인덱스 = rarity
  { name: '일반', color: '#C8CCD0', baseMult: 1.0, affixCount: 0, maxEnh: 2,  baseWeight: 60  },
  { name: '고급', color: '#5FD068', baseMult: 1.1, affixCount: 1, maxEnh: 4,  baseWeight: 28  },
  { name: '희귀', color: '#4AA3FF', baseMult: 1.2, affixCount: 2, maxEnh: 6,  baseWeight: 9.5 },
  { name: '영웅', color: '#B06CFF', baseMult: 1.3, affixCount: 4, maxEnh: 8,  baseWeight: 2.0 },
  { name: '전설', color: '#FF9A2E', baseMult: 1.4, affixCount: 3, maxEnh: 10, baseWeight: 0.2 },
  { name: '세트', color: '#2EE6C8', baseMult: 1.3, affixCount: 3, maxEnh: 10, baseWeight: 0.3 },
]); // 기본 가중치는 items.js의 rarityWeights가 읽는다. Q 적용 식(기획 9.3)은 그쪽에 있다

export const SLOTS = deepFreeze(['weapon', 'head', 'body', 'legs', 'core', 'module']);
export const SLOT_INFO = deepFreeze({ // 기본값 = a + b x ilvl
  weapon: { name: '무기', weight: 20, base: 'atk',    a: 10, b: 3,   category: 'weapon',  icon: '◆' },
  head:   { name: '머리', weight: 16, base: 'hp',     a: 20, b: 6,   category: 'armor',   icon: '▲' },
  body:   { name: '몸통', weight: 16, base: 'armor',  a: 5,  b: 3,   category: 'armor',   icon: '■' },
  legs:   { name: '다리', weight: 16, base: 'hp',     a: 15, b: 4,   category: 'armor',   icon: '▼' },
  core:   { name: '코어', weight: 16, base: 'atkPct', a: 4,  b: 0.4, category: 'trinket', icon: '●' },
  module: { name: '모듈', weight: 16, base: 'hpPct',  a: 4,  b: 0.4, category: 'trinket', icon: '⬢' },
});

export const WEAPON_TYPES = deepFreeze(['rifle', 'shotgun', 'rail']);
export const WEAPONS = deepFreeze({
  rifle:   { name: '연사총', interval: 0.25, coef: 1.0, pellets: 1, spreadDeg: 0,  range: 28, pierce: false, procCoef: 1.0, critBonus: 0 },
  shotgun: { name: '산탄포', interval: 0.9,  coef: 0.5, pellets: 8, spreadDeg: 12, range: 14, pierce: false, procCoef: 0.3, critBonus: 0 },
  rail:    { name: '레일건', interval: 1.2,  coef: 5.2, pellets: 1, spreadDeg: 0,  range: 40, pierce: true,  procCoef: 2.5, critBonus: 0.10 },
});

export const SKILLS = deepFreeze({
  shatter: { name: '파쇄탄',    cd: 5,  coef: 4.5, radius: 5, speed: 60, procCoef: 1.0, aimRange: 24 },
  orbital: { name: '궤도 낙하', cd: 14, coef: 9.0, radius: 7, delay: 0.8, stun: 1.0, procCoef: 1.0, aimRange: 24 },
  dash:    { name: '점멸 추진', cd: 4,  dist: 8, time: 0.2, invuln: 0.3 },
  // 내리꽂기(스킬 설계 2.2). 계수, 반경, 이동 시간은 낙차 H(m)에 따라 base + perM x H. hMax는 H의 상한, hitDy는 충격파가 닿는 지면 높이 차
  dive:    { name: '내리꽂기', cd: 9, coef: 3.0, coefPerM: 0.25, radius: 4, radiusPerM: 0.07, stun: 0.6, procCoef: 1.0,
             timeBase: 0.45, timePerM: 0.015, tail: 0.2, reach: 16, fallbackReach: 8, hop: 2.0, hMax: 28, hitDy: 4 },
  // 활공(무기 스킬 설계 4.2). 공중에서 점프 입력. dur는 최대 지속(초), speedMult는 이동 속도 배수,
  // fallSpeed는 고정 하강 속도(m/s), liftMin은 펴는 순간 수직 속도 하한(m/s)
  glide:   { name: '활공',      cd: 6,  dur: 2.5, speedMult: 1.7, fallSpeed: 2.5, liftMin: 4 },
});

const ALL_ATK = ['weapon', 'core', 'module'];
export const AFFIXES = deepFreeze({ // 키 = 옵션 번호, 표 순서 유지. pct=false는 A1, A11, D1, D3, D4
  A1:  { name: '공격력',                  stat: 'atkFlat',       min: 3,  max: 6,  g: 0.10, pct: false, slots: ALL_ATK.slice() },
  A2:  { name: '공격력 %',                stat: 'atkPct',        min: 4,  max: 8,  g: 0.03, pct: true,  slots: ['weapon', 'core'] },
  A3:  { name: '공격 속도 %',             stat: 'atkSpdPct',     min: 3,  max: 6,  g: 0.03, pct: true,  slots: ['weapon', 'core', 'module', 'legs'] },
  A4:  { name: '치명타 확률 %',           stat: 'critChancePct', min: 2,  max: 4,  g: 0.03, pct: true,  slots: ['weapon', 'head', 'core', 'module'] },
  A5:  { name: '치명타 피해 %',           stat: 'critDmgPct',    min: 8,  max: 15, g: 0.03, pct: true,  slots: ['weapon', 'head', 'core', 'module'] },
  A6:  { name: '스킬 피해 %',             stat: 'skillDmgPct',   min: 6,  max: 12, g: 0.03, pct: true,  slots: ['weapon', 'head', 'core', 'module'] },
  A7:  { name: '재사용 대기시간 감소 %',  stat: 'cdrPct',        min: 3,  max: 6,  g: 0,    pct: true,  slots: ['head', 'core', 'module'] },
  A8:  { name: '정예와 보스 대상 피해 %', stat: 'eliteDmgPct',   min: 5,  max: 10, g: 0.03, pct: true,  slots: ALL_ATK.slice() },
  A9:  { name: '발동 효과 피해 %',        stat: 'procDmgPct',    min: 8,  max: 15, g: 0.03, pct: true,  slots: ALL_ATK.slice() },
  A10: { name: '폭발과 범위 반경 %',      stat: 'aoePct',        min: 5,  max: 10, g: 0,    pct: true,  slots: ['weapon', 'core'] },
  A11: { name: '처치 시 체력 회복',       stat: 'killHeal',      min: 2,  max: 4,  g: 0.10, pct: false, slots: ['weapon', 'body', 'module'] },
  D1:  { name: '최대 체력',               stat: 'hpFlat',        min: 15, max: 30, g: 0.10, pct: false, slots: ['head', 'body', 'legs', 'module'] },
  D2:  { name: '최대 체력 %',             stat: 'hpPct',         min: 3,  max: 6,  g: 0.03, pct: true,  slots: ['head', 'body', 'legs'] },
  D3:  { name: '방어도',                  stat: 'armorFlat',     min: 4,  max: 8,  g: 0.10, pct: false, slots: ['head', 'body', 'legs'] },
  D4:  { name: '초당 체력 재생',          stat: 'regenFlat',     min: 1,  max: 2,  g: 0.10, pct: false, slots: ['body', 'legs', 'module'] },
  D5:  { name: '이동 속도 %',             stat: 'moveSpdPct',    min: 3,  max: 6,  g: 0,    pct: true,  slots: ['legs'] },
  D6:  { name: '점멸 추진 대기시간 감소 %', stat: 'dashCdrPct',  min: 5,  max: 10, g: 0,    pct: true,  slots: ['legs'] },
  U1:  { name: '섬광 획득 %',             stat: 'fluxPct',       min: 5,  max: 10, g: 0,    pct: true,  slots: ['head', 'legs', 'module'] },
  U2:  { name: '장비 발견 %',             stat: 'findPct',       min: 3,  max: 6,  g: 0.03, pct: true,  slots: ['head', 'core', 'module'] },
});
export const AFFIX_IDS = deepFreeze(Object.keys(AFFIXES));

export const LEGENDARIES = deepFreeze({ // name, slot, weaponType(무기 외 null), axis, desc, p
  L1:  { name: '천둥새김', slot: 'weapon', weaponType: 'rifle', axis: '적중 발동',
         desc: '적중 시 20% x 발동 계수 확률로 연쇄 번개. 공격력의 80%, 반경 10 m 안에서 최대 4명에게 튄다.',
         p: { chance: 0.20, coef: 0.8, radius: 10, jumps: 4 } },
  L2:  { name: '잿불 아가리', slot: 'weapon', weaponType: 'shotgun', axis: '처치 연쇄',
         desc: '처치한 적이 폭발한다. 반경 5 m에 공격력의 200%, 3초 화상(초당 공격력의 40%). 이 폭발로 처치해도 다시 폭발한다. 연쇄는 한 번의 발사에서 최대 5단계.',
         p: { radius: 5, coef: 2.0, burnTime: 3, burnCoef: 0.4, maxDepth: 5 } },
  L3:  { name: '긴 침묵', slot: 'weapon', weaponType: 'rail', axis: '치명 저격',
         desc: '치명타 피해 +60%. 치명타가 아닌 발사마다 다음 발사의 치명타 확률 +25%가 쌓이고, 치명타가 나면 사라진다.',
         p: { critDmg: 0.60, stackCrit: 0.25 } },
  L4:  { name: '별지기의 눈', slot: 'head', weaponType: null, axis: '스킬 강화',
         desc: '궤도 낙하가 3번 연속 떨어진다. 한 번의 피해는 60%, 간격 0.4초, 2번째와 3번째는 반경 12 m 안의 다른 적 위치에 떨어진다.',
         p: { count: 3, dmgMult: 0.6, interval: 0.4, radius: 12 } },
  L5:  { name: '굶주린 관', slot: 'head', weaponType: null, axis: '처치 연쇄',
         desc: '처치 시 5초 동안 공격 속도 +4%. 최대 10번 쌓이고, 처치할 때마다 시간이 다시 5초가 된다.',
         p: { atkSpd: 4, maxStacks: 10, time: 5 } },
  L6:  { name: '가시 용광로', slot: 'body', weaponType: null, axis: '버티며 반격',
         desc: '피격 시 반경 6 m에 방어도의 400% 피해. 0.5초에 한 번만 발동. 이 피해는 발동 효과로 취급한다.',
         p: { radius: 6, armorCoef: 4.0, icd: 0.5 } },
  L7:  { name: '이중 약실', slot: 'body', weaponType: null, axis: '스킬 강화',
         desc: '파쇄탄을 2번까지 모아 둔다. 파쇄탄이 터진 자리에 4초 동안 반경 5 m 불길이 남는다(초당 공격력의 80%).',
         p: { charges: 2, fireTime: 4, fireRadius: 5, fireCoef: 0.8 } },
  L8:  { name: '꼬리별 추진기', slot: 'legs', weaponType: null, axis: '기동',
         desc: '점멸 추진 경로에 3초 동안 불길이 남는다(초당 공격력의 150%). 이동 속도 증가 1%마다 모든 피해 +1%.',
         p: { fireTime: 3, fireCoef: 1.5, fireRadius: 1.5, dmgPerMovePct: 1 } },
  L9:  { name: '쌍둥이 심장', slot: 'core', weaponType: null, axis: '적중 발동',
         desc: '기본 공격을 쏠 때 25% 확률로 한 번 더 쏜다. 추가 발사도 발동 효과를 판정한다.',
         p: { chance: 0.25 } },
  L10: { name: '메아리 상자', slot: 'module', weaponType: null, axis: '스킬 강화',
         desc: '스킬을 쓰면 30% 확률로 0.5초 뒤 같은 스킬이 50% 피해로 한 번 더 나간다. 내리꽂기는 착지 0.5초 뒤 같은 자리에 충격파가 난다.',
         p: { chance: 0.30, delay: 0.5, dmgMult: 0.5 } },
}); // L11, L12는 MVP 밖이라 넣지 않는다

// 원정 중 쌓이는 아이템(무기 스킬 설계 1, 2장). 쌓임은 종류별 정수 n이다.
// 단계 쌓임: n이 STACK_STEPS의 각 값 이상이면 한 칸씩 오른다(대상 수, 반경, 경직, 튐 수).
export const STACK_STEPS = deepFreeze([3, 6]);
// 보조 무장 공통 손잡이. 계수는 c1 x coefMult x (1 + perStack x (n - 1)). 처음 얻을 때 타이머는 주기 x startStagger x 종류 번호
export const SIDEARM_TUNE = deepFreeze({ coefMult: 1.0, perStack: 0.2, startStagger: 0.25 });
// 보조 무장 4종. 객체 칸 순서가 종류 번호다. 배열 값은 [기본, n 3 이상, n 6 이상].
// arc(연쇄 방전)는 전격기 무기 종류가 들어가는 10단계 전까지 장비에서 얻을 수 없다.
export const SIDEARMS = deepFreeze({
  rifle:   { name: '갈래탄',    color: '#FFE14D', period: 1.2, c1: 0.30, range: 8, targets: [2, 3, 4] },
  shotgun: { name: '파편 작렬', color: '#FF7A45', period: 2.4, c1: 0.60, radius: [3, 3.5, 4] },
  rail:    { name: '관통 섬광', color: '#8FE8FF', period: 3.0, c1: 0.80, length: 40, stun: [0, 0.3, 0.5] },
  arc:     { name: '연쇄 방전', color: '#B58CFF', period: 2.0, c1: 0.40, radius: 8, jumps: [2, 3, 4] },
});
// 부위 쌓임 5종과 탐사 신호기. formula는 1.3의 공식 종류.
// linear: 효과 = per x n. diminish: 효과 = 1 - 1 / (1 + k x n). capped: linear이되 CAPS 상한을 함께 쓴다.
// step: 단계 효과(신호기). n 3 이상은 하나마다 섬광 획득 flux %, 최대 fluxMax %.
export const STACKS = deepFreeze({
  head:    { name: '표적 렌즈',   slot: 'head',   stat: 'critDmgPct',   formula: 'linear',   per: 4 },
  body:    { name: '반응 장갑',   slot: 'body',   stat: 'dmgTakenPct',  formula: 'diminish', k: 0.03 },
  legs:    { name: '탄성 관절',   slot: 'legs',   stat: 'moveSpdPct',   formula: 'capped',   per: 1.5 },
  core:    { name: '과급 코어',   slot: 'core',   stat: 'atkLevelMult', formula: 'linear',   per: 0.025 },
  module:  { name: '수복 회로',   slot: 'module', stat: 'hpLevelMult',  formula: 'linear',   per: 0.025 },
  scanner: { name: '탐사 신호기', slot: null,     stat: null,           formula: 'step',     flux: 5, fluxMax: 20 },
});
export const STACK_IDS = deepFreeze(['rifle', 'shotgun', 'rail', 'arc', 'head', 'body', 'legs', 'core', 'module', 'scanner']);
export const STACK_WEIGHT = deepFreeze([1, 1, 2, 3, 3, 3]); // 인덱스 = 주운 장비 희귀도, 값 = 오르는 쌓임

// 장비가 아닌 원정 한정 특수 아이템. chance는 드롭 출처별 확률이고 전용 난수(run.relicRng)로 굴린다.
export const RELICS = deepFreeze({
  scanner: { name: '탐사 신호기', rarity: RARITY.EPIC, color: '#B06CFF', stack: 'scanner',
             chance: { large: 0.15, sealed: 0.20, boss: 0.15, elite: 0.02 },
             // 드롭 객체. 장비 모양을 흉내 낸 고정 객체라 가방에 들어가지 않고 쌓임만 올린다(runlogic의 addToBag).
             item: { relic: 'scanner', rarity: RARITY.EPIC, slot: null, name: '탐사 신호기' },
             desc: '상자와 비컨 표식이 보인다.' },
});

// 강화 아이템 20종(무기 스킬 설계 1.2). 원정 안에서만 쌓이고 원정이 끝나면 재료로 바뀐다. 객체 칸 순서가 표 순서다.
// tier: common, rare, legend, special. cat: atk, def, util. 쌓임 n의 효과는 formula로 읽는다(1.3).
//   linear: 값 = per x n. diminish: 1 - 1 / (1 + k x n). prob: 1 - (1 - p)^n, 상한 cap. step, count, sidearm: 아이템마다 다른 규칙.
//   capped는 linear이되 CAPS 상한을 장비, 카드와 같이 쓴다는 표시다. sidearm은 SIDEARMS의 같은 id를 읽는다.
// item은 바닥에 떨어지는 고정 드롭 객체다(rarity는 색을 맞추려는 장비 희귀도 번호).
export const BOOST_TIER_IDS = deepFreeze(['common', 'rare', 'legend', 'special']);
export const BOOST_COLORS = deepFreeze({ common: '#C8CCD0', rare: '#4AA3FF', legend: '#FF9A2E', special: '#B06CFF' });
export const BOOST_RARITY = deepFreeze({ common: RARITY.COMMON, rare: RARITY.RARE, legend: RARITY.LEGENDARY, special: RARITY.EPIC });
export const BOOST_CATS = deepFreeze({ atk: '공격', def: '생존', util: '보조' });
const boost = (id, name, tier, cat, formula, extra, desc) => ({
  name, tier, cat, formula, ...extra, desc,
  color: BOOST_COLORS[tier],
  item: { relic: id, rarity: BOOST_RARITY[tier], slot: null, name },
});
export const BOOSTS = deepFreeze({
  core:    boost('core', '과급 코어', 'common', 'atk', 'linear', { stat: 'atkLevelMult', per: 0.025 }, '공격력이 조금 오른다.'),
  head:    boost('head', '표적 렌즈', 'common', 'atk', 'linear', { stat: 'critDmgPct', per: 4 }, '치명타 피해가 오른다.'),
  spring:  boost('spring', '속사 태엽', 'common', 'atk', 'capped', { stat: 'atkSpdPct', per: 2.5 }, '공격 속도가 오른다.'),
  rifle:   boost('rifle', '갈래탄', 'common', 'atk', 'sidearm', {}, '여러 적에게 갈라지는 탄이 자동으로 나간다.'),
  shotgun: boost('shotgun', '파편 작렬', 'common', 'atk', 'sidearm', {}, '적 자리에서 파편이 터진다.'),
  module:  boost('module', '수복 회로', 'common', 'def', 'linear', { stat: 'hpLevelMult', per: 0.025 }, '최대 체력이 조금 오른다.'),
  body:    boost('body', '반응 장갑', 'common', 'def', 'diminish', { stat: 'dmgTakenPct', k: 0.03 }, '받는 피해가 줄어든다.'),
  sap:     boost('sap', '재생 수액', 'common', 'def', 'linear', { stat: 'regenPct', per: 0.1 }, '체력이 초마다 조금씩 돌아온다.'),
  legs:    boost('legs', '탄성 관절', 'common', 'util', 'capped', { stat: 'moveSpdPct', per: 1.5 }, '이동 속도가 오른다.'),
  magnet:  boost('magnet', '섬광 자석', 'common', 'util', 'linear', { stat: 'fluxPct', per: 4 }, '섬광을 더 얻는다.'),
  rail:    boost('rail', '관통 섬광', 'rare', 'atk', 'sidearm', {}, '일직선의 모든 적을 꿰뚫는 빛이 나간다.'),
  arc:     boost('arc', '연쇄 방전', 'rare', 'atk', 'sidearm', {}, '번개가 적에서 적으로 튄다.'),
  eye:     boost('eye', '예리한 눈', 'rare', 'atk', 'prob', { stat: 'critPct', p: 0.05, cap: 60 }, '치명타 확률이 오른다. 이 아이템 몫은 60%까지다.'),
  ring:    boost('ring', '증폭 고리', 'rare', 'atk', 'linear', { stat: 'skillDmgPct', per: 8 }, '스킬 피해가 오른다.'),
  coolant: boost('coolant', '냉각 순환기', 'rare', 'util', 'diminish', { stat: 'cdrPct', k: 0.06 }, '스킬 대기시간이 줄어든다.'),
  fuel:    boost('fuel', '추진 연료통', 'rare', 'util', 'linear', { stat: 'glideDur', per: 0.3, max: 1.5 }, '활공이 오래 간다. 최대 1.5초까지다.'),
  loader:  boost('loader', '쌍발 장전기', 'legend', 'atk', 'diminish', { stat: 'sidePeriod', k: 0.18 }, '보조 무장이 더 자주 나간다.'),
  amp:     boost('amp', '낙하 증폭기', 'legend', 'atk', 'linear', { stat: 'diveFall', per: 7 }, '내리꽂기가 낙차를 더 높게 쳐 준다. 28 m까지다.'),
  wick:    boost('wick', '불사 심지', 'legend', 'def', 'count', { stat: 'wickCount', per: 1, radius: 8, coef: 5.0, invuln: 2 },
                 '죽을 피해를 받으면 체력 1로 버티고 2초 동안 무적이 된다. 주변에 큰 피해를 준다. 스테이지마다 쌓임 수만큼 쓴다.'),
  scanner: boost('scanner', '탐사 신호기', 'special', 'util', 'step', { flux: 5, fluxMax: 20 }, '상자와 비컨 표식이 보인다.'),
});
export const BOOST_IDS = deepFreeze(Object.keys(BOOSTS));
// 굴림 때 등급 비율. normal은 보통 굴림, high는 드묾 이상 굴림. 특수 등급은 굴림에 넣지 않는다.
export const BOOST_TIERS = deepFreeze({
  normal: { common: 0.72, rare: 0.24, legend: 0.04 },
  high:   { common: 0,    rare: 0.85, legend: 0.15 },
});
// 출처별 강화 아이템 드롭(1.5). chance는 한 번의 굴림 확률, count는 개수, first는 첫째의 등급 굴림(나머지는 normal).
// large의 extraChance는 한 개 더 나올 확률이다. typed는 고른 범주 안에서 뽑는다.
export const BOOST_DROP = deepFreeze({
  enemy:  { chance: 0.02, count: 1, first: 'normal' },
  elite:  { chance: 0.30, count: 1, first: 'normal' },
  small:  { chance: 1,    count: 1, first: 'normal' },
  large:  { chance: 1,    count: 2, first: 'high', extraChance: 0.30 },
  typed:  { chance: 1,    count: 1, first: 'normal' },
  sealed: { chance: 1,    count: 1, first: 'high' },
  boss:   { chance: 1,    count: 2, first: 'high' },
  last:   { chance: 1,    count: 2, first: 'high' },
});
// 출처별 장비 드롭(1.5). count가 없으면 1개. clear(완주 보상 상자)는 지금 규칙 그대로다.
export const GEAR_DROP = deepFreeze({
  enemy: { chance: 0.002 }, elite: { chance: 0.03 }, large: { chance: 0.10 },
  sealed: { chance: 1, count: 1 }, boss: { chance: 1, count: 1 }, last: { chance: 1, count: 2 }, clear: { chance: 1, count: 1 },
});
export const GEAR_TOP_MULT = 2.5; // 장비 굴림에서 전설과 세트 가중치에 곱한다(완주 보상 상자는 빼고)
// 원정이 끝날 때 강화 아이템을 재료로 바꾸는 표(1.7). scrap은 T를 곱하는 계수.
// dust, shard는 [분자, 분모]. 그 등급의 개수 x 분자 / 분모를 내림한다.
export const BOOST_CONVERT = deepFreeze({
  common:  { scrap: 2,  dust: [0, 1], shard: [0, 1] },
  rare:    { scrap: 3,  dust: [1, 3], shard: [0, 1] },
  legend:  { scrap: 10, dust: [2, 1], shard: [1, 2] },
  special: { scrap: 5,  dust: [1, 1], shard: [0, 1] },
});

export const SETS = deepFreeze({
  storm: { name: '폭풍 전령',
           pieces: { head: '폭풍 전령의 투구', body: '폭풍 전령의 흉갑', legs: '폭풍 전령의 각반', core: '폭풍 전령의 심장석' },
           two: { atkSpdPct: 15 }, four: { hits: 10, radius: 4, coef: 3.0 },
           desc2: '공격 속도 +15%',
           desc4: '기본 공격이 10번 적중할 때마다 그 대상에게 낙뢰. 반경 4 m에 공격력의 300%, 발동 효과로 취급한다.' },
  ash:   { name: '잿더미 순례자',
           pieces: { head: '잿더미 순례자의 두건', body: '잿더미 순례자의 외투', legs: '잿더미 순례자의 장화', core: '잿더미 순례자의 향로' },
           two: { skillDmgPct: 20 }, four: { cdrOnKill: 0.4, buffTime: 4, dmgPct: 25 },
           desc2: '스킬 피해 +20%',
           desc4: '처치할 때마다 모든 스킬의 남은 대기시간 0.4초 감소. 스킬을 쓴 뒤 4초 동안 모든 피해 +25%.' },
});
export const SET_SLOTS = deepFreeze(['head', 'body', 'legs', 'core']);

export const ENEMIES = deepFreeze({
  crack:   { name: '깨진이', hp: 60,  dmg: 8,  speed: 6.0, interval: 1.0, range: 1.5, pack: 4, xp: 4,  flux: 3,  radius: 0.6, height: 1.2 },
  spitter: { name: '침꾼',   hp: 90,  dmg: 12, speed: 4.0, interval: 2.5, keepMin: 15, keepMax: 22, shotSpeed: 18, pack: 2, xp: 6, flux: 4, radius: 0.6, height: 1.6 },
  shell:   { name: '돌등',   hp: 400, dmg: 25, chargeDmg: 35, speed: 3.5, chargeSpeed: 20, chargeTime: 1.2, windup: 1.0, recover: 1.5,
             chargeCd: 6, chargeMin: 10, chargeMax: 18, interval: 2.0, range: 2.5, pack: 1, xp: 18, flux: 12, radius: 1.2, height: 1.4 },
  eye:     { name: '뜬눈',   hp: 70,  dmg: 6,  speed: 7.0, interval: 3.0, burst: 3, burstGap: 0.2, aimTime: 0.5, orbit: 12, hover: 8, pack: 3, xp: 6, flux: 4, radius: 0.7, height: 1.4 },
  seed:    { name: '씨앗폭', hp: 45,  dmg: 30, speed: 8.5, fuse: 1.0, trigger: 3, blast: 5, pack: 3, xp: 4, flux: 3, radius: 0.5, height: 1.0 },
});
export const ENEMY_TYPES = deepFreeze(['crack', 'spitter', 'shell', 'eye', 'seed']);

export const ELITES = deepFreeze({
  blaze:  { name: '작열', color: '#FF6A2B', hpMult: 4.0, dmgMult: 1.5, burnTime: 3, burnPct: 0.20, deathFireTime: 3, deathFireRadius: 3, deathFireDps: 10 },
  frost:  { name: '서리', color: '#8FD8FF', hpMult: 4.0, dmgMult: 1.5, slowPct: 0.30, slowTime: 2, deathDelay: 2, deathRadius: 6, deathDmg: 30 },
  shield: { name: '차폐', color: '#FFD84D', hpMult: 3.0, dmgMult: 1.5, shieldPct: 0.5, regenDelay: 5, auraRadius: 8, auraReduce: 0.30 },
});
export const ELITE_TYPES = deepFreeze(['blaze', 'frost', 'shield']);

export const BOSSES = deepFreeze({
  ormun: { name: '고리 파수체 오르문', hp: 5000, speed: 4, hover: 6, ringRadius: 4, xp: 150, flux: 100, gap: 2.5, drops: 2,
           beamDmg: 30, beamLen: 35, beamHeight: 1, beamTime: 5, beamWarn: 1, shardDmg: 40, shardRadius: 4, shardDelay: 1.2,
           shardCount: 3, shardCountEnhanced: 5, beamCount: 1, beamCountEnhanced: 2, summonType: 'crack', summonCount: 4 },
  eiron: { name: '추락핵 에이론', hp: 9000, speed: 0, hover: 10, size: 6, xp: 300, flux: 100, gap: 2.0, drops: 3,
           orbDmg: 25, orbSpeed: 9, orbDirs: 12, orbDirsPhase2: 16, orbVolleys: 3, orbGap: 0.8, orbTurnDeg: 15,
           bombDmg: 45, bombRadius: 5, bombCount: 5, bombGap: 0.6, bombDelay: 1.0,
           beamDmg: 35, beamLen: 35, beamHeight: 1, beamTime: 5, beamWarn: 1, summonElites: 2 },
});

// 색, 안개는 기획 1.4 표. props의 개수와 크기는 기획에 없어 임시로 정했다(확인 필요).
// 소품 kind: 그리기 모듈이 도형을 고른다. blocksSight가 참이면 자동 조준 시야를 막는다.
export const STAGES = deepFreeze([
  { id: 'plains',  name: '재의 평원',       seed: 1101, maxHeight: 33,
    terrain: {
      kind: 'plains', ground: 3.5, undul: 1.0,
      // 고원은 안쪽에서 바깥으로 순서대로 쌓는다. ramps, steps는 가장자리 방위(도, +x에서 +z 쪽으로)
      // 높이는 ground 기준. 층 7 m(수직 설계 1, 6장).
      plateaus: [
        { x: -14, z: -10, rx: 20, rz: 14, top: 7, low: 0, ramps: [180, 315], steps: [270], arc: [150, 340] },
        // 남쪽 겹고원(결전 단): 아래 반경 26에 7 m, 위 반경 15에 14 m. 14 m 층이 걷는 넓이의 3%를 넘어야 해서(검증기 규칙 11) 설계값 9보다 넓힌다
        { x: 2,   z: 38,  rx: 26, rz: 26, top: 7, low: 0, ramps: [335, 150, 25], steps: [], arc: [180, 255], avoid: [285], fixed: true, group: 'south' },
        { x: 2,   z: 44,  rx: 15, rz: 15, top: 14, low: 7, ramps: [285], steps: [], fixed: true, group: 'south' },
      ],
      // 고리탑(수직 설계 6장): 윗면 반경 r, 나선 바깥 반경 ro(설계 17.5는 길찾기 칸이 끊겨 폭을 10 m로 넓혔다), 높이 base에서 top(ground 기준), span도 안에 나선 한 바퀴. 입구 방위 a0(도)
      towers: [{ x: 36, z: -6, r: 10, ro: 20, base: 0, top: 28, span: 300, a0: 135 }],
      hills: [{ x: -50, z: -52, r: 13, h: 2.5 }, { x: 52, z: 52, r: 14, h: 3 }, { x: -52, z: 50, r: 12, h: 2 }],
      channel: { width: 10, depth: 2, pts: [[-68, 4], [-44, 12], [-20, 18], [4, 14], [20, 6]] },
      arches: [{ plateau: 0, ramp: 0 }],
      starts: [[-4, -44], [36, -56], [62, -30], [60, 38]],
      beacons: [[-52, -14], [4, -56], [-10, 33], [-30, 52], [-14, -10], [-30, 12]],
      seals: [[-4, 52], [-50, -20], [60, 20]],
    },
    sky: '#E8A46B', ground: ['#7A6F66', '#5C534C'], fog: { color: '#D9A27A', near: 40, far: 170 },
    weights: { crack: 50, spitter: 30, shell: 0, eye: 0, seed: 20 }, boss: 'ormun', beaconRadius: 30, fixedBeacon: false,
    props: [
      { kind: 'ringShard', count: 14, radius: 2.5, height: 5, color: '#8A7F76', blocksSight: true, on: 'field' },
      { kind: 'deadTree',  count: 40, radius: 0.5, height: 5, color: '#4A403A', blocksSight: false },
    ] },
  { id: 'forest',  name: '유리 숲',         seed: 2255, maxHeight: 36,
    terrain: {
      kind: 'forest', ground: 0, undul: 0.6,
      // 단 경계(대각 좌표 s = (x - z) / 루트2)와 굽는 폭, 경계 줄마다 경사로와 징검 단 수
      bounds: [-40, -12, 18], wiggle: 5, rampsPerLine: 3, stepsPerLine: 2,
      canyon: { u: 14, s0: -12, w: 10, neckW: 6, basinS: 3, basinR: 8 },
      island: { x: 8, z: -44, r: 11, gap: 8, causeW: 6, causeLen: 8 },
      // 수정 탑(수직 설계 6장): 4층(21 m) 위 +14 m, 반 바퀴 나선(170도)과 부양구 1개. base와 top은 절대 높이
      towers: [{ x: 42, z: -42, r: 9, ro: 19, base: 21, top: 35, span: 170, a0: 100 }],
      arches: 2,
      starts: [[-35, 35], [56, -10], [-8, -24], [18, -24]],
      // 비컨 후보(단 번호, 힌트 좌표)
      beacons: [[0, -60, 60], [1, -4, 24], [1, -42, -5], [2, 15, 15], [2, -20, -26], [3, 6, -52]],
      seals: [[-30, -50], [60, 40]],
    },
    sky: '#3B2A5C', ground: ['#2F5D62', '#1F3D4A'], fog: { color: '#4A3A78', near: 30, far: 140 },
    weights: { crack: 35, spitter: 20, shell: 15, eye: 20, seed: 10 }, boss: 'ormun', beaconRadius: 30, fixedBeacon: false,
    props: [
      { kind: 'crystalA', count: 30, radius: 1.2, height: 9, color: '#7DE2D1', blocksSight: true },
      { kind: 'crystalB', count: 20, radius: 1.2, height: 7, color: '#C08CFF', blocksSight: true },
      { kind: 'rockStep', count: 12, radius: 3,   height: 3, color: '#3A5560', blocksSight: true, on: 'cliffFoot' },
    ] },
  { id: 'station', name: '가라앉은 정거장', seed: 3307, maxHeight: 29,
    terrain: {
      kind: 'station', ground: 7, undul: 1.0,
      // 14 m 원형 극장(수직 설계 6장). 반경(m): 바닥 r < floorR(0), 테라스(7), 테두리(14), 바깥 비탈(14에서 7로), 들판(7), 관제 발판 4개(들판 + 7 m 2개, 관제탑 28 m 2개)
      floorR: 20, terraceR: 34, rimR: 42, slopeR: 56, bowl: 0.8, padR: 60, padSize: 14,
      starts: [[-45, -45], [45, -45], [45, 45], [-45, 45]],
      seals: [[-62, -30], [30, 64], [62, 30]],
    },
    sky: '#0B1626', ground: ['#27364A', '#1A2433'], fog: { color: '#0F2238', near: 25, far: 120 },
    weights: { crack: 25, spitter: 20, shell: 20, eye: 20, seed: 15 }, boss: 'eiron', beaconRadius: 40, fixedBeacon: true,
    props: [
      { kind: 'platform', count: 24, radius: 3,   height: 0.3, color: '#3A4A60', blocksSight: false, on: 'top' },
      { kind: 'glowLine', count: 30, radius: 0.2, height: 0.1, color: '#4DF0D8', blocksSight: false, on: 'top' },
    ] },
]);

export const TIERS = deepFreeze([
  { tier: 1, name: '미풍' }, { tier: 2, name: '소나기' }, { tier: 3, name: '폭풍' },
  { tier: 4, name: '낙뢰' }, { tier: 5, name: '유성우' }, { tier: 6, name: '붕괴' },
]);

export const CHESTS = deepFreeze({
  small:  { name: '소형 보급함', count: 8, cost: 60, source: 'small'  },
  large:  { name: '대형 보급함', count: 2, cost: 160, source: 'large'  },
  typed:  { name: '지정 보급함', count: 2, cost: 100, source: 'typed'  },
  sealed: { name: '봉인함',      count: 1, cost: 0,  source: 'sealed' },
  debris: { name: '잔해 더미',   count: 4, cost: 0,  source: null     },
  repair: { name: '수리 기둥',   count: 2, cost: 40, source: null     },
});
export const CHEST_KINDS = deepFreeze(['small', 'large', 'typed', 'sealed', 'debris', 'repair']);

export const DROP_SOURCES = deepFreeze({
  enemy: { q: 0,   minRarity: null }, elite:  { q: 1.0, minRarity: null },
  small: { q: 0,   minRarity: null }, typed:  { q: 0.5, minRarity: null },
  large: { q: 2.0, minRarity: 2 },    sealed: { q: 3.0, minRarity: 2 },
  boss:  { q: 3.0, minRarity: 2 },    clear:  { q: 4.0, minRarity: 3 },
});

export const SALVAGE = deepFreeze([ // rarity 인덱스 순. scrap은 T를 곱하는 계수
  { scrap: 1, dust: 0, shard: 0, glow: 0 },  { scrap: 3, dust: 0, shard: 0, glow: 0 },
  { scrap: 6, dust: 1, shard: 0, glow: 0 },  { scrap: 10, dust: 3, shard: 1, glow: 0 },
  { scrap: 15, dust: 6, shard: 3, glow: 1 }, { scrap: 15, dust: 6, shard: 3, glow: 1 },
]);

export const INF_RECORD_REWARDS = deepFreeze([ // 기획 12.7, 13.6. gold는 T를 곱하는 값
  { depth: 4,  gold: 400,  glow: 1, item: false },
  { depth: 6,  gold: 800,  glow: 1, item: true  },
  { depth: 8,  gold: 1200, glow: 2, item: false },
  { depth: 10, gold: 1600, glow: 2, item: true  },
  { depth: 12, gold: 2000, glow: 3, item: false },
]);

export const THREAT_LABELS = deepFreeze([
  { min: 0, name: '잔잔함' }, { min: 1.5, name: '거셈' }, { min: 2.0, name: '사나움' }, { min: 2.5, name: '붕괴' },
]);
export const MATERIAL_NAMES = deepFreeze({ scrap: '고철', dust: '별가루', shard: '궤도 핵편', glow: '잔광' });
export const MODE_NAMES = deepFreeze({ normal: '원정', infinite: '심층 낙하' });
