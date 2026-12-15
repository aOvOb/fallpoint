import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES } from '../src/data.js';
import { DEPLOY, SIM_DT } from '../src/constants.js';
import { stepPlayer, SKILL_CAST, DASH_CAST } from '../src/player.js';
import { stepKit, countDeploys } from '../src/kit_core.js';
import { CHARACTERS } from '../src/kits.js';
import '../src/kit_yeoul.js';

const DT = SIM_DT;
const T = CHARACTERS.yeoul.tune.dmg;

function newRun() {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'yeoul');
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.dmgTakenPct = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0; st.maxHp = 185; st.regenPct = 0; st.regenFlat = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  run.player.hp = 185;
  run.player.fireT = 1e9;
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
  for (let i = 0; i < n; i++) { stepPlayer(run, DT); stepKit(run, DT); run.fx.count = 0; }
}

function castSnare(run, u, v) {
  run.input.skillA = true;
  run.input.castModes[0] = 1; run.input.castUs[0] = u; run.input.castVs[0] = v;
  frames(run, 1);
}

test('등록: 스킬 3개와 이동기가 표에 들어 있다', () => {
  for (const id of ['snare', 'wire', 'spring']) assert.equal(typeof SKILL_CAST[id], 'function');
  assert.equal(typeof DASH_CAST.roll, 'function');
});

test('물림 덫: 0.5초 뒤 켜지고 2 m 안에 적이 들어오면 4 m에 320%와 1.5초 묶음, 충전 3', () => {
  const run = newRun();
  const p = run.player;
  assert.equal(p.chargeMax.snare, 3);
  castSnare(run, 1, 0);   // 오른쪽 끝 16 m
  assert.equal(countDeploys(run, DEPLOY.TRAP), 1);
  const d = run.deploys.find((x) => x.active && x.kind === DEPLOY.TRAP);
  assert.ok(Math.abs(d.x - 16) < 0.1, `자리 ${d.x}`);
  const near = put(run, 0, { x: 16, z: 0.5 });
  const edge = put(run, 1, { x: 19, z: 0 });
  const far = put(run, 2, { x: 30, z: 0 });
  frames(run, Math.round(0.3 / DT));
  assert.equal(near.hp, 1000, '켜지기 전에는 터지지 않는다');
  frames(run, Math.round(0.3 / DT));
  assert.ok(Math.abs((1000 - near.hp) - 32 * T) < 1e-6, `피해 ${1000 - near.hp}`);
  assert.ok(near.stunT > 1.3);
  assert.ok(edge.hp < 1000, '4 m 안이다');
  assert.equal(far.hp, 1000);
  assert.equal(countDeploys(run, DEPLOY.TRAP), 0);
});

test('물림 덫: 적이 2 m 밖이면 터지지 않고 30초 뒤 사라지며, 6개째를 놓으면 가장 오래된 덫이 터진다', () => {
  const run = newRun();
  const p = run.player;
  p.charges.snare = 6; p.chargeMax.snare = 6;
  const e = put(run, 0, { x: 0, z: -30, hp: 1e6 });
  for (let i = 0; i < 5; i++) { castSnare(run, -1 + i * 0.3, 0.2); }
  assert.equal(countDeploys(run, DEPLOY.TRAP), 5);
  const first = run.deploys.filter((x) => x.active).sort((a, b) => a.serial - b.serial)[0];
  e.x = first.x; e.z = first.z - 3.5;   // 첫 덫의 폭발 반경(4 m) 안, 발동 거리(2 m) 밖
  castSnare(run, 0, 1);
  assert.equal(countDeploys(run, DEPLOY.TRAP), 5, '가장 오래된 것이 터지고 새 것이 선다');
  assert.ok(e.hp < 1e6, '밀려난 덫이 터졌다');
  frames(run, Math.round(31 / DT));
  assert.equal(countDeploys(run, DEPLOY.TRAP), 0);
});

test('올무 줄: 8초 동안 1초마다 줄 1.2 m 안의 적에게 80%와 감속 2초', () => {
  const run = newRun();
  const on = put(run, 0, { x: 6, z: 0.8 });
  const off = put(run, 1, { x: 6, z: 3 });
  run.input.skillB = true;
  run.input.castModes[1] = 1; run.input.castUs[1] = 1; run.input.castVs[1] = 0;   // 오른쪽 끝 14 m
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.LINE), 1);
  frames(run, Math.round(1.05 / DT));
  assert.ok(Math.abs((1000 - on.hp) - 8 * T) < 1e-6, `피해 ${1000 - on.hp}`);
  assert.ok(on.slowT > 1.5);
  assert.equal(off.hp, 1000);
  frames(run, Math.round(8 / DT));
  assert.equal(countDeploys(run, DEPLOY.LINE), 0);
});

test('몰아 터뜨리기: 덫은 480%, 줄 위의 적은 300%와 1초 묶음. 깔린 것이 없으면 발밑에서 덫이 터진다', () => {
  const run = newRun();
  castSnare(run, 0, 1);   // 위쪽 -z 16 m
  run.input.skillB = true;
  run.input.castModes[1] = 1; run.input.castUs[1] = 1; run.input.castVs[1] = 0;
  frames(run, 1);
  const a = put(run, 0, { x: 0, z: -15 });   // 덫 가까이(아직 터지기 전에 곧바로 몰아 터뜨린다)
  const b = put(run, 1, { x: 8, z: 0 });      // 줄 위
  run.deploys.forEach((d) => { if (d.active && d.kind === DEPLOY.TRAP) d.armT = 5; });   // 스스로 터지지 않게
  run.input.skillC = true;
  frames(run, 1);
  assert.ok(Math.abs((1000 - a.hp) - 48 * T) < 1e-6, `덫 ${1000 - a.hp}`);
  assert.ok(b.hp < 1000 && Math.abs((1000 - b.hp) - 30 * T) < 1e-6, `줄 ${1000 - b.hp}`);
  assert.ok(b.stunT > 0.9);
  assert.equal(countDeploys(run, DEPLOY.TRAP) + countDeploys(run, DEPLOY.LINE), 0);
  const run2 = newRun();
  const c = put(run2, 0, { x: 2, z: 0 });
  run2.input.skillC = true;
  frames(run2, 1);
  assert.ok(Math.abs((1000 - c.hp) - 32 * T) < 1e-6, `발밑 ${1000 - c.hp}`);
  assert.ok(c.stunT > 1.3);
});

test('구르기: 6.5 m를 구르고 0.3초 무적이며 출발 자리에 덫을 남긴다(충전을 쓰지 않는다)', () => {
  const run = newRun();
  const p = run.player;
  run.input.moveX = 0; run.input.moveY = 1;
  run.input.dash = true;
  frames(run, 1);
  run.input.moveY = 0;
  assert.ok(p.invulnT > 0.25);
  assert.equal(countDeploys(run, DEPLOY.TRAP), 1);
  assert.equal(p.charges.snare, 3);
  frames(run, 20);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 6.5) < 0.3, `이동 ${Math.hypot(p.x, p.z)}`);
  const d = run.deploys.find((x) => x.active);
  assert.ok(Math.hypot(d.x, d.z) < 0.5, '덫은 출발 자리에 있다');
});

test('사냥감: 묶였거나 느려진 적에게만 피해 +25%', () => {
  const run = newRun();
  const p = run.player;
  p.fireT = 0;
  stepKit(run, DT);
  const a = put(run, 0, { x: 0, z: -10 });
  frames(run, 1);
  const plain = 1000 - a.hp;
  assert.ok(Math.abs(plain - 12.5 * T) < 1e-6, `보통 ${plain}`);
  const run2 = newRun();
  run2.player.fireT = 0;
  stepKit(run2, DT);
  const b = put(run2, 0, { x: 0, z: -10 });
  b.slowT = 2;
  frames(run2, 1);
  assert.ok(Math.abs((1000 - b.hp) - 12.5 * (T + 0.25)) < 1e-6, `느린 적 ${1000 - b.hp}`);
  const run3 = newRun();
  run3.player.fireT = 0;
  stepKit(run3, DT);
  const c = put(run3, 0, { x: 0, z: -10 });
  c.stunT = 2;
  frames(run3, 1);
  assert.ok(Math.abs((1000 - c.hp) - 12.5 * (T + 0.25)) < 1e-6);
});

test('질긴 매듭 카드: 묶음과 감속 시간이 장당 15% 늘어난다', () => {
  const run = newRun();
  run.player.cards.knot = 2;   // +30%
  castSnare(run, 1, 0);
  const near = put(run, 0, { x: 16, z: 0.5 });
  frames(run, Math.round(0.7 / DT));
  assert.ok(near.stunT > 1.5 * 1.3 - 0.1, `묶음 ${near.stunT}`);
});

test('대기시간: 물림 덫 6초(충전 3), 올무 줄 11초, 몰아 터뜨리기 14초, 구르기 5초', () => {
  const run = newRun();
  const p = run.player;
  run.input.skillA = true; run.input.skillB = true; run.input.skillC = true;
  frames(run, 1);
  run.input.dash = true;
  frames(run, 1);
  assert.ok(Math.abs(p.cd.snare - 6) < 0.1);
  assert.ok(Math.abs(p.cd.wire - 11) < 0.1);
  assert.ok(Math.abs(p.cd.spring - 14) < 0.1);
  assert.ok(Math.abs(p.cd.roll - 5) < 0.1);
});

test('올무 줄: L4가 있으면 B칸 피해(놓을 때 계수)가 40% 오른다', () => {
  const coefs = [];
  for (const l4 of [false, true]) {
    const run = newRun();
    run.player.stats.uniques.L4 = l4;
    put(run, 0, { x: 6, z: 0.8 });
    run.input.skillB = true;
    run.input.castModes[1] = 1; run.input.castUs[1] = 1; run.input.castVs[1] = 0;
    frames(run, 1);
    coefs.push(run.deploys.find((x) => x.active).coef);
  }
  assert.ok(Math.abs(coefs[1] / coefs[0] - 1.4) < 1e-9, `${coefs}`);
});

// ---- 덫 쏟아붓기(SET_SKILL_DESIGN 2.7, 6장 5단계) ----
const PR = (await import('../src/kits.js')).KIT_SKILLS.pour;
const { placeDeploy } = await import('../src/kit_core.js');
const { stepStrikes } = await import('../src/player.js');

function pourRun() {
  const run = newRun();
  const p = run.player;
  p.skills[2] = 'pour';
  p.cd.pour = 0; p.cdMax.pour = PR.cd;
  return run;
}
function trapAt(run, x, z) {
  const d = placeDeploy(run, DEPLOY.TRAP, 5, true);
  d.x = x; d.z = z; d.y = 0; d.armT = 0; d.t = 30; d.range = 2; d.radius = 4; d.coef = 3.2; d.procCoef = 0.5; d.stun = 1.5;
  return d;
}
const liveStrikes = (run) => run.strikes.filter((s) => s.active).sort((a, b) => a.delay - b.delay);

test('덫 쏟아붓기: 깔린 덫 수만큼 드래그한 자리에 0.6초 뒤부터 0.08초 간격으로 400%가 터지고 묶음은 첫 폭발만 건다', () => {
  const run = pourRun();
  for (let i = 0; i < 3; i++) trapAt(run, -20 - i * 3, 20);
  run.input.skillC = true;
  frames(run, 1);
  assert.equal(countDeploys(run, DEPLOY.TRAP), 0, '덫은 모두 던져졌다');
  const ss = liveStrikes(run);
  assert.equal(ss.length, 3);
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(ss[k].delay - (PR.delay + PR.gap * k)) < DT + 1e-9, `지연 ${ss[k].delay}`);
    assert.equal(ss[k].coef, PR.coef);
    assert.equal(ss[k].radius, PR.radius);
    assert.equal(ss[k].stun, k === 0 ? PR.stun : 0);
    assert.ok(Math.abs(ss[k].x - ss[0].x) < 1e-9 && Math.abs(ss[k].z - ss[0].z) < 1e-9, '같은 자리');
  }
  const e = put(run, 0, { x: ss[0].x, z: ss[0].z, hp: 1e6 });
  for (let i = 0; i < 60; i++) { stepPlayer(run, DT); stepKit(run, DT); stepStrikes(run, DT); run.fx.count = 0; }
  assert.ok(e.hp < 1e6 - 3 * PR.coef * 10 * T + 1e-6, `피해 ${1e6 - e.hp}`);
  assert.ok(e.stunT > 0);
  assert.equal(liveStrikes(run).length, 0);
});

test('덫 쏟아붓기: 깔린 덫이 없으면 드래그한 자리에서 320% 한 번, 올무 줄은 제자리에서 300%와 1초 묶음', () => {
  const run = pourRun();
  const line = placeDeploy(run, DEPLOY.LINE, 2, false);
  line.x = 10; line.z = 0; line.bx = 20; line.bz = 0; line.radius = 1.2; line.t = 8; line.period = 1; line.tickT = 1;
  const onLine = put(run, 1, { x: 15, z: 0.5 });
  run.input.skillC = true;
  frames(run, 1);
  const ss = liveStrikes(run);
  assert.equal(ss.length, 1);
  assert.equal(ss[0].coef, PR.fallbackCoef);
  assert.ok(ss[0].stun > 0);
  assert.equal(countDeploys(run, DEPLOY.LINE), 0);
  assert.ok(Math.abs((1000 - onLine.hp) - PR.lineCoef * 10 * T) < 1e-6, `줄 피해 ${1000 - onLine.hp}`);
  assert.ok(onLine.stunT > 0.9);
});
