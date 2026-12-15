// 원정 HUD. 체력, 경험치, 시간, 위협도, 깊이, 보스 체력, 비컨 충전, 방향 표시, 피해 숫자,
// 줍기 이름표, 버튼 대기시간, 안내 글. 브라우저 전용 모듈. 설계 4.27, 기획 10.2와 13.7.
import { el, injectCss, fmt, fmtTime } from './dom.js';
import { vp, toLogicalRect } from './viewport.js';
import { BAG_SIZE, LEVEL_CAP, DMG_NUMBER_CAP, FX, DMG_STYLE, BEACON, PHASE, FLOOR_H, BEACON_HINT_TIME, BEACON_MARK_NEAR, CHEST_MARK_NEAR, SCANNER_RANGE, INTERACTABLE_COUNT } from './constants.js';
import { RARITIES, RARITY, LEGENDARIES, SETS, BOSSES, THREAT_LABELS, SLOT_INFO, BOOSTS, BOOST_IDS, BOOST_ORDER } from './data.js';
import { boostIconArt, createItemIcon, itemIconArt, setItemIconArt, setIconBlade } from './item_icons.js';
import { boostText } from './ui_item.js';
import { itemName } from './items.js';
import { heightAt, fieldAt, FIELD } from './terrain.js';
import { CHARACTERS, DEFAULT_CHARACTER } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';

const STACK_IDS = BOOST_IDS;   // 쌓임 줄이 읽는 강화 아이템 id 20개

const MARKER_CAP = INTERACTABLE_COUNT + 1;   // 방향 표시 요소 풀(비컨 1 + 상호작용 물체 전부)
const TAG_CAP = 4;              // 줍기 이름표 풀
// 표식 규칙(무기 스킬 설계 3.2~3.4). 신호기 없이는 비컨 표식이 조건부이고, 상자는 15 m 안 가격표뿐이다.
const BEACON_NEAR2 = BEACON_MARK_NEAR * BEACON_MARK_NEAR;
const CHEST_NEAR2 = CHEST_MARK_NEAR * CHEST_MARK_NEAR;
const SCANNER_RANGE2 = SCANNER_RANGE * SCANNER_RANGE;
const TAG_NEAR_MAX = 4;         // 가격표(15 m 안, 화면 안) 최대 개수
const MARKER_FAR_SCAN1 = 4;     // 화면 밖(가장자리) 표식 최대 개수: 신호기 1
const MARKER_FAR_SCAN2 = 6;     // 신호기 2 이상이나 전망대
// 표식 종류: 0 비컨, 1 상자(가격 없음), 2 상자(가격과 거리), 3 가격표(가격만), 4 봉인함, 5 수리 기둥(가격과 거리)
const MK_BEACON = 0;
const MK_CHEST = 1;
const MK_PRICED = 2;
const MK_TAG = 3;
const MK_SEALED = 4;
const MK_REPAIR = 5;
const MK_HH = 12;               // 방향 표시 높이의 절반(px)
const MK_BASE_W = 44;           // 표시 너비 어림: 안쪽 여백, 테두리, 아이콘, 간격
const MK_CHAR_W = 8;            // 글자 하나당 너비 어림(한글 12px 글꼴 기준)
// 쌓임 줄(무기 스킬 설계 1.9). 칩 12칸, 넘으면 마지막 칸에 +n. 순서: 보조 무장 4, 전설, 드묾, 흔함, 신호기.
const CHIP_CAP = 12;
const CHIP_ORDER = BOOST_ORDER;
const OB_BUTTONS = Object.freeze(['skillA', 'skillB', 'skillC', 'dash', 'jump', 'interact']);
const OB_CAP = 10;              // 버튼 6 + 안내 글 3 + 여유
const OB_PAD = 2;               // 버튼 주변 여백(px)
const DMG_LIFE = 800;           // 피해 숫자 수명(ms)
const DMG_RISE = 46;            // 피해 숫자가 떠오르는 높이(px)
const READY_MS = 900;           // 대기가 끝났을 때 버튼이 반짝이는 시간
const TAG_MS = 2000;
const TAG_MS_TOP = 3000;        // 전설과 세트
const TOAST_MS = 1600;
const LEGEND_TOAST_MS = 2000;   // 전설 강화 아이템 알림
const GEAR_TOAST_MS = 1500;     // 장비 확보 알림
const LEVELUP_MS = 1800;
const HINT_MS = 6000;
const HINT_MS_LONG = 9000;      // 줄이 여럿인 조작 안내
const HINTS = Object.freeze({
  chest: '상자 앞에서 상호작용 버튼을 누르면 섬광을 내고 연다.',
  beacon: '비컨 주변의 원 안에 있으면 충전된다. 충전을 마치고 보스를 쓰러뜨리면 스테이지가 끝난다.',
  fxDown: '화면이 느려서 화려함을 한 단계 낮췄다. 설정에서 바꿀 수 있다.',
});

// 하람의 스킬 안내(기본 스킬 표 data.js에는 설명이 없다)
const HARAM_SKILL_HINT = Object.freeze({
  shatter: '조준한 적에게 폭발탄을 쏜다.',
  orbital: '조준한 곳에 빛기둥을 내려꽂고 적을 기절시킨다.',
  dive: '조준한 곳으로 뛰어들어 충격파를 낸다. 높은 곳에서 쓸수록 세다.',
});
const AIR_JUMP_HINT = '공중 점프: 공중에서 점프를 누르면 한 번 더 뛴다.';
const GLIDE_HINT = '공중에서 점프를 한 번 더 누르면 활공한다. 천천히 내려오며 멀리 날아간다.';

// 전투 시작 조작 안내. 지금 쓰는 스킬 칸 3개(skills, 없으면 인양사 표)를 스킬 표에서 읽어 이름과 설명을 줄마다 쓴다.
// 변형 스킬(전용 세트 4부위)은 이름 뒤에 "(세트)"를 붙인다.
// airJump가 참이면(허공 발판을 낀 원정) 공중 기술 설명 앞에 공중 점프 줄을 더한다(SET_SKILL_DESIGN 1.6)
export function controlsHint(charId, skills, airJump, dashId, airId) {
  const ch = CHARACTERS[charId] || CHARACTERS[DEFAULT_CHARACTER];
  const lines = ['왼쪽을 드래그하면 이동하고, 오른쪽을 드래그하면 시점을 돌린다. 가까운 적은 자동으로 조준한다.'];
  for (const id of skills || ch.skills) {
    const d = SKILL_DEFS[id];
    lines.push(d.name + (d.base ? '(세트)' : '') + ': ' + (d.desc || HARAM_SKILL_HINT[id] || ''));
  }
  const air = SKILL_DEFS[airId || ch.air];
  if (airJump && ch.air !== 'double') lines.push(AIR_JUMP_HINT);
  lines.push(ch.air === 'glide' && !air.base || !air.desc ? GLIDE_HINT : air.name + ': ' + air.desc);
  return lines.join('\n');
}

const CSS = `
.fp-hud{position:absolute;inset:0;pointer-events:none;user-select:none;-webkit-user-select:none;color:#fff;font:600 14px/1.25 system-ui,sans-serif;text-shadow:0 1px 3px rgba(0,0,0,.9);overflow:hidden}
.fp-hud[hidden],.fp-hud [hidden]{display:none!important}
.fp-hud-probe{position:absolute;left:0;top:0;width:0;height:0;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
.fp-hud-vig{position:absolute;inset:0;box-shadow:inset 0 0 70px 18px rgba(255,30,30,.65);opacity:0;display:none}
.fp-hud-vig.fp-low{display:block;animation:fp-hud-blink .9s ease-in-out infinite}
@keyframes fp-hud-blink{0%,100%{opacity:.15}50%{opacity:1}}
.fp-hud-tl{position:absolute;left:calc(8px + env(safe-area-inset-left));top:calc(8px + env(safe-area-inset-top));width:min(46vw,210px)}
.fp-hud-row{display:flex;align-items:center;gap:6px}
.fp-hud-lv{flex:none;min-width:34px;font-size:13px}
.fp-hud-bar{position:relative;flex:1;height:18px;border-radius:8px;background:rgba(20,22,29,.72);border:1px solid #3A3F4D;overflow:hidden}
.fp-hud-bar.fp-thin{height:6px;border-radius:3px;margin-top:4px}
.fp-hud-fill{position:absolute;inset:0;transform-origin:0 50%;transform:scaleX(1);background:#e5484d}
.fp-hud-fill.fp-xp{background:#4aa3ff}
.fp-hud-fill.fp-boss{background:#c14bff}
.fp-hud-fill.fp-beacon{background:#2ee6c8}
.fp-hud-hptext{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:13px}
.fp-hud-tr{position:absolute;right:calc(64px + env(safe-area-inset-right));top:calc(8px + env(safe-area-inset-top));text-align:right;font-size:13px}
.fp-hud-flux{color:#FF9A2E}
.fp-hud-mid{position:absolute;left:50%;transform:translateX(-50%);top:calc(46px + env(safe-area-inset-top));width:min(92vw,340px);display:flex;flex-direction:column;align-items:center;gap:3px}
.fp-hud-info{display:flex;gap:10px;align-items:baseline;white-space:nowrap;font-size:15px}
.fp-hud-time{color:#FF9A2E}
.fp-hud-threat{color:#fff}
.fp-hud-depth{color:#fff}
.fp-hud-boss{width:100%;text-align:center;font-size:12px}
.fp-hud-boss .fp-hud-bar{margin-top:2px;height:10px}
.fp-hud-charge{width:min(60vw,220px);text-align:center;font-size:12px}
.fp-hud-charge .fp-hud-bar{margin-top:2px;height:8px}
.fp-hud.fp-land .fp-hud-tl{width:min(30vw,190px)}
.fp-hud.fp-land .fp-hud-mid{top:calc(8px + env(safe-area-inset-top))}
.fp-hud-stk{position:absolute;left:calc(8px + env(safe-area-inset-left));top:calc(150px + env(safe-area-inset-top));display:flex;flex-wrap:wrap;gap:4px;width:min(308px,calc(100vw - 16px));pointer-events:none}
.fp-hud.fp-land .fp-hud-stk{top:calc(44px + env(safe-area-inset-top));width:min(308px,calc(50vw - 178px))}
.fp-hud-chip{position:relative;flex:none;width:26px;height:26px;box-sizing:border-box;border-radius:6px;background:rgba(20,22,29,.82);border:2px solid var(--c,#fff);color:var(--c,#fff);font:800 11px/18px system-ui,sans-serif;text-align:center;text-shadow:none;pointer-events:none}
.fp-hud-chip-icon{display:block;width:100%;height:100%}
.fp-hud-item-icon{width:22px;height:22px;vertical-align:middle;margin-right:4px}
.fp-hud-toast .fp-hud-item-icon{box-sizing:border-box;width:26px;height:26px;border:2px solid var(--c,#fff);border-radius:6px;background:#101a32}
.fp-hud-chn{position:absolute;right:-3px;bottom:-5px;font:800 10px/1 system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000,0 0 3px #000}
.fp-hud-chip.fp-pop{animation:fp-chip-pop .3s ease-out}
@keyframes fp-chip-pop{0%{transform:scale(1.4)}100%{transform:scale(1)}}
@media (prefers-reduced-motion:reduce){.fp-hud-chip.fp-pop{animation:none}}
.fp-hud-mk{position:absolute;left:0;top:0;display:flex;align-items:center;gap:4px;padding:2px 8px;border-radius:12px;background:rgba(20,22,29,.72);border:1px solid #3A3F4D;font-size:12px;white-space:nowrap;will-change:transform}
.fp-hud-mk.fp-beacon{color:#2ee6c8;border-color:#2ee6c8;z-index:2}
.fp-hud-mk.fp-chest{color:#ffd84d;border-color:#ffd84d}
.fp-hud-mk.fp-chest.fp-unaff{color:#b8bcc4;border-color:#e5484d}
.fp-hud-ic{display:inline-block;width:14px;text-align:center}
.fp-hud-ic:empty{display:none}
.fp-hud-dn{position:absolute;left:0;top:0;font-weight:800;font-size:16px;white-space:nowrap;will-change:transform;-webkit-text-stroke:3px rgba(10,12,18,.9);paint-order:stroke fill}
.fp-hud-dn.fp-s0{color:#fff}
.fp-hud-dn.fp-s1{color:#FFE66D;font-size:22px}
.fp-hud-dn.fp-s2{color:#4de8d0}
.fp-hud-dn.fp-s3{color:#ff7070}
.fp-hud-tags{position:absolute;left:calc(8px + env(safe-area-inset-left));top:44%;display:flex;flex-direction:column;gap:4px;align-items:flex-start;max-width:56vw}
.fp-hud-tag{padding:3px 10px;border-radius:8px;background:rgba(20,22,29,.78);border-left:4px solid #fff;font-size:13px}
.fp-hud-banner{position:absolute;z-index:4;left:50%;transform:translateX(-50%);width:min(86vw,420px);text-align:center}
.fp-hud-hint{top:auto;bottom:10%;width:auto;max-width:46%;padding:6px 10px;border-radius:10px;background:rgba(10,14,24,.55);border:1px solid #3A3F4D;font-size:12px;font-weight:500;white-space:pre-line}
.fp-hud-toast{top:34%;font-size:15px}
.fp-hud-lvup{top:30%;font-size:22px;font-weight:800;color:#ffe14d}
.fp-hud.fp-land .fp-hud-hint{top:auto;bottom:10%}
.fp-hud.fp-land .fp-hud-toast{top:34%}
.fp-hud.fp-land .fp-hud-lvup{top:28%}
.fp-hud.fp-land .fp-hud-tags{top:42%}
.fp-in-btn.fp-unaff{opacity:.55;color:#ff9a9a}
.fp-in-btn.fp-high{border-color:#ffb347;box-shadow:0 0 0 3px rgba(255,179,71,.55),0 0 16px 5px rgba(255,179,71,.8)}
.fp-in-btn.fp-pad{border-color:#7df9ff;background:rgba(40,120,140,.7);animation:fp-pad .8s ease-in-out infinite}
@keyframes fp-pad{0%,100%{box-shadow:0 0 0 2px rgba(125,249,255,.55),0 0 8px 2px rgba(125,249,255,.5)}50%{box-shadow:0 0 0 6px rgba(125,249,255,.25),0 0 18px 6px rgba(125,249,255,.85)}}
@media (prefers-reduced-motion:reduce){.fp-in-btn.fp-pad{animation:none;box-shadow:0 0 0 4px rgba(125,249,255,.8)}}
.fp-cd{position:absolute;inset:0;z-index:2;border-radius:inherit;pointer-events:none;display:flex;align-items:center;justify-content:center;font:800 26px/1 system-ui,sans-serif;text-shadow:0 0 4px #000,0 1px 3px #000;background:conic-gradient(transparent 0 var(--fp-p,0deg),rgba(0,0,0,.72) var(--fp-p,0deg) 360deg)}
.fp-chg{position:absolute;left:-4px;top:-4px;z-index:3;min-width:22px;height:22px;box-sizing:border-box;padding:0 5px;border-radius:11px;background:#ffb347;color:#1a1206;border:2px solid #fff;font:800 13px/18px system-ui,sans-serif;text-align:center;text-shadow:none;pointer-events:none}
`;

// 비컨 안내 글. 값이 바뀔 때만 쓰므로 한 번 만들어 둔다.
const BEACON_TEXT_ARMING = '비컨 가동 중';
const BEACON_TEXT_DONE = '비컨으로 돌아가 상호작용을 누르세요';

const LV_TEXT = [];
for (let i = 0; i <= LEVEL_CAP; i++) LV_TEXT.push('레벨 업 Lv' + i);
// 대기시간 덮개를 붙일 버튼과 스킬 id. 스킬 칸은 캐릭터 표의 순서를 따른다.
// 버튼 이름과 스킬 id 짝. 인양사나 지금 쓰는 스킬 칸(p.skills)이 바뀌면 setHudChar가 스킬 id를 바꿔 끼운다.
const KIT = CHARACTERS[DEFAULT_CHARACTER].skills;
const CD_BUTTONS = [['skillA', KIT[0]], ['skillB', KIT[1]], ['dash', 'dash'], ['skillC', KIT[2]], ['jump', 'glide']];
const DIVE_BTN = 3;             // CD_BUTTONS에서 내리꽂기 버튼 번호(하람의 C칸)
const CHG_BTNS = [0, 2];        // 충전 수를 보이는 버튼 번호(A칸과 이동기)
let HUD_CHAR = DEFAULT_CHARACTER;   // 강화 아이템 이름과 그림을 인양사 계열 판으로 읽는 데 쓴다
let HUD_BLADE = false;
function setHudChar(id, skills) {
  const ch = CHARACTERS[id];
  const sk = skills || ch.skills;
  HUD_CHAR = id;
  HUD_BLADE = ch.weaponClass === 'blade';
  setIconBlade(HUD_BLADE);
  CD_BUTTONS[0][1] = sk[0];
  CD_BUTTONS[1][1] = sk[1];
  CD_BUTTONS[2][1] = ch.dash;
  CD_BUTTONS[3][1] = sk[2];
  CD_BUTTONS[4][1] = ch.air;
}

function itemLabel(item) {
  if (!item) return '장비';
  if (item.relic) return boostText(item.relic, HUD_CHAR).name;   // 강화 아이템(칼 계열은 보조 무장을 칼 판 이름으로)
  if (item.rarity === RARITY.LEGENDARY && item.uniqueId && LEGENDARIES[item.uniqueId]) return itemName(item);
  if (item.rarity === RARITY.SET && item.setId && SETS[item.setId] && SETS[item.setId].pieces[item.slot]) return itemName(item);
  const r = RARITIES[item.rarity] || RARITIES[0];
  return r.name + ' ' + itemName(item);
}

function dmgText(v) {
  if (v >= 100000000) return (v / 100000000).toFixed(1) + '억';
  if (v >= 10000) return (v / 10000).toFixed(1) + '만';
  return fmt(v);
}

function scaleText(v) {
  return 'scaleX(' + v + ')';
}

function moveText(x, y) {
  return 'translate(calc(' + x + 'px - 50%),calc(' + y + 'px - 50%))'; // 요소 중심을 좌표에 맞춘다
}

export function markerLabel(kind, dist, cost) {
  if (kind === MK_BEACON) return '비컨 ' + dist + 'm';
  if (kind === MK_TAG) return '◆ ' + cost;
  if (kind === MK_PRICED) return '◆ ' + cost + ' ' + dist + 'm';
  if (kind === MK_SEALED) return '봉인함 ' + dist + 'm';
  if (kind === MK_REPAIR) return '수리 ' + cost + ' ' + dist + 'm';
  return '상자 ' + dist + 'm';
}

function promptText(label, cost) {
  return cost > 0 ? label + ' ' + cost : label;
}

export function createHud(root, inputCtl, engine) {
  injectCss('fp-hud-css', CSS);

  const wrap = el('div', 'fp-hud');
  const probe = el('div', 'fp-hud-probe');
  const vig = el('div', 'fp-hud-vig');

  // 위 왼쪽: 레벨, 체력, 경험치
  const tl = el('div', 'fp-hud-tl');
  const rowHp = el('div', 'fp-hud-row');
  const lvText = el('span', 'fp-hud-lv', 'Lv1');
  const hpBar = el('div', 'fp-hud-bar');
  const hpFill = el('div', 'fp-hud-fill');
  const hpText = el('div', 'fp-hud-hptext', '');
  hpBar.appendChild(hpFill);
  hpBar.appendChild(hpText);
  rowHp.appendChild(lvText);
  rowHp.appendChild(hpBar);
  const xpBar = el('div', 'fp-hud-bar fp-thin');
  const xpFill = el('div', 'fp-hud-fill fp-xp');
  xpBar.appendChild(xpFill);
  tl.appendChild(rowHp);
  tl.appendChild(xpBar);

  // 위 오른쪽(일시정지 버튼 왼쪽): 섬광, 가방
  const tr = el('div', 'fp-hud-tr');
  const fluxText = el('div', 'fp-hud-flux', '');
  const bagText = el('div', 'fp-hud-bag', '');
  tr.appendChild(fluxText);
  tr.appendChild(bagText);

  // 위 가운데: 시간, 위협도, 깊이, 보스, 비컨 충전
  const mid = el('div', 'fp-hud-mid');
  const info = el('div', 'fp-hud-info');
  const timeText = el('span', 'fp-hud-time', '00:00');
  const threatText = el('span', 'fp-hud-threat', '');
  const depthText = el('span', 'fp-hud-depth', '');
  info.appendChild(timeText);
  info.appendChild(threatText);
  info.appendChild(depthText);
  const bossBox = el('div', 'fp-hud-boss');
  const bossName = el('div', '', '');
  const bossBar = el('div', 'fp-hud-bar');
  const bossFill = el('div', 'fp-hud-fill fp-boss');
  bossBar.appendChild(bossFill);
  bossBox.appendChild(bossName);
  bossBox.appendChild(bossBar);
  const chargeBox = el('div', 'fp-hud-charge');
  const chargeText = el('div', '', '');
  const chargeBar = el('div', 'fp-hud-bar');
  const chargeFill = el('div', 'fp-hud-fill fp-beacon');
  chargeBar.appendChild(chargeFill);
  chargeBox.appendChild(chargeText);
  chargeBox.appendChild(chargeBar);
  mid.appendChild(info);
  mid.appendChild(bossBox);
  mid.appendChild(chargeBox);

  // 가운데 글: 안내, 알림, 레벨업
  const hintBox = el('div', 'fp-hud-banner fp-hud-hint', '');
  const toastBox = el('div', 'fp-hud-banner fp-hud-toast', '');
  const toastIcon = createItemIcon('', 'fp-hud-item-icon');
  const toastLabel = el('span', '');
  toastBox.appendChild(toastIcon);
  toastBox.appendChild(toastLabel);
  const lvupBox = el('div', 'fp-hud-banner fp-hud-lvup', '');
  const tagBox = el('div', 'fp-hud-tags');
  const stkBox = el('div', 'fp-hud-stk');
  const banners = [hintBox, toastBox, lvupBox];

  wrap.appendChild(probe);
  wrap.appendChild(vig);
  wrap.appendChild(tl);
  wrap.appendChild(tr);
  wrap.appendChild(mid);
  wrap.appendChild(hintBox);
  wrap.appendChild(toastBox);
  wrap.appendChild(lvupBox);
  wrap.appendChild(tagBox);
  wrap.appendChild(stkBox);

  // 방향 표시 풀
  const mkEl = new Array(MARKER_CAP);
  const mkIcon = new Array(MARKER_CAP);
  const mkLabel = new Array(MARKER_CAP);
  const mkX = new Array(MARKER_CAP);
  const mkY = new Array(MARKER_CAP);
  const mkRot = new Array(MARKER_CAP);
  const mkDist = new Array(MARKER_CAP);
  const mkKind = new Array(MARKER_CAP);
  const mkArrow = new Array(MARKER_CAP);
  for (let i = 0; i < MARKER_CAP; i++) {
    const m = el('div', 'fp-hud-mk');
    const ic = el('span', 'fp-hud-ic', '');
    const lb = el('span', '', '');
    m.appendChild(ic);
    m.appendChild(lb);
    m.hidden = true;
    wrap.appendChild(m);
    mkEl[i] = m; mkIcon[i] = ic; mkLabel[i] = lb;
    mkX[i] = -1; mkY[i] = -1; mkRot[i] = 0; mkDist[i] = -1; mkKind[i] = -1; mkArrow[i] = -1;
  }
  // 방향 표시 자리 계산 작업 배열(프레임마다 새로 만들지 않는다)
  const mkNK = new Array(MARKER_CAP);      // 이번 프레임 종류
  const mkND = new Array(MARKER_CAP);      // 이번 프레임 글자 값(거리 m + 1000 x 가격)
  const mkNA = new Array(MARKER_CAP);      // 이번 프레임 살 수 있는가(1, 0)
  const mkNF = new Array(MARKER_CAP);      // 신호기나 전망대로 켜진 표식인가(1이면 화면 밖에서도 그린다)
  const mkD2 = new Array(MARKER_CAP);      // 거리 제곱(정렬용)
  const mkNX = new Array(MARKER_CAP);
  const mkNY = new Array(MARKER_CAP);
  const mkNDeg = new Array(MARKER_CAP);
  const mkHW = new Array(MARKER_CAP);      // 너비의 절반 어림값
  const mkSide = new Array(MARKER_CAP);    // 0 안쪽(위로 비킴), 1 좌우 가장자리(세로로), 2 위아래 가장자리(가로로)
  const mkClamped = new Array(MARKER_CAP);
  const mkOn = new Array(MARKER_CAP);
  const mkDir = new Array(MARKER_CAP);     // 직전 프레임에 비킨 방향(+1, -1, 0은 없음)
  const mkOrd = new Array(MARKER_CAP);
  const mkPlaced = new Array(MARKER_CAP);
  for (let i = 0; i < MARKER_CAP; i++) {
    mkNA[i] = 1; mkNF[i] = 0;
    mkNK[i] = 0; mkND[i] = 0; mkD2[i] = 0; mkNX[i] = 0; mkNY[i] = 0; mkNDeg[i] = 0; mkHW[i] = 30;
    mkSide[i] = 0; mkClamped[i] = 0; mkOn[i] = 0; mkDir[i] = 0; mkOrd[i] = 0; mkPlaced[i] = 0;
  }
  let mkPn = 0;
  let hitX = 0;
  let hitY = 0;
  let hitW = 0;
  let hitH = 0;
  let slX = 0;
  let slY = 0;
  // 오른쪽 아래 버튼 묶음 장애물(중심과 반쪽 크기). 크기가 바뀔 때만 잰다.
  const obX = new Array(OB_CAP);
  const obY = new Array(OB_CAP);
  const obHW = new Array(OB_CAP);
  const obHH = new Array(OB_CAP);
  for (let i = 0; i < OB_CAP; i++) { obX[i] = 0; obY[i] = 0; obHW[i] = 0; obHH[i] = 0; }
  let obN = 0;
  let obDirty = true;

  // 피해 숫자 풀
  const dnEl = new Array(DMG_NUMBER_CAP);
  const dnOn = new Array(DMG_NUMBER_CAP);
  const dnT0 = new Array(DMG_NUMBER_CAP);
  const dnWX = new Array(DMG_NUMBER_CAP);
  const dnWY = new Array(DMG_NUMBER_CAP);
  const dnWZ = new Array(DMG_NUMBER_CAP);
  const dnX = new Array(DMG_NUMBER_CAP);
  const dnY = new Array(DMG_NUMBER_CAP);
  const dnOp = new Array(DMG_NUMBER_CAP);
  for (let i = 0; i < DMG_NUMBER_CAP; i++) {
    const d = el('div', 'fp-hud-dn fp-s0', '');
    d.hidden = true;
    wrap.appendChild(d);
    dnEl[i] = d; dnOn[i] = false; dnT0[i] = 0; dnWX[i] = 0; dnWY[i] = 0; dnWZ[i] = 0;
    dnX[i] = -9999; dnY[i] = -9999; dnOp[i] = -1;
  }

  // 줍기 이름표 풀
  const tagEl = new Array(TAG_CAP);
  const tagIcon = new Array(TAG_CAP);
  const tagLabel = new Array(TAG_CAP);
  const tagEnd = new Array(TAG_CAP);
  for (let i = 0; i < TAG_CAP; i++) {
    const t = el('div', 'fp-hud-tag', '');
    tagIcon[i] = createItemIcon('', 'fp-hud-item-icon');
    tagLabel[i] = el('span', '');
    t.appendChild(tagIcon[i]);
    t.appendChild(tagLabel[i]);
    t.hidden = true;
    tagBox.appendChild(t);
    tagEl[i] = t; tagEnd[i] = 0;
  }
  let tagNext = 0;

  // 쌓임 줄 칩 풀. 줄 내용은 쌓임이 바뀔 때만 다시 쓴다.
  const chipEl = new Array(CHIP_CAP);
  const chipIcon = new Array(CHIP_CAP);
  const chipPlus = new Array(CHIP_CAP);
  const chipNum = new Array(CHIP_CAP);
  const chipKey = new Array(CHIP_CAP);
  const chipVal = new Array(CHIP_CAP);
  for (let i = 0; i < CHIP_CAP; i++) {
    const c = el('div', 'fp-hud-chip', '');
    const g = createItemIcon('', 'fp-hud-chip-icon');
    const plus = el('span', '', '+');
    plus.hidden = true;
    const n = el('span', 'fp-hud-chn', '');
    c.appendChild(g);
    c.appendChild(plus);
    c.appendChild(n);
    c.hidden = true;
    stkBox.appendChild(c);
    chipEl[i] = c; chipIcon[i] = g; chipPlus[i] = plus; chipNum[i] = n; chipKey[i] = ''; chipVal[i] = -1;
  }
  stkBox.hidden = true;
  // 직전에 그린 쌓임. 하나라도 다르면 줄을 다시 쓴다. 칩 목록 작업 배열은 같은 길이로 고정한다.
  const stkLast = new Array(STACK_IDS.length);
  for (let i = 0; i < STACK_IDS.length; i++) stkLast[i] = -1;
  const stkPrev = {};   // 칩 키별 직전 숫자(올랐는지 알아 커졌다 돌아오게 한다)
  const entKey = new Array(32);
  const entVal = new Array(32);   // 숫자. -1이면 숫자를 쓰지 않는다
  for (let i = 0; i < 32; i++) { entKey[i] = ''; entVal[i] = -1; }

  // 버튼 대기시간 덮개
  const cdOverlay = new Array(CD_BUTTONS.length);
  const cdLast = new Array(CD_BUTTONS.length);
  const cdCount = new Array(CD_BUTTONS.length);
  const cdBtn = new Array(CD_BUTTONS.length);
  const cdReadyEnd = new Array(CD_BUTTONS.length);
  for (let i = 0; i < CD_BUTTONS.length; i++) {
    const ov = el('div', 'fp-cd', '');
    ov.hidden = true;
    const btn = inputCtl && inputCtl.buttons ? inputCtl.buttons[CD_BUTTONS[i][0]] : null;
    if (btn) btn.appendChild(ov);
    cdOverlay[i] = ov; cdLast[i] = -1; cdCount[i] = -1; cdBtn[i] = btn; cdReadyEnd[i] = 0;
  }
  // 충전 수(최대 충전이 2 이상일 때만 보인다). A칸과 이동기에 하나씩.
  const chgBadge = new Array(CHG_BTNS.length);
  const lastChg = new Array(CHG_BTNS.length);
  const lastChgMax = new Array(CHG_BTNS.length);
  for (let i = 0; i < CHG_BTNS.length; i++) {
    chgBadge[i] = el('div', 'fp-chg', '');
    chgBadge[i].hidden = true;
    if (cdBtn[CHG_BTNS[i]]) cdBtn[CHG_BTNS[i]].appendChild(chgBadge[i]);
    lastChg[i] = -1;
    lastChgMax[i] = -1;
  }
  let hudChar = DEFAULT_CHARACTER;

  root.appendChild(wrap);

  // 마지막으로 쓴 값. 같으면 DOM을 건드리지 않는다.
  let visible = true;
  let lastHp = -1;
  let lastHpMax = -1;
  let lastHpScale = -1;
  let lastLv = -1;
  let lastXp = -1;
  let lastFlux = -1;
  let lastBag = -1;
  let lastTime = -1;
  let lastThreat = -1;
  let lastDepth = -1;
  let lastBossScale = -1;
  let lastBossKey = null;
  let bossShown = false;
  let lastCharge = -1;
  let chargeShown = false;
  let lastChargeMode = -1;
  let lowOn = false;
  let promptShown = false;
  let lastPromptLabel = null;
  let lastPromptCost = -1;
  let lastAffordable = true;
  let diveGlow = false;           // 내리꽂기 버튼이 높이 강조 중인가
  let padGlow = false;            // 점프 버튼이 부양구 강조 중인가
  let airGlow = false;            // 점프 버튼이 활공 버튼으로 보이는가
  let ajumpGlow = false;          // 점프 버튼이 공중 점프 버튼으로 보이는가(허공 발판)
  let ajumpN = -1;                // 점 2개로 보이는 남은 공중 점프 횟수(-1이면 점을 숨긴다)
  let hintEnd = 0;
  let hintLeft = 0;               // 카드 화면 때문에 숨긴 도움말의 남은 시간(ms). 0이면 숨기지 않았다
  let toastEnd = 0;
  let lvupEnd = 0;
  let width = 1;
  let height = 1;
  let insT = 0;
  let insR = 0;
  let insB = 0;
  let insL = 0;
  let landscape = false;
  const scr = { sx: 0, sy: 0, behind: false };
  const mkPos = { x: 0, y: 0, clamped: false, side: 0, deg: 0, l: 0, r: 0, t: 0, b: 0 };

  bossBox.hidden = true;
  chargeBox.hidden = true;
  hintBox.hidden = true;
  toastBox.hidden = true;
  lvupBox.hidden = true;

  function readInsets() {
    width = Math.max(1, root.clientWidth || window.innerWidth);    // 논리 크기(돌려 그려도 같다)
    height = Math.max(1, root.clientHeight || window.innerHeight);
    const cs = getComputedStyle(probe);
    insT = parseFloat(cs.paddingTop) || 0;
    insR = parseFloat(cs.paddingRight) || 0;
    insB = parseFloat(cs.paddingBottom) || 0;
    insL = parseFloat(cs.paddingLeft) || 0;
    obDirty = true;
  }
  readInsets();
  if (engine && engine.onResize) engine.onResize(readInsets);

  // 값이 바뀐 순간에만 불리는 쓰기 도우미(문자열을 만들어도 프레임마다가 아니다)
  function writeHp(hp, max) {
    hpText.textContent = fmt(hp) + ' / ' + fmt(max);
  }
  function writeScale(node, v) {
    node.style.transform = scaleText(v);
  }
  function writeLv(lv) {
    lvText.textContent = 'Lv' + lv;
  }
  function writeFlux(v) {
    fluxText.textContent = '섬광 ' + fmt(v);
  }
  function writeBag(n) {
    bagText.textContent = '가방 ' + n + '/' + BAG_SIZE;
  }
  function writeDepth(d) {
    depthText.textContent = '깊이 ' + d;
  }
  function writeCharge(pct) {
    chargeText.textContent = '비컨 충전 ' + pct + '%';
  }
  function writeCd(i, deg, secs) {
    cdOverlay[i].style.setProperty('--fp-p', deg + 'deg');
    if (secs !== cdCount[i]) {
      cdCount[i] = secs;
      cdOverlay[i].textContent = secs > 0 ? String(secs) : '';
    }
  }
  function writeChg(i, n, max) {
    chgBadge[i].hidden = max <= 1;
    chgBadge[i].textContent = String(n);
  }
  function setCool(i, on) {
    if (cdBtn[i]) cdBtn[i].classList.toggle('fp-cool', on);
  }
  function setReady(i, on) {
    if (!cdBtn[i]) return;
    if (on) { cdBtn[i].classList.remove('fp-ready'); void cdBtn[i].offsetWidth; } // 애니메이션을 처음부터 다시 돌린다
    cdBtn[i].classList.toggle('fp-ready', on);
  }
  function writePrompt(label, cost) {
    inputCtl.buttons.interact.firstChild.textContent = promptText(label, cost);
  }
  function writeMarker(i, kind, key) {
    mkLabel[i].textContent = markerLabel(kind, key % 1000, (key / 1000) | 0);
  }
  // key는 종류 x 2 + 살 수 있는지(가격이 있는 상자만 뜻이 있다)
  function setMarkerKind(i, key) {
    const kind = key >> 1;
    mkEl[i].className = kind === MK_BEACON ? 'fp-hud-mk fp-beacon' : ((key & 1) === 0 ? 'fp-hud-mk fp-chest fp-unaff' : 'fp-hud-mk fp-chest');
  }
  // mode 1은 화살표, 0은 화면 안 표시, 2는 아이콘 없음(가격표는 글자의 ◆가 아이콘이다)
  function setMarkerIcon(i, mode) {
    mkIcon[i].textContent = mode === 1 ? '▶' : (mode === 2 ? '' : '◇');
  }
  function writeMarkerPos(i, x, y) {
    mkEl[i].style.transform = moveText(x, y);
  }
  function writeMarkerRot(i, deg) {
    mkIcon[i].style.transform = 'rotate(' + deg + 'deg)';
  }
  function writeDn(i, text, style) {
    const d = dnEl[i];
    d.textContent = text;
    d.className = 'fp-hud-dn fp-s' + style;
    d.hidden = false;
  }
  function writeDnPos(i, x, y) {
    dnEl[i].style.transform = moveText(x, y);
  }
  function writeDnOpacity(i, op) {
    dnEl[i].style.opacity = String(op / 10);
  }
  function writeTag(i, item, ms) {
    const t = tagEl[i];
    const r = RARITIES[item ? item.rarity : 0] || RARITIES[0];
    setItemIconArt(tagIcon[i], itemIconArt(item));
    tagLabel[i].textContent = itemLabel(item);
    t.style.color = r.color;
    t.style.borderLeftColor = r.color;
    t.hidden = false;
    tagEnd[i] = performance.now() + ms;
  }
  function writeChip(i, key, val, pop) {
    const c = chipEl[i];
    if (chipKey[i] !== key) {
      chipKey[i] = key;
      const boost = BOOSTS[key];
      setItemIconArt(chipIcon[i], boostIconArt(key, HUD_BLADE));
      chipPlus[i].hidden = key !== '+';
      c.style.setProperty('--c', boost ? boost.color : '#ffffff');
    }
    if (chipVal[i] !== val) {
      chipVal[i] = val;
      chipNum[i].textContent = val >= 0 ? String(val) : '';
    }
    c.hidden = false;
    if (pop) { c.classList.remove('fp-pop'); void c.offsetWidth; c.classList.add('fp-pop'); }
  }
  function writeBanner(node, text) {
    node.textContent = text;
    node.hidden = false;
    obDirty = true;
  }

  function writeToast(text, art = '', color = '') {
    setItemIconArt(toastIcon, art);
    if (art && toastIcon.style.getPropertyValue('--c') !== color) toastIcon.style.setProperty('--c', color);
    toastLabel.textContent = text;
    toastBox.hidden = false;
    obDirty = true;
  }

  // 월드 좌표를 방향 표시 좌표로. 화면 안이면 그 자리, 밖이면 안전 영역 가장자리로 민다.
  function placeMarker(wx, wy, wz) {
    engine.project(wx, wy, wz, scr);
    const cx = width * 0.5;
    const cy = height * 0.5;
    let dx = scr.sx - cx;
    let dy = scr.sy - cy;
    if (scr.behind) { dx = -dx; dy = -dy; if (dx * dx + dy * dy < 1) dy = 1; }
    const left = 50 + insL;
    const right = width - 50 - insR;
    const top = (landscape ? 92 : 130) + insT;
    const bottom = height - 24 - insB;
    const inside = !scr.behind && scr.sx >= left && scr.sx <= right && scr.sy >= top && scr.sy <= bottom;
    let x = scr.sx;
    let y = scr.sy;
    let side = 0;
    if (!inside) {
      let t = 1e9;
      if (dx > 0.001) t = Math.min(t, (right - cx) / dx);
      else if (dx < -0.001) t = Math.min(t, (left - cx) / dx);
      if (dy > 0.001) t = Math.min(t, (bottom - cy) / dy);
      else if (dy < -0.001) t = Math.min(t, (top - cy) / dy);
      x = cx + dx * t;
      y = cy + dy * t;
      side = x <= left + 0.5 || x >= right - 0.5 ? 1 : 2;
    }
    mkPos.x = Math.round(x);
    mkPos.y = Math.round(y);
    mkPos.clamped = !inside;
    mkPos.side = side;
    mkPos.deg = Math.round(Math.atan2(dy, dx) * 57.29578);
    mkPos.l = left;
    mkPos.r = right;
    mkPos.t = top;
    mkPos.b = bottom;
  }

  // 버튼 묶음 사각형을 잰다. 크기가 바뀌거나 상호작용 버튼이 나타나고 사라질 때만 부른다.
  function measureObstacles() {
    obN = 0;
    if (!inputCtl || !inputCtl.buttons) return;
    for (let i = 0; i < OB_BUTTONS.length && obN < OB_CAP; i++) {
      const b = inputCtl.buttons[OB_BUTTONS[i]];
      if (!b || b.hidden) continue;
      toLogicalRect(b);   // 돌려 그려도 project()와 같은 논리 좌표
      if (vp.rr - vp.rl <= 0 || vp.rb - vp.rt <= 0) continue;
      obX[obN] = (vp.rl + vp.rr) * 0.5;
      obY[obN] = (vp.rt + vp.rb) * 0.5;
      obHW[obN] = (vp.rr - vp.rl) * 0.5 + OB_PAD;
      obHH[obN] = (vp.rb - vp.rt) * 0.5 + OB_PAD;
      obN++;
    }
    // 보이는 안내 글(조작 안내, 토스트, 레벨업)도 방향 표시가 가리지 못하게 장애물로 넣는다.
    for (let i = 0; i < banners.length && obN < OB_CAP; i++) {
      const b = banners[i];
      if (b.hidden) continue;
      toLogicalRect(b);   // 돌려 그려도 project()와 같은 논리 좌표
      if (vp.rr - vp.rl <= 0 || vp.rb - vp.rt <= 0) continue;
      obX[obN] = (vp.rl + vp.rr) * 0.5;
      obY[obN] = (vp.rt + vp.rb) * 0.5;
      obHW[obN] = (vp.rr - vp.rl) * 0.5 + OB_PAD;
      obHH[obN] = (vp.rb - vp.rt) * 0.5 + OB_PAD;
      obN++;
    }
  }

  // (x, y)에 너비 절반 hw인 표시를 놓았을 때 겹치는 것(버튼 묶음, 먼저 놓인 표시)을 찾아 hit* 에 담는다.
  function findHit(x, y, hw) {
    for (let k = 0; k < obN; k++) {
      if (Math.abs(x - obX[k]) < hw + obHW[k] && Math.abs(y - obY[k]) < MK_HH + obHH[k]) {
        hitX = obX[k]; hitY = obY[k]; hitW = obHW[k]; hitH = obHH[k];
        return true;
      }
    }
    for (let k = 0; k < mkPn; k++) {
      const s = mkPlaced[k];
      if (Math.abs(x - mkNX[s]) < hw + mkHW[s] && Math.abs(y - mkNY[s]) < MK_HH + MK_HH) {
        hitX = mkNX[s]; hitY = mkNY[s]; hitW = mkHW[s]; hitH = MK_HH;
        return true;
      }
    }
    return false;
  }

  // 슬롯 i를 한 방향(d)으로만 밀어 겹침이 없어지는 자리를 slX, slY에 담는다. 범위를 벗어나면 false.
  function slide(i, vertical, d) {
    const hw = mkHW[i];
    const lo = vertical ? mkPos.t : mkPos.l;
    const hi = vertical ? mkPos.b : mkPos.r;
    let x = mkNX[i];
    let y = mkNY[i];
    for (let iter = 0; iter < 16; iter++) {
      if (!findHit(x, y, hw)) { slX = x; slY = y; return true; }
      if (vertical) y = hitY + d * (hitH + MK_HH + 1);
      else x = hitX + d * (hitW + hw + 1);
      const v = vertical ? y : x;
      if (v < lo || v > hi) return false;
    }
    return false;
  }

  // 슬롯 i의 표시를 먼저 놓인 표시와 버튼 묶음에서 비킨다.
  // 가장자리 표시는 가장자리를 따라, 안쪽 표시는 위로 비킨다. 직전 프레임에 비킨 방향을 먼저 시도한다.
  // 그 방향과 반대 방향 모두 자리가 없으면(작은 가로 화면) 화면 가운데 쪽 옆으로 비킨다.
  function resolveMarker(i) {
    const hw = mkHW[i];
    if (!findHit(mkNX[i], mkNY[i], hw)) { mkDir[i] = 0; return; }
    const vertical = mkSide[i] !== 2;
    let d = mkDir[i];
    if (d === 0) d = vertical ? -1 : (mkNX[i] < width * 0.5 ? 1 : -1);
    let ok = slide(i, vertical, d);
    if (!ok) { d = -d; ok = slide(i, vertical, d); }
    if (!ok) {
      const toCenter = mkNX[i] < width * 0.5 ? 1 : -1;
      ok = slide(i, !vertical, vertical ? toCenter : -1);
      if (!ok) ok = slide(i, !vertical, vertical ? -toCenter : 1);
    }
    mkDir[i] = d;
    if (ok) { mkNX[i] = Math.round(slX); mkNY[i] = Math.round(slY); }
  }

// @hot
  // 위치만 계산해 작업 배열에 넣는다. DOM 쓰기는 updateMarkers 끝에서 한다.
  function showMarker(i, kind, wx, wy, wz, px, pz, cost, aff, far) {
    const ddx = wx - px;
    const ddz = wz - pz;
    const d2 = ddx * ddx + ddz * ddz;
    const dist = Math.round(Math.sqrt(d2));
    let digits = 1;
    for (let v = dist; v >= 10; v = (v / 10) | 0) digits++;
    let cdigits = 1;
    for (let v = cost; v >= 10; v = (v / 10) | 0) cdigits++;
    placeMarker(wx, wy, wz);
    mkNK[i] = kind;
    mkND[i] = (kind === MK_TAG ? 0 : dist) + (kind === MK_PRICED || kind === MK_TAG || kind === MK_REPAIR ? cost * 1000 : 0);
    mkNA[i] = aff;
    mkNF[i] = far;
    mkD2[i] = d2;
    // 글자 수: 비컨과 상자는 '상자 ' 3 + 숫자 + 'm' 1, 봉인함은 '봉인함 ' 4 + 숫자 + 'm' 1, 가격표는 '◆ ' 2 + 가격,
    // 가격과 거리는 둘 다, 수리 기둥은 '수리 ' 3 + 가격 + 공백 1 + 숫자 + 'm' 1
    const chars = kind === MK_TAG ? 2 + cdigits : (kind === MK_PRICED ? 4 + cdigits + digits : (kind === MK_REPAIR ? 5 + cdigits + digits : (kind === MK_SEALED ? 5 + digits : 4 + digits)));
    mkHW[i] = (MK_BASE_W + chars * MK_CHAR_W) * 0.5;
    mkNX[i] = mkPos.x;
    mkNY[i] = mkPos.y;
    mkNDeg[i] = mkPos.deg;
    mkSide[i] = mkPos.side;
    mkClamped[i] = mkPos.clamped ? 1 : 0;
    mkOn[i] = 1;
  }

  function writeMarkerSlot(i) {
    if (mkEl[i].hidden) mkEl[i].hidden = false;
    const kind = mkNK[i];
    const dist = mkND[i];
    const key = kind * 2 + mkNA[i];
    if (mkKind[i] !== key) { mkKind[i] = key; setMarkerKind(i, key); mkDist[i] = -1; }
    if (mkDist[i] !== dist) { mkDist[i] = dist; writeMarker(i, kind, dist); }
    const arrow = mkClamped[i];
    const iconMode = arrow === 1 ? 1 : (kind === MK_PRICED || kind === MK_TAG ? 2 : 0);
    if (mkArrow[i] !== iconMode) { mkArrow[i] = iconMode; setMarkerIcon(i, iconMode); if (arrow === 0) mkRot[i] = 0; }
    if (arrow === 1 && mkRot[i] !== mkNDeg[i]) { mkRot[i] = mkNDeg[i]; writeMarkerRot(i, mkNDeg[i]); }
    if (mkX[i] !== mkNX[i] || mkY[i] !== mkNY[i]) {
      mkX[i] = mkNX[i]; mkY[i] = mkNY[i];
      writeMarkerPos(i, mkNX[i], mkNY[i]);
    }
  }

  function updateMarkers(run) {
    if (obDirty) { obDirty = false; measureObstacles(); }
    const p = run.player;
    let n = 0;
    let nc = 0;
    let hasBeacon = false;
    const bc = run.beacon;
    const scan = p.stackN.scanner;
    const lookout = run.lookoutOn;
    // 비컨 표식: 30 m 안, 작동한 뒤, 스테이지 2분 30초 뒤, 전망대, 신호기 중 하나면 보인다.
    if (run.phase !== PHASE.DEAD) {
      const bdx = bc.x - p.x;
      const bdz = bc.z - p.z;
      if (scan > 0 || lookout || bc.state !== BEACON.IDLE || run.stageTime >= BEACON_HINT_TIME || bdx * bdx + bdz * bdz <= BEACON_NEAR2) {
        showMarker(n, MK_BEACON, bc.x, bc.y + 2, bc.z, p.x, p.z, 0, 1, 1);
        hasBeacon = true;
        n++;
      }
    }
    // 상자 표식과 가격표. 신호기 1은 80 m 안 닫힌 상자, 2 이상은 지도 전체와 봉인함, 수리 기둥. 전망대는 닫힌 상자 전부.
    // 신호기와 전망대가 켠 표식은 화면 밖에서도 그리고(far = 1), 나머지는 15 m 안이고 화면 안일 때만 가격표로 그린다.
    const list = run.interactables;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it.active || it.used) continue;
      const ik = it.kind;
      const isChest = ik === 'small' || ik === 'large' || ik === 'typed';
      if (!isChest && ik !== 'sealed' && ik !== 'repair') continue;   // 잔해 더미는 표시하지 않는다
      const ddx = it.x - p.x;
      const ddz = it.z - p.z;
      const dd = ddx * ddx + ddz * ddz;
      let far = 0;
      if (isChest) far = lookout || scan >= 2 || (scan === 1 && dd <= SCANNER_RANGE2) ? 1 : 0;
      else far = scan >= 2 ? 1 : 0;
      const priced = it.cost > 0;
      const tag = priced && dd <= CHEST_NEAR2;
      if (far === 0 && !tag) continue;
      const kind = ik === 'sealed' ? MK_SEALED : (ik === 'repair' ? MK_REPAIR : (tag ? MK_TAG : (priced ? MK_PRICED : MK_CHEST)));
      // 풀이 차면 가장 먼 표식의 자리를 물려받는다(가까운 것이 남는다)
      let slot = n;
      if (n >= MARKER_CAP) {
        slot = nc > 0 ? mkOrd[nc - 1] : -1;
        if (slot < 0 || dd >= mkD2[slot]) continue;
        nc--;
      }
      showMarker(slot, kind, it.x, it.y + 1, it.z, p.x, p.z, it.cost, run.flux >= it.cost ? 1 : 0, far);
      // 가까운 순으로 끼워 넣는다.
      let k = nc;
      while (k > 0 && mkD2[mkOrd[k - 1]] > mkD2[slot]) { mkOrd[k] = mkOrd[k - 1]; k--; }
      mkOrd[k] = slot;
      nc++;
      if (slot === n) n++;
    }
    for (let i = n; i < MARKER_CAP; i++) mkOn[i] = 0;

    // 비컨을 먼저 놓고, 상자는 가까운 순으로 놓는다.
    mkPn = 0;
    if (hasBeacon) { resolveMarker(0); mkPlaced[mkPn++] = 0; }
    let farN = 0;
    let tagN = 0;
    const farMax = lookout || scan >= 2 ? MARKER_FAR_SCAN2 : (scan === 1 ? MARKER_FAR_SCAN1 : 0);
    for (let k = 0; k < nc; k++) {
      const s = mkOrd[k];
      if (mkClamped[s] === 1) {
        // 화면 밖: 켜진 표식만 그리고 개수를 제한한다. 가격표는 화면 밖이면 그리지 않는다(화살표 없음).
        if (mkNF[s] === 0 || ++farN > farMax) { mkOn[s] = 0; continue; }
      } else if (mkNF[s] === 0 && ++tagN > TAG_NEAR_MAX) { mkOn[s] = 0; continue; }
      resolveMarker(s);
      mkPlaced[mkPn++] = s;
    }

    for (let i = 0; i < MARKER_CAP; i++) {
      if (mkOn[i] === 1) { writeMarkerSlot(i); continue; }
      mkDir[i] = 0;
      if (!mkEl[i].hidden) { mkEl[i].hidden = true; mkX[i] = -1; mkY[i] = -1; mkKind[i] = -1; mkArrow[i] = -1; }
    }
  }

  function updateDamageNumbers(now) {
    for (let i = 0; i < DMG_NUMBER_CAP; i++) {
      if (!dnOn[i]) continue;
      const age = now - dnT0[i];
      if (age >= DMG_LIFE) {
        dnOn[i] = false;
        dnEl[i].hidden = true;
        dnX[i] = -9999;
        dnOp[i] = -1;
        continue;
      }
      engine.project(dnWX[i], dnWY[i], dnWZ[i], scr);
      if (scr.behind) {
        if (dnX[i] !== -9998) { dnX[i] = -9998; writeDnPos(i, -200, -200); }
        continue;
      }
      const k = age / DMG_LIFE;
      const x = Math.round(scr.sx) + ((i % 5) - 2) * 12;
      const y = Math.round(scr.sy - k * DMG_RISE);
      if (dnX[i] !== x || dnY[i] !== y) { dnX[i] = x; dnY[i] = y; writeDnPos(i, x, y); }
      const op = k < 0.6 ? 10 : Math.round((1 - k) / 0.4 * 10);
      if (dnOp[i] !== op) { dnOp[i] = op; writeDnOpacity(i, op); }
    }
  }

  // 쌓임 줄. 값이 바뀐 프레임에만 DOM을 쓴다. 순서는 CHIP_ORDER를, 테두리는 강화 등급 색을 따른다.
  function updateStacks(p) {
    const sn = p.stackN;
    let changed = false;
    for (let i = 0; i < STACK_IDS.length; i++) if (sn[STACK_IDS[i]] !== stkLast[i]) changed = true;
    if (!changed) return;
    for (let i = 0; i < STACK_IDS.length; i++) stkLast[i] = sn[STACK_IDS[i]];
    let m = 0;
    for (let i = 0; i < CHIP_ORDER.length; i++) {
      const id = CHIP_ORDER[i];
      if (sn[id] > 0) { entKey[m] = id; entVal[m] = sn[id]; m++; }
    }
    const shown = m > CHIP_CAP ? CHIP_CAP - 1 : m;
    for (let i = 0; i < shown; i++) {
      const k = entKey[i];
      writeChip(i, k, entVal[i], entVal[i] > (stkPrev[k] | 0));
    }
    if (m > CHIP_CAP) writeChip(CHIP_CAP - 1, '+', m - shown, false);
    const used = m > CHIP_CAP ? CHIP_CAP : m;
    for (let i = used; i < CHIP_CAP; i++) {
      if (!chipEl[i].hidden) { chipEl[i].hidden = true; chipKey[i] = ''; chipVal[i] = -1; }
    }
    for (let i = 0; i < STACK_IDS.length; i++) stkPrev[STACK_IDS[i]] = 0;
    for (let i = 0; i < m; i++) stkPrev[entKey[i]] = entVal[i];
    stkBox.hidden = used === 0;
  }

  function updateCooldowns(p, now) {
    for (let c = 0; c < CHG_BTNS.length; c++) {
      const id = CD_BUTTONS[CHG_BTNS[c]][1];
      if (p.charges[id] !== lastChg[c] || p.chargeMax[id] !== lastChgMax[c]) { lastChg[c] = p.charges[id]; lastChgMax[c] = p.chargeMax[id]; writeChg(c, lastChg[c], lastChgMax[c]); }
    }
    for (let i = 0; i < CD_BUTTONS.length; i++) {
      const key = CD_BUTTONS[i][1];
      let cd = p.cd[key];
      const mx = p.cdMax[key];
      if (p.chargeMax[key] > 0 && p.charges[key] > 0) cd = 0; // 충전이 남아 있으면 쓸 수 있다
      if (cdReadyEnd[i] !== 0 && now >= cdReadyEnd[i]) { cdReadyEnd[i] = 0; setReady(i, false); }
      if (cd <= 0 || mx <= 0) {
        if (cdLast[i] !== -1) {
          cdLast[i] = -1; cdCount[i] = -1; cdOverlay[i].hidden = true;
          setCool(i, false);
          cdReadyEnd[i] = now + READY_MS;
          setReady(i, true);
        }
        continue;
      }
      let frac = 1 - cd / mx;
      if (frac < 0) frac = 0;
      const deg = Math.round(frac * 100) * 3.6;
      const secs = Math.ceil(cd);
      if (cdLast[i] === -1) { cdOverlay[i].hidden = false; setCool(i, true); cdReadyEnd[i] = 0; setReady(i, false); }
      if (cdLast[i] !== deg || cdCount[i] !== secs) { cdLast[i] = deg; writeCd(i, deg, secs); }
    }
  }

  function update(run, save) {
    if (!visible) return;
    const sk = run.player.skills;
    if (run.charId !== hudChar || sk[0] !== CD_BUTTONS[0][1] || sk[1] !== CD_BUTTONS[1][1] || sk[2] !== CD_BUTTONS[3][1]) {   // 인양사나 스킬 칸이 바뀌었으면 버튼과 스킬 id 짝을 바꾸고 덮개를 비운다
      hudChar = run.charId;
      setHudChar(hudChar, sk);
      for (let i = 0; i < CD_BUTTONS.length; i++) { cdLast[i] = -1; cdCount[i] = -1; cdOverlay[i].hidden = true; setCool(i, false); }
      for (let c = 0; c < CHG_BTNS.length; c++) { lastChg[c] = -1; lastChgMax[c] = -1; }
    }
    const now = performance.now();
    const p = run.player;
    const maxHp = p.stats.maxHp > 0 ? p.stats.maxHp : 1;

    // 체력, 레벨, 경험치
    const hp = Math.max(0, Math.ceil(p.hp));
    const mhp = Math.ceil(maxHp);
    if (hp !== lastHp || mhp !== lastHpMax) { lastHp = hp; lastHpMax = mhp; writeHp(hp, mhp); }
    let hs = Math.round(Math.min(1, Math.max(0, p.hp / maxHp)) * 1000);
    if (hs !== lastHpScale) { lastHpScale = hs; writeScale(hpFill, hs / 1000); }
    const low = p.hp > 0 && p.hp <= maxHp * 0.3;
    if (low !== lowOn) { lowOn = low; vig.classList.toggle('fp-low', low); }
    if (p.level !== lastLv) { lastLv = p.level; writeLv(p.level); }
    let xs = p.level >= LEVEL_CAP || p.xpNext <= 0 ? 1000 : Math.round(Math.min(1, p.xp / p.xpNext) * 1000);
    if (xs !== lastXp) { lastXp = xs; writeScale(xpFill, xs / 1000); }

    // 섬광, 가방
    const flux = Math.round(run.flux);
    if (flux !== lastFlux) { lastFlux = flux; writeFlux(flux); }
    const bag = run.bagStage.length + run.bagSecured.length;
    if (bag !== lastBag) { lastBag = bag; writeBag(bag); }

    // 시간, 위협도, 깊이
    const sec = Math.floor(run.runTime);
    if (sec !== lastTime) { lastTime = sec; timeText.textContent = fmtTime(sec); }
    let ti = 0;
    for (let i = THREAT_LABELS.length - 1; i >= 0; i--) {
      if (run.threat >= THREAT_LABELS[i].min) { ti = i; break; }
    }
    if (ti !== lastThreat) { lastThreat = ti; threatText.textContent = THREAT_LABELS[ti].name; }
    const showDepth = !!(run.mode && run.mode.showDepth);
    const dv = showDepth ? run.depth : 0;
    if (dv !== lastDepth) {
      if (lastDepth <= 0 || dv <= 0) depthText.hidden = dv <= 0;
      lastDepth = dv;
      if (dv > 0) writeDepth(dv);
    }

    // 보스 체력바
    const boss = run.boss;
    const bossOn = boss.alive && boss.maxHp > 0;
    if (bossOn !== bossShown) { bossShown = bossOn; bossBox.hidden = !bossOn; lastBossScale = -1; }
    if (bossOn) {
      const key = run.stageDef ? run.stageDef.boss : null;
      if (key !== lastBossKey) { lastBossKey = key; bossName.textContent = key && BOSSES[key] ? BOSSES[key].name : ''; }
      const bs = Math.round(Math.min(1, Math.max(0, boss.hp / boss.maxHp)) * 1000);
      if (bs !== lastBossScale) { lastBossScale = bs; writeScale(bossFill, bs / 1000); }
    }

    // 비컨 충전
    const bc = run.beacon;
    let cm = 0;
    if (bc.state === BEACON.ARMING) cm = 1;
    else if (bc.state === BEACON.ACTIVE) cm = 2;
    else if (run.phase === PHASE.COMPLETE) cm = 3;
    if (cm !== lastChargeMode) {
      lastChargeMode = cm;
      chargeShown = cm !== 0;
      chargeBox.hidden = !chargeShown;
      chargeBar.hidden = cm !== 2;
      lastCharge = -1;
      if (cm === 1) chargeText.textContent = BEACON_TEXT_ARMING;
      else if (cm === 3) chargeText.textContent = BEACON_TEXT_DONE;
    }
    if (cm === 2) {
      const cp = Math.round(Math.min(1, Math.max(0, bc.charge)) * 100);
      if (cp !== lastCharge) { lastCharge = cp; writeCharge(cp); writeScale(chargeFill, cp / 100); }
    }

    // 상호작용 버튼 표시와 문구
    const pr = run.prompt;
    if (pr.active !== promptShown) { promptShown = pr.active; inputCtl.buttons.interact.hidden = !pr.active; obDirty = true; }
    if (pr.active) {
      if (pr.label !== lastPromptLabel || pr.cost !== lastPromptCost) {
        lastPromptLabel = pr.label; lastPromptCost = pr.cost; writePrompt(pr.label, pr.cost);
      }
      if (pr.affordable !== lastAffordable) {
        lastAffordable = pr.affordable;
        inputCtl.buttons.interact.classList.toggle('fp-unaff', !pr.affordable);
      }
    }

    // 부양구 위에 서면 점프 버튼이 빛난다(점프하면 솟는다)
    const onPad = p.padIdx >= 0 && p.hp > 0;
    if (onPad !== padGlow) {
      padGlow = onPad;
      if (inputCtl.buttons.jump) inputCtl.buttons.jump.classList.toggle('fp-pad', onPad);
    }

    // 공중이고 활공 대기시간이 0이면 점프 버튼이 활공 버튼이 된다(날개 아이콘, 하늘색 테두리).
    // 이단 점프(노을)는 남은 횟수가 있거나 상승 기류 위일 때 켜진다. 대기시간이 없어 덮개는 뜨지 않는다
    const air = !p.onGround && p.diveDur <= 0 && p.hp > 0 && (CD_BUTTONS[4][1] === 'double'
      ? p.airJumps > 0 && !p.riding
      : p.glideT <= 0 && p.cd[CD_BUTTONS[4][1]] <= 0);
    // 허공 발판(SET_SKILL_DESIGN 1.6): 활공 인양사가 공중이고 공중 점프가 남았으면 공중 점프 아이콘(켜진 테두리). 최대 횟수가 2 이상이면 점 2개로 남은 횟수
    // 상승 기류 안에서는 다음 누름이 바로 활공이므로 활공 표시를 그대로 둔다
    const ajump = CD_BUTTONS[4][1] !== 'double' && !p.onGround && p.diveDur <= 0 && p.hp > 0 && p.glideT <= 0 && p.airJumps > 0
      && !(run.layout && run.layout.fields !== undefined && fieldAt(run.layout, p.x, p.z) === FIELD.updraft);
    const airShow = air || ajump;
    if (airShow !== airGlow) {
      airGlow = airShow;
      if (inputCtl.buttons.jump) inputCtl.buttons.jump.classList.toggle('fp-air', airShow);
    }
    const ajn = p.airJumpMax >= 2 ? (p.onGround ? p.airJumpMax : p.airJumps) : -1;
    if (ajump !== ajumpGlow || ajn !== ajumpN) {
      ajumpGlow = ajump;
      ajumpN = ajn;
      const jb = inputCtl.buttons.jump;
      if (jb) {
        jb.classList.toggle('fp-ajump', ajump);
        jb.classList.toggle('fp-ajm', ajn >= 0);
        jb.classList.toggle('fp-aj1', ajn === 1);
        jb.classList.toggle('fp-aj2', ajn >= 2);
      }
    }

    // 예상 낙차가 한 층(7 m) 이상이면 내리꽂기 버튼이 호박색으로 빛난다. 대상이 없으면 이번 공중 최고점 기준.
    let high = false;
    if (run.layout && p.hp > 0 && CD_BUTTONS[3][1] === 'dive' && p.cd.dive <= 0 && p.diveDur <= 0) {
      const tg = p.target;
      const top = p.onGround || p.y > p.fallTop ? p.y : p.fallTop;
      const gy = tg !== null ? heightAt(run.layout, tg.x, tg.z) : heightAt(run.layout, p.x, p.z);
      high = top - gy >= FLOOR_H;
    }
    if (high !== diveGlow) {
      diveGlow = high;
      if (cdBtn[DIVE_BTN]) cdBtn[DIVE_BTN].classList.toggle('fp-high', high);
    }

    updateStacks(p);
    updateCooldowns(p, now);
    updateMarkers(run);
    updateDamageNumbers(now);

    // 시간이 지나면 사라지는 글. 카드 화면이 열려 있는 동안 도움말은 숨기고 남은 시간을 멈춘다(카드 화면 아래로 비치지 않게)
    if (run.choice.open && hintEnd !== 0) { hintLeft = Math.max(1, hintEnd - now); hintEnd = 0; hintBox.hidden = true; obDirty = true; }
    else if (!run.choice.open && hintLeft !== 0) { hintEnd = now + hintLeft; hintLeft = 0; hintBox.hidden = false; obDirty = true; }
    if (hintEnd !== 0 && now >= hintEnd) { hintEnd = 0; hintBox.hidden = true; obDirty = true; }
    if (toastEnd !== 0 && now >= toastEnd) { toastEnd = 0; toastBox.hidden = true; obDirty = true; }
    if (lvupEnd !== 0 && now >= lvupEnd) { lvupEnd = 0; lvupBox.hidden = true; obDirty = true; }
    for (let i = 0; i < TAG_CAP; i++) {
      if (tagEnd[i] !== 0 && now >= tagEnd[i]) { tagEnd[i] = 0; tagEl[i].hidden = true; }
    }
  }

  function consumeFx(run) {
    const fx = run.fx;
    const list = fx.list;
    const now = performance.now();
    let tagIdx = -1;   // 이번 프레임에 방금 만든 줍기 이름표(같은 줍기의 쌓임 글을 붙인다)
    for (let i = 0; i < fx.count; i++) {
      const r = list[i];
      const type = r.type;
      if (type === FX.DMG_NUM) spawnDamage(r.x, r.y, r.z, r.a, r.b, now);
      else if (r.seat !== run.player.seat) continue;   // 협동: 줍기, 쌓임, 안내 글은 내 것만(솔로는 모두 자리 0)
      else if (type === FX.ITEM_PICKUP) {
        tagIdx = spawnTag(r.ref, r.a);
        if (r.ref && !r.ref.relic && run.bagSecured.indexOf(r.ref) >= 0) onGearPickup(r.ref, now);   // 줍는 즉시 확보된다(자동 분해된 것은 제외)
      }
      else if (type === FX.STACK_GAIN) { onStackGain(r.ref, r.a, r.c, tagIdx, now); tagIdx = -1; }
      else if (type === FX.LEVEL_UP) { lvupEnd = now + LEVELUP_MS; writeBanner(lvupBox, LV_TEXT[Math.min(LEVEL_CAP, run.player.level)]); }
      else if (type === FX.TOAST && r.ref) { toastEnd = now + (r.b > 0 ? r.b * 1000 : TOAST_MS); writeToast(r.ref); }   // b는 보이는 시간(초). 0이면 기본
    }
  }
// @endhot

  function spawnDamage(x, y, z, value, style, now) {
    let slot = -1;
    let oldest = 0;
    for (let i = 0; i < DMG_NUMBER_CAP; i++) {
      if (!dnOn[i]) { slot = i; break; }
      if (dnT0[i] < dnT0[oldest]) oldest = i;
    }
    if (slot < 0) slot = oldest;
    dnOn[slot] = true;
    dnT0[slot] = now;
    dnWX[slot] = x; dnWY[slot] = y; dnWZ[slot] = z;
    dnX[slot] = -9999; dnY[slot] = -9999; dnOp[slot] = -1;
    writeDn(slot, dmgText(value), style >= DMG_STYLE.NORMAL && style <= DMG_STYLE.PLAYER ? style : 0);
    dnEl[slot].style.opacity = '1';
  }

  function onGearPickup(item, now) {
    toastEnd = now + GEAR_TOAST_MS;
    writeToast('장비 확보: ' + itemName(item), itemIconArt(item), (RARITIES[item.rarity] || RARITIES[0]).color);
  }

  function stackName(id) {
    return boostText(id, HUD_CHAR).name;
  }

  // 쌓임을 얻은 순간의 글. 줍기 이름표에 "→ 이름 n"을 붙이고, 처음 얻은 보조 무장과 신호기는 가운데 알림을 낸다.
  function onStackGain(id, n, rings, tagIdx, now) {
    const b = BOOSTS[id];
    if (tagIdx >= 0 && b) {   // 이름표는 아이콘과 "과급 코어 ×3"처럼 이름과 새 개수만 쓴다. 색은 강화 아이템 등급 색이다
      setItemIconArt(tagIcon[tagIdx], boostIconArt(id, HUD_BLADE));
      tagLabel[tagIdx].textContent = boostText(id, HUD_CHAR).name + ' ×' + n;
      tagEl[tagIdx].style.color = b.color;
      tagEl[tagIdx].style.borderLeftColor = b.color;
    }
    if (id === 'scanner') {
      toastEnd = now + TOAST_MS;
      writeToast(b.name + ': 상자와 비컨 위치가 화면에 표시됩니다', boostIconArt(id), b.color);
    } else if (rings === 3) {
      toastEnd = now + TOAST_MS;
      writeToast('새 자동 공격: ' + stackName(id), boostIconArt(id, HUD_BLADE), b.color);
    } else if (b && b.tier === 'legend') {   // 전설은 이름과 효과를 가운데에 2초 낸다
      toastEnd = now + LEGEND_TOAST_MS;
      writeToast(boostText(id, HUD_CHAR).name + ': ' + boostText(id, HUD_CHAR).desc, boostIconArt(id, HUD_BLADE), b.color);
    }
  }

  function spawnTag(item, rarity) {
    let r = rarity;
    if (item && typeof item.rarity === 'number') r = item.rarity;
    const top = r === RARITY.LEGENDARY || r === RARITY.SET;
    const i = tagNext;
    tagNext = (tagNext + 1) % TAG_CAP;
    writeTag(i, item, top ? TAG_MS_TOP : TAG_MS);
    tagBox.appendChild(tagEl[i]); // 가장 새 이름표를 아래에 둔다
    return i;
  }

  function applyLayout(orientation) {
    landscape = orientation === 'landscape';
    wrap.classList.toggle('fp-land', landscape);
    readInsets();
  }

  const hud = {
    update,
    consumeFx,
    setVisible(flag) {
      visible = !!flag;
      wrap.hidden = !visible;
      if (!visible) inputCtl.buttons.interact.hidden = true;
      promptShown = false;
      obDirty = true;
    },
    setLayout: applyLayout,
    showHint(key, charId, skills, airJump, dashId, airId) {
      const text = key === 'controls' ? controlsHint(charId, skills, airJump, dashId, airId) : HINTS[key];
      if (!text) return;
      hintEnd = performance.now() + (key === 'controls' ? HINT_MS_LONG : HINT_MS);
      hintLeft = 0;
      writeBanner(hintBox, text);
    },
  };

  applyLayout(engine && engine.orientation ? engine.orientation : 'portrait');
  return hud;
}
