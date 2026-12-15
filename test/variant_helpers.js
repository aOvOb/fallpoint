// 확장 변형 스킬 시험이 같이 쓰는 도구(SF_CYBER_DIRECTION 11장). 시험 파일이 아니다
import { createInputState } from '../src/state.js';
import { createDefaultSave } from '../src/save.js';
import { getMode } from '../src/modes.js';
import { beginRun } from '../src/runlogic.js';
import { ENEMIES } from '../src/data.js';
import { SIM_DT } from '../src/constants.js';
import { stepPlayer, stepStrikes, stepPlayerShots } from '../src/player.js';
import { stepKit } from '../src/kit_core.js';

export const DT = SIM_DT;

export function item(slot, o) {
  return { id: 'v-' + slot + '-' + (o.setId || o.uniqueId), slot, weaponType: null, weaponClass: null, rarity: o.setId ? 5 : 4, ilvl: 5, affixes: [], uniqueId: o.uniqueId || null, setId: o.setId || null, enh: 0, rerollIndex: null, rerollCount: 0, locked: false, copy: false };
}

// 장비를 끼운 원정. o.set이면 그 세트 부위 o.pieces(기본 4)개, o.unique면 모듈 전설. 공격력 10, 치명타와 기본 공격 없음
export function newRun(charId, o = {}, seed = 11) {
  const save = createDefaultSave();
  const put1 = (it) => { save.stash.push(it); save.equipped[it.slot] = it.id; };
  if (o.set) ['head', 'body', 'legs', 'core'].slice(0, o.pieces || 4).forEach((s) => put1(item(s, { setId: o.set })));
  if (o.unique) put1(item('module', { uniqueId: o.unique }));
  const run = beginRun(save, getMode('normal'), 1, seed, createInputState(), charId);
  const st = run.player.stats;
  st.atk = 10; st.dr = 0; st.dmgTakenPct = 0; st.critChance = 0; st.critDamage = 1.5; st.skillDmgPct = 0; st.procDmgPct = 0;
  st.eliteDmgPct = 0; st.aoePct = 0; st.condDmgPct = 0; st.killHeal = 0; st.regenPct = 0; st.regenFlat = 0;
  for (const k of Object.keys(run.player.stackN)) run.player.stackN[k] = 0;
  run.player.hp = st.maxHp;
  run.player.fireT = 1e9;
  run.camera.yaw = 0;
  return run;
}

export function put(run, i, o = {}) {
  const e = i === 'boss' ? run.boss : run.enemies[i];
  const d = ENEMIES.crack;
  e.alive = true; e.type = 'crack'; e.isBoss = i === 'boss'; e.isElite = false; e.variant = null;
  e.radius = o.radius ?? d.radius; e.height = o.height ?? d.height;
  e.x = o.x ?? 0; e.y = 0; e.z = o.z ?? 0;
  e.hp = o.hp ?? 100000; e.maxHp = e.hp;
  e.shield = 0; e.shieldMax = 0; e.shieldRegenT = 0; e.stunT = 0; e.slowT = 0; e.burnT = 0; e.markT = 0; e.despawnT = 0;
  e.dmg = 10; e.sealRef = null;
  e.vx = 0; e.vz = 0;
  if (i !== 'boss') run.aliveCount++;
  return e;
}

// 단계를 n번 돈다(플레이어, 인양사 실행기, 파쇄탄, 지연 타격). 기본 공격은 끈다
export function frames(run, n) {
  for (let i = 0; i < n; i++) { run.player.fireT = 1e9; stepPlayer(run, DT); stepKit(run, DT); stepPlayerShots(run, DT); stepStrikes(run, DT); run.fx.count = 0; }
}

export const lost = (e) => 100000 - e.hp;
