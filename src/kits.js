// 캐릭터와 레벨 업 카드 표. 설계 SKILLS_LEVELUP_DESIGN 3장, 1.3, CHARACTER_DESIGN 2, 3, 5.1장.
// 순수 데이터 모듈이다. 다른 모듈을 import하지 않는다(data와 같은 층). 모듈 로드 때 한 번 깊은 동결한다.

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

// 새 인양사의 스킬 표. 기존 SKILLS(data.js)와 같은 꼴(name, cd, coef, radius, procCoef, aimRange 또는 reach)에
// aim(point, dir, none), charges(충전식이면 최대 충전), desc(한 줄 설명), bot(봇 규칙)을 더했다.
// coef는 공격력 배수(3.8은 380%)다. 거리는 m, 시간은 초다.
// bot.when 조건 이름: target, cluster, near, lowHp, still, air, marked(노을), trapped(여울), shots(다온). 설계 4.3.
export const KIT_SKILLS = deepFreeze({
  // 노을
  cleave: { name: '가르기', cd: 5, charges: 1, aim: 'dir', reach: 13, coef: 3.8, width: 2, time: 0.26, invuln: 0.31, mark: 5, procCoef: 1.0,
            desc: '드래그한 방향으로 13 m를 내달리며 길 위의 적을 베고 표식을 붙인다. 하늘의 적을 향하면 그 높이로 비스듬히 날아가 벤다. 달리는 동안 잠깐 피해를 받지 않고, 다음 베기가 내려 베기가 된다.',
            bot: { when: 'target', min: 3, range: 15 } },
  burst:  { name: '표식 터뜨리기', short: '표식 터짐', cd: 10, aim: 'none', range: 20, coef: 5.2, healPct: 3, healMaxPct: 15, fallbackRadius: 4, fallbackCoef: 2.6, procCoef: 1.0,
            desc: '표식 붙은 적을 모두 터뜨린다. 한 마리당 체력을 조금 되찾는다. 표식이 없으면 주변을 벤다.',
            bot: { when: 'marked', n: 3, lowHp: 0.5 } },
  whirl:  { name: '칼춤', cd: 12, aim: 'none', dur: 1.2, tick: 0.2, hits: 5, radius: 4, coef: 0.9, endRadius: 5, endCoef: 3.0, mark: 5,
            blockPct: 20, blockMax: 3, procCoef: 0.3,
            desc: '1.2초 동안 피해를 받지 않고 주변을 다섯 번 벤 뒤, 넓게 크게 베어 표식을 붙인다. 그동안 막은 공격이 많을수록 마지막 베기가 세다.',
            bot: { when: 'near', r: 4, n: 3 } },
  flit:   { name: '스침', cd: 4, move: true, charges: 2, aim: 'dir', dist: 9, time: 0.18, invuln: 0.25, width: 1.5, mark: 5,
            desc: '드래그한 방향으로 9 m를 스친다. 탭하면 조이스틱 방향, 조이스틱을 밀지 않았으면 조준한 적 쪽이다. 하늘의 적을 향하면 그 높이로 비스듬히 날아간다. 지나친 적에게 표식을 붙이고, 다음 베기가 내려 베기가 된다.',
            bot: { when: 'flit', min: 7, range: 16, lowHp: 0.35 } },
  // 노을의 공중 기술(WEAPON_CLASS_DESIGN 3.1). height는 한 번에 솟는 높이(m), cap은 마지막으로 디딘 높이 위 상한(m)이다.
  // 한 공중의 횟수는 인양사 표의 airJumps다(3단 점프 아이템을 더하면 그 값에 1을 더한다).
  double: { name: '이단 점프', cd: 0, height: 2.4, cap: 6.2,
            desc: '공중에서 점프를 한 번 더 누르면 한 번 더 뛴다. 가르기나 스침을 쓰면 다시 뛸 수 있다.' },
  // 가람
  turret:  { name: '포대 세우기', cd: 9, charges: 2, aim: 'point', aimRange: 18, coef: 0.6, period: 0.6, range: 22, life: 18, max: 2, procCoef: 0.3,
             desc: '드래그한 자리에 포대를 세운다. 포대는 18초 동안 가까운 적을 쏜다. 2대까지 세울 수 있다.',
             bot: { when: 'target', range: 22, maxDeploy: 2 } },
  brace:   { name: '버티기 자세', cd: 16, aim: 'none', dur: 4, atkSpdPct: 70, dmgTakenPct: 35,
             desc: '4초 동안 제자리에 멈춰 서서 쏜다. 그동안 공격 속도가 70% 오르고 받는 피해가 35% 줄며 느려지지 않는다. 점프하거나 이동기를 쓰면 풀린다.',
             bot: { when: 'still', range: 22 } },
  barrage: { name: '줄포격', cd: 12, aim: 'dir', aimRange: 22, coef: 2.6, radius: 3.5, start: 6, step: 4, count: 5, gap: 0.25, delay: 0.8, stun: 0.5, procCoef: 0.5,
             desc: '드래그한 방향으로 포탄 5발이 차례로 떨어진다. 맞은 적은 잠깐 멈춘다.',
             bot: { when: 'cluster', r: 4, n: 3 } },
  recoil:  { name: '반동 도약', cd: 7, move: true, aim: 'none', dist: 10, time: 0.55, peak: 2.2, coef: 1.5, radius: 4, stun: 0.5, procCoef: 0.5,
             desc: '포를 바닥에 쏴 멀리 뛰어넘는다. 떠난 자리에 있던 적이 잠깐 멈춘다.',
             bot: { when: 'near', r: 3, n: 3, away: true } },
  // 나래
  quill:   { name: '깃 화살', cd: 5, charges: 1, aim: 'dir', aimRange: 24, coef: 4.2, width: 1.2, slow: 2, spreadDeg: 12, extraCoef: 0.7, procCoef: 1.0,
             desc: '드래그한 방향으로 깃 화살을 쏜다. 화살은 24 m 일직선을 날며 맞은 모든 적에게 공격력의 420% 피해를 주고 2초 동안 느리게 한다. 공중에서 쓰면 좌우 12도 방향으로 화살이 두 발 더 나가 각각 70%를 준다.',
             bot: { when: 'target', range: 24 } },
  twister: { name: '회오리', cd: 12, aim: 'point', aimRange: 20, life: 8, radius: 3.5, period: 1, coef: 1.1, slow: 2, riseSpeed: 9, riseCap: 12, procCoef: 0.3,
             desc: '8초 동안 반경 3.5 m 바람 기둥을 세운다. 탭하면 내 발밑에, 드래그하면 그 자리(20 m 안)에 선다. 기둥 안에 든 나와 동료는 1초에 9 m씩 떠올라 기둥 바닥 위 12 m에서 멈추고, 기둥 안에 있는 동안 그 높이에 머물며 체공 시간이 계속 찬다. 기둥 안의 적은 1초마다 공격력의 110% 피해를 받고 2초 동안 느려진다. 다시 쓰려면 12초가 걸린다.',
             bot: { when: 'column', near: 12, lowHp: 0.5 } },
  strafe:  { name: '깃 폭격', cd: 14, aim: 'none', dur: 3, period: 0.3, airRange: 10, airRadius: 3, airCoef: 1.7, groundRadius: 2.2, groundCoef: 1.2, procCoef: 0.3,
             desc: '3초 동안 0.3초마다 깃 폭탄을 떨어뜨린다(모두 10발). 땅에서는 내 발밑에 떨어져 반경 2.2 m에 공격력의 120%를 준다. 공중에서는 수평 10 m 안에서 가장 가까운 적의 발밑에 떨어져 반경 3 m에 170%를 주고, 적이 없으면 내 발밑에 떨어진다. 폭탄은 0.3초 뒤에 터진다. 다시 쓰려면 14초가 걸린다.',
             bot: { when: 'air', n: 2, near: 3 } },
  gust:    { name: '솟구침', cd: 6, move: true, aim: 'none', dist: 4, time: 0.3, rise: 10, airRise: 6, cap: 14, invuln: 0.3,
             desc: '땅에서 쓰면 곧게 위로 10 m 솟고, 조이스틱 방향으로 4 m를 함께 간다. 공중에서 쓰면 지금 높이에서 6 m 더 솟되, 그 자리 지면 위 14 m를 넘지 않는다. 쓰는 순간부터 0.3초 동안 피해를 받지 않는다. 체공 중에 쓰면 체공 시간이 다시 찬다. 다시 쓰려면 6초가 걸린다.',
             bot: { when: 'gust', range: 12, lowHp: 0.4, near: 4 } },
  hover:   { name: '체공', cd: 4, dur: 4, fallSpeed: 0.5, speedMult: 1.25, liftMin: 4,
             desc: '공중에서 점프를 누르면 4초 동안 떠 있다. 떠 있는 동안 1초에 0.5 m씩만 떨어지고 이동 속도가 1.25배가 된다. 한 번 폈으면 땅에 닿은 뒤에 다시 펼 수 있고, 다시 쓰려면 4초가 걸린다.' },
  // 여울
  snare:   { name: '물림 덫', cd: 6, charges: 3, aim: 'point', aimRange: 16, coef: 3.2, radius: 4, trigger: 2, arm: 0.5, life: 30, stun: 1.5, max: 5, procCoef: 0.5,
             desc: '드래그한 자리에 덫을 놓는다. 적이 다가오면 터져 적을 묶는다. 5개까지 놓을 수 있다.',
             bot: { when: 'target', range: 16, minCharge: 1, maxDeploy: 4 } },
  wire:    { name: '올무 줄', cd: 11, aim: 'point', aimRange: 14, life: 8, width: 1.2, period: 1, coef: 0.8, slow: 2, procCoef: 0.3,
             desc: '발밑에서 드래그한 자리까지 줄을 친다. 줄 가까이 있는 적이 상처를 입고 느려진다.',
             bot: { when: 'cluster', r: 5, n: 3, range: 14 } },
  spring:  { name: '몰아 터뜨리기', short: '몰아 터짐', cd: 14, aim: 'none', trapCoef: 4.8, lineCoef: 3.0, lineStun: 1, fallbackCoef: 3.2, procCoef: 0.5,
             desc: '깔아 둔 덫과 줄을 모두 바로 터뜨린다. 깔린 것이 없으면 발밑에서 덫 하나가 터진다.',
             bot: { when: 'trapped', n: 3, r: 4, lowHp: 0.4 } },
  roll:    { name: '구르기', cd: 5, move: true, aim: 'none', dist: 6.5, time: 0.25, invuln: 0.3,
             desc: '조이스틱 방향으로 구른다. 출발한 자리에 덫 하나를 남긴다.',
             bot: { when: 'near', r: 4, n: 2, away: true } },
  // 다온
  seekers: { name: '달려드는 반디', short: '반디 날리기', cd: 7, charges: 1, aim: 'point', aimRange: 22, count: 4, gap: 0.15, speed: 14, radius: 2.5, coef: 1.5, life: 6, hoverH: 1.2, procCoef: 0.3,
             desc: '반디 4마리를 내보낸다. 반디는 가까운 적에게 날아가 터진다.',
             bot: { when: 'target', range: 22 } },
  nest:    { name: '등지', cd: 18, aim: 'point', aimRange: 18, life: 15, period: 2.5, coef: 1.2, max: 1,
             desc: '드래그한 자리에 등지를 세운다. 등지는 15초 동안 반디를 내보낸다.',
             bot: { when: 'still', range: 18 } },
  ward:    { name: '지킴 고리', cd: 16, aim: 'none', dur: 5, clear: 2.5, clearMax: 8, radius: 3, period: 1, coef: 1.2, procCoef: 0.3,
             desc: '5초 동안 반디가 몸 가까이 돈다. 날아오는 탄을 지우고 가까운 적을 쏜다.',
             bot: { when: 'shots', n: 3, r: 6, near: 3 } },
  lift:    { name: '실려 가기', cd: 6, move: true, aim: 'none', dist: 9, time: 0.45, invuln: 0.3,
             desc: '반디에 매달려 조이스틱 방향으로 멀리 움직인다.',
             bot: { when: 'lowHp', lowHp: 0.4, range: 10 } },
  // 변형 스킬(SET_SKILL_DESIGN 2장). 전용 세트 4부위가 base 스킬 자리에 대신 넣는다. 스킬 피해(KIND.SKILL)다
  flurry:   { name: '번개 칼춤', base: 'whirl', cd: 12, aim: 'none', range: 9, hits: 8, gap: 0.1, coef: 1.8, repeatMult: 0.6, mark: 5,
              endRadius: 4, endCoef: 4.0, tail: 0.3, stepDy: 2.5, standOff: 1.5, procCoef: 0.3,
              desc: '9 m 안의 적 사이를 0.8초 동안 옮겨 다니며 8번 베고, 그동안 피해를 받지 않는다. 한 번 벨 때마다 공격력의 180% 피해를 주고 표식을 붙인다. 같은 적을 다시 베면 피해가 60%다. 마지막에 벤 적 곁에 나타나 주변 4 m를 공격력의 400%로 크게 벤다.',
              bot: { when: 'flurry', r: 9, n: 3, lowHp: 0.4 } },
  pillar:   { name: '쫓는 빛기둥', base: 'orbital', cd: 14, aim: 'point', aimRange: 24, life: 6, period: 0.5, coef: 1.3, radius: 3.5, speed: 5, procCoef: 0.3,
              desc: '드래그한 자리에 빛기둥을 6초 동안 세운다. 빛기둥은 하람이 조준하는 적을 1초에 5 m씩 쫓아가며, 3.5 m 안의 적에게 0.5초마다 공격력의 130% 피해를 준다.',
              bot: { when: 'target', range: 24 } },
  escort:   { name: '뜬 포대', base: 'turret', cd: 9, charges: 2, aim: 'none', coef: 0.6, period: 0.6, range: 22, life: 20, max: 2, side: 1.4, lift: 2.2, procCoef: 0.3,
              desc: '포대 하나를 20초 동안 가람 곁에 띄운다. 포대는 가람을 따라다니며 가람이 조준하는 적을 0.6초마다 쏴 공격력의 60% 피해를 준다. 2대까지 띄울 수 있다.',
              bot: { when: 'target', range: 22, maxDeploy: 2 } },
  windlane: { name: '바람길', base: 'twister', cd: 13, aim: 'dir', aimRange: 20, life: 6, width: 2.5, period: 1, coef: 1.4, slow: 2, procCoef: 0.3,
              desc: '드래그한 방향으로 길이 20 m 바람길을 6초 동안 낸다. 길 위의 적은 1초마다 공격력의 140% 피해를 받고 2초 동안 느려진다. 나래가 길 위에 떠 있는 동안에는 체공 시간이 줄지 않는다.',
              bot: { when: 'cluster', r: 4.5, n: 3, elite: true } },
  pour:     { name: '덫 쏟아붓기', short: '덫 붓기', base: 'spring', cd: 14, aim: 'point', aimRange: 16, coef: 4.0, radius: 4, stun: 1.5, delay: 0.6, gap: 0.08,
              lineCoef: 3.0, lineStun: 1, fallbackCoef: 3.2, procCoef: 0.5,
              desc: '깔아 둔 덫을 모두 드래그한 자리로 던진다. 0.6초 뒤 덫 하나마다 그 자리 4 m 안의 적에게 공격력의 400% 피해를 주고, 적을 1.5초 묶는다. 깔린 덫이 없으면 그 자리에서 덫 하나가 터진다.',
              bot: { when: 'traps', n: 2, r: 4, cluster: 3, range: 16, lowHp: 0.4 } },
  queen:    { name: '왕반디', base: 'seekers', cd: 7, charges: 1, aim: 'point', aimRange: 22, life: 12, period: 0.6, coef: 0.7, speed: 14, range: 22, hoverH: 1.2, procCoef: 0.3,
              desc: '왕반디 1마리를 내보낸다. 왕반디는 12초 동안 터지지 않고 가까운 적을 0.6초마다 물어 공격력의 70% 피해를 준다. 왕반디가 있을 때 다시 쓰면 드래그한 자리의 적에게 옮겨 가고 12초가 다시 시작된다.',
              bot: { when: 'queen', range: 22 } },
  // 노을 확장 변형(SF_CYBER_DIRECTION 11.4, 11.5). 주력은 전용 세트 4부위, 이동기와 공중 변형은 모듈 전설 L12, L13이 base 자리에 넣는다.
  // 이동기와 공중 변형은 대기시간, 충전, 이동을 base 스킬 그대로 쓰고 지나온 자리에 공격만 더한다
  recut:    { name: '되베기', base: 'cleave', cd: 5, charges: 1, aim: 'dir', reach: 13, coef: 2.6, backCoef: 2.0, backDelay: 0.5, width: 2, time: 0.26, invuln: 0.31, mark: 5, procCoef: 1.0,
              desc: '드래그한 방향으로 13 m를 내달리며 길 위의 적을 공격력의 260%로 베고 표식을 붙인다. 달리기가 끝나고 0.25초 뒤 칼빛이 같은 길을 되짚어 돌아오며 길 위의 적을 공격력의 200%로 다시 벤다. 노을은 도착한 자리에 남는다. 달리는 동안 잠깐 피해를 받지 않고, 다음 베기가 내려 베기가 된다.',
              bot: { when: 'target', min: 3, range: 15 } },
  brand:    { name: '연쇄 낙인', base: 'burst', cd: 10, aim: 'none', range: 20, coef: 4.0, healPct: 3, healMaxPct: 15, fallbackRadius: 4, fallbackCoef: 2.6,
              hopRadius: 5, hopCoef: 1.8, hopMax: 5, hopMark: 5, procCoef: 1.0, hopProc: 0.3,
              desc: '표식 붙은 적을 모두 공격력의 400%로 터뜨리고 한 마리당 체력을 조금 되찾는다. 터진 적마다 5 m 안에서 표식 없는 가장 가까운 적에게 표식이 5초 옮겨 붙고 공격력의 180% 피해를 준다. 옮겨 붙는 적은 한 번에 5마리까지이고 체력은 되찾지 않는다. 표식이 없으면 주변을 벤다.',
              bot: { when: 'marked', n: 3, lowHp: 0.5 } },
  seam:     { name: '실금', base: 'flit', cd: 4, move: true, aim: 'dir', life: 2, width: 2, coef: 1.1, mark: 3, lines: 2, procCoef: 0.2,
              desc: '스침으로 지나온 길이 2초 동안 절단선으로 남는다. 선에서 1 m 안에 처음 들어온 적은 한 번 공격력의 110% 피해를 받고 표식이 3초 붙는다. 선 하나당 적마다 한 번만 맞고, 선은 2개까지 남는다.' },
  skycut:   { name: '허공 베기', base: 'double', cd: 0, height: 2.4, cap: 6.2, radius: 3.5, coef: 0.9, mark: 3, perAir: 2, procCoef: 0.2,
              desc: '공중 점프를 할 때 발밑 3.5 m 안의 적을 공격력의 90%로 베고 표식을 3초 붙인다. 땅에 닿기 전까지 2번까지 벤다.' },
  // 이동기와 공중 기술 변형(11.5). 이동은 base와 같고 대기시간, 충전도 base의 것이다. 시전은 kit_move.js가 이동 시작과 한 단계마다 건다
  trail:    { name: '꼬리빛 추진', base: 'dash', cd: 4, move: true, radius: 3, delay1: 0.35, delay2: 0.7, coef: 0.7, slow: 1, procCoef: 0.2,
              desc: '점멸 추진을 쓴 자리에 잔상이 0.7초 남는다. 잔상은 0.35초와 0.7초에 반경 3 m 안의 적에게 공격력의 70%를 준다. 둘째 타격은 적을 1초 동안 느리게 한다.' },
  after:    { name: '지연 반동', base: 'recoil', cd: 7, move: true, radius: 5, delay: 0.9, coef: 1.7, procCoef: 0.2,
              desc: '반동 도약으로 떠난 자리에서 0.9초 뒤 반경 5 m 폭발이 한 번 더 나서 공격력의 170%를 준다.' },
  split:    { name: '갈림바람', base: 'gust', cd: 6, move: true, len: 7, width: 2.5, coef: 1.5, slow: 1.5, procCoef: 0.2,
              desc: '솟구침이 끝나는 순간 진행 방향의 왼쪽과 오른쪽으로 길이 7 m, 폭 2.5 m의 바람이 뻗어 닿은 적에게 공격력의 150%를 주고 1.5초 동안 느리게 한다. 한 적은 한 번만 맞는다.' },
  knot:     { name: '꼬리매듭', base: 'roll', cd: 5, move: true, width: 2.4, life: 3, coef: 1.1, stun: 0.5, procCoef: 0.2,
              desc: '구르기의 출발점과 도착점을 잇는 줄이 3초 남는다. 줄에서 1.2 m 안에 처음 들어온 적은 공격력의 110%를 받고 0.5초 동안 묶인다. 적마다 한 번만 맞고, 줄은 하나만 남는다. 출발점의 덫은 그대로 놓인다.' },
  wake:     { name: '반디 꼬리', base: 'lift', cd: 6, move: true, radius: 1.8, wait: 0.3, find: 8, life: 3, coef: 0.8, procCoef: 0.2,
              desc: '실려 가는 길의 25%, 50%, 75% 자리에 반디를 한 마리씩 남긴다. 이동이 끝나고 0.3초 뒤 반디가 각자 8 m 안의 가장 가까운 적에게 날아가 반경 1.8 m에 공격력의 80%를 준다. 적이 없으면 사라진다.' },
  string:   { name: '활시위', base: 'hover', cd: 4, step: 4, max: 4, gap: 0.1, range: 18, coef: 0.7, procCoef: 0.2,
              desc: '체공하며 수평으로 4 m 움직일 때마다 깃을 하나 모은다. 한 번의 체공에 네 개까지다. 땅에 닿거나 체공이 끝나면 0.1초 간격으로 18 m 안의 적에게 쏜다. 깃 하나는 공격력의 70%다. 아직 안 맞은 가까운 적을 먼저 노리고, 모두 맞았으면 가장 가까운 적을 다시 노린다.' },
  glow:     { name: '저공 잔광', base: 'glide', cd: 6, step: 5, max: 3, delay: 0.5, radius: 3, coef: 0.9, slow: 1, procCoef: 0.2,
              desc: '활공하며 수평으로 5 m 움직일 때마다 발밑에 잔광을 남긴다. 한 번의 활공에 세 개까지다. 잔광은 0.5초 뒤 반경 3 m 안의 적에게 공격력의 90%를 주고 1초 동안 느리게 한다. 활공이 끝나도 남긴 잔광은 터진다.' },

  // 가람, 여울 확장 변형(11.4)
  overheat: { name: '과열 진지', base: 'brace', cd: 16, aim: 'none', dur: 4, atkStart: 30, atkStep: 25, dmgTakenPct: 35, waveLen: 16, waveWidth: 3, waveCoef: 0.9, procCoef: 0.3,
              desc: '4초 동안 제자리에 멈춰 서서 쏜다. 공격 속도가 처음 30% 오르고 1초마다 25%p씩 더 올라 마지막 1초에는 105% 오른다. 받는 피해가 35% 줄고 느려지지 않는다. 자세가 끝나거나 점프나 이동기로 풀면 조준한 방향으로 길이 16 m 방열파가 나가고, 유지한 1초마다 공격력의 90%를 준다(최대 360%).',
              bot: { when: 'still', range: 22 } },
  delta:    { name: '삼각 올무', base: 'wire', cd: 11, aim: 'point', aimRange: 14, life: 8, width: 1.2, period: 1, coef: 1.1, slow: 2, side: 4, procCoef: 0.3,
              desc: '발밑과 드래그한 자리를 두 꼭짓점으로 하고, 그 가운데에서 오른쪽으로 4 m 떨어진 곳을 셋째 꼭짓점으로 삼아 삼각형 줄을 8초 동안 친다. 세 변에서 1.2 m 안의 적은 1초마다 공격력의 110% 피해를 받고 2초 느려진다. 두 변이 겹치는 곳에서도 한 번만 맞는다.',
              bot: { when: 'cluster', r: 5, n: 3, range: 14 } },
  // 가람 확장 변형(11.4)
  cross:    { name: '교차 포격', base: 'barrage', cd: 12, aim: 'point', aimRange: 18, coef: 1.8, radius: 3, dist: 4, delay: 0.8, midRadius: 3.5, midCoef: 2.4, midDelay: 1.1, mid2Coef: 1.8, mid2Delay: 1.4, stun: 0.7, procCoef: 0.5,
              desc: '드래그한 자리를 가운데로, 가운데에서 앞, 뒤, 왼쪽, 오른쪽 4 m 자리 네 곳에 0.8초 뒤 반경 3 m 폭발이 나서 공격력의 180%를 준다. 가운데에는 1.1초 뒤 반경 3.5 m에 240%, 1.4초 뒤 180%가 터지고 마지막 폭발은 0.7초 기절시킨다.',
              bot: { when: 'cluster', r: 4, n: 3 } },

  // 하람 확장 변형(11.4). 하람의 파쇄탄과 내리꽂기는 data.js SKILLS에 있고 시전은 player.js가 한다
  fork:     { name: '갈래 파쇄탄', base: 'shatter', cd: 5, charges: 1, aim: 'point', aimRange: 24, coef: 3.0, radius: 3.5, shardCoef: 1.8, shardRadius: 2.5, dist: 4, delay: 0.18, procCoef: 1.0,
              desc: '조준한 곳까지 탄을 쏜다. 닿으면 반경 3.5 m에 공격력의 300% 피해를 준다. 0.18초 뒤 그 자리의 앞, 뒤, 왼쪽, 오른쪽 4 m 자리에서 반경 2.5 m 폭발이 한 번씩 더 나서 180%를 준다.',
              bot: { when: 'target', range: 24 } },
  rift:     { name: '균열 낙하', base: 'dive', cd: 9, aim: 'point', reach: 16, coef: 2.2, coefPerM: 0.18, radius: 4, stun: 0.6, crackCoef: 1.5, crackPerM: 0.07, segments: 4, segLen: 3, segGap: 0.15, segRadius: 1.5, procCoef: 1.0,
              desc: '조준한 곳으로 뛰어들어 착지한다. 착지하면 반경 4 m에 공격력의 220%에 낙차 1 m당 18%를 더한 피해를 주고 0.6초 기절시킨다. 그 뒤 뛰어든 방향으로 길이 12 m, 폭 3 m의 균열이 0.15초마다 3 m씩 터지며, 구간마다 150%에 낙차 1 m당 7%를 더해 준다.',
              bot: { when: 'target', range: 16 } },

  fold:     { name: '모이는 화살', base: 'quill', cd: 5, charges: 1, aim: 'dir', aimRange: 24, coef: 2.4, side: 3, width: 1.2, slow: 2, airCoef: 1.2, procCoef: 1.0,
              desc: '드래그한 방향 24 m 앞의 한 점을 향해, 나래의 왼쪽과 오른쪽 3 m 자리에서 화살 두 발이 날아가 한 점에서 만난다. 화살마다 닿은 적에게 공격력의 240%를 주고 2초 동안 느리게 한다. 두 발에 모두 맞으면 480%다. 공중에서 쓰면 가운데에서 화살이 한 발 더 나가 120%를 준다.',
              bot: { when: 'target', range: 24 } },

  twin:     { name: '겹덫', base: 'snare', cd: 6, charges: 3, aim: 'point', aimRange: 16, coef: 2.0, radius: 4, trigger: 2, arm: 0.5, life: 30, stun: 1, max: 5, gap: 0.8, coef2: 2.2, radius2: 5, slow2: 1.5, procCoef: 0.5,
              desc: '드래그한 자리에 덫을 놓는다. 0.5초 뒤부터 적이 2 m 안에 들어오면 터져 반경 4 m에 공격력의 200%를 주고 1초 동안 묶는다. 0.8초 뒤 같은 자리에서 한 번 더 터져 반경 5 m에 220%를 주고 1.5초 동안 느리게 한다. 5개까지 놓을 수 있고, 손으로 터뜨리면 남은 폭발은 없어진다.',
              bot: { when: 'target', range: 16, minCharge: 1, maxDeploy: 4 } },

  pair:     { name: '쌍둥지', base: 'nest', cd: 18, aim: 'point', aimRange: 18, life: 15, period: 2.5, coef: 0.75, max: 2, side: 3,
              desc: '드래그한 자리 왼쪽과 오른쪽 3 m에 작은 등지를 하나씩 세운다. 등지는 15초 동안 2.5초마다 반디를 한 마리씩 내보내고, 반디 한 마리는 반경 2.5 m에 공격력의 75%를 준다. 두 등지는 서로 다른 가까운 적을 노리고, 적이 하나뿐이면 함께 노린다. 다시 쓰면 앞의 한 쌍이 사라진다.',
              bot: { when: 'still', range: 18 } },

  // 나래, 다온 확장 변형(11.4)
  route:    { name: '깃 항로', base: 'strafe', cd: 14, aim: 'none', dur: 3, period: 0.3, delay: 0.45, airRadius: 3, airCoef: 1.5, groundRadius: 2.5, groundCoef: 1.0, lastRadius: 4, lastCoef: 2.5, procCoef: 0.3,
              desc: '3초 동안 0.3초마다 지금 서 있는 자리를 기록해 열 곳을 만든다. 기록한 자리는 0.45초 뒤 폭발한다. 땅 위에서 기록한 자리는 반경 2.5 m에 공격력의 100%, 공중에서 기록한 자리는 반경 3 m에 150%다. 마지막 열 번째 자리는 반경 4 m에 250%로 크게 터진다.',
              bot: { when: 'air', n: 2, near: 3 } },
  volley:   { name: '되쏘기', base: 'ward', cd: 16, aim: 'none', dur: 5, clear: 2.5, clearMax: 8, radius: 3, period: 1, coef: 0.7, shotCoef: 1.1, shotRange: 16, shotPer: 2, drain: 0.12, procCoef: 0.3,
              desc: '5초 동안 몸 둘레 2.5 m 안으로 들어온 적 탄을 8발까지 지우고, 지운 탄 하나마다 반디를 한 마리 모은다. 1초마다 모은 반디를 최대 2마리, 16 m 안의 가까운 적에게 내보내 공격력의 110% 피해를 준다. 끝나면 남은 반디를 모두 내보낸다. 지운 탄이 없으면 1초마다 3 m 안의 적에게 공격력의 70%를 준다.',
              bot: { when: 'shots', n: 3, r: 6, near: 3 } },
});

// 인양사 표. ready가 참이어야 해금과 선택이 열린다(설계 6.1 끝). attack이 null이면 WEAPONS 그대로다.
// attack의 틀마다 WEAPONS와 같은 꼴에 name, mode를 더했다. mode는 shot(총알), melee(부채꼴), thrust(직선 찌르기).
// bars는 거점 능력치 막대(체력, 화력, 속도) 1~5칸이다. tune은 밸런스 조정 배수다. look은 모델 id, fx는 이펙트 색이다.
export const CHARACTERS = deepFreeze({
  haram: {
    name: '하람', title: '인양사', concept: '파쇄탄과 궤도 낙하로 멀리서 무리를 지운다.',
    base: { hp: 200, atk: 10, armor: 0, critChance: 0.05, critDamage: 1.5, moveSpeed: 7, regenPct: 0.005 },
    weapons: ['rifle', 'shotgun', 'rail'],   // 쓸 수 있는 무기 틀
    weaponClass: 'gun',                      // 낄 수 있는 무기 계열(data.js WEAPON_CLASSES)
    attack: null,
    skills: ['shatter', 'orbital', 'dive'],  // 버튼 A, B, C 순서. SKILLS의 id
    dash: 'dash',
    air: 'glide', dashVariant: 'trail', airVariant: 'glow',
    passive: null,                           // 나중에 { id, p }
    cards: ['edge', 'overload', 'rapid', 'plating', 'buffer', 'mend', 'stride', 'thruster', 'afterimage'],
    look: 'haram', fx: '#7DF9FF', bars: [3, 3, 3], tune: { dmg: 1, hp: 1 }, bot: { style: 'kite' }, ready: true,
  },
  noeul: {
    name: '노을', title: '칼잡이', concept: '적 사이를 가르고 표식을 한꺼번에 터뜨린다.',
    base: { hp: 240, atk: 10, armor: 10, critChance: 0.05, critDamage: 1.5, moveSpeed: 7.6, regenPct: 0.005 },
    weapons: ['rifle', 'shotgun', 'rail'], weaponClass: 'blade',
    attack: {
      rifle:   { name: '빠른 베기', mode: 'melee',  interval: 0.40, coef: 2.0, pellets: 1, spreadDeg: 0, range: 3.8, arcDeg: 110, pierce: false, procCoef: 1.0, critBonus: 0 },
      shotgun: { name: '넓은 베기', mode: 'melee',  interval: 0.90, coef: 4.2, pellets: 1, spreadDeg: 0, range: 4.5, arcDeg: 170, pierce: false, procCoef: 1.8, critBonus: 0 },
      rail:    { name: '찌르기',    mode: 'thrust', interval: 1.20, coef: 6.2, pellets: 1, spreadDeg: 0, range: 6, width: 1.2, pierce: true, procCoef: 2.5, critBonus: 0.10 },
    },
    skills: ['cleave', 'burst', 'whirl'], dash: 'flit', air: 'double', dashVariant: 'seam', airVariant: 'skycut',
    jumpMult: 1.25, airJumps: 1,   // 땅 점프 높이 배수(다른 인양사는 1), 한 공중의 이단 점프 횟수(WEAPON_CLASS_DESIGN 3.1)
    passive: { id: 'closeFight', p: { radius: 5, dmgTakenPct: 20, healPct: 1.0, markCrit: 0.15 } },   // healPct 1.5 -> 1.0(BALANCE 부록 M)
    cards: ['edge', 'overload', 'keen', 'plating', 'buffer', 'drain', 'stride', 'thruster', 'afterimage'],
    look: 'noeul', fx: '#FF6AD5', bars: [4, 3, 4], tune: { dmg: 0.85, hp: 1 }, bot: { style: 'brawl', keep: 2.5 }, ready: true,
  },
  garam: {
    name: '가람', title: '포수', concept: '인양포와 포대로 한 자리를 지킨다.',
    base: { hp: 260, atk: 10, armor: 20, critChance: 0.05, critDamage: 1.5, moveSpeed: 6.3, regenPct: 0.005 },
    weapons: ['rifle', 'shotgun', 'rail'], weaponClass: 'gun',
    attack: {
      rifle:   { name: '연발포', mode: 'shot', interval: 0.50, coef: 1.7, pellets: 1, spreadDeg: 0,  range: 26, pierce: false, procCoef: 1.2, critBonus: 0, splash: { radius: 1.8, coef: 0.85 } },
      shotgun: { name: '부채포', mode: 'shot', interval: 1.10, coef: 0.55, pellets: 8, spreadDeg: 16, range: 13, pierce: false, procCoef: 0.3, critBonus: 0 },
      rail:    { name: '관통포', mode: 'shot', interval: 1.50, coef: 6.0, pellets: 1, spreadDeg: 0,  range: 38, pierce: true,  procCoef: 2.5, critBonus: 0.10 },
    },
    skills: ['turret', 'brace', 'barrage'], dash: 'recoil', air: 'glide', dashVariant: 'after', airVariant: 'glow',
    passive: { id: 'plant', p: { still: 1.5, atkPct: 15, dmgTakenPct: 10 } },
    cards: ['edge', 'overload', 'widebore', 'plating', 'buffer', 'mend', 'stride', 'thruster', 'anchorfoot'],
    look: 'garam', fx: '#FFB02E', bars: [5, 3, 2], tune: { dmg: 0.9, hp: 1 }, bot: { style: 'kite' }, ready: true,
  },
  narae: {
    name: '나래', title: '바람타기', concept: '떠 있는 동안 세지고, 높은 곳에서 적 머리 위를 지나며 싸운다.',
    base: { hp: 170, atk: 10, armor: 0, critChance: 0.08, critDamage: 1.5, moveSpeed: 7.7, regenPct: 0.005 },
    weapons: ['rifle', 'shotgun', 'rail'], weaponClass: 'bolt',
    attack: {
      rifle:   { name: '쌍깃',   mode: 'shot', interval: 0.20, coef: 0.75, pellets: 1, spreadDeg: 0,  range: 28, pierce: false, procCoef: 0.8, critBonus: 0 },
      shotgun: { name: '깃 부채', mode: 'shot', interval: 0.80, coef: 0.42, pellets: 8, spreadDeg: 14, range: 15, pierce: false, procCoef: 0.3, critBonus: 0 },
      rail:    { name: '긴 깃',   mode: 'shot', interval: 1.10, coef: 4.6, pellets: 1, spreadDeg: 0,  range: 40, pierce: true,  procCoef: 2.5, critBonus: 0.10 },
    },
    skills: ['quill', 'twister', 'strafe'], dash: 'gust', air: 'hover', dashVariant: 'split', airVariant: 'string',
    passive: { id: 'aloft', p: { dmgPct: 25, dmgTakenPct: 15 } },
    cards: ['edge', 'overload', 'tailwind', 'plating', 'buffer', 'mend', 'stride', 'thruster', 'loft'],
    look: 'narae', fx: '#9DFFE0', bars: [2, 3, 5], tune: { dmg: 0.75, hp: 1 }, bot: { style: 'hover' }, ready: true,
  },
  yeoul: {
    name: '여울', title: '덫놓이', concept: '적이 올 길에 덫과 줄을 깔고, 걸린 적을 석궁으로 잡는다.',
    base: { hp: 185, atk: 10, armor: 0, critChance: 0.05, critDamage: 1.5, moveSpeed: 7.2, regenPct: 0.005 },
    weapons: ['rifle', 'shotgun', 'rail'], weaponClass: 'bolt',
    attack: {
      rifle:   { name: '연발 석궁', mode: 'shot', interval: 0.33, coef: 1.25, pellets: 1, spreadDeg: 0,  range: 28, pierce: false, procCoef: 1.0, critBonus: 0 },
      shotgun: { name: '갈래 살',   mode: 'shot', interval: 0.95, coef: 0.5,  pellets: 8, spreadDeg: 12, range: 14, pierce: false, procCoef: 0.3, critBonus: 0 },
      rail:    { name: '쇠살',     mode: 'shot', interval: 1.25, coef: 5.4,  pellets: 1, spreadDeg: 0,  range: 40, pierce: true,  procCoef: 2.5, critBonus: 0.10 },
    },
    skills: ['snare', 'wire', 'spring'], dash: 'roll', air: 'glide', dashVariant: 'knot', airVariant: 'glow',
    passive: { id: 'quarry', p: { dmgPct: 25 } },
    cards: ['edge', 'overload', 'rapid', 'plating', 'buffer', 'knot', 'stride', 'thruster', 'afterimage'],
    look: 'yeoul', fx: '#A98BFF', bars: [2, 3, 4], tune: { dmg: 1, hp: 1 }, bot: { style: 'kite' }, ready: true,
  },
  daon: {
    name: '다온', title: '반디 몰이꾼', concept: '등의 벌집에서 반디를 풀어, 반디가 대신 쫓아가 싸우게 한다.',
    base: { hp: 190, atk: 10, armor: 0, critChance: 0.05, critDamage: 1.5, moveSpeed: 7, regenPct: 0.005 },
    weapons: ['rifle', 'shotgun', 'rail'], weaponClass: 'hive',
    attack: {
      rifle:   { name: '반디 침',   mode: 'shot', interval: 0.30, coef: 1.05, pellets: 1, spreadDeg: 0,  range: 28, pierce: false, procCoef: 1.0, critBonus: 0 },
      shotgun: { name: '반디 떼',   mode: 'shot', interval: 1.00, coef: 0.5,  pellets: 8, spreadDeg: 18, range: 14, pierce: false, procCoef: 0.3, critBonus: 0 },
      rail:    { name: '반디 빛줄', mode: 'shot', interval: 1.30, coef: 5.0,  pellets: 1, spreadDeg: 0,  range: 40, pierce: true,  procCoef: 2.5, critBonus: 0.10 },
    },
    skills: ['seekers', 'nest', 'ward'], dash: 'lift', air: 'glide', dashVariant: 'wake', airVariant: 'glow',
    passive: { id: 'brood', p: { kills: 5, coef: 1.0 } },
    cards: ['edge', 'overload', 'chill', 'plating', 'buffer', 'mend', 'stride', 'thruster', 'afterimage'],
    look: 'daon', fx: '#C6FF4A', bars: [2, 2, 3], tune: { dmg: 1.15, hp: 1 }, bot: { style: 'kite' }, ready: true,
  },
});
export const DEFAULT_CHARACTER = 'haram';
// 기본 공격이 모두 근접(베기, 찌르기)인 인양사. 그림과 소리가 총 대신 칼로 보이게 고를 때 쓴다.
const meleeChars = {};
for (const id of Object.keys(CHARACTERS)) {
  const at = CHARACTERS[id].attack;
  meleeChars[id] = at !== null && Object.keys(at).every((k) => at[k].mode !== 'shot');
}
export const MELEE_CHARS = deepFreeze(meleeChars);
export const CHARACTER_ORDER = deepFreeze(['haram', 'noeul', 'garam', 'narae', 'yeoul', 'daon']);

// 해금 조건. stat은 세는 값의 이름이다. bossKills, lookouts, seals는 save.chars.tally, clears는 save.stats, deepBest는 심층 낙하 최고 깊이.
export const UNLOCKS = deepFreeze({
  noeul: { stat: 'bossKills', need: 3, text: '보스를 3번 쓰러뜨리면 합류합니다.' },
  narae: { stat: 'lookouts',  need: 3, text: '탑 꼭대기 전망대를 3번 밟으면 합류합니다.' },
  garam: { stat: 'clears',    need: 1, text: '원정을 1번 완주하면 합류합니다.' },
  yeoul: { stat: 'seals',     need: 6, text: '봉인함을 6개 열면 합류합니다.' },
  daon:  { stat: 'deepBest',  need: 5, text: '심층 낙하에서 깊이 5에 도달하면 합류합니다.' },
});

// 스킬 전용 전설(L4, L7, L8, L10)의 새 인양사용 문구. 하람은 data.js의 문구를 쓴다. 설계 CHARACTER_DESIGN 2.1.
export const LEGEND_VARIANT = deepFreeze({
  L4:  '고유: 이 인양사는 B칸 스킬 피해가 40% 오른다.',
  L7:  '고유: 이 인양사는 A칸 스킬을 하나 더 모아 둘 수 있다.',
  L8:  '고유: 이동기로 지나간 길에 불길이 3초 동안 남아 1초마다 공격력의 150% 피해를 준다. 이동 속도가 1% 오를 때마다 모든 피해도 1% 오른다.',
  L10: '고유: 스킬을 쓰면 30% 확률로 그 스킬의 대기시간이 절반만 돈다.',
});

export const CARD_CATEGORIES = deepFreeze(['attack', 'survival', 'mobility']);

// stat은 능력치 이름이다. value는 1장당 값이고 단위는 stats.js와 같다(Pct는 퍼센트, regenPct는 비율, 초는 초).
// atkLevel, hpLevel은 레벨 배수에 더하는 값이다. cap 0은 상한 없음. stat이 'kit'이면 인양사 스킬 코드가 장수를 직접 읽는다.
// 기존 9장이 앞이고 새 8장이 뒤다(카드 뽑기 순서를 지키려고 순서를 바꾸지 않는다).
export const LEVEL_CARDS = deepFreeze({
  edge:       { cat: 'attack',   name: '날 세우기',   desc: '공격력이 8% 오른다.', stat: 'atkLevel',         value: 0.08,  cap: 0 },
  overload:   { cat: 'attack',   name: '과충전',      desc: '스킬 피해가 12% 오른다.', stat: 'skillDmgPct',      value: 12,    cap: 5 },
  rapid:      { cat: 'attack',   name: '속사 조율',   desc: '공격 속도가 8% 오른다.', stat: 'atkSpdPct',        value: 8,     cap: 5 },
  plating:    { cat: 'survival', name: '겹판',        desc: '최대 체력이 8% 오른다.', stat: 'hpLevel',          value: 0.08,  cap: 0 },
  buffer:     { cat: 'survival', name: '충격 흡수',   desc: '받는 피해가 6% 줄어든다.', stat: 'dmgTakenPct',      value: 6,     cap: 5 },
  mend:       { cat: 'survival', name: '자가 수복',   desc: '1초마다 최대 체력의 0.2%만큼 체력이 더 찬다.', stat: 'regenPct',         value: 0.002, cap: 4 },
  stride:     { cat: 'mobility', name: '가벼운 발',   desc: '이동 속도가 6% 오른다.', stat: 'moveSpdPct',       value: 6,     cap: 4 },
  thruster:   { cat: 'mobility', name: '추진기 정비', desc: '이동기를 다시 쓸 수 있을 때까지 걸리는 시간이 10% 줄어든다.', stat: 'dashCdrPct',       value: 10,    cap: 4 },
  afterimage: { cat: 'mobility', name: '잔상',        desc: '이동기를 쓸 때 피해를 받지 않는 시간이 0.1초 늘어난다.', stat: 'dashInvulnBonus',  value: 0.1,   cap: 3 },
  keen:       { cat: 'attack',   name: '날 벼리기',   desc: '치명타 확률이 4% 오른다.', stat: 'critChancePct',    value: 4,     cap: 5 },
  drain:      { cat: 'survival', name: '피 거두기',   desc: '적을 처치할 때 체력이 3 더 찬다.', stat: 'killHeal',         value: 3,     cap: 5 },
  widebore:   { cat: 'attack',   name: '넓은 포구',   desc: '범위 공격의 반경이 8% 늘어난다.', stat: 'aoePct',           value: 8,     cap: 4 },
  anchorfoot: { cat: 'mobility', name: '빠른 자리 잡기', desc: '가만히 서 있으면 세지는 효과가 0.3초 더 빨리 켜진다.', stat: 'kit',              value: 0.3,   cap: 3 },
  tailwind:   { cat: 'attack',   name: '뒷바람',      desc: '공중에서 주는 피해가 5% 오른다.', stat: 'kit',              value: 5,     cap: 5 },
  loft:       { cat: 'mobility', name: '긴 날개',     desc: '체공 시간이 0.5초 늘어난다.', stat: 'kit',              value: 0.5,   cap: 4 },
  knot:       { cat: 'survival', name: '질긴 매듭',   desc: '적이 묶이거나 느려지는 시간이 15% 늘어난다.', stat: 'kit',              value: 15,    cap: 4 },
  chill:      { cat: 'attack',   name: '서늘한 벌집', desc: '스킬을 다시 쓸 수 있을 때까지 걸리는 시간이 5% 줄어든다.', stat: 'cdrPct',           value: 5,     cap: 4 },
});
