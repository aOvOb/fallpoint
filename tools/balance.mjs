// 밸런스 실측 도구. 브라우저 없이 node에서 자동 플레이 봇으로 원정을 끝까지 돌려 표로 출력한다.
// 사용법:
//   node tools/balance.mjs                    전체 측정(시드 20개)
//   node tools/balance.mjs --seeds 40         시드 수 변경
//   node tools/balance.mjs --seed-list 3,9,11 지정한 시드만 측정(끼임 재현용, DBG_STUCK=1이면 끼인 위치와 목표를 stderr에 찍는다)
//   node tools/balance.mjs --only normal      normal, god, inf 중 하나만
//   node tools/balance.mjs --tiers 1,2        측정할 등급
//   node tools/balance.mjs --profiles base,novice,skilled   조작 모사 단계 목록(아래 설명)
//   node tools/balance.mjs --src <폴더>       다른 src 폴더로 측정(상수를 바꾼 사본 검증용)
//   node tools/balance.mjs --inf-depth 15     심층 낙하 깊이 상한
//   node tools/balance.mjs --pick attack      레벨 업 카드 봇 정책: balanced(기본), attack, survival, mobility(스킬 설계 1.5)
//   node tools/balance.mjs --gears plus,max   일반 원정에서 측정할 장비 구성(기본: 등급 1은 start,fit / 그 밖은 start,entry,plus,fit)
//   node tools/balance.mjs --char noeul      측정할 인양사(기본: 저장에서 고른 인양사, 곧 하람)
//   node tools/balance.mjs --boss-diag       보스전 진단 표(깊이별 초당 피해, 받은 피해, 근접 시간 비율)를 더한다
//   node tools/balance.mjs --set flash:4     전용 세트를 머리, 몸통, 다리, 코어 순서로 n부위(기본 4) 낀다. 낀 장비에 세트만 붙이고, 빈 칸이면 ilvl 1 세트 장비를 만든다
//   node tools/balance.mjs --unique L11      모듈 칸에 전설 장비를 낀다(허공 발판 등). 결과 화면 자동 장착은 이 칸들을 바꾸지 않는다
//   node tools/balance.mjs --know all         봇이 상자를 처음부터 다 안다(옛 방식). 기본 seen은 본 상자만 안다(설계 3.5)
//   node tools/balance.mjs --players 1,2,4    협동 인원수(멀티플레이 설계 4.7). 1은 지금의 솔로 측정 그대로다. 2 이상은 자리마다 봇 하나로
//                                             일반 원정을 돌려 인원수별 완주율, 깊이당 시간, 쓰러짐, 되살리기, 한 사람당 강화 아이템과 섬광을 표로 낸다.
//                                             인양사는 --char가 있으면 모두 그 인양사, 없으면 하람, 노을, 가람, 다온 순서로 자리에 앉힌다. 시작 장비, 기본 조작이다
//
// 조작 모사 단계. src/autopilot.js가 사람에 가깝게 움직이므로(거리 두기, 뜬눈과 침꾼 우선 조준, 상자를 다 열고 비컨,
// 예고 공격 피하기) 기본 단계는 봇 자체 동작만으로 잰다. src는 고치지 않는다.
//
// 확률 보정(선택): 봇이 피하지 못한 예고 공격과 근접 피해를 정해진 확률로 되돌려 피한 것으로 친다.
// onDamaged 사건 처리기에서 체력과 상태 이상을 되돌린다.
//   예고 공격: 침꾼 탄, 돌등 돌진, 씨앗폭 폭발, 보스 패턴, 서리 폭발, 작열 불길
//   근접 공격: 깨진이 근접, 돌등 근접(거리를 벌리면 안 맞는다)
//   뜬눈 사격은 즉시 명중이라 되돌리지 않는다
//
//   base    확률 보정 없음                    봇 자체 동작(기본)
//   novice  예고 0.3, 근접 0                  처음 하는 사람
//   skilled 예고 0.7, 근접 0.25               익숙한 사람
//
// 결과 화면 자동 장착: 사람은 스테이지 사이에 장비를 갈아 끼운다(기획 2.1 결정 5). 이 도구는 결과 화면에서
// 슬롯마다 기본 능력치가 가장 높은 장비를 장착한다. 무기는 연사총끼리만 바꾼다. --no-equip 으로 끈다.
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
function argOf(name, def) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
}
const SEEDS = parseInt(argOf('--seeds', '20'), 10);
const ONLY = argOf('--only', '');
const SEED_LIST = argOf('--seed-list', '') === '' ? null : argOf('--seed-list', '').split(',').map((x) => parseInt(x, 10)); // 지정한 시드만 잰다(끼임 재현용)
const TIER_LIST = argOf('--tiers', '1,2,3').split(',').map((s) => parseInt(s, 10));
const PROFILE_DEFS = {
  base: { name: '기본', tele: 0, melee: 0 },
  novice: { name: '초보', tele: 0.3, melee: 0 },
  skilled: { name: '숙련', tele: 0.7, melee: 0.25 },
};
const DODGES = argOf('--profiles', 'base,novice,skilled').split(',').map((s) => PROFILE_DEFS[s.trim()]).filter(Boolean);
const INF_DEPTH_CAP = parseInt(argOf('--inf-depth', '15'), 10);
const AUTO_EQUIP = !args.includes('--no-equip');
const GEARS = argOf('--gears', '');
const PICK = argOf('--pick', 'balanced');
const KNOW = argOf('--know', 'seen');
const CHAR = argOf('--char', '');
const BOSS_DIAG = args.includes('--boss-diag');
const SRC_DIR = resolve(argOf('--src', resolve(HERE, '..', 'src')));
const SET_ARG = argOf('--set', '');
const SET_ID = SET_ARG ? SET_ARG.split(':')[0] : '';
const SET_N = SET_ARG && SET_ARG.indexOf(':') >= 0 ? parseInt(SET_ARG.split(':')[1], 10) : 4;
const UNIQUE_ID = argOf('--unique', '');
const PLAYERS = argOf('--players', '1').split(',').map((x) => parseInt(x, 10)).filter((n) => n >= 1 && n <= 4);
const LOCKED_SLOTS = new Set();   // --set, --unique로 낀 칸(자동 장착이 바꾸지 않는다)
const SRC_URL = pathToFileURL(SRC_DIR).href + '/';
const load = (name) => import(SRC_URL + name);

const C = await load('constants.js');
const D = await load('data.js');
const { createInputState, clearFx } = await load('state.js');
const { createDefaultSave } = await load('save.js');
const { createRng } = await load('rng.js');
const { settleDepthComplete, secureStage, settleRunEnd, refreshRun } = await load('runlogic.js');
const { newRun, stepSim, nextDepth } = await load('sim.js');
const AP = await load('autopilot.js');
const { autopilotStep, AUTOPILOT_STATE } = AP;
if (AP.AUTOPILOT_CONFIG) AP.AUTOPILOT_CONFIG.know = KNOW;   // 옛 src 사본에는 없다
const { steepAt, heightAt } = await load('terrain.js');
const { buildEffects } = await load('effects.js');
const { createItem, baseStatValue } = await load('items.js');
const { LEVEL_CARDS, CARD_CATEGORIES, CHARACTERS: CHARS } = await load('kits.js');
const WC = await load('wclass.js').catch(() => null);   // 옛 src 사본에는 없다
const { equipFromBag } = await load('inventory.js');

const { PHASE, BEACON, FX, SIM_DT, OWNER, DMG_STYLE, PLAYER_RADIUS, ENEMY_CAP } = C;
const HIGH_Y = 21;                 // 수직 지표: 이 높이 이상에 있는 시간 비율을 잰다(m)
const STUCK_WINDOW = 600;          // 수직 지표: 탐색 국면에서 이 틱(10초) 동안 1 m도 못 움직이면 봇이 끼인 것으로 센다
const STUCK_MOVE = 1;
const DEPTH_TIME_CAP = 900;        // 깊이 하나의 모의 시간 상한(초). 넘으면 "시간 초과"로 센다
const RARITY_ORDER = [0, 1, 2, 3, 4, 5]; // 일반, 고급, 희귀, 영웅, 전설, 세트
const BOOST_TIER_NAMES = ['common', 'rare', 'legend', 'special'];   // 흔함, 드묾, 전설, 특수
const OLD_SCRAP_PER_RUN = 170;     // 강화 아이템 이전, 완주 판 장비를 전부 분해한 고철(설계 1.7, 등급 1). 등급 T면 x T

// ---------- 통계 ----------
function mean(a) { return a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN; }
function quantile(a, q) {
  if (!a.length) return NaN;
  const s = a.slice().sort((x, y) => x - y);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
const median = (a) => quantile(a, 0.5);
function f(x, d = 0) { return Number.isFinite(x) ? x.toFixed(d) : '없음'; }
function pct(x) { return Number.isFinite(x) ? (x * 100).toFixed(0) + '%' : '없음'; }
function mmss(sec) {
  if (!Number.isFinite(sec)) return '없음';
  const t = Math.round(sec);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
function table(head, rows) {
  const out = [];
  out.push('| ' + head.join(' | ') + ' |');
  out.push('|' + head.map(() => '---').join('|') + '|');
  for (const r of rows) out.push('| ' + r.join(' | ') + ' |');
  console.log(out.join('\n') + '\n');
}

// ---------- 장비 구성 ----------
// kind: 'start' 시작 장비
//       'entry' 한 등급 아래 최고 ilvl 희귀 6부위(그 등급에 처음 들어갈 때의 최소 준비)
//       'plus'  한 등급 아래 최고 ilvl 영웅 6부위를 +4 강화(아래 등급에서 충분히 준비한 경우)
//       'fit'   그 등급 중간 ilvl 희귀 6부위(그 등급에서 주운 장비)
//       'max'   그 등급 최고 ilvl 전설 6부위를 +8 강화(그 등급에서 파밍을 마친 경우. 무기는 천둥새김)
function gearIlvl(kind, tier) {
  if (kind === 'entry' || kind === 'plus') return Math.max(1, 5 * (tier - 1));
  if (kind === 'fit') return 5 * tier - 2;
  if (kind === 'max') return 5 * tier;
  return 1;
}
function gearLabel(kind, tier) {
  if (kind === 'start') return '시작 장비';
  if (kind === 'entry') return `진입 장비(희귀 ilvl ${gearIlvl(kind, tier)})`;
  if (kind === 'plus') return `강화 진입 장비(영웅 +4 ilvl ${gearIlvl(kind, tier)})`;
  if (kind === 'max') return `완성 장비(전설 +8 ilvl ${gearIlvl(kind, tier)})`;
  return `적정 장비(희귀 ilvl ${gearIlvl(kind, tier)})`;
}
function applyGear(save, kind, tier, seed) {
  if (kind === 'start') return;
  const rng = createRng(seed * 7919 + 101);
  const ilvl = gearIlvl(kind, tier);
  save.stash.length = 0;
  for (const slot of D.SLOTS) {
    const rarity = kind === 'max' ? D.RARITY.LEGENDARY : (kind === 'plus' ? D.RARITY.EPIC : D.RARITY.RARE);
    const uniqueId = kind === 'max' && slot === 'weapon' ? 'L1' : null;
    const weaponClass = CHARS[save.chars.selected] ? CHARS[save.chars.selected].weaponClass : undefined;   // 무기는 측정하는 인양사의 계열로 만든다
    const item = createItem(rng, { slot, weaponType: slot === 'weapon' ? 'rifle' : null, rarity, ilvl, uniqueId, setId: null, weaponClass });
    if (kind === 'plus') item.enh = 4;
    if (kind === 'max') item.enh = 8;
    save.stash.push(item);
    save.equipped[slot] = item.id;
    if (slot === 'weapon' && save.weaponByClass && weaponClass) save.weaponByClass[weaponClass] = item.id;
  }
}

// --set, --unique: 세트 부위와 전설 장비를 낀다(SET_SKILL_DESIGN 4.6)
function applySetAndUnique(save, seed) {
  LOCKED_SLOTS.clear();
  const rng = createRng(seed * 104729 + 17);
  if (SET_ID) {
    const slots = D.SET_SLOTS.slice(0, SET_N);
    for (const slot of slots) {
      const id = save.equipped[slot];
      let it = id ? save.stash.find((x) => x.id === id) : null;
      if (!it) {
        it = createItem(rng, { slot, weaponType: null, rarity: D.RARITY.SET, ilvl: 1, uniqueId: null, setId: SET_ID });
        save.stash.push(it);
        save.equipped[slot] = it.id;
      }
      it.setId = SET_ID;
      LOCKED_SLOTS.add(slot);
    }
  }
  if (UNIQUE_ID) {
    const L = D.LEGENDARIES[UNIQUE_ID];
    const it = createItem(rng, { slot: L.slot, weaponType: null, rarity: D.RARITY.LEGENDARY, ilvl: 1, uniqueId: UNIQUE_ID, setId: null });
    save.stash.push(it);
    save.equipped[L.slot] = it.id;
    LOCKED_SLOTS.add(L.slot);
  }
}

// 결과 화면 자동 장착. 슬롯마다 가방에서 기본 능력치가 가장 높은 장비를 고르고, 지금 것보다 높으면 장착한다.
function autoEquip(ctx) {
  const { save, run } = ctx;
  let changed = false;
  for (const slot of D.SLOTS) {
    if (LOCKED_SLOTS.has(slot)) continue;
    for (;;) {
      const cur = run.equipped[slot];
      const curVal = cur ? baseStatValue(cur) : -1;
      let best = -1;
      let bestVal = curVal;
      const bag = run.bagSecured;
      for (let i = 0; i < bag.length; i++) {
        const it = bag[i];
        if (it.slot !== slot) continue;
        if (slot === 'weapon' && it.weaponType !== 'rifle') continue;
        const v = baseStatValue(it);
        if (v > bestVal + 1e-9) { bestVal = v; best = i; }
      }
      if (best < 0) break;
      if (!equipFromBag(save, run.bagSecured, best, run.charId).ok) break;
      refreshRun(run, save);
      changed = true;
    }
  }
  if (changed) {
    buildEffects(run.player.stats, run.effects);
    run.effects.onDamaged.push(ctx.onDamaged);
    ctx.equipChanges++;
  }
}

// ---------- 피해 출처 분류 ----------
const SHARD_R = D.BOSSES.ormun.shardRadius;
const BOMB_R = D.BOSSES.eiron.bombRadius;
const FROST_R = D.ELITES.frost.deathRadius;

function classify(ctx, ev) {
  const run = ctx.run;
  const p = run.player;
  const e = ev.target;
  if (e !== null) {
    if (e.isBoss) return { label: e.type === 'ormun' ? '오르문 회전 광선' : '에이론 회전 광선', avoid: true, elite: false };
    const name = D.ENEMIES[e.type].name;
    if (e.type === 'shell') {
      const raw = ev.damage / Math.max(1e-6, 1 - p.stats.dr);
      if (raw / e.dmg > 1.2) return { label: '돌등 돌진', avoid: true, elite: e.isElite };
      return { label: '돌등 근접', avoid: false, melee: true, elite: e.isElite };
    }
    if (e.type === 'seed') return { label: '씨앗폭 폭발', avoid: true, elite: e.isElite };
    if (e.type === 'eye') return { label: '뜬눈 사격', avoid: false, elite: e.isElite };
    return { label: `${name} 근접`, avoid: false, melee: true, elite: e.isElite };
  }
  // 지연 타격: 이 단계 시작 때 살아 있다가 지금 꺼진 적 타격 중 플레이어를 덮는 것
  const strikes = run.strikes;
  for (let i = 0; i < strikes.length; i++) {
    if (!ctx.strikeWas[i] || strikes[i].active) continue;
    const s = strikes[i];
    const reach = s.radius + PLAYER_RADIUS + 0.01;
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    if (dx * dx + dz * dz > reach * reach) continue;
    if (Math.abs(s.radius - FROST_R) < 0.01) return { label: '서리 사망 폭발', avoid: true, elite: true };
    if (Math.abs(s.radius - BOMB_R) < 0.01 && run.boss.type === 'eiron') return { label: '에이론 궤도 포격', avoid: true, elite: false };
    if (Math.abs(s.radius - SHARD_R) < 0.01) return { label: '오르문 파편 낙하', avoid: true, elite: false };
    return { label: '지연 타격(기타)', avoid: true, elite: false };
  }
  // 적 탄: 닿아 있는 살아 있는 탄. 속도로 침꾼 탄과 에이론 탄막을 가른다
  const shots = run.enemyShots;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    if (!s.active) continue;
    const dx = s.x - p.x;
    const dz = s.z - p.z;
    const r = s.radius + PLAYER_RADIUS + 0.05;
    if (dx * dx + dz * dz > r * r) continue;
    const sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
    if (sp < (D.ENEMIES.spitter.shotSpeed + D.BOSSES.eiron.orbSpeed) / 2) return { label: '에이론 탄막', avoid: true, elite: false };
    return { label: '침꾼 탄', avoid: true, elite: s.variant > 0 };
  }
  return { label: '작열 사망 불길', avoid: true, elite: true };
}

// ---------- 한 판 ----------
function newDepthRec() {
  return {
    tBeacon: NaN, tBossSpawn: NaN, tBossDead: NaN, tComplete: NaN, tResult: NaN,
    level: 0, kills: 0, fluxEarned: 0, opened: 0, openedPaid: 0, cBoss: NaN, cEnd: NaN, done: false,
    eyeSum: 0, eyeTicks: 0, eyeMax: 0, eyeNow: 0, tFull: NaN,
    bossTicks: 0, bossNear: 0, bossMaxHp: 0, bossHpLast: 0, bossTaken: 0, bossSrc: {},   // 보스전 진단
  };
}

function setup(modeId, tier, seed, opts) {
  const save = createDefaultSave();
  // 측정하는 인양사로 출격하는 저장을 만든다. 무기 계열이 있는 src면 그 계열의 기본 무기를 받고 장착한다(사람이 인양사를 고를 때와 같다)
  if (CHAR && CHARS[CHAR] && WC) {
    save.chars.selected = CHAR;
    if (save.chars.unlocked.indexOf(CHAR) < 0) save.chars.unlocked.push(CHAR);
    WC.settleClassWeapons(save);
  }
  applyGear(save, opts.gear, tier, seed);
  if (SET_ID || UNIQUE_ID) applySetAndUnique(save, seed);
  const input = createInputState();
  const run = newRun(save, modeId, tier, seed, input, CHAR || undefined);
  if (opts.god) run.debug.god = true;
  run.pickPolicy = PICK;
  const ctx = {
    save, input, run, rng: createRng(seed * 31 + 7), dodgeRng: createRng(seed * 977 + 13), dodge: opts.dodge || PROFILE_DEFS.base,
    drops: 0, rarity: [0, 0, 0, 0, 0, 0], picked: 0,
    dmg: {}, dmgTotal: 0, dmgElite: 0, dmgAvoidable: 0, dodged: 0, lastSrc: '없음', burn: 0,
    strikeWas: new Array(run.strikes.length).fill(false),
    hpTrack: 0, burnT0: 0, burnDps0: 0, slowT0: 0, slowPct0: 0,
    depths: [], cur: newDepthRec(), equipChanges: 0, lastPhase: PHASE.EXPLORE,
    startStats: { atk: run.player.stats.atk, maxHp: run.player.stats.maxHp, dr: run.player.stats.dr },
    onDamaged: null, orbTotal: 0, orbHit: 0,
    padUses: 0, hiTicks: 0, allTicks: 0, wasFlying: false, stuckEvents: 0, stuckN: 0, stuckX: 0, stuckZ: 0,
    wasDiving: false, diveUses: 0, diveFall: 0, lastDiveT: -1e9, diveStuck: 0, landT: -1e9, landX: 0, landZ: 0,
    wasGliding: false, glideUses: 0, glideStuck: 0, glideEndT: -1e9, glideX: 0, glideZ: 0,
    scanN: 0, scanT: NaN, gearPicked: 0, gearRarity: [0, 0, 0, 0, 0, 0], boostDrops: 0, boostPicked: 0, summary: null,
  };
  ctx.onDamaged = (r, ev) => {
    const p = r.player;
    const src = classify(ctx, ev);
    const chance = src.avoid ? ctx.dodge.tele : (src.melee ? ctx.dodge.melee : 0);
    if (chance > 0 && ctx.dodgeRng.next() < chance) {
      // 피한 것으로 친다: 체력과 상태 이상을 이 단계 시작 값으로 되돌린다
      const before = p.hp > 0 ? p.hp + ev.damage : ctx.hpTrack;
      p.hp = Math.min(p.stats.maxHp, before);
      p.burnT = ctx.burnT0; p.burnDps = ctx.burnDps0; p.slowT = ctx.slowT0; p.slowPct = ctx.slowPct0;
      ctx.dodged += ev.damage;
      return;
    }
    ctx.dmg[src.label] = (ctx.dmg[src.label] || 0) + ev.damage;
    ctx.dmgTotal += ev.damage;
    if (src.elite) ctx.dmgElite += ev.damage;
    if (src.avoid) ctx.dmgAvoidable += ev.damage;
    ctx.lastSrc = src.label;
    ctx.hpTrack = p.hp;
  };
  run.effects.onDamaged.push(ctx.onDamaged);
  // 보스전 진단용 기록기. 능력치를 다시 계산하면 buildEffects가 처리기 목록을 비우므로 틱마다 다시 단다. 판정에는 영향이 없다.
  ctx.diagHandler = (r, ev) => {
    if (!r.boss.alive) return;
    const src = classify(ctx, ev);
    ctx.cur.bossTaken += ev.damage;
    ctx.cur.bossSrc[src.label] = (ctx.cur.bossSrc[src.label] || 0) + ev.damage;
  };
  return ctx;
}

function enemyInfo(run) {
  const p = run.player;
  let best = null;
  let bd = Infinity;
  for (let i = 0; i < run.enemies.length; i++) {
    const e = run.enemies[i];
    if (!e.alive) continue;
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    if (d < bd) { bd = d; best = e; }
  }
  return best === null ? 'enemy none' : `enemy ${best.type} d ${bd.toFixed(1)} dy ${(best.y - p.y).toFixed(1)}`;
}
function chestInfo(run) {
  const p = run.player;
  let n = 0;
  let cost = 0;
  let d = 0;
  for (const it of run.interactables) {
    if (!it.active || it.used) continue;
    if (n === 0 || it.cost < cost) { cost = it.cost; d = Math.hypot(it.x - p.x, it.z - p.z); }
    n++;
  }
  return `${n} mincost ${cost} d ${d.toFixed(0)}`;
}
// DBG_STUCK=1일 때 끼인 위치, 목표, 지형을 찍는다(원인 분류용)
function stuckReport(ctx, nearDive) {
  const run = ctx.run;
  const p = run.player;
  const L = run.layout;
  const g = AUTOPILOT_STATE;
  const wantB = g.wantBeacon ? 'beacon' : 'other';
  const gh = L && Number.isFinite(g.goalX) ? heightAt(L, g.goalX, g.goalZ).toFixed(1) : '?';
  process.stderr.write(`stuck${nearDive ? ' NEARDIVE' : ''} seed ${run.seed} depth ${run.depth} t ${run.stageTime.toFixed(0)} at ${p.x.toFixed(1)},${p.z.toFixed(1)} y ${p.y.toFixed(1)} h ${L ? heightAt(L, p.x, p.z).toFixed(1) : '?'} steep ${L && steepAt(L, p.x, p.z) ? 1 : 0} goal ${wantB} ${g.goalX.toFixed(1)},${g.goalZ.toFixed(1)} gh ${gh} boss ${run.boss.alive ? 1 : 0} ${enemyInfo(run)} tgt ${p.target !== null ? 1 : 0} flux ${run.flux} chests ${chestInfo(run)}\n`);
}

// main의 RUN 프레임과 같은 순서로 한 단계(test/sim.test.js의 tick과 같다). 기록을 함께 한다.
function tick(ctx) {
  const { run, input, save, rng } = ctx;
  const p = run.player;
  const strikes = run.strikes;
  for (let i = 0; i < strikes.length; i++) ctx.strikeWas[i] = strikes[i].active && strikes[i].owner === OWNER.ENEMY;
  ctx.hpTrack = p.hp;
  ctx.burnT0 = p.burnT; ctx.burnDps0 = p.burnDps; ctx.slowT0 = p.slowT; ctx.slowPct0 = p.slowPct;

  if (BOSS_DIAG && !run.effects.onDamaged.includes(ctx.diagHandler)) run.effects.onDamaged.push(ctx.diagHandler);
  autopilotStep(run, input, SIM_DT);
  stepSim(run, SIM_DT);
  if (run.phase !== PHASE.DEAD) ctx.lastPhase = run.phase;
  // 수직 지표: 부양구 사용 횟수(플레이어의 비행 시작), 21 m 이상에 머문 시간 비율, 끼임
  const flying = p.flightPad >= 0;
  if (flying && !ctx.wasFlying) ctx.padUses++;
  ctx.wasFlying = flying;
  // 내리꽂기 지표: 시작 순간의 낙차를 모으고, 시작 시각을 기억해 사망과 끼임을 사용 직후로 가른다
  const diving = p.diveDur > 0;
  if (diving && !ctx.wasDiving) { ctx.diveUses++; ctx.diveFall += p.diveH; ctx.lastDiveT = run.runTime; }
  if (!diving && ctx.wasDiving) { ctx.landT = run.runTime; ctx.landX = p.x; ctx.landZ = p.z; }   // 착지 지점과 시각
  ctx.wasDiving = diving;
  // 활공 지표: 시작 횟수, 끝난 자리와 시각(끝난 뒤 10초 창 안에서 3 m 안에 끼면 활공 뒤 끼임)
  const gliding = p.glideT > 0;
  if (gliding && !ctx.wasGliding) ctx.glideUses++;
  if (!gliding && ctx.wasGliding) { ctx.glideEndT = run.runTime; ctx.glideX = p.x; ctx.glideZ = p.z; }
  ctx.wasGliding = gliding;
  // 탐사 신호기: 처음 얻은 시각
  const scan = p.stackN.scanner;
  if (scan > ctx.scanN) { if (ctx.scanN === 0) ctx.scanT = run.runTime; ctx.scanN = scan; }
  ctx.allTicks++;
  if (p.y >= HIGH_Y) ctx.hiTicks++;
  if (run.phase === PHASE.EXPLORE && !flying) {
    if (ctx.stuckN === 0) { ctx.stuckX = p.x; ctx.stuckZ = p.z; }
    if (++ctx.stuckN >= STUCK_WINDOW) {
      const dx = p.x - ctx.stuckX;
      const dz = p.z - ctx.stuckZ;
      if (dx * dx + dz * dz < STUCK_MOVE * STUCK_MOVE) { ctx.stuckEvents++; const nearDive = run.runTime - ctx.landT <= STUCK_WINDOW * SIM_DT && Math.hypot(p.x - ctx.landX, p.z - ctx.landZ) < 3; if (nearDive) ctx.diveStuck++; if (run.runTime - ctx.glideEndT <= STUCK_WINDOW * SIM_DT && Math.hypot(p.x - ctx.glideX, p.z - ctx.glideZ) < 3) ctx.glideStuck++; if (process.env.DBG_STUCK) stuckReport(ctx, nearDive); }
      ctx.stuckN = 0;
    }
  } else ctx.stuckN = 0;

  if (process.env.DBG_TRACE) { const [ts, td, t0, t1] = process.env.DBG_TRACE.split(',').map(Number); if (run.seed === ts && run.depth === td && run.stageTime >= t0 && run.stageTime < t1 && Math.round(run.stageTime * 60) % 30 === 0) process.stderr.write(`T ${run.stageTime.toFixed(1)} p ${p.x.toFixed(1)},${p.z.toFixed(1)},${p.y.toFixed(1)} v ${p.vx.toFixed(1)},${p.vz.toFixed(1)} grd ${p.onGround ? 1 : 0} in ${input.moveX.toFixed(2)},${input.moveY.toFixed(2)} jump ${input.jump ? 1 : 0} ${AUTOPILOT_STATE.dbg}
`); }
  const cur = ctx.cur;
  const fx = run.fx;
  let hurt = 0;
  let nums = 0;
  for (let i = 0; i < fx.count; i++) {
    const r = fx.list[i];
    if (r.type === FX.ITEM_DROP) { ctx.drops++; ctx.rarity[r.a]++; if (r.ref && r.ref.relic) ctx.boostDrops++; }
    else if (r.type === FX.ITEM_PICKUP) {
      ctx.picked++;
      if (r.ref && r.ref.relic) ctx.boostPicked++;
      else { ctx.gearPicked++; ctx.gearRarity[r.a]++; }
    }
    else if (r.type === FX.FLUX) cur.fluxEarned += r.a;
    else if (r.type === FX.PLAYER_HURT) hurt += r.a;
    else if (r.type === FX.DMG_NUM && r.b === DMG_STYLE.PLAYER) nums += r.a;
  }
  clearFx(run);
  // 에이론 궤도 포격: 이 단계에 끝난 타격 중 끝날 때 플레이어를 덮은 것을 센다(보스가 죽어 지워진 것은 제외)
  if (run.boss.alive && run.boss.type === 'eiron') {
    for (let i = 0; i < strikes.length; i++) {
      if (!ctx.strikeWas[i] || strikes[i].active) continue;
      const s = strikes[i];
      if (Math.abs(s.radius - BOMB_R) >= 0.01) continue;
      ctx.orbTotal++;
      const reach = s.radius + PLAYER_RADIUS + 0.01;
      const dx = p.x - s.x;
      const dz = p.z - s.z;
      if (dx * dx + dz * dz <= reach * reach) ctx.orbHit++;
    }
  }
  // 화상은 damagePlayer를 거치지 않는다. 플레이어 피해 숫자 합에서 직접 피해를 뺀 값이 화상이다
  const burn = nums - hurt;
  if (burn > 1e-9) {
    ctx.burn += burn;
    ctx.dmg['작열 화상'] = (ctx.dmg['작열 화상'] || 0) + burn;
    ctx.dmgTotal += burn;
    ctx.dmgElite += burn;
    if (p.hp <= 0) ctx.lastSrc = '작열 화상';
    if (run.boss.alive) { cur.bossTaken += burn; cur.bossSrc['작열 화상'] = (cur.bossSrc['작열 화상'] || 0) + burn; }
  }

  // 보스전 뜬눈 지표: 보스가 살아 있는 틱마다 살아 있는 뜬눈 수를 센다. tFull은 비컨 충전 100% 시각
  const bc = run.beacon;
  if (run.boss.alive) {
    cur.bossTicks++; cur.bossMaxHp = run.boss.maxHp; cur.bossHpLast = run.boss.hp;
    if (Math.hypot(run.boss.x - p.x, run.boss.z - p.z) <= 7) cur.bossNear++;
    let eyes = 0;
    for (let i = 0; i < run.enemies.length; i++) if (run.enemies[i].alive && run.enemies[i].type === 'eye') eyes++;
    cur.eyeSum += eyes; cur.eyeTicks++; cur.eyeNow = eyes;
    if (eyes > cur.eyeMax) cur.eyeMax = eyes;
  }
  if (Number.isNaN(cur.tFull) && bc.charge >= 1) cur.tFull = run.stageTime;
  if (Number.isNaN(cur.tBeacon) && bc.state !== BEACON.IDLE) cur.tBeacon = run.stageTime;
  if (Number.isNaN(cur.tBossSpawn) && bc.bossSpawned) { cur.tBossSpawn = run.stageTime; cur.cBoss = run.threat; }
  if (Number.isNaN(cur.tBossDead) && bc.bossDead) cur.tBossDead = run.stageTime;
  if (Number.isNaN(cur.tComplete) && run.phase === PHASE.COMPLETE) {
    cur.tComplete = run.stageTime;
    cur.level = p.level;
    cur.cEnd = run.threat;
  }
  if (run.pendingSettle) {
    settleDepthComplete(save, run, rng);
    run.pendingSettle = false;
  }
}

function closeDepth(ctx, done) {
  const { run, cur } = ctx;
  cur.done = done;
  cur.tResult = run.stageTime;
  cur.kills = run.stageKills;
  if (!done) cur.level = run.player.level;
  const list = run.interactables;
  for (let i = 0; i < list.length; i++) {
    if (!list[i].active || !list[i].used) continue;
    cur.opened++;
    if (list[i].cost > 0) cur.openedPaid++;
  }
  ctx.depths.push(cur);
  ctx.cur = newDepthRec();
}

// 한 판을 끝까지. opts = { gear, dodge, god, maxDepth }
function playRun(modeId, tier, seed, opts) {
  const ctx = setup(modeId, tier, seed, opts);
  const { run, save, rng } = ctx;
  const limit = DEPTH_TIME_CAP / SIM_DT;
  let outcome = '';
  let rewardRarity = -1;
  for (;;) {
    let n = 0;
    while (run.outcome === null && n < limit) { tick(ctx); n++; }
    if (run.outcome === 'stageResult') {
      // 결과 화면에 들어갈 때 바닥에 남은 드롭이 자동으로 담긴다. 장비 수에 더한다
      for (let i = 0; i < run.drops.length; i++) {
        const d = run.drops[i];
        if (d.active && d.item && !d.item.relic) { ctx.gearPicked++; ctx.gearRarity[d.item.rarity]++; }
      }
      const kept = secureStage(save, run);
      ctx.picked += kept;
      closeDepth(ctx, true);
      const final = run.mode.isFinalDepth(run.depth);
      const capped = opts.maxDepth && run.depth >= opts.maxDepth;
      if (final || capped) {
        const summary = settleRunEnd(save, run, final ? 'clear' : 'return', rng);
        ctx.summary = summary;
        if (summary.rewardItem) rewardRarity = summary.rewardItem.rarity;
        outcome = final ? '완주' : '상한 도달';
        break;
      }
      if (AUTO_EQUIP) autoEquip(ctx);
      nextDepth(run);
    } else if (run.outcome === 'dead') {
      closeDepth(ctx, false);
      ctx.summary = settleRunEnd(save, run, 'death', rng);
      outcome = '사망';
      break;
    } else {
      closeDepth(ctx, false);
      outcome = '시간 초과';
      break;
    }
  }
  const depthsDone = ctx.depths.filter((d) => d.done).length;
  // 사망과 시간 초과 위치. 보스가 살아 있으면 보스전, 아니면 비컨 충전 중인지로 가른다
  let endAt = null;
  if (outcome === '사망' || outcome === '시간 초과') {
    const pl = run.player;
    const phase = run.boss.alive ? '보스전' : (ctx.lastPhase === PHASE.CHARGING ? '충전' : '탐색');
    endAt = { depth: run.depth, phase, x: pl.x, z: pl.z };
  }
  const cards = {};
  for (const id of Object.keys(LEVEL_CARDS)) cards[id] = run.player.cards[id] || 0;
  // 강화 아이템 쌓임: 출격 때 장착 무기가 준 1을 뺀 원정 중 획득 수(등급별, 종류별)
  const stacks = {};
  const boostTier = [0, 0, 0, 0];
  let boostTotal = 0;
  for (const id of D.BOOST_IDS) {
    let n = run.player.stackN[id];
    if (id === run.startSidearm) n -= 1;
    stacks[id] = n;
    boostTotal += n;
    boostTier[BOOST_TIER_NAMES.indexOf(D.BOOSTS[id].tier)] += n;
  }
  const gearScrap = ctx.gearRarity.reduce((a, n, i) => a + n * D.SALVAGE[i].scrap * tier, 0);
  const gearDust = ctx.gearRarity.reduce((a, n, i) => a + n * D.SALVAGE[i].dust, 0);
  const gearShard = ctx.gearRarity.reduce((a, n, i) => a + n * D.SALVAGE[i].shard, 0);
  const conv = ctx.summary ? ctx.summary.boostMaterials : { scrap: 0, dust: 0, shard: 0 };
  let opened = 0;
  for (const d of ctx.depths) opened += d.opened;
  return {
    stacks, boostTier, boostTotal, boostDrops: ctx.boostDrops, boostPicked: ctx.boostPicked,
    gearPicked: ctx.gearPicked, gearRarity: ctx.gearRarity, gearScrap, gearDust, gearShard, conv, opened,
    scanN: ctx.scanN, scanT: ctx.scanT, glideUses: ctx.glideUses, glideStuck: ctx.glideStuck,
    cards, diveUses: ctx.diveUses, diveFall: ctx.diveFall, diveStuck: ctx.diveStuck,
    deathAfterDive: outcome === '사망' ? run.runTime - ctx.lastDiveT : NaN,
    orbTotal: ctx.orbTotal, orbHit: ctx.orbHit, endAt,
    padUses: ctx.padUses, highShare: ctx.allTicks > 0 ? ctx.hiTicks / ctx.allTicks : 0, stuckEvents: ctx.stuckEvents,
    seed, outcome, depthsDone, runTime: run.runTime, kills: run.totalKills, level: run.player.level,
    drops: ctx.drops, rarity: ctx.rarity, picked: ctx.picked, rewardRarity,
    dmg: ctx.dmg, dmgTotal: ctx.dmgTotal, dmgElite: ctx.dmgElite, dmgAvoidable: ctx.dmgAvoidable, dodged: ctx.dodged,
    lastSrc: ctx.lastSrc, deathInCharge: outcome === '사망' && ctx.lastPhase === PHASE.CHARGING, depths: ctx.depths, gold: save.gold, threat: run.threat, startStats: ctx.startStats,
    endStats: { atk: run.player.stats.atk, maxHp: run.player.stats.maxHp, dr: run.player.stats.dr }, equipChanges: ctx.equipChanges,
  };
}

function playMany(modeId, tier, opts) {
  const runs = [];
  if (SEED_LIST !== null) for (const s of SEED_LIST) runs.push(playRun(modeId, tier, s, opts));
  else for (let s = 1; s <= SEEDS; s++) runs.push(playRun(modeId, tier, s, opts));
  return runs;
}

// ---------- 집계 ----------
function topSources(runs, n) {
  const sum = {};
  let total = 0;
  for (const r of runs) {
    for (const k of Object.keys(r.dmg)) { sum[k] = (sum[k] || 0) + r.dmg[k]; total += r.dmg[k]; }
  }
  const list = Object.keys(sum).sort((a, b) => sum[b] - sum[a]).slice(0, n);
  return list.map((k) => `${k} ${pct(sum[k] / total)}`).join(', ') || '없음';
}
function topKillers(runs, n) {
  const cnt = {};
  let total = 0;
  for (const r of runs) {
    if (r.outcome !== '사망') continue;
    cnt[r.lastSrc] = (cnt[r.lastSrc] || 0) + 1;
    total++;
  }
  const list = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).slice(0, n);
  return list.map((k) => `${k} ${cnt[k]}회`).join(', ') || '없음';
}
function depthVals(runs, d, key, onlyDone) {
  const out = [];
  for (const r of runs) {
    const rec = r.depths[d - 1];
    if (!rec || (onlyDone && !rec.done)) continue;
    const v = typeof key === 'function' ? key(rec) : rec[key];
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}
function passRate(runs, d) {
  return runs.filter((r) => r.depthsDone >= d).length / runs.length;
}
function rarityMean(runs) {
  return RARITY_ORDER.map((i) => f(mean(runs.map((r) => r.rarity[i])), 1)).join('/');
}

function configName(c) {
  return `등급 ${c.tier} ${gearLabel(c.gear, c.tier)}, ${c.dodge.name}`;
}

// ---------- 출력 ----------
function printNormal(configs) {
  console.log('## 1. 일반 원정\n');
  console.log(`시드 1~${SEEDS}, 결과 화면 자동 장착 ${AUTO_EQUIP ? '켬' : '끔'}. 시간은 모의 시간(분:초)이고 중앙값이다.\n`);

  console.log('### 1.1 시작 능력치(레벨 1, 시드 평균)\n');
  const seen = new Set();
  const rows0 = [];
  for (const c of configs) {
    const key = `${c.tier}/${c.gear}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const st = c.runs.map((r) => r.startStats);
    rows0.push([`${c.tier}`, gearLabel(c.gear, c.tier), f(mean(st.map((s) => s.atk)), 0), f(mean(st.map((s) => s.maxHp)), 0), pct(mean(st.map((s) => s.dr)))]);
  }
  table(['등급', '장비', '공격력', '최대 체력', '피해 경감'], rows0);

  console.log('### 1.2 생존과 완주\n');
  const rows1 = configs.map((c) => {
    const dead = c.runs.filter((r) => r.outcome === '사망');
    const clear = c.runs.filter((r) => r.outcome === '완주');
    const timeout = c.runs.filter((r) => r.outcome === '시간 초과').length;
    return [
      `${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name,
      pct(clear.length / c.runs.length), pct(passRate(c.runs, 1)), pct(passRate(c.runs, 2)),
      mmss(median(dead.map((r) => r.runTime))), mmss(quantile(dead.map((r) => r.runTime), 0.1)) + '~' + mmss(quantile(dead.map((r) => r.runTime), 0.9)),
      mmss(median(clear.map((r) => r.runTime))), f(mean(c.runs.map((r) => r.kills)), 0), f(mean(c.runs.map((r) => r.level)), 1),
      dead.length ? pct(dead.filter((r) => r.deathInCharge).length / dead.length) : '없음', `${timeout}`,
    ];
  });
  table(['등급', '장비', '조작', '완주율', '깊이 1 통과', '깊이 2 통과', '사망 판 생존 시간', '생존 시간 10~90%', '완주 판 총 시간', '처치 평균', '종료 레벨 평균', '비컨 충전 중 사망 비율', '시간 초과'], rows1);

  console.log('### 1.3 깊이별 진행(그 깊이를 완료한 판만)\n');
  const rows2 = [];
  for (const c of configs) {
    for (let d = 1; d <= 3; d++) {
      const n = depthVals(c.runs, d, 'tComplete', true).length;
      if (n === 0) continue;
      rows2.push([
        `${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name, `${d}`, `${n}`,
        mmss(median(depthVals(c.runs, d, 'tComplete', true))),
        mmss(median(depthVals(c.runs, d, 'tBeacon', true))),
        f(median(depthVals(c.runs, d, (x) => x.tBossDead - x.tBossSpawn, true)), 0) + '초',
        f(median(depthVals(c.runs, d, 'cBoss', true)), 2),
        f(mean(depthVals(c.runs, d, 'level', true)), 1),
        f(mean(depthVals(c.runs, d, 'kills', true)), 0),
        f(mean(depthVals(c.runs, d, 'fluxEarned', true)), 0) + ' / ' + f(mean(depthVals(c.runs, d, 'openedPaid', true)), 1),
      ]);
    }
  }
  table(['등급', '장비', '조작', '깊이', '완료 판 수', '완료 시각', '비컨 작동 시각', '보스 처치 시간', '보스 등장 C', '완료 레벨', '처치', '섬광 획득 / 유료 상자 연 수'], rows2);

  console.log('### 1.4 드롭(판당 평균)\n');
  const rows3 = configs.map((c) => {
    const clear = c.runs.filter((r) => r.outcome === '완주');
    const top = (rs) => f(mean(rs.map((r) => r.rarity[4] + r.rarity[5])), 2);
    return [
      `${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name,
      f(mean(c.runs.map((r) => r.drops)), 1), rarityMean(c.runs),
      clear.length ? f(mean(clear.map((r) => r.drops)), 1) : '없음',
      clear.length ? rarityMean(clear) : '없음',
      clear.length ? top(clear) : '없음',
      clear.length ? f(mean(clear.map((r) => r.gold)), 0) : '없음',
    ];
  });
  table(['등급', '장비', '조작', '드롭 수(전체 판)', '일반/고급/희귀/영웅/전설/세트', '드롭 수(완주 판)', '희귀도(완주 판)', '전설+세트(완주 판, 완주 상자 제외)', '골드(완주 판)'], rows3);

  console.log('### 1.5 받은 피해\n');
  const rows4 = configs.map((c) => [
    `${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name,
    f(mean(c.runs.map((r) => r.dmgTotal / Math.max(1, r.runTime) * 60)), 0),
    pct(mean(c.runs.map((r) => (r.dmgTotal > 0 ? r.dmgAvoidable / r.dmgTotal : 0)))),
    pct(mean(c.runs.map((r) => (r.dmgTotal > 0 ? r.dmgElite / r.dmgTotal : 0)))),
    topSources(c.runs, 5), topKillers(c.runs, 3),
  ]);
  table(['등급', '장비', '조작', '분당 받은 피해', '예고 있는 공격 비중', '정예 비중', '피해 출처 상위 5', '막타 상위 3'], rows4);

  console.log('### 1.6 궤도 포격, 사망 위치, 시간 초과 위치\n');
  const rows5 = configs.map((c) => {
    const orbT = c.runs.reduce((a, r) => a + r.orbTotal, 0);
    const orbH = c.runs.reduce((a, r) => a + r.orbHit, 0);
    const cnt = {};
    for (const r of c.runs) {
      if (r.outcome !== '사망') continue;
      const k = `깊이 ${r.endAt.depth} ${r.endAt.phase}`;
      cnt[k] = (cnt[k] || 0) + 1;
    }
    const deadText = Object.keys(cnt).sort().map((k) => `${k} ${cnt[k]}`).join(', ') || '없음';
    const toText = c.runs.filter((r) => r.outcome === '시간 초과')
      .map((r) => `시드 ${r.seed} 깊이 ${r.endAt.depth} ${r.endAt.phase} (${r.endAt.x.toFixed(0)}, ${r.endAt.z.toFixed(0)})`).join('; ') || '없음';
    // 보스전 뜬눈: 보스가 산 틱의 평균과 최대(전 깊이), 깊이 3 보스전 사망 시점 뜬눈 수 평균, 충전 100% 뒤 깊이 3 보스 생존 시간 중앙값, 뜬눈 사격 피해 비중
    let eSum = 0;
    let eTicks = 0;
    let eMax = 0;
    const deadEyes = [];
    const afterFull = [];
    for (const r of c.runs) {
      for (let d = 0; d < r.depths.length; d++) {
        const rec = r.depths[d];
        eSum += rec.eyeSum; eTicks += rec.eyeTicks;
        if (rec.eyeMax > eMax) eMax = rec.eyeMax;
        if (d !== 2) continue;
        if (!rec.done && r.outcome === '사망' && r.endAt && r.endAt.phase === '보스전') deadEyes.push(rec.eyeNow);
        if (Number.isFinite(rec.tFull) && Number.isFinite(rec.tBossSpawn)) afterFull.push(Math.max(0, (Number.isFinite(rec.tBossDead) ? rec.tBossDead : rec.tResult) - rec.tFull));
      }
    }
    const eyeShare = mean(c.runs.map((r) => (r.dmgTotal > 0 ? (r.dmg['뜬눈 사격'] || 0) / r.dmgTotal : 0)));
    return [`${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name, orbT ? `${pct(orbH / orbT)} (${orbH}/${orbT})` : '없음', deadText, toText,
      `${f(eTicks ? eSum / eTicks : NaN, 2)} / ${eMax}`, deadEyes.length ? `${f(mean(deadEyes), 1)} (${deadEyes.length}판)` : '없음',
      afterFull.length ? f(median(afterFull), 0) + '초' : '없음', pct(eyeShare)];
  });
  table(['등급', '장비', '조작', '궤도 포격 적중률(적중/낙하)', '사망 깊이와 국면(판 수)', '시간 초과 위치(시드, 깊이, 국면, x z)', '보스전 뜬눈 동시 수 평균 / 최대', '깊이 3 보스전 사망 시점 뜬눈 수 평균', '깊이 3 충전 100% 뒤 보스 생존 시간(중앙값)', '뜬눈 사격 피해 비중'], rows5);
}

// 레벨 업 카드와 내리꽂기 지표(스킬 설계 5장): 범주별 카드 장수, 판당 내리꽂기 횟수와 평균 낙차, 사용 뒤 3초와 5초 안 사망 비율
function printDive(configs, label) {
  console.log(`### ${label} 카드 분포와 내리꽂기(카드 정책 ${PICK})
`);
  const catOf = (id) => LEVEL_CARDS[id].cat;
  const rows = configs.map((c) => {
    const cat = {};
    for (const k of CARD_CATEGORIES) cat[k] = mean(c.runs.map((r) => Object.keys(r.cards).filter((id) => catOf(id) === k).reduce((a, id) => a + r.cards[id], 0)));
    const cardText = Object.keys(LEVEL_CARDS).map((id) => `${id} ${f(mean(c.runs.map((r) => r.cards[id])), 1)}`).join(', ');
    const uses = c.runs.reduce((a, r) => a + r.diveUses, 0);
    const fall = c.runs.reduce((a, r) => a + r.diveFall, 0);
    const dead = c.runs.filter((r) => r.outcome === '사망');
    const within = (sec) => dead.filter((r) => r.deathAfterDive <= sec).length;
    return [
      `${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name,
      CARD_CATEGORIES.map((k) => `${k} ${f(cat[k], 1)}`).join(' / '), cardText,
      f(uses / c.runs.length, 1), f(uses ? fall / uses : NaN, 1) + ' m',
      dead.length ? `${pct(within(3) / dead.length)} (${within(3)}/${dead.length})` : '없음',
      dead.length ? `${pct(within(5) / dead.length)} (${within(5)}/${dead.length})` : '없음',
      `${c.runs.reduce((a, r) => a + r.diveStuck, 0)}`,
    ];
  });
  table(['등급', '장비', '조작', '판당 카드 범주별 장수', '카드별 장수', '판당 내리꽂기', '평균 낙차', '사용 뒤 3초 안 사망 / 전체 사망', '사용 뒤 5초 안 사망 / 전체 사망', '내리꽂기 착지점에서 끼임(10초 창 안에 착지하고 3 m 안)'], rows);
}

function printGod(configs) {
  console.log('## 2. 무적(god) 진행 속도\n');
  console.log('죽지 않는 상태로 끝까지 돌려 화력과 봇 동선만으로 걸리는 시간을 본다. 드롭 수와 레벨의 기준값이다.\n');
  const rows = configs.map((c) => {
    const t = (d, k) => median(depthVals(c.runs, d, k, true));
    return [
      `${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name,
      `${mmss(t(1, 'tComplete'))} / ${mmss(t(2, 'tComplete'))} / ${mmss(t(3, 'tComplete'))}`,
      mmss(median(c.runs.map((r) => r.runTime))),
      `${f(median(depthVals(c.runs, 1, (x) => x.tBossDead - x.tBossSpawn, true)), 0)} / ${f(median(depthVals(c.runs, 2, (x) => x.tBossDead - x.tBossSpawn, true)), 0)} / ${f(median(depthVals(c.runs, 3, (x) => x.tBossDead - x.tBossSpawn, true)), 0)}`,
      f(mean(c.runs.map((r) => r.threat)), 2),
      f(mean(c.runs.map((r) => r.level)), 1), f(mean(c.runs.map((r) => r.kills)), 0),
      f(mean(c.runs.map((r) => r.drops)), 1), rarityMean(c.runs),
      f(mean(c.runs.map((r) => mean(r.depths.map((d) => d.fluxEarned)))), 0),
      f(mean(c.runs.map((r) => mean(r.depths.map((d) => d.openedPaid)))), 1),
      `${c.runs.filter((r) => r.outcome !== '완주').length}`,
    ];
  });
  table(['등급', '장비', '조작', '깊이 1/2/3 완료 시각', '총 시간', '보스 처치 시간(초) 1/2/3', '끝 C', '끝 레벨', '처치', '드롭 수', '일반/고급/희귀/영웅/전설/세트', '깊이당 섬광', '깊이당 유료 상자', '미완주 판'], rows);
}

function printInfinite(configs) {
  console.log('## 3. 심층 낙하(등급 1 적정 장비)\n');
  console.log(`깊이 상한 ${INF_DEPTH_CAP}. 도달 깊이는 완료한 깊이다.\n`);
  const rows = configs.map((c) => {
    const reach = c.runs.map((r) => r.depthsDone);
    const hist = {};
    for (const v of reach) hist[v] = (hist[v] || 0) + 1;
    const histText = Object.keys(hist).map(Number).sort((a, b) => a - b).map((k) => `깊이 ${k}: ${hist[k]}판`).join(', ');
    const perDepth = [];
    for (const r of c.runs) for (const d of r.depths) if (d.done) perDepth.push(d.tResult);
    return [
      c.dodge.name, f(mean(reach), 1), f(median(reach), 0), `${Math.min(...reach)}~${Math.max(...reach)}`,
      pct(reach.filter((v) => v >= 4).length / reach.length), pct(reach.filter((v) => v >= 6).length / reach.length),
      mmss(median(perDepth)), mmss(median(c.runs.map((r) => r.runTime))), f(mean(c.runs.map((r) => r.level)), 1),
      f(mean(c.runs.map((r) => r.drops)), 0), topKillers(c.runs, 3), histText,
    ];
  });
  table(['조작', '도달 깊이 평균', '중앙값', '범위', '깊이 4 이상', '깊이 6 이상', '깊이당 시간', '판 길이', '종료 레벨', '드롭 수', '막타 상위 3', '분포'], rows);

  console.log('### 3.1 깊이별(완료한 판만)\n');
  const rows2 = [];
  for (const c of configs) {
    const maxD = Math.max(...c.runs.map((r) => r.depthsDone));
    for (let d = 1; d <= maxD; d++) {
      const n = depthVals(c.runs, d, 'tComplete', true).length;
      if (n === 0) continue;
      rows2.push([
        c.dodge.name, `${d}`, `${n}`, mmss(median(depthVals(c.runs, d, 'tResult', true))),
        f(median(depthVals(c.runs, d, (x) => x.tBossDead - x.tBossSpawn, true)), 0) + '초',
        f(median(depthVals(c.runs, d, 'cEnd', true)), 2), f(mean(depthVals(c.runs, d, 'level', true)), 1),
      ]);
    }
  }
  table(['조작', '깊이', '완료 판 수', '소요 시간', '보스 처치 시간', '완료 C', '완료 레벨'], rows2);
}

// 강화 아이템과 장비 줍기, 재료 환산, 신호기, 활공(설계 8장 지표). 개수는 완주 판 평균이고 괄호는 전체 판 평균이다.
// 고철 합계 = 강화 아이템 환산 + 주운 장비를 전부 분해한 값. 이전 기준은 170 x T다.
function printBoosts(configs, label) {
  console.log(`### ${label} 강화 아이템, 장비, 재료, 신호기, 활공(상자 지식 ${KNOW})
`);
  const both = (rs, fn, d = 1) => {
    const clear = rs.filter((r) => r.outcome === '완주');
    return (clear.length ? f(mean(clear.map(fn)), d) : '없음') + ' (' + f(mean(rs.map(fn)), d) + ')';
  };
  const rows = configs.map((c) => {
    const clear = c.runs.filter((r) => r.outcome === '완주');
    const T = c.tier;
    const scrapTotal = clear.length ? mean(clear.map((r) => r.conv.scrap + r.gearScrap)) : NaN;
    const withScan = c.runs.filter((r) => r.scanN > 0);
    return [
      `${T}`, gearLabel(c.gear, T), c.dodge.name, `${clear.length}/${c.runs.length}`,
      both(c.runs, (r) => r.boostTotal),
      [0, 1, 2, 3].map((k) => f(mean((clear.length ? clear : c.runs).map((r) => r.boostTier[k])), 1)).join('/'),
      both(c.runs, (r) => r.gearPicked),
      clear.length ? RARITY_ORDER.map((i) => f(mean(clear.map((r) => r.gearRarity[i])), 1)).join('/') : '없음',
      clear.length ? f(mean(clear.map((r) => r.gearRarity[4] + r.gearRarity[5])), 2) : '없음',
      clear.length ? f(mean(clear.map((r) => r.conv.scrap)), 0) + ' + ' + f(mean(clear.map((r) => r.gearScrap)), 0) + ' = ' + f(scrapTotal, 0) + ' (' + f(scrapTotal / (OLD_SCRAP_PER_RUN * T), 2) + '배)' : '없음',
      clear.length ? f(mean(clear.map((r) => r.conv.dust + r.gearDust)), 1) + ' / ' + f(mean(clear.map((r) => r.conv.shard + r.gearShard)), 1) : '없음',
      pct(c.runs.length ? withScan.length / c.runs.length : NaN) + ' (평균 ' + f(mean(c.runs.map((r) => r.scanN)), 2) + '개)',
      mmss(median(withScan.map((r) => r.scanT))),
      both(c.runs, (r) => r.glideUses), `${c.runs.reduce((a, r) => a + r.glideStuck, 0)}`,
      both(c.runs, (r) => r.opened),
    ];
  });
  table(['등급', '장비', '조작', '완주 판', '강화 아이템 수', '흔함/드묾/전설/특수', '장비 수', '일반/고급/희귀/영웅/전설/세트', '전설+세트', '고철(환산 + 장비 분해 = 합, 이전 대비)', '별가루 / 궤도 핵편(환산 + 분해)', '신호기를 얻은 판(전체)', '신호기 처음 얻은 시각', '활공 횟수', '활공 뒤 끼임(합)', '연 상자 수'], rows);

  // 쌓임 분포: 종류별 평균, 쌓은 종류 수, 가장 많이 쌓은 종류의 비중, 상위 3종 비중
  console.log(`#### ${label}.1 쌓임 분포(종류별 평균 쌓임, 완주 판이 없으면 전체 판)
`);
  const names = D.BOOST_IDS.map((id) => D.BOOSTS[id].name);
  const rows2 = configs.map((c) => {
    const clear = c.runs.filter((r) => r.outcome === '완주');
    const rs = clear.length ? clear : c.runs;
    const kinds = mean(rs.map((r) => D.BOOST_IDS.filter((id) => r.stacks[id] > 0).length));
    const top1 = mean(rs.map((r) => { const v = D.BOOST_IDS.map((id) => r.stacks[id]).sort((a, b) => b - a); return r.boostTotal > 0 ? v[0] / r.boostTotal : 0; }));
    const top3 = mean(rs.map((r) => { const v = D.BOOST_IDS.map((id) => r.stacks[id]).sort((a, b) => b - a); return r.boostTotal > 0 ? (v[0] + v[1] + v[2]) / r.boostTotal : 0; }));
    return [`${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name, f(kinds, 1) + ' / 20', pct(top1), pct(top3), D.BOOST_IDS.map((id, i) => `${names[i]} ${f(mean(rs.map((r) => r.stacks[id])), 1)}`).join(', ')];
  });
  table(['등급', '장비', '조작', '쌓은 종류 수', '최다 종류 비중', '상위 3종 비중', '종류별 평균 쌓임'], rows2);
}

// 수직 지표(수직 설계 7장): 판당 부양구 사용 횟수, 21 m 이상에 머문 시간 비율, 끼인 판 비율
function printVertical(configs, label) {
  console.log(`### ${label} 수직 지표
`);
  const rows = configs.map((c) => [
    `${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name,
    f(mean(c.runs.map((r) => r.padUses)), 1), pct(mean(c.runs.map((r) => r.highShare))),
    pct(c.runs.filter((r) => r.stuckEvents > 0).length / c.runs.length), f(mean(c.runs.map((r) => r.stuckEvents)), 2),
  ]);
  table(['등급', '장비', '조작', '판당 부양구 사용', '21 m 이상 시간 비율', '끼인 판 비율', '판당 끼임 횟수'], rows);
}

// 보스전 진단: 깊이별로 보스가 살아 있던 시간, 보스에게 준 피해(초당, 보스 최대 체력 비율), 받은 피해, 근접 비율
function printBossDiag(configs, label) {
  console.log(`### ${label} 보스전 진단(깊이별, 보스전을 치른 판)
`);
  const rows = [];
  for (const c of configs) {
    for (let d = 1; d <= 3; d++) {
      const recs = c.runs.map((r) => r.depths[d - 1]).filter((x) => x && x.bossTicks > 0);
      if (!recs.length) continue;
      const killed = recs.filter((x) => Number.isFinite(x.tBossDead)).length;
      const sec = (x) => x.bossTicks * SIM_DT;
      const dealt = (x) => (Number.isFinite(x.tBossDead) ? x.bossMaxHp : x.bossMaxHp - x.bossHpLast);
      const src = {};
      let tot = 0;
      for (const x of recs) for (const k of Object.keys(x.bossSrc)) { src[k] = (src[k] || 0) + x.bossSrc[k]; tot += x.bossSrc[k]; }
      const top = Object.keys(src).sort((a, b) => src[b] - src[a]).slice(0, 3).map((k) => `${k} ${pct(src[k] / tot)}`).join(', ') || '없음';
      rows.push([
        `${c.tier}`, gearLabel(c.gear, c.tier), c.dodge.name, `${d}`, `${recs.length}`, `${killed}`,
        f(median(recs.map(sec)), 0) + '초', f(mean(recs.map((x) => dealt(x) / sec(x))), 0), f(mean(recs.map((x) => x.bossMaxHp)), 0),
        pct(mean(recs.map((x) => dealt(x) / x.bossMaxHp))), f(mean(recs.map((x) => x.bossTaken / sec(x))), 1),
        pct(mean(recs.map((x) => x.bossNear / x.bossTicks))), top,
      ]);
    }
  }
  table(['등급', '장비', '조작', '깊이', '보스전 판', '보스 처치', '보스전 시간(중앙값)', '보스에게 초당 피해', '보스 체력', '보스 체력 깎은 비율', '초당 받은 피해', '7 m 안 시간 비율', '받은 피해 출처 상위 3'], rows);
}

// ---------- 실행 ----------
const t0 = Date.now();
console.log(`# 밸런스 실측 결과\n`);
console.log(`src: ${SRC_DIR}`);
console.log(`시드 수 ${SEEDS}, 등급 ${TIER_LIST.join(', ')}, 조작 모사 ${DODGES.map((d) => `${d.name}(예고 ${d.tele}, 근접 ${d.melee})`).join(', ')}, 깊이 시간 상한 ${DEPTH_TIME_CAP}초, 카드 정책 ${PICK}, 상자 지식 ${KNOW}\n`);

const SOLO = PLAYERS.includes(1);

if (SOLO && (!ONLY || ONLY === 'normal')) {
  const configs = [];
  for (const tier of TIER_LIST) {
    const gears = GEARS ? GEARS.split(',') : (tier === 1 ? ['start', 'fit'] : ['start', 'entry', 'plus', 'fit']);
    for (const gear of gears) {
      for (const dodge of DODGES) {
        const c = { tier, gear, dodge, runs: playMany('normal', tier, { gear, dodge }) };
        configs.push(c);
        process.stderr.write(`완료: ${configName(c)} (${((Date.now() - t0) / 1000).toFixed(0)}초)\n`);
      }
    }
  }
  printNormal(configs);
  printVertical(configs, '1.7');
  printDive(configs, '1.8');
  printBoosts(configs, '1.9');
  if (BOSS_DIAG) printBossDiag(configs, '1.10');
}

if (SOLO && (!ONLY || ONLY === 'god')) {
  const configs = [];
  for (const tier of TIER_LIST) {
    for (const gear of tier === 1 ? ['start', 'fit'] : ['fit']) {
      for (const dodge of [PROFILE_DEFS.base, PROFILE_DEFS.novice]) {
        const c = { tier, gear, dodge, runs: playMany('normal', tier, { gear, dodge, god: true }) };
        configs.push(c);
        process.stderr.write(`완료: god ${configName(c)} (${((Date.now() - t0) / 1000).toFixed(0)}초)\n`);
      }
    }
  }
  printGod(configs);
  printVertical(configs, '2.1');
  printDive(configs, '2.2');
  printBoosts(configs, '2.3');
}

if (SOLO && (!ONLY || ONLY === 'inf')) {
  const configs = [];
  for (const dodge of DODGES) {
    const c = { tier: 1, gear: 'fit', dodge, runs: playMany('infinite', 1, { gear: 'fit', dodge, maxDepth: INF_DEPTH_CAP }) };
    configs.push(c);
    process.stderr.write(`완료: 심층 낙하 ${dodge.name} (${((Date.now() - t0) / 1000).toFixed(0)}초)\n`);
  }
  printInfinite(configs);
  printVertical(configs, '3.2');
  printDive(configs, '3.3');
  printBoosts(configs, '3.4');
}

// ---------- 협동(멀티플레이 설계 4.7) ----------
const COOP_CHARS = ['haram', 'noeul', 'garam', 'daon'];
async function coopSection() {
  const { newCoopRun } = await load('sim.js');
  const { syncChests } = await load('coop.js');
  const { usePlayer } = await load('state.js');
  const { createBotState } = AP;
  const { SLOTS } = D;
  const loadoutOf = (charId) => {
    const save = createDefaultSave();
    save.chars.selected = charId;
    if (save.chars.unlocked.indexOf(charId) < 0) save.chars.unlocked.push(charId);
    if (WC) WC.settleClassWeapons(save);
    const equipped = {};
    for (const slot of SLOTS) { const id = save.equipped[slot]; equipped[slot] = id ? save.stash.find((it) => it.id === id) || null : null; }
    return { charId, equipped, autoSalvage: 'off', bot: true };
  };
  const coopPlay = (n, tier, seed) => {
    const chars = [];
    for (let i = 0; i < n; i++) chars.push(CHAR || COOP_CHARS[i % COOP_CHARS.length]);
    const run = newCoopRun('normal', tier, seed, createInputState(), chars.map(loadoutOf));
    if (AP.AUTOPILOT_CONFIG) AP.AUTOPILOT_CONFIG.know = KNOW;
    const bots = chars.map(() => createBotState());
    const flux = new Array(n).fill(0);
    const depths = [];
    for (;;) {
      let steps = 0;
      while (run.outcome === null && steps < DEPTH_TIME_CAP * 60) {
        for (let i = 0; i < n; i++) {
          usePlayer(run, i);
          syncChests(run, i);
          if (!run.player.choice.open) autopilotStep(run, run.player.input, SIM_DT, bots[i]);
        }
        usePlayer(run, 0);
        stepSim(run, SIM_DT);
        for (let k = 0; k < run.fx.count; k++) { const f = run.fx.list[k]; if (f.type === FX.FLUX) flux[f.c] += f.a; }
        clearFx(run);
        run.pendingSettle = false;
        steps++;
      }
      depths.push({ done: run.outcome === 'stageResult', t: steps * SIM_DT });
      if (run.outcome !== 'stageResult' || run.mode.isFinalDepth(run.depth)) break;
      run.outcome = null;
      nextDepth(run);
    }
    const ps = run.players;
    return {
      cleared: depths.length === 3 && depths[2].done, depths,
      downs: ps.reduce((a, p) => a + p.downN, 0), revives: ps.reduce((a, p) => a + p.revives, 0),
      boosts: mean(ps.map((p) => D.BOOST_IDS.reduce((a, id) => a + p.stackN[id], 0))), flux: mean(flux),
      level: mean(ps.map((p) => p.level)),
    };
  };
  const rows = [];
  for (const n of PLAYERS) {
    if (n < 2) continue;
    for (const tier of TIER_LIST) {
      const runs = [];
      const seeds = SEED_LIST !== null ? SEED_LIST : Array.from({ length: SEEDS }, (_, i) => i + 1);
      for (const s of seeds) runs.push(coopPlay(n, tier, s));
      const dt = (d) => median(runs.filter((r) => r.depths[d] && r.depths[d].done).map((r) => r.depths[d].t));
      rows.push([n, tier, pct(mean(runs.map((r) => (r.cleared ? 1 : 0)))), mmss(dt(0)), mmss(dt(1)), mmss(dt(2)),
        f(mean(runs.map((r) => r.downs)), 1), f(mean(runs.map((r) => r.revives)), 1), f(mean(runs.map((r) => r.boosts)), 1),
        f(mean(runs.map((r) => r.flux)), 0), f(mean(runs.map((r) => r.level)), 1)]);
      process.stderr.write(`완료: 협동 ${n}인 등급 ${tier} (${((Date.now() - t0) / 1000).toFixed(0)}초)
`);
    }
  }
  if (rows.length === 0) return;
  console.log(`## 협동

자리마다 봇 하나, 시작 장비, 기본 조작. 인양사 ${CHAR || COOP_CHARS.join(', ')}. 시간은 모의 시간 중앙값, 쓰러짐과 되살리기는 판당 팀 합계, 강화 아이템과 섬광은 한 사람 평균이다.
`);
  table(['인원', '등급', '완주율', '깊이 1 시간', '깊이 2 시간', '깊이 3 시간', '쓰러짐', '되살리기', '강화 아이템', '섬광 획득', '레벨'], rows);
}
if (PLAYERS.some((n) => n > 1)) await coopSection();

console.log(`실행 시간 ${((Date.now() - t0) / 1000).toFixed(0)}초`);
