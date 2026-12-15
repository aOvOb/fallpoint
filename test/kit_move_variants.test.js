// 이동기와 공중 기술 변형 7종(SF_CYBER_DIRECTION 11.5): 꼬리빛 추진, 지연 반동, 갈림바람, 꼬리매듭, 반디 꼬리, 활시위, 저공 잔광
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEPLOY } from '../src/constants.js';
import { DASH_CAST, DASH_START_HOOK } from '../src/player.js';
import { CHARACTERS, KIT_SKILLS } from '../src/kits.js';
import { SKILL_ICONS } from '../src/skill_icons.js';
import { hashRun } from '../src/statehash.js';
import '../src/kit_garam.js';
import '../src/kit_narae.js';
import '../src/kit_yeoul.js';
import '../src/kit_daon.js';
import '../src/kit_move.js';
import { newRun, put, frames, lost } from './variant_helpers.js';

const A = 10;
const tune = (c) => CHARACTERS[c].tune.dmg;

test('표: 변형 7종의 표 칸, 아이콘, 인양사 표 연결', () => {
  for (const id of ['trail', 'after', 'split', 'knot', 'wake', 'string', 'glow']) {
    const d = KIT_SKILLS[id];
    assert.ok(d.name && d.desc && d.base && d.cd > 0, id);
    assert.ok(SKILL_ICONS[id] && SKILL_ICONS[id] !== SKILL_ICONS[d.base], id);
  }
  const dash = { haram: 'trail', noeul: 'seam', garam: 'after', narae: 'split', yeoul: 'knot', daon: 'wake' };
  const air = { haram: 'glow', noeul: 'skycut', garam: 'glow', narae: 'string', yeoul: 'glow', daon: 'glow' };
  for (const c of Object.keys(dash)) {
    assert.equal(CHARACTERS[c].dashVariant, dash[c], c);
    assert.equal(CHARACTERS[c].airVariant, air[c], c);
    const p = newRun(c, { unique: 'L12' }).player;
    assert.equal(p.dashSkill, dash[c], c);
    assert.equal(p.airSkill, CHARACTERS[c].air, c);
    const q = newRun(c, { unique: 'L13' }).player;
    assert.equal(q.airSkill, air[c], c);
    assert.equal(q.dashSkill, CHARACTERS[c].dash, c);
    assert.equal(newRun(c).player.dashSkill, CHARACTERS[c].dash);
  }
  assert.equal(typeof DASH_START_HOOK.trail, 'function');
});

function dashOnce(run) {
  frames(run, 1);   // 인양사 피해 보정은 첫 단계 뒤부터 적용된다
  run.input.dash = true;
  frames(run, 1);
}

test('꼬리빛 추진: 출발 자리에 잔상이 남아 0.35초에 70%, 0.7초에 70%와 감속 1초', () => {
  const run = newRun('haram', { unique: 'L12' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const e = put(run, 0, { x: 2.5, z: 0 });
  dashOnce(run);
  frames(run, 14);   // 0.23초 지나 아직 터지지 않았다
  assert.equal(lost(e), 0);
  frames(run, 10);
  assert.ok(Math.abs(lost(e) - 0.7 * A) < 1e-6 && e.slowT === 0, `첫 타격 ${lost(e)}`);
  frames(run, 25);
  assert.ok(Math.abs(lost(e) - 1.4 * A) < 1e-6 && e.slowT > 0.5, `둘째 타격 ${lost(e)}`);
});

test('꼬리빛 추진: L12가 없으면 잔상이 없다', () => {
  const run = newRun('haram');
  run.player.x = 0; run.player.z = 0;
  const e = put(run, 0, { x: 2.5, z: 0 });
  dashOnce(run);
  frames(run, 60);
  assert.equal(lost(e), 0);
});

test('지연 반동: 떠난 자리에서 0.9초 뒤 반경 5 m 폭발 170%', () => {
  const run = newRun('garam', { unique: 'L12' });
  run.player.x = 0; run.player.z = 0;
  const e = put(run, 0, { x: 5, z: 0 });   // 첫 폭발(반경 4 m) 밖, 늦은 폭발(5 m) 안
  dashOnce(run);
  frames(run, 40);
  assert.equal(lost(e), 0);
  frames(run, 30);
  assert.ok(Math.abs(lost(e) - 1.7 * A * tune('garam')) < 1e-6, `${lost(e)}`);
});

test('갈림바람: 이동이 끝나는 순간 양옆으로 길이 7 m, 폭 2.5 m 바람. 150%와 감속 1.5초, 앞과 바깥은 맞지 않는다', () => {
  const run = newRun('narae', { unique: 'L12' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const l = put(run, 0, { x: 4, z: -7 });
  const r = put(run, 1, { x: -6, z: -7 });
  const fwd = put(run, 2, { x: 0, z: -11 });
  const out = put(run, 3, { x: 9.2, z: -7 });   // 길이 7 m에 폭 절반 1.25 m와 적 반경 0.6 m가 더해진 끝(8.85 m) 밖
  frames(run, 1);
  DASH_CAST.gust(run, 0, -1);
  frames(run, 40);
  const one = 1.5 * A * (tune('narae') + 0.25);   // 솟구침 뒤에는 공중이라 높새 피해 +25%
  assert.ok(Math.abs(lost(l) - one) < 1e-6, `왼쪽 ${lost(l)}`);
  assert.ok(Math.abs(lost(r) - one) < 1e-6, `오른쪽 ${lost(r)}`);
  assert.ok(l.slowT > 1 && r.slowT > 1);
  assert.equal(lost(fwd), 0);
  assert.equal(lost(out), 0);
});

test('꼬리매듭: 출발점의 덫은 그대로이고 줄에 처음 들어온 적은 110%와 0.5초 기절, 한 번만', () => {
  const run = newRun('yeoul', { unique: 'L12' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const e = put(run, 0, { x: 0.8, z: -4 });
  dashOnce(run);
  assert.equal(run.deploys.filter((d) => d.active && d.kind === DEPLOY.TRAP).length, 1, '덫은 그대로 놓인다');
  frames(run, 20);
  const one = 1.1 * A * tune('yeoul');
  assert.ok(Math.abs(lost(e) - one) < 1e-6, `${lost(e)}`);
  assert.ok(e.stunT > 0);
  e.stunT = 0;
  frames(run, 60);
  assert.ok(Math.abs(lost(e) - one) < 1e-6, '두 번 맞지 않는다');
  frames(run, 130);   // 줄은 3초 뒤 사라진다
  assert.equal(p.moveT[12], 0);
});

test('반디 꼬리: 경로 25%, 50%, 75%에 반디 셋이 이동 뒤 0.3초에 가까운 적에게 날아가 80%씩', () => {
  const run = newRun('daon', { unique: 'L12' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const e = put(run, 0, { x: 0, z: -4.5 });
  dashOnce(run);
  frames(run, 30);
  assert.equal(lost(e), 0, '이동이 끝나기 전에는 날아가지 않는다');
  frames(run, 90);
  const k = lost(e) / (A * tune('daon'));
  assert.ok(Math.abs(k - 2.4) < 1e-6, `반디 셋 ${k}`);
});

test('반디 꼬리: 8 m 안에 적이 없으면 반디가 사라진다', () => {
  const run = newRun('daon', { unique: 'L12' });
  run.player.x = 0; run.player.z = 0;
  const e = put(run, 0, { x: 40, z: 40 });
  dashOnce(run);
  frames(run, 120);
  assert.equal(lost(e), 0);
  assert.equal(run.deploys.filter((d) => d.active && d.kind === DEPLOY.SEEKER).length, 0);
});

function glideRun(run, steps, perStep) {
  const p = run.player;
  p.y = 40; p.onGround = false; p.vy = 0; p.glideT = 3;
  for (let i = 0; i < steps; i++) {
    p.glideT = 3;
    p.z -= perStep;
    frames(run, 1);
  }
}

test('저공 잔광: 활공하며 5 m 갈 때마다 잔광, 한 활공에 셋까지, 0.5초 뒤 반경 3 m 90%와 감속 1초', () => {
  const run = newRun('haram', { unique: 'L13' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const e = put(run, 0, { x: 0, z: -6 });
  frames(run, 1);
  glideRun(run, 100, 0.2);   // 20 m
  assert.equal(p.moveT[3], 3);
  frames(run, 60);
  assert.ok(Math.abs(lost(e) - 0.9 * A) < 1e-6, `첫 잔광만 닿았다 ${lost(e)}`);
});

test('저공 잔광: L13이 없으면 잔광이 없다', () => {
  const run = newRun('haram');
  run.player.x = 0; run.player.z = 0;
  const e = put(run, 0, { x: 0, z: -6 });
  frames(run, 1);
  glideRun(run, 100, 0.2);
  frames(run, 60);
  assert.equal(lost(e), 0);
});

test('활시위: 체공하며 4 m 갈 때마다 깃을 모아(최대 4) 체공이 끝나면 0.1초 간격으로 70%씩', () => {
  const run = newRun('narae', { unique: 'L13' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const e = put(run, 0, { x: 0, z: -30 });
  frames(run, 1);
  glideRun(run, 100, 0.2);   // 20 m, 깃 다섯 번째부터는 모으지 않는다
  assert.equal(p.moveT[5], 4);
  assert.equal(lost(e), 0, '체공 중에는 쏘지 않는다');
  p.glideT = 0;   // 체공이 끝난다
  frames(run, 1);
  assert.equal(p.moveT[6] > 0 || lost(e) > 0, true);
  frames(run, 40);
  const one = 0.7 * A * (tune('narae') + 0.25);   // 체공이 끝나도 아직 공중이라 높새 피해 +25%
  assert.ok(Math.abs(lost(e) - 4 * one) < 1e-6, `깃 네 개 ${lost(e)}`);
  assert.equal(p.moveT[6], 0);
});

test('해시: 이동기 변형의 임시 칸이 다르면 해시가 다르고, 쓰지 않으면 섞이지 않는다', () => {
  const a = newRun('narae', { unique: 'L13' }, 6);
  const b = newRun('narae', { unique: 'L13' }, 6);
  assert.equal(hashRun(a), hashRun(b));
  a.player.moveT[6] = 2;
  assert.notEqual(hashRun(a), hashRun(b));
  b.player.moveT[6] = 2;
  assert.equal(hashRun(a), hashRun(b));
  b.player.moveHit[3] = 1;
  assert.notEqual(hashRun(a), hashRun(b));
  const c = newRun('haram', {}, 6);
  const d = newRun('haram', {}, 6);
  c.player.crossN[0] = 1; c.player.crossT[0] = 5;
  assert.equal(hashRun(c), hashRun(d), '교차 포격의 단계 안 임시 값은 섞지 않는다');
});

test('결정성: 같은 입력 두 번의 결과가 같다(이동기, 공중 변형)', () => {
  const once = () => {
    let s = '';
    for (const [c, u] of [['haram', 'L12'], ['garam', 'L12'], ['narae', 'L12'], ['yeoul', 'L12'], ['daon', 'L12'], ['narae', 'L13'], ['yeoul', 'L13']]) {
      const r = newRun(c, { unique: u }, 6);
      r.player.x = 0; r.player.z = 0;
      for (let i = 0; i < 8; i++) put(r, i, { x: Math.cos(i) * 6, z: -3 - i, hp: 900 });
      frames(r, 1);
      r.input.dash = true; frames(r, 2);
      if (u === 'L13') glideRun(r, 60, 0.2);
      frames(r, 120);
      s += hashRun(r) + ':';
    }
    return s;
  };
  assert.equal(once(), once());
});
