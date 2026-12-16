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
// 무기 계열(WEAPON_CLASS_DESIGN 1.1, 1.3). 계열은 능력치를 바꾸지 않고 이름과 낄 수 있는 인양사만 정한다.
// mark는 총포가 아닌 무기 id 끝에 '~'와 함께 붙는 표식이다(계열 칸이 사라진 저장에서 계열을 되살린다). short는 보관함 칸의 한 글자 표식이다.
export const WEAPON_CLASSES = deepFreeze({
  gun:   { name: '총포', mark: '',  short: '총', names: { rifle: '연사총', shotgun: '산탄포', rail: '레일건' } },
  blade: { name: '칼',   mark: 'b', short: '칼', names: { rifle: '날랜 칼', shotgun: '넓은 칼', rail: '찌르는 칼' } },
  bolt:  { name: '살',   mark: 's', short: '살', names: { rifle: '빠른 살', shotgun: '갈래 살', rail: '쇠살' } },
  hive:  { name: '벌통', mark: 'h', short: '벌', names: { rifle: '침 벌통', shotgun: '떼 벌통', rail: '빛 벌통' } },
});
export const WEAPON_CLASS_IDS = deepFreeze(Object.keys(WEAPON_CLASSES));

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
  A9:  { name: '특수 효과 피해 %',        stat: 'procDmgPct',    min: 8,  max: 15, g: 0.03, pct: true,  slots: ALL_ATK.slice() },
  A10: { name: '범위 공격 반경 %',        stat: 'aoePct',        min: 5,  max: 10, g: 0,    pct: true,  slots: ['weapon', 'core'] },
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
         desc: '공격이 적을 맞히면 20% 확률로 번개가 일어난다. 번개는 그 적 근처 10 m 안의 다른 적에게 최대 4번 튀고, 튈 때마다 공격력의 80% 피해를 준다.',
         p: { chance: 0.20, coef: 0.8, radius: 10, jumps: 4 } },
  L2:  { name: '잿불 아가리', slot: 'weapon', weaponType: 'shotgun', axis: '처치 연쇄',
         desc: '처치한 적이 터진다. 주변 5 m 안의 적에게 공격력의 200% 피해를 주고, 3초 동안 불을 붙여 1초마다 공격력의 40% 피해를 준다. 이 폭발로 쓰러진 적도 다시 터지며, 한 번 쏠 때 5번까지 이어진다.',
         p: { radius: 5, coef: 2.0, burnTime: 3, burnCoef: 0.4, maxDepth: 5 } },
  L3:  { name: '긴 침묵', slot: 'weapon', weaponType: 'rail', axis: '치명 저격',
         desc: '치명타 피해가 60% 오른다. 치명타가 안 나올 때마다 다음 발의 치명타 확률이 25%씩 오르고, 치명타가 나면 처음으로 돌아간다.',
         p: { critDmg: 0.60, stackCrit: 0.25 } },
  L4:  { name: '별지기의 눈', slot: 'head', weaponType: null, axis: '스킬 강화',
         desc: '궤도 낙하가 0.4초 간격으로 3번 떨어진다. 한 번의 피해는 원래의 60%다. 2번째와 3번째는 12 m 안의 다른 적 자리에 떨어진다.',
         p: { count: 3, dmgMult: 0.6, interval: 0.4, radius: 12 } },
  L5:  { name: '굶주린 관', slot: 'head', weaponType: null, axis: '처치 연쇄',
         desc: '적을 처치하면 5초 동안 공격 속도가 4% 오른다. 10번까지 겹쳐 최대 40% 오르고, 처치할 때마다 5초가 다시 시작된다.',
         p: { atkSpd: 4, maxStacks: 10, time: 5 } },
  L6:  { name: '가시 용광로', slot: 'body', weaponType: null, axis: '버티며 반격',
         desc: '피해를 받으면 주변 6 m 안의 적에게 방어도의 400% 피해를 준다. 0.5초에 한 번만 일어나고, 특수 효과 피해로 친다.',
         p: { radius: 6, armorCoef: 4.0, icd: 0.5 } },
  L7:  { name: '이중 약실', slot: 'body', weaponType: null, axis: '스킬 강화',
         desc: '파쇄탄을 2발까지 모아 두었다가 연달아 쏠 수 있다. 파쇄탄이 터진 자리에 반경 5 m 불길이 4초 동안 남아 1초마다 공격력의 80% 피해를 준다.',
         p: { charges: 2, fireTime: 4, fireRadius: 5, fireCoef: 0.8 } },
  L8:  { name: '꼬리별 추진기', slot: 'legs', weaponType: null, axis: '기동',
         desc: '점멸 추진으로 지나간 길에 불길이 3초 동안 남아 1초마다 공격력의 150% 피해를 준다. 이동 속도가 1% 오를 때마다 모든 피해도 1% 오른다.',
         p: { fireTime: 3, fireCoef: 1.5, fireRadius: 1.5, dmgPerMovePct: 1 } },
  L9:  { name: '쌍둥이 심장', slot: 'core', weaponType: null, axis: '적중 발동',
         desc: '기본 공격을 쏠 때 25% 확률로 한 발 더 쏜다. 더 쏜 발이 맞아도 다른 장비의 적중 효과가 똑같이 일어난다.',
         p: { chance: 0.25 } },
  L10: { name: '메아리 상자', slot: 'module', weaponType: null, axis: '스킬 강화',
         desc: '스킬을 쓰면 30% 확률로 0.5초 뒤 같은 스킬이 한 번 더 나간다. 두 번째는 피해가 절반이다. 내리꽂기는 착지 0.5초 뒤 같은 자리에 충격파가 한 번 더 난다.',
         p: { chance: 0.30, delay: 0.5, dmgMult: 0.5 } },
  // 허공 발판(SET_SKILL_DESIGN 1장). 공중 점프 횟수를 1 늘린다. 화면 문구는 인양사의 공중 기술에 따라 ui_item.js가 고른다
  L11: { name: '허공 발판', slot: 'module', weaponType: null, axis: '기동',
         desc: '공중에서 점프를 누르면 한 번 더 뛴다. 그 뒤에 점프를 다시 누르면 활공한다.',
         p: { airJumps: 1 } },
  // 기동 변형 모듈(SF_CYBER_DIRECTION 11.5). 이동기(L12)나 공중 기술(L13)이 그 인양사의 변형 스킬로 바뀐다. 이동 거리, 높이, 무적 시간, 대기시간은 그대로다.
  // 인양사 표의 dashVariant, airVariant가 변형 스킬 id다. 화면 문구는 인양사에 따라 ui_item.js가 고른다
  L12: { name: '꼬리빛 추진기', slot: 'module', weaponType: null, axis: '기동',
         desc: '이동기를 쓰면 지나온 자리에 공격이 남는다. 이동 거리와 무적 시간은 그대로다.',
         p: { dashVariant: true } },
  L13: { name: '잔광 날개', slot: 'module', weaponType: null, axis: '기동',
         desc: '공중 기술을 쓰면 그 자리에 공격이 남는다. 높이와 지속 시간은 그대로다.',
         p: { airVariant: true } },
});


// 새 장비(전용 세트 6개와 L11)가 떨어지는가(SET_SKILL_DESIGN 4.3). 옛 판이 모르는 장비를 버리지 않도록 첫 배포는 거짓으로 냈고, 두 번째 배포(2026-12-15)에서 켰다
export const NEW_GEAR_DROP = true;
// 확장 장비(SF_CYBER_DIRECTION 11장: 인양사마다 전용 세트 2개 더, 모듈 전설 L12, L13)가 떨어지는가. 옛 판이 모르는 장비를 버리지 않도록 첫 배포는 거짓이고,
// 며칠 뒤 둘째 배포에서 켠다(11.8의 E12). 켜면 전용 세트가 3개가 되어 세트 표 길이가 12가 된다
export const EXPAND_GEAR_DROP = false;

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
// 무기 계열별 보조 무장 판(WEAPON_CLASS_DESIGN 2.2). 아이템 id, 쌓임, 굴림, 주기, 계수는 같고 이름, 설명, 판정 거리만 바꿔 읽는다.
// 칼: 잔베기는 노을 둘레 range m 안의 가까운 적, 돌려베기는 노을 자리 반경 radius, 뻗는 찌르기는 길이 length, 옮겨 베기는 튐과 같다.
// 살, 벌통 줄은 이름만 넣으면 바뀐다(이번에는 넣지 않는다).
export const SIDEARM_VARIANTS = deepFreeze({
  blade: {
    rifle:   { name: '잔베기',     desc: '칼 기운이 저절로 나가 가까운 적 여럿을 벤다.', range: 6 },
    shotgun: { name: '돌려베기',   desc: '저절로 한 바퀴 돌려 베어 둘레의 적을 모두 벤다.', radius: [4, 4.5, 5] },
    rail:    { name: '뻗는 찌르기', desc: '칼끝이 저절로 길게 뻗어 일직선의 적을 꿰뚫는다.', length: 12 },
    arc:     { name: '옮겨 베기',   desc: '칼 기운이 저절로 나가 적에서 적으로 옮겨 가며 벤다.' },
    loader:  { name: '빠른 손목',   desc: '잔베기 같은 저절로 나가는 베기가 더 자주 나간다.' },
  },
});
// 칼 계열 보조 무장 손잡이. coefMult는 칼 판 계수 배수(측정으로 1.5: 피해 몫이 기준선의 80% 이상), range는 발동 거리(수평 m, 기본 공격 대상 탐색 거리와 같다)
export const SIDEARM_MELEE = deepFreeze({ coefMult: 1.5, range: 7 });
// 강화 아이템 20종(무기 스킬 설계 1.2). 원정 안에서만 쌓이고 원정이 끝나면 재료로 바뀐다. 객체 칸 순서가 표 순서다.
// tier: common, rare, legend, special. cat: atk, def, util. 쌓임 n의 효과는 formula로 읽는다(1.3).
//   linear: 값 = per x n. diminish: 1 - 1 / (1 + k x n). prob: 1 - (1 - p)^n, 상한 cap. step, count, sidearm: 아이템마다 다른 규칙.
//   capped는 linear이되 CAPS 상한을 장비, 카드와 같이 쓴다는 표시다. sidearm은 SIDEARMS의 같은 id를 읽는다.
// needSkill은 그 스킬이 있는 인양사에게만, needAir는 그 공중 기술이 있는 인양사에게만 나온다는 조건이다(WEAPON_CLASS_DESIGN 2.4). onlyChar는 그 인양사 id 목록에게만 나온다(흡혈 송곳은 노을).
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
export const BOOST_TUNE = 0.8; // 강화 아이템 능력치 공통 배수(설계 8장 조정 2번). 능력치를 주는 10종의 쌓임당 값에 곱한다
const TUNE = BOOST_TUNE;
export const BOOSTS = deepFreeze({
  core:    boost('core', '과급 코어', 'common', 'atk', 'linear', { stat: 'atkLevelMult', per: 0.025 * TUNE }, '공격력이 오른다.'),
  head:    boost('head', '표적 렌즈', 'common', 'atk', 'linear', { stat: 'critDmgPct', per: 4 * TUNE }, '치명타 피해가 오른다.'),
  spring:  boost('spring', '속사 태엽', 'common', 'atk', 'capped', { stat: 'atkSpdPct', per: 2.5 * TUNE }, '공격 속도가 오른다.'),
  rifle:   boost('rifle', '갈래탄', 'common', 'atk', 'sidearm', {}, '탄이 저절로 나가 조준한 적 근처의 여러 적을 맞힌다.'),
  shotgun: boost('shotgun', '파편 작렬', 'common', 'atk', 'sidearm', {}, '조준한 적 자리에서 파편이 저절로 터져 주변 적을 함께 맞힌다.'),
  module:  boost('module', '수복 회로', 'common', 'def', 'linear', { stat: 'hpLevelMult', per: 0.025 * TUNE }, '최대 체력이 오른다.'),
  body:    boost('body', '반응 장갑', 'common', 'def', 'diminish', { stat: 'dmgTakenPct', k: 0.03 * TUNE }, '받는 피해가 줄어든다.'),
  sap:     boost('sap', '재생 수액', 'common', 'def', 'linear', { stat: 'regenPct', per: 0.1 * TUNE }, '체력이 1초마다 조금씩 더 찬다.'),
  legs:    boost('legs', '탄성 관절', 'common', 'util', 'capped', { stat: 'moveSpdPct', per: 1.5 * TUNE }, '이동 속도가 오른다.'),
  magnet:  boost('magnet', '섬광 자석', 'common', 'util', 'linear', { stat: 'fluxPct', per: 4 }, '섬광을 더 얻는다. 섬광은 상자를 여는 데 쓴다.'),
  rail:    boost('rail', '관통 섬광', 'rare', 'atk', 'sidearm', {}, '빛줄기가 저절로 나가 일직선 위의 모든 적을 꿰뚫는다.'),
  arc:     boost('arc', '연쇄 방전', 'rare', 'atk', 'sidearm', {}, '번개가 저절로 나가 조준한 적을 맞히고 근처 적에게 튄다.'),
  eye:     boost('eye', '예리한 눈', 'rare', 'atk', 'prob', { stat: 'critPct', p: 0.05 * TUNE, cap: 60 }, '치명타 확률이 오른다. 이 아이템으로는 60%까지 오른다.'),
  ring:    boost('ring', '증폭 고리', 'rare', 'atk', 'linear', { stat: 'skillDmgPct', per: 8 * TUNE }, '스킬 피해가 오른다.'),
  coolant: boost('coolant', '냉각 순환기', 'rare', 'util', 'diminish', { stat: 'cdrPct', k: 0.06 * TUNE }, '스킬을 다시 쓸 수 있을 때까지 걸리는 시간이 줄어든다.'),
  fuel:    boost('fuel', '추진 연료통', 'rare', 'util', 'linear', { stat: 'glideDur', per: 0.3, max: 1.5, needAir: ['glide', 'hover'] }, '활공을 더 오래 할 수 있다. 최대 1.5초 늘어난다.'),
  leech:   boost('leech', '흡혈 송곳', 'rare', 'def', 'diminish', { stat: 'leechPct', k: 0.012, cap: 9, span: 0.1, spanCap: 0.015, procMult: 0.5, onlyChar: ['noeul'] }, '노을 전용. 주는 피해의 일부만큼 체력을 되찾는다.'),
  loader:  boost('loader', '쌍발 장전기', 'legend', 'atk', 'diminish', { stat: 'sidePeriod', k: 0.18 }, '갈래탄 같은 자동 공격이 더 자주 나간다.'),
  amp:     boost('amp', '낙하 증폭기', 'legend', 'atk', 'linear', { stat: 'diveFall', per: 7, needSkill: 'dive' }, '내리꽂기가 더 높은 곳에서 떨어진 것처럼 세진다.'),
  wick:    boost('wick', '불사 심지', 'legend', 'def', 'count', { stat: 'wickCount', per: 1, radius: 8, coef: 5.0, invuln: 2 },
                 '죽을 만큼 피해를 받아도 체력 1로 버티고, 2초 동안 피해를 받지 않는다.'),
  scanner: boost('scanner', '탐사 신호기', 'special', 'util', 'step', { flux: 5, fluxMax: 20 }, '상자와 비컨 위치가 화면에 표시된다.'),
});
export const BOOST_IDS = deepFreeze(Object.keys(BOOSTS));
// 쌓임 줄과 일시정지 목록의 표시 순서(1.9): 보조 무장 4, 전설, 드묾, 흔함, 신호기.
export const BOOST_ORDER = deepFreeze(['rifle', 'shotgun', 'rail', 'arc', 'loader', 'amp', 'wick', 'eye', 'ring', 'coolant', 'fuel', 'leech',
  'core', 'head', 'spring', 'module', 'body', 'sap', 'legs', 'magnet', 'scanner']);
// 탐사 신호기 드롭 확률(3.3). 장비와 강화 아이템 굴림과 따로 전용 난수(run.relicRng)로 굴린다.
export const SCANNER_DROP = deepFreeze({ large: 0.05, sealed: 0.08, boss: 0.05, elite: 0.005 }); // 2026-12-15 사용자 요청으로 약 1/3로 낮춤
// 굴림 때 등급 비율. plain은 보통 굴림, high는 드묾 이상 굴림. 특수 등급은 굴림에 넣지 않는다.
export const BOOST_TIERS = deepFreeze({
  plain:  { common: 0.72, rare: 0.24, legend: 0.04 },
  high:   { common: 0,    rare: 0.85, legend: 0.15 },
});
// 출처별 강화 아이템 드롭(1.5). chance는 처치 때 한 번의 확률, count는 개수다. 첫째만 드묾 이상으로 굴리는 출처
// (대형 보급함, 봉인함, 보스)는 호출하는 쪽이 minTier 'high'를 준다. large의 extraChance는 한 개 더 나올 확률이다.
// boss는 깊이 1, 2 보스, last는 마지막 보스다. 지정 보급함(typed)은 고른 범주 안에서 뽑는다.
export const BOOST_DROP = deepFreeze({
  enemy: { chance: 0.02 }, elite: { chance: 0.30 },
  small: { count: 1 }, large: { count: 2, extraChance: 0.30 }, typed: { count: 1 }, sealed: { count: 1 },
  boss: { count: 2 }, last: { count: 2 },
});
// 출처별 장비 드롭(1.5). 완주 보상 상자는 지금 규칙 그대로라 여기에 없다.
export const GEAR_DROP = deepFreeze({
  enemy: { chance: 0.002 }, elite: { chance: 0.03 }, large: { chance: 0.10 },
  sealed: { count: 1 }, boss: { count: 1 }, last: { count: 2 },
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
           desc2: '공격 속도가 15% 오른다.',
           desc4: '기본 공격이 10번 맞을 때마다 그 적에게 번개가 떨어져 주변 4 m 안의 적에게 공격력의 300% 피해를 준다. 특수 효과 피해로 친다.' },
  ash:   { name: '잿더미 순례자',
           pieces: { head: '잿더미 순례자의 두건', body: '잿더미 순례자의 외투', legs: '잿더미 순례자의 장화', core: '잿더미 순례자의 향로' },
           two: { skillDmgPct: 20 }, four: { cdrOnKill: 0.4, buffTime: 4, dmgPct: 25 },
           desc2: '스킬 피해가 20% 오른다.',
           desc4: '적을 처치할 때마다 모든 스킬을 다시 쓸 수 있을 때까지 남은 시간이 0.4초 줄어든다. 스킬을 쓴 뒤 4초 동안 모든 피해가 25% 오른다.' },
  // 전용 세트(SET_SKILL_DESIGN 2, 3장). skill을 가진 인양사만 효과가 켜진다. 2부위는 그 스킬의 피해 +40%, 대기시간 -20%, 4부위는 그 스킬을 variant로 바꾼다
  guide: { name: '빛기둥 길잡이', skill: 'orbital',
           pieces: { head: '길잡이의 조준경', body: '길잡이의 조끼', legs: '길잡이의 장화', core: '길잡이의 신호석' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'pillar' },
           desc2: '궤도 낙하의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '궤도 낙하가 쫓는 빛기둥으로 바뀐다.' },
  flash: { name: '번개 걸음', skill: 'whirl',
           pieces: { head: '번개 걸음의 머리띠', body: '번개 걸음의 겉옷', legs: '번개 걸음의 신', core: '번개 걸음의 매듭' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'flurry' },
           desc2: '칼춤의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '칼춤이 번개 칼춤으로 바뀐다.' },
  rover: { name: '떠돌이 포병', skill: 'turret',
           pieces: { head: '떠돌이 포병의 철모', body: '떠돌이 포병의 멜빵', legs: '떠돌이 포병의 군화', core: '떠돌이 포병의 화약통' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'escort' },
           desc2: '포대 세우기의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '포대 세우기가 뜬 포대로 바뀐다.' },
  lane: { name: '바람길 날개', skill: 'twister',
           pieces: { head: '바람길 날개의 고깔', body: '바람길 날개의 날개옷', legs: '바람길 날개의 각반', core: '바람길 날개의 풍향계' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'windlane' },
           desc2: '회오리의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '회오리가 바람길로 바뀐다.' },
  peddler: { name: '덫 장수', skill: 'spring',
           pieces: { head: '덫 장수의 삿갓', body: '덫 장수의 조끼', legs: '덫 장수의 가죽신', core: '덫 장수의 덫 고리' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'pour' },
           desc2: '몰아 터뜨리기의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '몰아 터뜨리기가 덫 쏟아붓기로 바뀐다.' },
  queen: { name: '왕반디 둥지', skill: 'seekers',
           pieces: { head: '왕반디 둥지의 두건', body: '왕반디 둥지의 등짐', legs: '왕반디 둥지의 장화', core: '왕반디 둥지의 꿀단지' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'queen' },
           desc2: '달려드는 반디의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '달려드는 반디가 왕반디로 바뀐다.' },
  // 확장 전용 세트(SF_CYBER_DIRECTION 11.4). ex가 참이면 EXPAND_GEAR_DROP이 켜져야 떨어진다
  turn: { ex: true, name: '되돌이 칼날', skill: 'cleave',
           pieces: { head: '되돌이 칼날의 두건', body: '되돌이 칼날의 도포', legs: '되돌이 칼날의 버선', core: '되돌이 칼날의 칼집' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'recut' },
           desc2: '가르기의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '가르기가 되베기로 바뀐다.' },
  chain: { ex: true, name: '낙인 사슬', skill: 'burst',
           pieces: { head: '낙인 사슬의 눈가리개', body: '낙인 사슬의 조끼', legs: '낙인 사슬의 정강이받이', core: '낙인 사슬의 인장' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'brand' },
           desc2: '표식 터뜨리기의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '표식 터뜨리기가 연쇄 낙인으로 바뀐다.' },
  vent: { ex: true, name: '식힘 포병', skill: 'brace',
           pieces: { head: '식힘 포병의 방열모', body: '식힘 포병의 방열복', legs: '식힘 포병의 방열 장화', core: '식힘 포병의 냉각통' },
           two: { skillCdrPct: 20, stanceAtkPct: 15 }, four: { variant: 'overheat' },
           desc2: '버티기 자세의 대기시간이 20% 줄고, 자세 중 공격 속도가 15%p 더 오른다.',
           desc4: '버티기 자세가 과열 진지로 바뀐다.' },
  net: { ex: true, name: '그물 사냥꾼', skill: 'wire',
           pieces: { head: '그물 사냥꾼의 모자', body: '그물 사냥꾼의 장옷', legs: '그물 사냥꾼의 짚신', core: '그물 사냥꾼의 추' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'delta' },
           desc2: '올무 줄의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '올무 줄이 삼각 올무로 바뀐다.' },
  twinnest: { ex: true, name: '쌍둥지 지킴이', skill: 'nest',
           pieces: { head: '쌍둥지 지킴이의 모자', body: '쌍둥지 지킴이의 외투', legs: '쌍둥지 지킴이의 각반', core: '쌍둥지 지킴이의 알주머니' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'pair' },
           desc2: '등지의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '등지가 쌍둥지로 바뀐다.' },
  twintrap: { ex: true, name: '겹덫 사냥꾼', skill: 'snare',
           pieces: { head: '겹덫 사냥꾼의 두건', body: '겹덫 사냥꾼의 외투', legs: '겹덫 사냥꾼의 각반', core: '겹덫 사냥꾼의 용수철' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'twin' },
           desc2: '물림 덫의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '물림 덫이 겹덫으로 바뀐다.' },
  foldwing: { ex: true, name: '접힘 깃단', skill: 'quill',
           pieces: { head: '접힘 깃단의 깃모자', body: '접힘 깃단의 조끼', legs: '접힘 깃단의 신', core: '접힘 깃단의 깃촉' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'fold' },
           desc2: '깃 화살의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '깃 화살이 모이는 화살로 바뀐다.' },
  crossfire: { ex: true, name: '십자 포병대', skill: 'barrage',
           pieces: { head: '십자 포병대의 철모', body: '십자 포병대의 포대복', legs: '십자 포병대의 군화', core: '십자 포병대의 조준판' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'cross' },
           desc2: '줄포격의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '줄포격이 교차 포격으로 바뀐다.' },
  prism: { ex: true, name: '갈래 조준단', skill: 'shatter',
           pieces: { head: '갈래 조준단의 조준경', body: '갈래 조준단의 조끼', legs: '갈래 조준단의 장화', core: '갈래 조준단의 프리즘' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'fork' },
           desc2: '파쇄탄의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '파쇄탄이 갈래 파쇄탄으로 바뀐다.' },
  rupture: { ex: true, name: '틈새 낙하대', skill: 'dive',
           pieces: { head: '틈새 낙하대의 투구', body: '틈새 낙하대의 흉갑', legs: '틈새 낙하대의 정강이받이', core: '틈새 낙하대의 쐐기' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'rift' },
           desc2: '내리꽂기의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '내리꽂기가 균열 낙하로 바뀐다.' },
  airway: { ex: true, name: '하늘길 비행단', skill: 'strafe',
           pieces: { head: '하늘길 비행단의 모자', body: '하늘길 비행단의 비행복', legs: '하늘길 비행단의 장화', core: '하늘길 비행단의 나침반' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'route' },
           desc2: '깃 폭격의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '깃 폭격이 깃 항로로 바뀐다.' },
  guardian: { ex: true, name: '반디 지킴이', skill: 'ward',
           pieces: { head: '반디 지킴이의 모자', body: '반디 지킴이의 외투', legs: '반디 지킴이의 각반', core: '반디 지킴이의 호박등' },
           two: { skillDmgPct: 40, skillCdrPct: 20 }, four: { variant: 'volley' },
           desc2: '지킴 고리의 피해가 40% 오르고 대기시간이 20% 줄어든다.',
           desc4: '지킴 고리가 되쏘기로 바뀐다.' },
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
  ormun: { name: '고리 파수체 오르문', hp: 5000, speed: 4, hover: 6, ringRadius: 4, xp: 150, flux: 100, gap: 2.5, drops: BOOST_DROP.boss.count, gear: GEAR_DROP.boss.count,
           beamDmg: 30, beamLen: 35, beamHeight: 1, beamTime: 5, beamWarn: 1, shardDmg: 40, shardRadius: 4, shardDelay: 1.2,
           shardCount: 3, shardCountEnhanced: 5, beamCount: 1, beamCountEnhanced: 2, summonType: 'crack', summonCount: 4 },
  eiron: { name: '추락핵 에이론', hp: 9000, speed: 0, hover: 10, size: 6, xp: 300, flux: 100, gap: 2.0, drops: BOOST_DROP.last.count, gear: GEAR_DROP.last.count,
           orbDmg: 25, orbSpeed: 9, orbDirs: 12, orbDirsPhase2: 16, orbVolleys: 3, orbGap: 0.8, orbTurnDeg: 15,
           bombDmg: 45, bombRadius: 5, bombCount: 5, bombGap: 0.6, bombDelay: 1.0,
           beamDmg: 35, beamLen: 35, beamHeight: 1, beamTime: 5, beamWarn: 1, summonElites: 2 },
});

// look은 한 스테이지의 색, 하늘, 안개, 조명을 한 곳에 모은 값이다(world.js가 읽는다. 설계 STAGE_THEME_DESIGN 3.1).
//   zenith, skyMid, horizon, skyline: 하늘 천정, 중간 띠, 수평선, 능선 색. skylineStyle: 능선 양식(ridge, spikes, steps)
//   fog: 안개 색과 거리. ground: 바닥 두 색. cliff, low, rim: 절벽, 저지, 가장자리 색. scatter: 바닥 조각 두 색, scatterShape: 조각 모양
//   seam: 바닥 이음새 간격(칸 수, 0이면 없음). hemi, sun: 반구광과 방향광. fill: 해 반대편 낮은 보조광(색, 세기). shade: 지형 그늘 면에 섞는 색. body: 천체 종류. stars: 별 수. wall: 가장자리 벽
//   weather: 날씨 입자(kind, count 96 이하, color, size 상자 크기, vel 초당 속도). cliffStyle: 절벽 결(bands, diagonal, panels, ice, columns)
//   gimmick: 기믹 구역 { kind, count, radius [최소, 최대], 효과 값, toast }. 구역은 높이를 바꾸지 않는다(terrain.js placeFields)
//   spire: 풍경 첨탑 모양(ring, crystal, lean, mast, vane, chimney). ruin: 먼 거대 유적 실루엣 모양(ring, crystal, tower, anchor, rock, chimney).
//   ringLights: 궤도 고리 파단면의 밝은 점 수(6 이하, 정거장만). enemyTint: 적 색조 { color, amount }(없으면 기준 색)
//   palette: 구조물 부품 색(a, b, accent, glow). field는 있으면 기믹 구역 바탕색. door: 아치 대신 그리는 문, overlay: 탑 윗면 덧씌움(theme_parts.js)
// structures는 충돌이 있고 시야를 막는 큰 물체(반경 2.5 m 이상), props는 작은 장식(충돌이 없거나 반경 1.5 m 이하)이다.
// 구조물이 소품보다 먼저 놓인다. clear는 자리를 잡을 때 쓰는 발자국 반경(기본은 radius)이다.
// props의 개수와 크기는 기획에 없어 임시로 정했다.
// 소품 kind: 그리기 모듈이 도형을 고른다. blocksSight가 참이면 자동 조준 시야를 막는다.
// slot은 원정 안의 자리(0, 1, 2)다. 테마가 늘면 STAGE_SLOTS가 자리마다 테마 번호를 모은다.
export const STAGES = deepFreeze([
  { id: 'plains',  name: '재의 평원',       seed: 1101, maxHeight: 33, slot: 0,
    terrain: {
      kind: 'plains', ground: 3.5, undul: 1.0, spires: [2, 6],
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
    look: {
      zenith: '#1B2A4A', horizon: '#C99A7E', skyMid: '#5A5C80', skyline: '#62617B', skylineStyle: 'ridge',
      fog: { color: '#8E8A9A', near: 50, far: 170 },
      ground: ['#A8846A', '#5F5354'], cliff: '#383650', low: '#463F4A', rim: '#D1AA7D',
      scatter: ['#84684E', '#B39263'], scatterShape: 'ash', seam: 0,
      hemi: { sky: '#CCDDFF', ground: '#635869', intensity: 0.70 },
      sun: { color: '#FFD3A6', intensity: 1.25, dir: [-0.7, 0.3, -0.55] },
      fill: { color: '#6E86C8', intensity: 0.35 }, shade: '#3A2F4A',
      body: 'sun', stars: 0, wall: { top: 17, ridge: 1, steps: 0 }, cliffStyle: 'bands', spire: 'ring', ruin: 'ring',
      weather: { kind: 'ash', count: 60, color: '#E9B68C', size: [0.7, 0.03, 0.03], vel: [3.0, -0.2, 0.9] },
      palette: { a: '#5A4E48', b: '#7A7482', accent: '#E3AE78', glow: '#FFD9A0' },
      door: 'ribDoor', overlay: { rim: 'ringRubble' },
    },
    weights: { crack: 50, spitter: 30, shell: 0, eye: 0, seed: 20 }, boss: 'ormun', beaconRadius: 30, fixedBeacon: false,
    gimmick: { kind: 'tailwind', count: 5, radius: [5, 5], movePct: 15, toast: '순풍 물길에서는 더 빨리 달립니다.' },
    structures: [
      { kind: 'ringShard',  count: 10, radius: 2.5, height: 5,  blocksSight: true, on: 'field' },
      { kind: 'drillTower', count: 4,  radius: 2.5, height: 10, blocksSight: true, on: 'field' },
      { kind: 'cairn',      count: 6,  radius: 2.5, height: 3,  blocksSight: true },
    ],
    props: [
      { kind: 'deadTree', count: 24, radius: 0.5, height: 5,   clear: 1.4, blocksSight: false },
      { kind: 'ashMound', count: 20, radius: 1.4, height: 0.8, blocksSight: false },
      { kind: 'stake',    count: 14, radius: 0.4, height: 2.2, clear: 0.9, blocksSight: false },
    ] },
  { id: 'forest',  name: '유리 숲',         seed: 2255, maxHeight: 36, slot: 1,
    terrain: {
      kind: 'forest', ground: 0, undul: 0.6, spires: [3, 6],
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
    look: {
      zenith: '#241732', horizon: '#8E6797', skyMid: '#5A3A78', skyline: '#4C3C65', skylineStyle: 'spikes',
      fog: { color: '#8E6797', near: 40, far: 140 },
      ground: ['#518982', '#304C60'], cliff: '#393452', low: '#1D3947', rim: '#88BEB0',
      scatter: ['#527C80', '#77A6A1'], scatterShape: 'shard', seam: 0,
      hemi: { sky: '#D2CFEF', ground: '#383653', intensity: 0.78 },
      sun: { color: '#B0EBFF', intensity: 1.15, dir: [0.55, 0.45, -0.5] },
      fill: { color: '#C77BD6', intensity: 0.30 }, shade: '#1F2A4A',
      body: 'moon', stars: 120, wall: { top: 24, ridge: 1.6, steps: 0 }, cliffStyle: 'diagonal', spire: 'crystal', ruin: 'crystal',
      weather: { kind: 'glow', count: 60, color: '#82E0D0', size: [0.06, 0.06, 0.06], vel: [0.15, 0.4, 0.05] },
      palette: { a: '#3A5560', b: '#7DE2D1', accent: '#C08CFF', glow: '#B8FFF0' },
      door: 'crystalDoor', overlay: { rim: 'crystalRim' },
    },
    weights: { crack: 35, spitter: 20, shell: 15, eye: 20, seed: 10 }, boss: 'ormun', beaconRadius: 30, fixedBeacon: false,
    gimmick: { kind: 'bounce', count: 7, radius: [1.8, 1.8], jumpMult: 2, toast: '울림 수정판 위에서 뛰면 두 배 높이 오릅니다.' },
    structures: [
      { kind: 'crystalCluster', count: 6,  radius: 3,   height: 12, blocksSight: true },
      { kind: 'glassTree',      count: 6,  radius: 2.5, height: 9,  blocksSight: true },
      { kind: 'rockStep',       count: 12, radius: 3,   height: 3,  blocksSight: true, on: 'cliffFoot' },
    ],
    props: [
      { kind: 'crystalA',      count: 18, radius: 1.2,  height: 9,   blocksSight: true },
      { kind: 'crystalB',      count: 12, radius: 1.2,  height: 7,   blocksSight: true },
      { kind: 'glowShroom',    count: 24, radius: 0.55, height: 1.2, blocksSight: false },
      { kind: 'crystalSprout', count: 20, radius: 0.4,  height: 1,   clear: 0.6, blocksSight: false },
    ] },
  { id: 'station', name: '가라앉은 정거장', seed: 3307, maxHeight: 29, slot: 2,
    terrain: {
      kind: 'station', ground: 7, undul: 1.0, spires: [2, 6],
      // 14 m 원형 극장(수직 설계 6장). 반경(m): 바닥 r < floorR(0), 테라스(7), 테두리(14), 바깥 비탈(14에서 7로), 들판(7), 관제 발판 4개(들판 + 7 m 2개, 관제탑 28 m 2개)
      floorR: 20, terraceR: 34, rimR: 42, slopeR: 56, bowl: 0.8, padR: 60, padSize: 14,
      starts: [[-45, -45], [45, -45], [45, 45], [-45, 45]],
      seals: [[-62, -30], [30, 64], [62, 30]],
    },
    look: {
      zenith: '#10192C', horizon: '#577F95', skyMid: '#2A4460', skyline: '#354961', skylineStyle: 'steps',
      fog: { color: '#577F95', near: 35, far: 120 },
      ground: ['#62778A', '#354658'], cliff: '#282737', low: '#233240', rim: '#90A2A7',
      scatter: ['#586B78', '#8D8B7A'], scatterShape: 'plate', seam: 8,
      hemi: { sky: '#B4CFF4', ground: '#454361', intensity: 0.80 },
      sun: { color: '#ACDEFF', intensity: 1.10, dir: [-0.4, 0.45, -0.55] },
      fill: { color: '#FF9A5A', intensity: 0.22 }, shade: '#1A2238',
      body: 'planet', stars: 180, wall: { top: 20, ridge: 0.4, steps: 5 }, cliffStyle: 'panels', spire: 'lean', ruin: 'tower', ringLights: 6,
      weather: { kind: 'dust', count: 50, color: '#9DD1EF', size: [0.04, 0.04, 0.04], vel: [0, 0.12, 0] },
      palette: { a: '#3A4A60', b: '#6B7C8C', accent: '#D08A4A', glow: '#4DF0D8' },
      door: null, overlay: { rim: 'controlRim', antenna: 'controlAntenna' },
    },
    weights: { crack: 25, spitter: 20, shell: 20, eye: 20, seed: 15 }, boss: 'eiron', beaconRadius: 40, fixedBeacon: true,
    gimmick: { kind: 'lowgrav', count: 3, radius: [7, 7], gravMult: 0.7, toast: '이곳은 중력이 약해 높이 뜹니다.' },
    structures: [
      { kind: 'coolTank',     count: 4, radius: 3,   height: 6,  blocksSight: true },
      { kind: 'pipeWreck',    count: 4, radius: 2.5, height: 2,  blocksSight: true },
      { kind: 'antennaTower', count: 3, radius: 2.5, height: 10, blocksSight: true },
    ],
    props: [
      { kind: 'platform',   count: 22, radius: 3,   height: 0.3, clear: 4.3, blocksSight: false, on: 'top' },
      { kind: 'glowLine',   count: 22, radius: 0.2, height: 0.1, clear: 3.6, blocksSight: false, on: 'top' },
      { kind: 'cargoStack', count: 8,  radius: 1.4, height: 2.6, blocksSight: true },
      { kind: 'wirePost',   count: 12, radius: 0.3, height: 3,   clear: 0.8, blocksSight: false },
    ] },
  // 얼음 닻터(자리 0의 신규 테마). STAGE_SLOTS에 들어 있다.
  { id: 'anchor', name: '얼음 닻터', seed: 4409, maxHeight: 33, slot: 0,
    terrain: {
      kind: 'plains', ground: 0, undul: 0.3, spires: [2, 6],
      // 재의 평원 고원 배치를 90도 돌린 모양이다(검증 통과율이 높은 배치를 쓰려고). 중앙 고원 하나와 서쪽 겹고원(7 m, 14 m)
      plateaus: [
        { x: 10,  z: -14, rx: 14, rz: 20, top: 7, low: 0, ramps: [270, 45], steps: [0], arc: [240, 360] },
        { x: -38, z: 2,   rx: 26, rz: 26, top: 7, low: 0, ramps: [65, 240, 115], steps: [], arc: [270, 345], avoid: [15], fixed: true, group: 'west' },
        { x: -44, z: 2,   rx: 15, rz: 15, top: 14, low: 7, ramps: [15], steps: [], fixed: true, group: 'west' },
      ],
      // 닻 탑: 나선 없이 부양구로만 오른다
      towers: [{ x: 6, z: 36, r: 8, ro: 8, base: 0, top: 28, span: 300, a0: 225, spiral: false }],
      hills: [],
      pits: [{ x: 50, z: -48, r: 10, depth: 3.5 }, { x: -52, z: -50, r: 9, depth: 3.5 }, { x: 26, z: 14, r: 9, depth: 3.5 }],
      channel: null, arches: [],
      starts: [[44, -4], [56, 36], [30, 62], [-38, 60]],
      beacons: [[14, -52], [56, 4], [-33, -10], [-52, -30], [10, -14], [-12, -30]],
      seals: [[-52, -4], [20, -50], [-20, 60]],
    },
    look: {
      zenith: '#8FA9C4', horizon: '#E6EEF2', skyMid: '#B9CCDD', skyline: '#B4C4D2', skylineStyle: 'floes',
      fog: { color: '#DDE8EE', near: 45, far: 150 },
      ground: ['#B4C2D0', '#8FB4CC'], cliff: '#5E7A94', low: '#3F6F92', rim: '#EEF4F8',
      cliffStyle: 'ice', scatter: ['#B6C6D6', '#E8F0F6'], scatterShape: 'chip', seam: 0,
      hemi: { sky: '#FFFFFF', ground: '#8FA3B8', intensity: 0.85 },
      sun: { color: '#FFF1D6', intensity: 1.05, dir: [0.2, 0.8, 0.35] },
      fill: { color: '#7FB4FF', intensity: 0.30 }, shade: '#5F7FA8',
      body: 'veiled', stars: 0, wall: { top: 15, ridge: 0.06, steps: 0 }, spire: 'mast', ruin: 'anchor',
      weather: { kind: 'snow', count: 90, color: '#FFFFFF', size: [0.05, 0.05, 0.05], vel: [1.2, -2.0, 0.4] },
      palette: { a: '#56697C', b: '#A9BDCF', accent: '#E0803A', glow: '#BFE8FF', field: '#3F6F92' },
      door: null, overlay: { rim: 'iceRim' },
      enemyTint: { color: '#6A8196', amount: 0.2 },
    },
    weights: { crack: 50, spitter: 30, shell: 0, eye: 0, seed: 20 }, boss: 'ormun', beaconRadius: 30, fixedBeacon: false,
    gimmick: { kind: 'drift', count: 4, radius: [6, 8], movePct: -20, toast: '깊은 눈에서는 이동이 느려집니다.' },
    structures: [
      { kind: 'anchorBig', count: 4, radius: 3.0, height: 9, blocksSight: true, on: 'field' },
      { kind: 'hullRibs',  count: 3, radius: 3.5, height: 7, blocksSight: true, on: 'field' },
      { kind: 'chainPost', count: 6, radius: 2.5, height: 8, blocksSight: true },
      { kind: 'iceBlock',  count: 8, radius: 2.5, height: 5, blocksSight: true, on: 'cliffFoot' },
    ],
    props: [
      { kind: 'snowMound', count: 24, radius: 1.4, height: 0.8, blocksSight: false },
      { kind: 'icicle',    count: 20, radius: 0.4, height: 2.2, clear: 0.7, blocksSight: false },
      { kind: 'buoy',      count: 8,  radius: 0.7, height: 1.8, blocksSight: false },
    ] },
  // 역풍 절벽(자리 1의 신규 테마). STAGE_SLOTS에 들어 있다.
  { id: 'cliffs', name: '역풍 절벽', seed: 5171, maxHeight: 36, slot: 1,
    terrain: {
      kind: 'forest', ground: 0, undul: 0.6, spires: [3, 6],
      // 유리 숲 구성기를 쓴다. 굽이 폭 6.5(설계 9는 적이 길을 못 찾는 쌍이 생겨 줄였다), 넓은 바람골(폭 14), 큰 외딴 봉우리(반경 14), 경계마다 경사로 2개와 징검 단 1곳, 문 없음
      bounds: [-40, -12, 18], wiggle: 6.5, rampsPerLine: 2, stepsPerLine: 1,
      canyon: { u: 14, s0: -12, w: 14, neckW: 6, basinS: 3, basinR: 8 },
      island: { x: 8, z: -44, r: 14, gap: 8, causeW: 6, causeLen: 10 },
      // 바람개비 탑: 나선 없이 부양구로만 오른다
      towers: [{ x: 42, z: -42, r: 7, ro: 7, base: 21, top: 35, span: 170, a0: 100, spiral: false }],
      arches: 0,
      starts: [[-35, 35], [56, -10], [-8, -24], [18, -24]],
      beacons: [[0, -60, 60], [1, -4, 24], [1, -42, -5], [2, 15, 15], [2, -20, -26], [3, 6, -52]],
      seals: [[-30, -50], [60, 40]],
    },
    look: {
      zenith: '#3E86C8', horizon: '#CFE9F2', skyMid: '#7FB6E0', skyline: '#8FB7C9', skylineStyle: 'mesa',
      fog: { color: '#CFE9F2', near: 60, far: 190 },
      ground: ['#86A85A', '#B8B36A'], cliff: '#D8D2C0', low: '#5E7F6A', rim: '#F1ECD8',
      cliffStyle: 'bands', scatter: ['#6F9248', '#B8B36A'], scatterShape: 'ash', seam: 0,
      hemi: { sky: '#DDF0FF', ground: '#6F8A5A', intensity: 0.80 },
      sun: { color: '#FFF6DC', intensity: 1.25, dir: [0.35, 0.85, -0.3] },
      fill: { color: '#6FA8E8', intensity: 0.30 }, shade: '#2F5560',
      body: 'sun', stars: 0, wall: { top: 22, ridge: 0.5, steps: 0 }, spire: 'vane', ruin: 'rock',
      weather: { kind: 'wind', count: 60, color: '#FFFFFF', size: [1.4, 0.025, 0.025], vel: [9.0, 0, 2.2] },
      palette: { a: '#C9C3B0', b: '#EEE9D8', accent: '#7FA650', glow: '#FFF6DC' },
      door: null, overlay: { rim: 'stoneRim' },
    },
    weights: { crack: 35, spitter: 20, shell: 15, eye: 20, seed: 10 }, boss: 'ormun', beaconRadius: 30, fixedBeacon: false,
    gimmick: { kind: 'updraft', count: 6, radius: [4, 4], rise: 6, capAbove: 10, glideMult: 0.3, toast: '상승 기류 위에서 활공하면 위로 떠오릅니다.',
               toastAirJump: '상승 기류 위에서 한 번 더 뛰면 위로 떠오릅니다.' },
    structures: [
      { kind: 'windVane',   count: 4, radius: 2.6, height: 11, blocksSight: true, on: 'field' },
      { kind: 'leanStones', count: 5, radius: 2.6, height: 6,  blocksSight: true },
      { kind: 'flagPole',   count: 4, radius: 2.5, height: 9,  blocksSight: true, on: 'field' },
      { kind: 'whiteRocks', count: 8, radius: 2.5, height: 3,  blocksSight: true },
    ],
    props: [
      { kind: 'grassTuft',  count: 30, radius: 0.4, height: 0.9, clear: 0.6, blocksSight: false },
      { kind: 'wildflower', count: 24, radius: 0.3, height: 0.7, clear: 0.5, blocksSight: false },
      { kind: 'totem',      count: 8,  radius: 0.4, height: 3,   clear: 0.8, blocksSight: false },
    ] },
  // 쇳물 가마(자리 2의 신규 테마). STAGE_SLOTS에 들어 있다.
  { id: 'forge', name: '쇳물 가마', seed: 6029, maxHeight: 29, slot: 2,
    terrain: {
      kind: 'station', ground: 7, undul: 1.0, spires: [2, 6],
      // 정거장과 같은 원형 극장 뼈대. 테라스를 넓히고(36) 테두리 폭을 6 m로 좁혔으며 바깥 비탈은 60까지 완만하다
      floorR: 20, terraceR: 36, rimR: 42, slopeR: 60, bowl: 0.8, padR: 60, padSize: 12,
      starts: [[-45, -45], [45, -45], [45, 45], [-45, 45]],
      seals: [[-62, -30], [30, 64], [62, 30]],
    },
    look: {
      zenith: '#1A0E12', horizon: '#7A2E1E', skyMid: '#48181A', skyline: '#2A1A1C', skylineStyle: 'chimney',
      fog: { color: '#5A2418', near: 25, far: 115 },
      ground: ['#4A4046', '#2C2428'], cliff: '#1C1719', low: '#2A1C1A', rim: '#8A4A30',
      cliffStyle: 'columns', scatter: ['#2E2629', '#4A3E40'], scatterShape: 'ash', seam: 0,
      hemi: { sky: '#6A4A48', ground: '#FF7A3A', intensity: 0.85 },
      sun: { color: '#FFB07A', intensity: 0.8, dir: [0.3, 0.5, 0.6] },
      fill: { color: '#4A5AA8', intensity: 0.25 }, shade: '#120A10',
      body: 'ember', stars: 0, wall: { top: 18, ridge: 0.5, steps: 0 }, spire: 'chimney', ruin: 'chimney',
      weather: { kind: 'sparks', count: 70, color: '#FF9A3A', size: [0.05, 0.05, 0.05], vel: [0.2, 1.4, 0.1] },
      palette: { a: '#3C3436', b: '#6A5A52', accent: '#E87A22', glow: '#B8480F' },
      door: null, overlay: { rim: 'controlRim' },
      enemyTint: { color: '#6E5A52', amount: 0.15 },
    },
    weights: { crack: 25, spitter: 20, shell: 20, eye: 20, seed: 15 }, boss: 'eiron', beaconRadius: 40, fixedBeacon: true,
    gimmick: { kind: 'lava', count: 4, radius: [5, 7], burnPct: 0.03, toast: '쇳물에 닿으면 불이 붙습니다.' },
    structures: [
      { kind: 'chimney',        count: 4, radius: 2.6, height: 14, blocksSight: true },
      { kind: 'crucible',       count: 3, radius: 2.6, height: 3,  blocksSight: true },
      { kind: 'basaltColumns',  count: 4, radius: 2.6, height: 6,  blocksSight: true },
      { kind: 'crane',          count: 3, radius: 2.5, height: 9,  blocksSight: true },
    ],
    props: [
      { kind: 'slagDrop',  count: 24, radius: 0.8, height: 0.5, blocksSight: false },
      { kind: 'emberCrack', count: 22, radius: 0.2, height: 0.1, clear: 3.6, blocksSight: false, on: 'top' },
      { kind: 'moldFrame', count: 10, radius: 1.2, height: 0.9, blocksSight: false },
      { kind: 'tongs',     count: 8,  radius: 0.5, height: 1.4, clear: 0.8, blocksSight: false },
    ] },
]);
// 자리(slot)마다 고를 수 있는 테마 번호(STAGES의 인덱스). 판 시드가 하나를 고르고 심층 낙하는 한 바퀴마다 교대한다.
export const STAGE_SLOTS = deepFreeze([[0, 3], [1, 4], [2, 5]]);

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
