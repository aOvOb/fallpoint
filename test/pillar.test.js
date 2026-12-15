// 하람 쫓는 빛기둥(SET_SKILL_DESIGN 2.4, 6장 5단계)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES } from '../src/data.js';
import { DEPLOY, DEPLOY_MODE, DEPLOY_CAP, SIM_DT } from '../src/constants.js';
import { stepPlayer, stepStrikes, SKILL_CAST } from '../src/player.js';
import { stepKit } from '../src/kit_core.js';
import { KIT_SKILLS } from '../src/kits.js';

const DT = SIM_DT;
const PL = KIT_SKILLS.pillar;

function newRun() {
  const run = beginRun(createDefaultSave(), getMode('normal'), 1, 11, createInputState(), 'haram');
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0;
  for (const k of Object.keys(st.uniques)) st.uniques[k] = false;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  run.player.fireT = 1e9;
  run.player.skills[1] = 'pillar';
  run.player.cd.pillar = 0; run.player.cdMax.pillar = PL.cd;
  run.camera.yaw = 0;
  return run;
}

function put(run, i, o = {}) {
  const e = run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = false; e.isElite = false; e.variant = null;
  e.radius = d.radius; e.height = d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 1e6; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  run.aliveCount++;
  return e;
}
function frames(run, n) {
  for (let i = 0; i < n; i++) { stepPlayer(run, DT); stepKit(run, DT); stepStrikes(run, DT); run.fx.count = 0; }
}
const pillars = (run) => run.deploys.filter((d) => d.active && d.kind === DEPLOY.AREA && d.mode === DEPLOY_MODE.CHASE);

test('쫓는 빛기둥: 등록되어 있고, 대상 발밑에 6초 동안 서서 0.5초마다 3.5 m 안 적에게 130%를 12번 주며 기절은 없다', () => {
  assert.equal(typeof SKILL_CAST.pillar, 'function');
  const run = newRun();
  const e = put(run, 0, { x: 0, z: -10 });
  run.player.target = e; run.player.retargetT = 1e9;
  run.input.skillB = true;
  let hits = 0;
  let last = e.hp;
  let first = 0;
  for (let i = 0; i < Math.round((PL.life + 0.5) / DT); i++) {
    frames(run, 1);
    if (e.hp !== last) { if (hits === 0) first = last - e.hp; hits++; last = e.hp; }
    assert.equal(e.stunT, 0);
  }
  assert.equal(hits, 12);
  assert.ok(Math.abs(first - PL.coef * 10) < 1e-6, `한 번 ${first}`);
  assert.equal(pillars(run).length, 0, '6초 뒤 사라진다');
  assert.equal(run.player.cd.pillar > 0, true);
});

test('쫓는 빛기둥: 하람의 조준 대상을 초당 5 m로 쫓고, 대상이 없으면 선다. 다시 쓰면 앞의 것이 사라진다', () => {
  const run = newRun();
  const p = run.player;
  const e = put(run, 0, { x: 0, z: -10 });
  p.target = e; p.retargetT = 1e9;
  run.input.skillB = true;
  frames(run, 1);
  const [d] = pillars(run);
  e.x = 10;   // 대상이 옆으로 10 m 옮겼다
  frames(run, 60);
  assert.ok(Math.abs(d.x - 5) < 0.1 + 1e-6, `1초에 5 m ${d.x}`);
  p.target = null;
  const sx = d.x, sz = d.z;
  p.retargetT = 1e9;
  e.alive = false;
  frames(run, 30);
  assert.ok(d.x === sx && d.z === sz, '대상이 없으면 선다');
  e.alive = true;
  p.cd.pillar = 0;
  run.input.skillB = true;
  frames(run, 1);
  assert.equal(pillars(run).length, 1);
  assert.ok(run.deploys.length <= DEPLOY_CAP);
});
