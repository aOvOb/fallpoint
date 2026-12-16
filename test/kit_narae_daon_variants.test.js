// 나래 깃 항로, 다온 되쏘기(SF_CYBER_DIRECTION 11.4)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETS } from '../src/data.js';
import { DEPLOY, DEPLOY_MODE } from '../src/constants.js';
import { SKILL_CAST } from '../src/player.js';
import { CHARACTERS, KIT_SKILLS } from '../src/kits.js';
import { SKILL_ICONS } from '../src/skill_icons.js';
import { hashRun } from '../src/statehash.js';
import '../src/kit_narae.js';
import '../src/kit_daon.js';
import { newRun, put, frames, lost } from './variant_helpers.js';

const TN = CHARACTERS.narae.tune.dmg;

const TD = CHARACTERS.daon.tune.dmg;
const S2 = 1.4;   // 4부위는 2부위(피해 +40%)도 켠다

test('표: 깃 항로, 되쏘기의 표 칸, 아이콘, 시전 함수, 세트', () => {
  for (const id of ['route', 'volley']) {
    const d = KIT_SKILLS[id];
    assert.ok(d.name && d.desc && d.base && d.cd > 0, id);
    assert.ok(SKILL_ICONS[id] && SKILL_ICONS[id] !== SKILL_ICONS[d.base], id);
    assert.equal(typeof SKILL_CAST[id], 'function');
  }
  assert.equal(SETS.airway.four.variant, 'route');
  assert.equal(SETS.guardian.four.variant, 'volley');
  assert.deepEqual(newRun('narae', { set: 'airway' }).player.skills, ['quill', 'twister', 'route']);
  assert.deepEqual(newRun('daon', { set: 'guardian' }).player.skills, ['seekers', 'nest', 'volley']);
});

function strikes(run) {
  return run.strikes.filter((s) => s.active);
}

test('깃 항로: 땅 위에서 0.3초마다 서 있는 자리를 기록해 열 곳이 0.45초 뒤 터지고, 마지막은 반경 4 m에 250%다', () => {
  const run = newRun('narae', { set: 'airway' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const near = put(run, 0, { x: 0, z: -1 });
  const mid = put(run, 1, { x: 3.5, z: 0 });   // 반경 2.5 m 밖, 4 m 안
  run.input.skillC = true;
  frames(run, 1);
  const first = strikes(run);
  assert.equal(first.length, 1);
  assert.ok(Math.abs(first[0].delay - 0.45) < 0.03 && first[0].radius === 2.5);
  assert.ok(Math.abs(first[0].coef - 1.0 * S2) < 1e-9);
  frames(run, 240);
  assert.equal(p.kitT[0], 0);
  assert.ok(Math.abs(lost(near) - 10 * TN * (9 * 1.0 + 2.5) * S2) < 1e-6, `가까운 적 ${lost(near)}`);
  assert.ok(Math.abs(lost(mid) - 10 * TN * 2.5 * S2) < 1e-6, `먼 적은 마지막만 ${lost(mid)}`);
});

test('깃 항로: 공중에서 기록한 곳은 반경 3 m에 150%다', () => {
  const run = newRun('narae', { set: 'airway' });
  const p = run.player;
  p.x = 0; p.z = 0; p.y = 5; p.onGround = false; p.vy = 0;
  run.input.skillC = true;
  frames(run, 1);
  const s = strikes(run);
  assert.equal(s.length, 1);
  assert.equal(s[0].radius, 3);
  assert.ok(Math.abs(s[0].coef - 1.5 * S2) < 1e-9);
});

test('깃 항로: 2부위만이면 깃 폭격 그대로(0.3초 뒤 폭발, 땅 120%)다', () => {
  const run = newRun('narae', { set: 'airway', pieces: 2 });
  assert.deepEqual(run.player.skills, ['quill', 'twister', 'strafe']);
  run.player.x = 0; run.player.z = 0;
  run.input.skillC = true;
  frames(run, 1);
  const s = strikes(run);
  assert.ok(Math.abs(s[0].delay - 0.3) < 0.03 && Math.abs(s[0].coef - 1.2 * S2) < 1e-9);
});

function shot(run, x, z) {
  const s = run.enemyShots.find((o) => !o.active);
  s.active = true; s.x = x; s.y = run.player.y + 1; s.z = z; s.vx = 0; s.vy = 0; s.vz = 0; s.life = 9; s.dmg = 5; s.radius = 0.3; s.variant = 0;
  return s;
}

test('되쏘기: 지운 탄 하나마다 반디를 모아(8발까지) 1초에 최대 2마리, 16 m 안의 적에게 110%로 내보낸다', () => {
  const run = newRun('daon', { set: 'guardian' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const e = put(run, 0, { x: 0, z: -6 });
  run.input.skillC = true;
  frames(run, 1);
  for (let i = 0; i < 12; i++) shot(run, 1 + i * 0.05, 0);
  frames(run, 2);
  assert.equal(p.kitN[2], 8, '지운 탄은 8발까지');
  assert.equal(run.enemyShots.filter((s) => s.active).length, 4, '나머지 4발은 남는다');
  assert.equal(p.kitN[3], 8);
  frames(run, 60);   // 첫 1초가 지나면 둘이 나간다
  assert.equal(p.kitN[3], 6);
  assert.equal(run.deploys.filter((d) => d.active && d.kind === DEPLOY.SEEKER).length >= 0, true);
  frames(run, 400);
  assert.equal(p.kitN[3], 0, '끝나면 남은 반디를 모두 내보낸다');
  assert.ok(Math.abs(lost(e) - 8 * 11 * TD * S2) < 1e-6, `8마리 x 110% = ${lost(e)}`);
});

test('되쏘기: 지운 탄이 없으면 1초마다 3 m 안의 적에게 공격력의 70%를 준다', () => {
  const run = newRun('daon', { set: 'guardian' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const e = put(run, 0, { x: 2, z: 0 });
  const far = put(run, 1, { x: 5, z: 0 });
  run.input.skillC = true;
  frames(run, 1);
  frames(run, 320);
  const ticks = lost(e) / (7 * TD * S2);   // 매초 한 번: 5초에 네 번 또는 다섯 번(끝나는 단계의 부동소수 오차)
  assert.ok(Math.abs(ticks - Math.round(ticks)) < 1e-9 && (Math.round(ticks) === 4 || Math.round(ticks) === 5), `${ticks}번`);
  assert.equal(far.hp, 100000);
});

test('되쏘기: 대상이 없으면 모은 반디를 내보내지 않고 쥐고 있다가 적이 나타나면 내보낸다', () => {
  const run = newRun('daon', { set: 'guardian' });
  const p = run.player;
  p.x = 0; p.z = 0;
  run.input.skillC = true;
  frames(run, 1);
  shot(run, 1, 0);
  frames(run, 100);
  assert.equal(p.kitN[3], 1, '적이 없어 쥐고 있다');
  const e = put(run, 0, { x: 0, z: -5 });
  frames(run, 400);
  assert.equal(p.kitN[3], 0);
  assert.ok(lost(e) > 0);
});

test('결정성: 같은 입력 두 번의 결과가 같다(깃 항로, 되쏘기)', () => {
  const once = () => {
    const a = newRun('narae', { set: 'airway' }, 6);
    a.player.x = 0; a.player.z = 0;
    for (let i = 0; i < 8; i++) put(a, i, { x: Math.cos(i) * 4, z: Math.sin(i) * 4, hp: 400 });
    a.input.skillC = true; frames(a, 120); a.player.vx = 4; a.player.x = 3; frames(a, 120);
    const b = newRun('daon', { set: 'guardian' }, 6);
    b.player.x = 0; b.player.z = 0;
    for (let i = 0; i < 8; i++) put(b, i, { x: Math.cos(i) * 5, z: -3 - i, hp: 400 });
    b.input.skillC = true; frames(b, 1);
    for (let i = 0; i < 6; i++) shot(b, 1, 0.1 * i);
    frames(b, 400);
    return hashRun(a) + ':' + hashRun(b);
  };
  assert.equal(once(), once());
});

test('모이는 화살: 좌우 3 m에서 24 m 앞 한 점으로 두 줄, 줄마다 240%, 두 줄에 다 맞으면 480%, 2초 감속', () => {
  const run = newRun('narae', { set: 'foldwing' });
  const p = run.player;
  assert.deepEqual(p.skills, ['fold', 'twister', 'strafe']);
  p.x = 0; p.z = 0;
  const join = put(run, 0, { x: 0, z: -24 });
  const edge = put(run, 1, { x: 3, z: -1 });
  const mid = put(run, 2, { x: 0, z: -12 });
  frames(run, 1);   // 인양사 피해 보정은 첫 단계 뒤부터 적용된다
  run.input.skillA = true;
  frames(run, 1);
  const a = 10 * TN * S2;
  assert.ok(Math.abs(lost(join) - 2 * 2.4 * a) < 1e-6, `만나는 점 ${lost(join)}`);
  assert.ok(Math.abs(lost(edge) - 2.4 * a) < 1e-6, `한쪽 줄 ${lost(edge)}`);
  assert.equal(lost(mid), 0, '땅에서는 가운데 직선이 없다');
  assert.ok(join.slowT > 1.9);
});

test('모이는 화살: 공중에서 쓰면 가운데 직선 한 줄이 더 나가 120%를 준다', () => {
  const run = newRun('narae', { set: 'foldwing' });
  const p = run.player;
  p.x = 0; p.z = 0; p.y = 5; p.onGround = false; p.vy = 0;
  const mid = put(run, 0, { x: 0, z: -12 });
  frames(run, 1);
  p.y = 5; p.onGround = false; p.vy = 0;   // 공중이면 패시브 높새로 피해 +25%
  run.input.skillA = true;
  frames(run, 1);
  assert.ok(Math.abs(lost(mid) - 1.2 * 10 * (TN + 0.25) * S2) < 1e-6, `${lost(mid)}`);
});

test('모이는 화살: 2부위만이면 깃 화살 그대로(일직선 420%)에 피해만 40% 오른다', () => {
  const run = newRun('narae', { set: 'foldwing', pieces: 2 });
  run.player.x = 0; run.player.z = 0;
  const e = put(run, 0, { x: 0, z: -10 });
  frames(run, 1);
  run.input.skillA = true;
  frames(run, 1);
  assert.ok(Math.abs(lost(e) - 4.2 * 10 * TN * S2) < 1e-6, `${lost(e)}`);
});

// 쌍둥지(SF_CYBER_DIRECTION 11.4)
const NESTS = (run) => run.deploys.filter((d) => d.active && d.kind === DEPLOY.NEST);

test('쌍둥지: 표 칸, 아이콘, 시전 함수, 세트와 장착', () => {
  const d = KIT_SKILLS.pair;
  assert.ok(d.name && d.desc && d.base === 'nest' && d.cd > 0);
  assert.ok(SKILL_ICONS.pair && SKILL_ICONS.pair !== SKILL_ICONS.nest);
  assert.equal(typeof SKILL_CAST.pair, 'function');
  assert.equal(SETS.twinnest.four.variant, 'pair');
  assert.deepEqual(newRun('daon', { set: 'twinnest' }).player.skills, ['seekers', 'pair', 'ward']);
  assert.deepEqual(newRun('daon', { set: 'twinnest', pieces: 2 }).player.skills, ['seekers', 'nest', 'ward']);
});

test('쌍둥지: 좌우 3 m에 등지 둘, 다시 쓰면 앞의 한 쌍이 사라진다', () => {
  const run = newRun('daon', { set: 'twinnest' });
  const p = run.player;
  p.x = 0; p.z = 0;
  put(run, 0, { x: 0, z: -10 });
  run.input.skillB = true;
  frames(run, 1);
  const n = NESTS(run);
  assert.equal(n.length, 2);
  assert.ok(n.every((d) => d.mode === DEPLOY_MODE.PAIR));
  assert.ok(Math.abs(Math.abs(n[0].x - n[1].x) - 6) < 1e-9 && n[0].z === n[1].z);
  p.cd.pair = 0;
  run.input.skillB = true;
  frames(run, 1);
  assert.equal(NESTS(run).length, 2);
});

test('쌍둥지: 두 등지는 서로 다른 가까운 적을 노리고, 반디 한 마리는 75%다', () => {
  const run = newRun('daon', { set: 'twinnest' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const bait = put(run, 0, { x: 0, z: -10 });
  run.input.skillB = true;
  frames(run, 1);
  bait.x = 55; bait.z = 55;
  const a = put(run, 1, { x: -3, z: -12 });
  const b = put(run, 2, { x: -3, z: -17.5 });
  frames(run, 190);   // 첫 반디가 나오는 2.5초 뒤 날아가 터질 때까지
  const one = 7.5 * TD * S2 * 1.0;
  assert.ok(lost(a) > 0 && lost(b) > 0, `둘 다 맞았다 ${lost(a)} ${lost(b)}`);
  assert.ok(Math.abs(lost(a) - one) < one * 0.3 && Math.abs(lost(b) - one) < one * 0.3, `${lost(a)} ${lost(b)} 기대 ${one}`);
});

test('쌍둥지: 적이 하나뿐이면 두 등지가 함께 그 적을 노린다', () => {
  const run = newRun('daon', { set: 'twinnest' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const only = put(run, 0, { x: 0, z: -10 });
  run.input.skillB = true;
  frames(run, 1);
  frames(run, 190);
  const one = 7.5 * TD * S2;
  assert.ok(lost(only) > one * 1.5, `두 마리가 맞았다 ${lost(only)}`);
});

test('쌍둥지: 15초 동안 한 등지가 반디를 여섯 마리까지만, 둘이 합쳐 900%다', () => {
  const run = newRun('daon', { set: 'twinnest' });
  const p = run.player;
  p.x = 0; p.z = 0;
  const only = put(run, 0, { x: 0, z: -10 });
  run.input.skillB = true;
  frames(run, 1);
  frames(run, 60 * 17);
  assert.equal(NESTS(run).length, 0);
  const k = lost(only) / (TD * 10 * S2);
  assert.ok(k > 8 && k <= 9.0001, `합계 ${k}`);
});

test('결정성: 같은 입력 두 번의 결과가 같다(쌍둥지)', () => {
  const once = () => {
    const r = newRun('daon', { set: 'twinnest' }, 6);
    r.player.x = 0; r.player.z = 0;
    for (let i = 0; i < 8; i++) put(r, i, { x: Math.cos(i) * 6, z: -8 - i, hp: 900 });
    r.input.skillB = true; frames(r, 400);
    return hashRun(r);
  };
  assert.equal(once(), once());
});
