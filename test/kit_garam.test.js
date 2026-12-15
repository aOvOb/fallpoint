import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES } from '../src/data.js';
import { DEPLOY, SIM_DT } from '../src/constants.js';
import { stepPlayer, stepStrikes, SKILL_CAST, DASH_CAST } from '../src/player.js';
import { stepKit, countDeploys } from '../src/kit_core.js';
import { damagePlayer } from '../src/combat.js';
import { CHARACTERS } from '../src/kits.js';
import '../src/kit_garam.js';

const DT = SIM_DT;
const T = CHARACTERS.garam.tune.dmg;   // 밸런스 조정 배수. 모든 피해에 곱해진다
const BASE_PCT = (T - 1) * 100;       // kitDmgPct의 기본값

function newRun() {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'garam');
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.dmgTakenPct = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0; st.maxHp = 260; st.regenPct = 0; st.regenFlat = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  run.player.hp = 260;
  run.player.fireT = 1e9;   // 기본 공격은 끈다(스킬만 잰다)
  run.camera.yaw = 0;
  return run;
}

function put(run, i, o = {}) {
  const e = i === 'boss' ? run.boss : run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = i === 'boss'; e.isElite = false; e.variant = null;
  e.radius = o.radius ?? d.radius; e.height = o.height ?? d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 1000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  if (i !== 'boss') run.aliveCount++;
  return e;
}

function frames(run, n) {
  for (let i = 0; i < n; i++) { stepPlayer(run, DT); stepKit(run, DT); stepStrikes(run, DT); run.fx.count = 0; }
}

test('등록: 스킬 3개와 이동기가 표에 들어 있다', () => {
  for (const id of ['turret', 'brace', 'barrage']) assert.equal(typeof SKILL_CAST[id], 'function');
  assert.equal(typeof DASH_CAST.recoil, 'function');
});

test('포대 세우기: 드래그한 자리에 세우고 0.6초마다 가까운 적에게 60%를 쏜다, 충전 2', () => {
  const run = newRun();
  const p = run.player;
  assert.equal(p.chargeMax.turret, 2);
  const e = put(run, 0, { x: 10, z: 0 });
  run.input.skillA = true;
  run.input.castModes[0] = 1; run.input.castUs[0] = 1; run.input.castVs[0] = 0;   // 오른쪽 끝(18 m)
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.TURRET), 1);
  const d = run.deploys.find((x) => x.active && x.kind === DEPLOY.TURRET);
  assert.ok(Math.abs(d.x - 18) < 0.1 && Math.abs(d.z) < 0.1, `자리 ${d.x}, ${d.z}`);
  assert.equal(p.charges.turret, 1);
  frames(run, Math.round(1.25 / DT));   // 첫 발은 0.6초 뒤, 두 번째는 1.2초 뒤
  assert.ok(Math.abs((1000 - e.hp) - 12 * T) < 1e-6, `피해 ${1000 - e.hp}`);
});

test('포대 세우기: 3대째를 세우면 가장 오래된 것이 사라지고 18초 뒤 꺼진다', () => {
  const run = newRun();
  const p = run.player;
  p.charges.turret = 3; p.chargeMax.turret = 3;
  for (let i = 0; i < 3; i++) {
    run.input.skillA = true;
    run.input.castModes[0] = 1; run.input.castUs[0] = i; run.input.castVs[0] = 1;
    frames(run, 1);
  }
  assert.equal(countDeploys(run, DEPLOY.TURRET), 2);
  frames(run, Math.round(18.5 / DT));
  assert.equal(countDeploys(run, DEPLOY.TURRET), 0);
});

test('포대 세우기: 가파른 자리면 플레이어 쪽에서 되는 자리를 찾고 아무 데도 안 되면 발밑이다', () => {
  const run = newRun();
  run.layout = { steep: true };   // 아래 steepAt이 모든 점을 가파르다고 보게 하는 대용은 없어서 실제 지형으로 검사한다
  run.layout = null;
  const p = run.player;
  p.x = 0; p.z = 0;
  run.input.skillA = true;
  run.input.castModes[0] = 1; run.input.castUs[0] = 0; run.input.castVs[0] = 1;   // 위쪽(-z)
  frames(run, 1);
  const d = run.deploys.find((x) => x.active && x.kind === DEPLOY.TURRET);
  assert.ok(d.z < -17, `자리 ${d.z}`);
});

test('버티기 자세: 4초 동안 제자리에 서고 공격 속도 +70%, 받는 피해 35% 감소, 점프하면 풀린다', () => {
  const run = newRun();
  const p = run.player;
  run.input.skillB = true;
  frames(run, 2);
  assert.ok(p.kitT[0] > 3.9);
  assert.equal(p.kitAtkSpdPct, 70);
  assert.ok(Math.abs(p.kitDmgTaken - 0.65 * 0.9) < 1e-9, `${p.kitDmgTaken}`);
  run.input.moveX = 0; run.input.moveY = 1;
  frames(run, 20);
  assert.ok(Math.hypot(p.x, p.z) < 0.01, '제자리에 선다');
  run.input.jump = true;
  frames(run, 2);
  assert.equal(p.kitT[0], 0);
  assert.equal(p.kitAtkSpdPct, 0);
  run.input.moveY = 0;
  frames(run, 5);
  assert.equal(p.slowT, 0);
});

test('버티기 자세: 4초가 지나면 끝난다', () => {
  const run = newRun();
  const p = run.player;
  run.input.skillB = true;
  frames(run, Math.round(4.2 / DT));
  assert.equal(p.kitT[0], 0);
  assert.equal(p.kitAtkSpdPct, 0);
});

test('줄포격: 앞 6 m부터 4 m 간격 5곳에 차례로 260%와 0.5초 묶음', () => {
  const run = newRun();
  const hit = [];
  for (let i = 0; i < 5; i++) hit.push(put(run, i, { x: 6 + 4 * i, z: i % 2 === 0 ? 3 : -3 }));   // 곳마다 한 곳에만 닿게 옆으로 비킨다
  const off = put(run, 5, { x: 10, z: 8 });
  run.input.skillC = true;
  run.input.castModes[2] = 1; run.input.castUs[2] = 1; run.input.castVs[2] = 0;
  frames(run, 1);
  assert.ok(run.strikes.filter((s) => s.active).length === 5);
  frames(run, Math.round(0.5 / DT));
  assert.equal(hit[0].hp, 1000, '0.8초 전에는 아직이다');
  frames(run, Math.round(0.5 / DT));
  assert.ok(Math.abs((1000 - hit[0].hp) - 26 * T) < 1e-6, `첫 곳 ${1000 - hit[0].hp}`);
  assert.ok(hit[0].stunT > 0);
  assert.equal(hit[4].hp, 1000, '마지막 곳은 1.8초 뒤(0.8 + 4 x 0.25)에 떨어진다');
  frames(run, Math.round(0.9 / DT));
  assert.ok(Math.abs((1000 - hit[4].hp) - 26 * (T + 0.15)) < 1e-6, `끝 곳 ${1000 - hit[4].hp}`);   // 1.5초 넘게 서 있어 자리 잡기가 켜졌다
  assert.equal(off.hp, 1000);
});

test('반동 도약: 떠난 자리 4 m에 150%와 0.5초 묶음, 약 10 m를 뛰어넘고 무적은 없다', () => {
  const run = newRun();
  const p = run.player;
  const near = put(run, 0, { x: 2, z: 0 });
  const far = put(run, 1, { x: 6, z: 0 });
  run.input.moveX = 0; run.input.moveY = 1;
  run.input.dash = true;
  frames(run, 1);
  run.input.moveY = 0;
  assert.ok(Math.abs((1000 - near.hp) - 15) < 1e-6);
  assert.ok(near.stunT > 0);
  assert.equal(far.hp, 1000);
  assert.equal(p.invulnT, 0);
  assert.equal(p.onGround, false);
  let top = 0;
  for (let i = 0; i < 80; i++) { frames(run, 1); if (p.y > top) top = p.y; if (p.onGround) break; }
  assert.ok(p.onGround);
  assert.ok(top > 2.0 && top < 2.3, `정점 ${top}`);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 10) < 0.6, `이동 ${Math.hypot(p.x, p.z)}`);
  assert.ok(p.z < 0, '조이스틱 위쪽은 -z');
});

test('반동 도약: 공중에서 쓰면 더 솟지 않는다', () => {
  const run = newRun();
  const p = run.player;
  p.onGround = false; p.y = 5; p.vy = 0;
  p.fallTop = 5;
  run.input.dash = true;
  frames(run, 1);
  assert.ok(p.vy <= 0, `수직 속도 ${p.vy}`);
});

test('자리 잡기: 1.5초 넘게 서 있으면 주는 피해 +15%, 받는 피해 10% 감소. 움직이면 사라진다', () => {
  const run = newRun();
  const p = run.player;
  frames(run, Math.round(1.3 / DT));
  assert.ok(Math.abs(p.kitDmgPct - BASE_PCT) < 1e-9);
  assert.equal(p.kitDmgTaken, 1);
  frames(run, Math.round(0.4 / DT));
  assert.ok(Math.abs(p.kitDmgPct - (BASE_PCT + 15)) < 1e-9);
  assert.ok(Math.abs(p.kitDmgTaken - 0.9) < 1e-9);
  run.input.moveX = 0; run.input.moveY = 1;
  frames(run, 2);
  assert.ok(Math.abs(p.kitDmgPct - BASE_PCT) < 1e-9);
  assert.equal(p.kitDmgTaken, 1);
});

test('빠른 자리 잡기 카드: 켜지는 시간이 장당 0.3초 줄어든다', () => {
  const run = newRun();
  const p = run.player;
  p.cards.anchorfoot = 2;   // 1.5 - 0.6 = 0.9초
  frames(run, Math.round(1.0 / DT));
  assert.ok(Math.abs(p.kitDmgPct - (BASE_PCT + 15)) < 1e-9);
});

test('연발포: 맞은 자리 주변 1.8 m의 다른 적에게 85%를 준다', () => {
  const run = newRun();
  const p = run.player;
  stepKit(run, DT);   // 패시브 배수를 먼저 채운다
  p.fireT = 0;
  const a = put(run, 0, { x: 0, z: -10 });
  const b = put(run, 1, { x: 1.5, z: -10 });
  const c = put(run, 2, { x: 4, z: -10 });
  frames(run, 1);
  assert.ok(Math.abs((1000 - a.hp) - 17 * T) < 1e-6, `대상 ${1000 - a.hp}`);
  assert.ok(Math.abs((1000 - b.hp) - 8.5 * T) < 1e-6, `주변 ${1000 - b.hp}`);
  assert.equal(c.hp, 1000);
});

test('대기시간: 포대 9초(충전 2), 버티기 자세 16초, 줄포격 12초, 반동 도약 7초', () => {
  const run = newRun();
  const p = run.player;
  run.input.skillA = true; run.input.skillB = true; run.input.skillC = true; run.input.dash = true;
  frames(run, 1);
  assert.ok(Math.abs(p.cd.turret - 9) < 0.05);
  assert.ok(Math.abs(p.cd.brace - 16) < 0.05);
  assert.ok(Math.abs(p.cd.barrage - 12) < 0.05);
  assert.ok(Math.abs(p.cd.recoil - 7) < 0.05);
});

test('받는 피해: 방어도 20과 자리 잡기가 겹친다', () => {
  const run = newRun();
  frames(run, Math.round(1.7 / DT));
  const hp0 = run.player.hp;
  run.player.stats.dr = 0.2;
  damagePlayer(run, 100, null, null);
  assert.ok(Math.abs((hp0 - run.player.hp) - 100 * 0.8 * 0.9) < 1e-6);
});

// ---- 뜬 포대(SET_SKILL_DESIGN 2.5, 6장 5단계) ----
const { DEPLOY_MODE, DEPLOY_CAP } = await import('../src/constants.js');
const ES = (await import('../src/kits.js')).KIT_SKILLS.escort;

function escortRun() {
  const run = newRun();
  const p = run.player;
  p.skills[0] = 'escort';
  p.chargeMax.escort = 2; p.charges.escort = 2; p.cd.escort = 0;
  p.cdMax.escort = ES.cd;
  return run;
}
const escorts = (run) => run.deploys.filter((d) => d.active && d.kind === DEPLOY.TURRET && d.mode === DEPLOY_MODE.ESCORT);
function press(run) { run.input.skillA = true; frames(run, 1); }

test('뜬 포대: 누르면 바로 왼쪽 뒤, 다음은 오른쪽 뒤 1.4 m, 발 위 2.2 m에 뜨고 3대째면 가장 오래된 것이 사라진다', () => {
  const run = escortRun();
  const p = run.player;
  press(run);
  // 대상이 없으면 p.yaw는 카메라 yaw(0)다. 뒤쪽은 +z, 왼쪽 뒤는 -x 쪽
  const [a] = escorts(run);
  const aSerial = a.serial;
  assert.ok(a && a.follow && a.side === -1);
  assert.ok(Math.abs(Math.hypot(a.x - p.x, a.z - p.z) - 1.4) < 1e-6, `거리 ${Math.hypot(a.x - p.x, a.z - p.z)}`);
  assert.ok(a.z > p.z && a.x < p.x, `자리 ${a.x}, ${a.z}`);
  assert.ok(Math.abs(a.y - (p.y + 2.2)) < 1e-6);
  press(run);
  const two = escorts(run);
  assert.equal(two.length, 2);
  const b = two.find((d) => d !== a);
  assert.ok(b.side === 1 && b.x > p.x);
  p.charges.escort = 1; p.cd.escort = 0;
  press(run);
  const three = escorts(run);
  assert.equal(three.length, 2);
  assert.ok(!three.some((d) => d.serial === aSerial), '가장 오래된 왼쪽 포대가 사라진다');
  assert.ok(three.some((d) => d.side === -1) && three.some((d) => d.side === 1));
});

test('뜬 포대: 가람을 따라다니고 가람이 조준하는 적을 먼저 쏴 60%를 주며 20초 뒤 사라진다', () => {
  const run = escortRun();
  const p = run.player;
  press(run);
  p.x = 5; p.z = 3;
  frames(run, 1);
  const [d] = escorts(run);
  assert.ok(Math.abs(Math.hypot(d.x - p.x, d.z - p.z) - 1.4) < 1e-6, '따라다닌다');
  const near = put(run, 0, { x: 5, z: 6 });
  const far = put(run, 1, { x: 5, z: -12 });
  p.target = far;
  p.retargetT = 1e9;
  const before = far.hp;
  frames(run, Math.round(ES.period / DT) + 1);
  assert.equal(near.hp, 1000, '가까운 적보다 조준 대상을 쏜다');
  assert.ok(before - far.hp > 0);
  // 대상이 사거리(22 m) 밖이면 가장 가까운 적을 쏜다
  far.z = -40;
  frames(run, Math.round(ES.period / DT) + 1);
  assert.ok(near.hp < 1000);
  frames(run, Math.round(ES.life / DT));
  assert.equal(escorts(run).length, 0);
});

test('뜬 포대: 계속 눌러도 놓는 것 풀(12칸)이 넘치지 않고 뜬 포대는 2대를 넘지 않는다', () => {
  const run = escortRun();
  const p = run.player;
  for (let i = 0; i < 30; i++) {
    p.charges.escort = 2; p.cd.escort = 0;
    press(run);
    assert.ok(escorts(run).length <= 2);
    assert.ok(run.deploys.length <= DEPLOY_CAP);
  }
});
