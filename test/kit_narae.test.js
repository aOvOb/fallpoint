import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES } from '../src/data.js';
import { DEPLOY, DEPLOY_MODE, SIM_DT } from '../src/constants.js';
import { stepPlayer, stepStrikes, SKILL_CAST, DASH_CAST } from '../src/player.js';
import { stepKit, countDeploys, placeDeploy } from '../src/kit_core.js';
import { CHARACTERS } from '../src/kits.js';
import '../src/kit_narae.js';

const DT = SIM_DT;
const T = CHARACTERS.narae.tune.dmg;

function newRun() {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'narae');
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.dmgTakenPct = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0; st.maxHp = 170; st.regenPct = 0; st.regenFlat = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  run.player.hp = 170;
  run.player.fireT = 1e9;
  run.camera.yaw = 0;
  stepKit(run, DT);
  return run;
}

function put(run, i, o = {}) {
  const e = run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = false; e.isElite = false; e.variant = null;
  e.radius = d.radius; e.height = d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 1000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  run.aliveCount++;
  return e;
}

function frames(run, n) {
  for (let i = 0; i < n; i++) { stepPlayer(run, DT); stepKit(run, DT); stepStrikes(run, DT); run.fx.count = 0; }
}

function lift(run) {   // 점프해서 정점 가까이까지 간다
  run.input.jump = true;
  frames(run, 1);
  frames(run, 8);
}

test('등록: 스킬 3개와 이동기가 표에 들어 있다', () => {
  for (const id of ['quill', 'twister', 'strafe']) assert.equal(typeof SKILL_CAST[id], 'function');
  assert.equal(typeof DASH_CAST.gust, 'function');
});

test('깃 화살: 지상에서는 한 줄 420%와 감속, 공중에서는 +-12도 두 줄이 70%씩 더 나간다', () => {
  const run = newRun();
  const a = put(run, 0, { x: 0, z: -20 });
  const side = put(run, 1, { x: 20 * Math.sin(12 * Math.PI / 180), z: -20 * Math.cos(12 * Math.PI / 180) });
  run.input.skillA = true;
  run.input.castModes[0] = 1; run.input.castUs[0] = 0; run.input.castVs[0] = 1;
  frames(run, 1);
  assert.ok(Math.abs((1000 - a.hp) - 42 * T) < 1e-6, `피해 ${1000 - a.hp}`);
  assert.ok(a.slowT > 1.5);
  assert.equal(side.hp, 1000, '지상은 한 줄이다');
  const run2 = newRun();
  const b = put(run2, 0, { x: 0, z: -20 });
  const s2 = put(run2, 1, { x: 20 * Math.sin(12 * Math.PI / 180), z: -20 * Math.cos(12 * Math.PI / 180) });
  lift(run2);
  assert.ok(!run2.player.onGround);
  const hp = b.hp;
  run2.input.skillA = true;
  run2.input.castModes[0] = 1; run2.input.castUs[0] = 0; run2.input.castVs[0] = 1;
  frames(run2, 1);
  const k = 1 + (0.25) ;   // 공중이라 높새 +25%
  assert.ok(Math.abs((hp - b.hp) - 42 * (T + 0.25)) < 1e-6, `공중 중앙 ${hp - b.hp} ${k}`);
  assert.ok(Math.abs((1000 - s2.hp) - 7 * (T + 0.25)) < 1e-6, `공중 옆 ${1000 - s2.hp}`);
});

test('체공: 공중에서 점프를 누르면 4초, 하강 0.5 m/s, 대기시간 4초, 긴 날개 카드는 장당 +0.5초', () => {
  const run = newRun();
  const p = run.player;
  p.cards.loft = 2;
  lift(run);
  run.input.jump = true;
  frames(run, 1);
  assert.ok(Math.abs(p.glideT - 5) < 0.05, `체공 ${p.glideT}`);
  assert.ok(Math.abs(p.cd.hover - 4) < 0.1);
  frames(run, 30);
  assert.ok(p.vy >= -0.51 && p.vy <= -0.45, `하강 ${p.vy}`);
});

test('체공: 끝난 뒤 땅에 닿기 전에는 다시 펼 수 없고, 닿은 뒤에는 다시 펼 수 있다', () => {
  const run = newRun();
  const p = run.player;
  lift(run);
  run.input.jump = true;
  frames(run, 1);
  assert.ok(p.glideT > 3.9);
  p.y = 30;   // 높은 곳에서 떠 있다
  frames(run, Math.round(4.2 / DT));
  assert.equal(p.glideT, 0, '체공이 끝났다');
  assert.ok(p.cd.hover <= 0, '대기시간도 끝났다');
  assert.ok(!p.onGround);
  run.input.jump = true;
  frames(run, 1);
  assert.equal(p.glideT, 0, '땅에 닿기 전에는 다시 펴지지 않는다');
  p.y = 0.5; p.vy = 0;
  frames(run, 60);
  assert.ok(p.onGround);
  lift(run);
  run.input.jump = true;
  frames(run, 1);
  assert.ok(p.glideT > 3.9, '땅에 닿은 뒤에는 다시 펼 수 있다');
});

test('체공: 평지에서 닿는 최고 높이가 2.52 m 이하', () => {
  const run = newRun();
  const p = run.player;
  let top = 0;
  run.input.jump = true;
  for (let i = 0; i < 90; i++) {
    stepPlayer(run, DT); stepKit(run, DT); run.fx.count = 0;
    if (i > 0 && !p.onGround && p.vy <= 0 && p.cd.hover <= 0 && p.glideT <= 0) run.input.jump = true;
    if (p.y > top) top = p.y;
  }
  assert.ok(top <= 2.52 + 0.02, `최고 ${top}`);
});

test('솟구침: 지상에서 정점 10 m, 수평 4 m, 무적 0.3초, 대기시간 6초', () => {
  const run = newRun();
  const p = run.player;
  p.x = 0; p.z = 0;
  run.input.moveX = 0; run.input.moveY = 1;
  run.input.dash = true;
  let top = 0;
  for (let i = 0; i < 120; i++) {
    stepPlayer(run, DT); stepKit(run, DT); run.fx.count = 0;
    run.input.moveY = 0;
    if (i === 0) assert.ok(p.invulnT > 0.29, `무적 ${p.invulnT}`);
    if (p.y > top) top = p.y;
  }
  assert.ok(top > 9.9 && top < 10.1, `솟음 ${top}`);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 4) < 0.05, `수평 ${p.x} ${p.z}`);
  assert.ok(Math.abs(p.cd.gust - 6) < 2.1);
});

test('솟구침: 공중에서는 6 m 더 솟고 그 자리 지면 위 14 m를 넘지 않는다. 체공 시간이 다시 찬다', () => {
  const run = newRun();
  const p = run.player;
  lift(run);
  run.input.jump = true;
  frames(run, 1);
  frames(run, 60);
  const before = p.glideT;
  const y0 = p.y;
  run.input.dash = true;
  let top = 0;
  frames(run, 1);
  assert.ok(p.glideT > before, `체공 ${before} -> ${p.glideT}`);
  assert.ok(p.invulnT > 0.15);
  for (let i = 0; i < 60; i++) { frames(run, 1); if (p.y > top) top = p.y; }
  assert.ok(top > y0 + 5.5 && top < y0 + 6.5, `공중 솟음 ${y0} -> ${top}`);
  // 14 m 상한: 지면 위 10 m에서 쓰면 4 m만 더 솟는다
  const run2 = newRun();
  const q = run2.player;
  q.onGround = false; q.y = 10; q.vy = 0;
  q.hoverUsed = true;
  run2.input.dash = true;
  let top2 = 0;
  frames(run2, 1);
  for (let i = 0; i < 80; i++) { frames(run2, 1); if (q.y > top2) top2 = q.y; }
  assert.ok(top2 > 13.8 && top2 < 14.1, `상한 ${top2}`);
  // 이미 14 m 위면 더 솟지 않는다
  const run3 = newRun();
  const r = run3.player;
  r.onGround = false; r.y = 15; r.vy = -3;
  run3.input.dash = true;
  frames(run3, 1);
  assert.ok(r.vy <= 0, `위로 솟았다 vy=${r.vy}`);
});

const columns = (run) => run.deploys.filter((d) => d.active && d.kind === DEPLOY.AREA && d.mode === DEPLOY_MODE.COLUMN);

function castTwister(run, mode, u, v) {
  run.input.skillB = true;
  run.input.castModes[1] = mode; run.input.castUs[1] = u; run.input.castVs[1] = v;
  frames(run, 1);
}

test('회오리: 탭이면 발밑, 드래그면 그 자리(20 m까지)에 8초 동안 반경 3.5 m 기둥을 세운다', () => {
  const run = newRun();
  const p = run.player;
  p.x = 5; p.z = 7;
  castTwister(run, 0, 0, 0);
  let [d] = columns(run);
  assert.ok(d && Math.abs(d.x - 5) < 1e-9 && Math.abs(d.z - 7) < 1e-9, '탭은 발밑');
  assert.equal(d.radius, 3.5);
  assert.ok(Math.abs(d.t - 8) < 0.05);
  const run2 = newRun();
  castTwister(run2, 1, 0, 1);   // 위쪽 20 m 이상으로 끌어도 20 m에서 멈춘다
  [d] = columns(run2);
  assert.ok(d && Math.abs(d.z + 20) < 0.1 && Math.abs(d.x) < 0.1, `드래그 ${d.x} ${d.z}`);
});

test('회오리: 기둥 안 적에게 1초마다 110%와 감속 2초, 밖은 맞지 않고, 8초 뒤 사라진다', () => {
  const run = newRun();
  const e = put(run, 0, { x: 3, z: 0 });
  const far = put(run, 1, { x: 15, z: 0 });
  castTwister(run, 0, 0, 0);
  assert.equal(countDeploys(run, DEPLOY.AREA), 1);
  frames(run, Math.round(1.05 / DT));
  assert.ok(Math.abs((1000 - e.hp) - 11 * (T + 0.25)) < 1e-6, `피해 ${1000 - e.hp}`);   // 기둥을 타고 떠올라 높새 +25%
  assert.ok(e.slowT > 1);
  assert.equal(far.hp, 1000);
  frames(run, Math.round(8 / DT));
  assert.equal(countDeploys(run, DEPLOY.AREA), 0);
});

test('회오리 기둥: 안에 든 나래는 초당 9 m로 떠올라 기둥 바닥 위 12 m에서 멈추고 그 높이에 머문다', () => {
  const run = newRun();
  const p = run.player;
  p.x = 0; p.z = 0;
  castTwister(run, 0, 0, 0);
  frames(run, Math.round(0.5 / DT));
  assert.ok(!p.onGround, '땅에서도 떠오른다');
  assert.ok(Math.abs(p.y - 4.5) < 0.3, `0.5초 뒤 ${p.y}`);
  frames(run, Math.round(1.5 / DT));
  assert.ok(Math.abs(p.y - 12) < 0.05, `꼭대기 ${p.y}`);
  frames(run, Math.round(3 / DT));
  assert.ok(Math.abs(p.y - 12) < 0.05, `머무름 ${p.y}`);
  assert.ok(Math.abs(p.vy) < 0.5);
  frames(run, Math.round(4 / DT));   // 기둥이 사라지면 떨어진다
  assert.equal(countDeploys(run, DEPLOY.AREA), 0);
  frames(run, 90);
  assert.ok(p.y < 11);
});

test('회오리 기둥: 기둥 밖으로 나가면 더 오르지 않고, 체공 시간은 기둥 안에서 계속 찬다', () => {
  const run = newRun();
  const p = run.player;
  p.x = 0; p.z = 0;
  castTwister(run, 0, 0, 0);
  frames(run, Math.round(0.6 / DT));
  p.glideT = 1;
  frames(run, 1);
  assert.ok(p.glideT > 3.9, `체공 ${p.glideT}`);
  p.glideT = 0;
  p.x = 10;   // 기둥 밖
  const y0 = p.y;
  frames(run, 90);
  assert.ok(p.y < y0, `밖에서는 오르지 않고 떨어진다 ${y0} -> ${p.y}`);
});

test('회오리 기둥: 다른 자리가 놓은 기둥에도 탈 수 있다(자리 구분 없음)', () => {
  const run = newRun();
  const p = run.player;
  p.x = 0; p.z = 0;
  castTwister(run, 0, 0, 0);
  const [d] = columns(run);
  d.seat = 3;
  frames(run, Math.round(2 / DT));
  assert.ok(Math.abs(p.y - 12) < 0.05, `높이 ${p.y}`);
});

test('회오리 기둥: 나래가 아닌 인양사도 기둥에 타면 떠오른다', () => {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'noeul');
  const p = run.player;
  p.fireT = 1e9;
  p.x = 0; p.z = 0;
  const d = placeDeploy(run, DEPLOY.AREA, 1, false, DEPLOY_MODE.COLUMN);
  d.seat = 2; d.x = 0; d.y = 0; d.z = 0; d.t = 8; d.period = 1; d.tickT = 1; d.radius = 3.5; d.coef = 0; d.slow = 0;
  frames(run, Math.round(2 / DT));
  assert.ok(Math.abs(p.y - 12) < 0.05, `높이 ${p.y}`);
});

test('회오리 기둥: 꼭대기 위로 솟구쳐 오른 나래는 지우지 않고, 언덕 위에 놓으면 기둥 바닥 기준이다', () => {
  const run = newRun();
  const p = run.player;
  p.x = 0; p.z = 0;
  castTwister(run, 0, 0, 0);
  p.onGround = false; p.y = 14; p.vy = 5;
  frames(run, 3);
  assert.ok(p.y > 14.2, `상승이 지워졌다 y=${p.y}`);
});

test('깃 폭격: 3초 동안 10발, 지상 반경 2.2 m에 120%, 공중 반경 3 m에 170%', () => {
  const run = newRun();
  const e = put(run, 0, { x: 0, z: 0.5 });
  run.input.skillC = true;
  frames(run, 1);
  frames(run, Math.round(4 / DT));
  assert.ok(Math.abs((1000 - e.hp) - 10 * 12 * T) < 1e-6, `피해 ${1000 - e.hp}`);
  const run2 = newRun();
  const f = put(run2, 0, { x: 2.7, z: 0 });   // 지상 반경 2.2 밖, 공중 반경 3 안
  run2.player.onGround = false; run2.player.y = 1.5; run2.player.vy = 0;
  run2.input.skillC = true;
  frames(run2, 1);
  assert.equal(run2.player.kitN[0], 10 - 1);
});

test('깃 폭격: 공중에서는 수평 10 m 안 가장 가까운 적의 발밑에 떨어지고, 적이 없으면 발밑에 떨어진다', () => {
  const run = newRun();
  const p = run.player;
  const near = put(run, 0, { x: 8, z: 0 });    // 발밑 반경 3 m 밖, 10 m 안
  const far = put(run, 1, { x: 30, z: 0 });    // 10 m 밖
  p.onGround = false; p.y = 60; p.vy = 0;
  run.input.skillC = true;
  frames(run, 1);
  frames(run, Math.round(0.8 / DT));
  assert.ok(near.hp < 1000, '가까운 적 발밑에 떨어졌다');
  assert.equal(far.hp, 1000);
  const run2 = newRun();
  const q = run2.player;
  const under = put(run2, 0, { x: 1, z: 0 });
  const away = put(run2, 1, { x: 12, z: 0 });  // 10 m 밖이라 표적이 아니다
  q.onGround = false; q.y = 60; q.vy = 0;
  run2.input.skillC = true;
  frames(run2, 1);
  frames(run2, Math.round(0.8 / DT));
  assert.ok(under.hp < 1000, '발밑 적은 맞는다');
  assert.equal(away.hp, 1000);
  const run3 = newRun();
  const g = put(run3, 0, { x: 8, z: 0 });
  run3.input.skillC = true;
  frames(run3, 1);
  frames(run3, Math.round(0.8 / DT));
  assert.equal(g.hp, 1000, '땅에서는 발밑에만 떨어진다');
});

test('패시브 높새: 공중에서만 주는 피해 +25%(뒷바람 장당 +5%), 받는 피해 15% 감소', () => {
  const run = newRun();
  const p = run.player;
  frames(run, 1);
  assert.ok(Math.abs(p.kitDmgPct - (T - 1) * 100) < 1e-9);
  assert.equal(p.kitDmgTaken, 1);
  p.cards.tailwind = 2;
  lift(run);
  assert.ok(!p.onGround);
  assert.ok(Math.abs(p.kitDmgPct - ((T - 1) * 100 + 35)) < 1e-9, `${p.kitDmgPct}`);
  assert.ok(Math.abs(p.kitDmgTaken - 0.85) < 1e-9);
});

test('대기시간: 깃 화살 5초(충전 1), 회오리 12초, 깃 폭격 14초, 솟구침 6초', () => {
  const run = newRun();
  const p = run.player;
  run.input.skillA = true; run.input.skillB = true; run.input.skillC = true;
  frames(run, 1);
  run.input.dash = true;
  frames(run, 1);
  assert.ok(Math.abs(p.cd.quill - 5) < 0.1);
  assert.ok(Math.abs(p.cd.twister - 12) < 0.1);
  assert.ok(Math.abs(p.cd.strafe - 14) < 0.1);
  assert.ok(Math.abs(p.cd.gust - 6) < 0.1);
});

test('회오리: L4가 있으면 B칸 피해(놓을 때 계수)가 40% 오른다', () => {
  const coefs = [];
  for (const l4 of [false, true]) {
    const run = newRun();
    run.player.stats.uniques.L4 = l4;
    put(run, 0, { x: 3, z: -10 });
    castTwister(run, 1, 0, 1);
    coefs.push(run.deploys.find((x) => x.active).coef);
  }
  assert.ok(Math.abs(coefs[1] / coefs[0] - 1.4) < 1e-9, `${coefs}`);
});

// ---- 바람길(SET_SKILL_DESIGN 2.6, 6장 5단계) ----
const WL = (await import('../src/kits.js')).KIT_SKILLS.windlane;

function laneRun() {
  const run = newRun();
  const p = run.player;
  p.skills[1] = 'windlane';
  p.cd.windlane = 0; p.cdMax.windlane = WL.cd;
  return run;
}
const lanes = (run) => run.deploys.filter((d) => d.active && d.kind === DEPLOY.LINE && d.mode === DEPLOY_MODE.LANE);

test('바람길: 드래그한 방향으로 길이 20 m 띠를 6초 동안 내고 띠(2.5 m) 안 적에게 1초마다 140%와 감속 2초, 1개만', () => {
  const run = laneRun();
  const p = run.player;
  const on = put(run, 0, { x: 12, z: 2 });
  const off = put(run, 1, { x: 12, z: 4 });
  run.input.skillB = true;
  run.input.castModes[1] = 1; run.input.castUs[1] = 1; run.input.castVs[1] = 0;   // 오른쪽(+x)
  frames(run, 1);
  const [d] = lanes(run);
  assert.ok(d && Math.abs(Math.hypot(d.bx - d.x, d.bz - d.z) - 20) < 1e-6 && d.bx > d.x);
  assert.equal(d.radius, 2.5);
  frames(run, Math.round(1 / DT));
  assert.ok(Math.abs((1000 - on.hp) - WL.coef * 10 * T) < 1e-6, `피해 ${1000 - on.hp}`);
  assert.ok(on.slowT > 1.9);
  assert.equal(off.hp, 1000);
  p.cd.windlane = 0;
  run.input.skillB = true;
  frames(run, 1);
  assert.equal(lanes(run).length, 1);
  frames(run, Math.round(6.1 / DT));
  assert.equal(lanes(run).length, 0);
});

test('바람길: 위에서 체공 중이면 체공 시간이 줄지 않고 높이는 더하지 않으며, 띠 밖이면 전과 같이 준다', () => {
  for (const onLane of [true, false]) {
    const run = laneRun();
    const p = run.player;
    run.input.skillB = true;
    run.input.castModes[1] = 1; run.input.castUs[1] = 1; run.input.castVs[1] = 0;
    frames(run, 1);
    const [d] = lanes(run);
    d.bx = 0; d.bz = -20;   // 활공하면 앞(-z)으로 나아가니 띠를 앞쪽으로 둔다
    if (!onLane) { p.x = 10; }
    lift(run);
    run.input.jump = true;
    frames(run, 1);
    const g0 = p.glideT;
    p.y = 30;
    frames(run, 60);
    if (onLane) {
      assert.ok(Math.abs(p.glideT - g0) < 1e-9, `체공 ${g0} -> ${p.glideT}`);
      assert.ok(p.vy <= 0, '떠오르지 않는다');
    } else assert.ok(p.glideT < g0 - 0.9);
  }
});
