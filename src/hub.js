// 거점 화면. 상단 자원 줄, 아래 탭 5개(출격, 인양사, 장비, 보관함, 공방). 브라우저 전용 모듈. 설계 4.29, 기획 2.4, 10.4, 13.7.
// 배경 3D 장면(createHubScene)은 이 모듈이 아니라 main.js와 dev 페이지가 그린다.
// 보관함과 공방 탭은 hub_stash.js, hub_workshop.js가 만든다. 파일이 없거나 불러오지 못하면 안내 글만 보인다.
import { el, clear, injectCss, fmt, fmtTime, openSheet } from './dom.js';
import { TIER_HP_BASE, TIER_DMG_BASE, TIER_MAX } from './constants.js';
import { RARITIES, SLOTS, SLOT_INFO, TIERS, SETS, SET_SLOTS, INF_RECORD_REWARDS, MODE_NAMES } from './data.js';
import { MODES } from './modes.js';
import { getInfRecord } from './save.js';
import { equippedItems, canSortie } from './inventory.js';
import { computeStats, setCounts, emptySetCounts } from './stats.js';
import { createEmptyStats } from './state.js';
import { itemName } from './items.js';
import { WEAPON_CLASSES } from './data.js';
import { charClassOf } from './wclass.js';
import { createSlotIcon, renderItemCell, setNameLine } from './ui_item.js';
import { icon, withIcon } from './icons.js';
import { CHARACTERS } from './kits.js';
import { unseenChars } from './unlocks.js';

const TAB_IDS = ['sortie', 'crew', 'equip', 'stash', 'workshop'];
const TAB_LABELS = { sortie: '출격', crew: '인양사', equip: '장비', stash: '보관함', workshop: '공방' };
const RES_LABELS = [['scrap', '고철'], ['dust', '별가루'], ['shard', '핵편'], ['glow', '잔광']];
const ACCENT = '#ff9a2e';
const ACCENT_BTN = '#c9822b';

const CSS = `
.fph{position:absolute;inset:0;display:none;flex-direction:column;pointer-events:none;color:#eee;font:12.5px/1.35 system-ui,sans-serif;-webkit-tap-highlight-color:transparent}
.fph.fph-open{display:flex}
.fph button{font-family:inherit;touch-action:manipulation;cursor:pointer}
.fph-top{pointer-events:auto;display:flex;align-items:center;gap:5px;padding:calc(4px + env(safe-area-inset-top)) calc(8px + env(safe-area-inset-right)) 4px calc(8px + env(safe-area-inset-left));background:linear-gradient(#0a0d16f0,#0a0d1688 80%,#0a0d1600)}
.fph-res{flex:1;min-width:0;display:flex;gap:5px;overflow-x:auto;scrollbar-width:none}
.fph-res::-webkit-scrollbar{display:none}
.fph-chip{flex:none;display:flex;gap:4px;min-height:28px;box-sizing:border-box;padding:0 9px;align-items:center;border-radius:14px;background:#14161dcc;border:1px solid #3a3f4d;font-size:11.5px;white-space:nowrap}
.fph-chip b{font-weight:700;font-size:12.5px;color:#fff}
.fph-chip span{color:#aab}
.fph-chip.fph-gold b{color:#ffd24a}
.fph-gear{flex:none;width:40px;height:40px;padding:0;border:1px solid #3a3f4d;border-radius:12px;background:#14161dcc;color:#cfd3dc;display:flex;align-items:center;justify-content:center}
.fph-gear:active{filter:brightness(1.4)}
.fph-body{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:flex-end}
.fph-pane{pointer-events:auto;display:none;flex-direction:column;box-sizing:border-box;max-height:100%;min-height:0;padding:10px calc(10px + env(safe-area-inset-right)) 8px calc(10px + env(safe-area-inset-left));background:linear-gradient(#14161d00,#14161de6 26px,#14161df5);overflow:hidden}
.fph-pane.fph-on{display:flex}
.fph-pane.fph-tall{height:100%;background:#14161df2;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.fph-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.fph-seg{flex:none;display:flex;padding:2px;gap:2px;border-radius:12px;background:#0c0e14;border:1px solid #3a3f4d}
.fph-seg button{flex:1;min-height:40px;border:0;border-radius:10px;background:transparent;color:#aab;font-size:13px;font-weight:700}
.fph-seg button.fph-sel{background:${ACCENT_BTN};color:#fff}
.fph-list{display:flex;flex-direction:column;gap:4px;margin:8px 0}
.fph-tier{position:relative;display:flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;min-height:46px;padding:3px 10px 3px 4px;text-align:left;color:#eee;border:2px solid #3a3f4d;border-radius:10px;background:linear-gradient(100deg,#2a2e3a,#1d2028)}
.fph-tier.fph-sel{border-color:${ACCENT};background:linear-gradient(100deg,#4a3418,#262016);box-shadow:0 0 10px #ff9a2e55}
.fph-tier.fph-lock{opacity:.55;cursor:default;border-style:dashed}
.fph-tn{flex:none;width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;background:#0c0e14;color:${ACCENT};font-weight:800;font-size:17.5px}
.fph-tier.fph-lock .fph-tn{color:#8a90a0}
.fph-tm{flex:1;min-width:0}
.fph-tl{display:flex;align-items:baseline;gap:8px}
.fph-tl .fph-ts{margin-left:auto;white-space:nowrap}
.fph-tt{font-size:13px;font-weight:700;color:#fff}
.fph-ts{font-size:11.5px;color:#aab}
.fph-tr{color:#8fe8ff}
.fph-tlock{color:#ffb86b}
.fph-warn{flex:none;margin:6px 0 0;padding:6px 8px;border-radius:10px;background:#3a1f1f;border:1px solid #ff6a5f;color:#ffb3ab;font-size:11.5px}
.fph-warn button{margin-top:4px;min-height:40px;padding:0 12px;border:0;border-radius:10px;background:#3a3f4d;color:#fff;font-size:12.5px}
.fph-go{flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:52px;width:100%;margin-top:5px;border:0;border-radius:12px;background:linear-gradient(#ffa63a,#c9822b);color:#1a1206;box-shadow:0 3px 0 #7a4c12,0 0 14px #ff9a2e66}
.fph-coop{flex:none;min-height:44px;width:100%;margin-top:6px;border:1px solid #ff9a2e88;border-radius:12px;background:#1f2230;color:#ffd7a0;font:700 15px system-ui,sans-serif}
.fph-go:active{transform:translateY(2px);box-shadow:0 1px 0 #7a4c12}
.fph-go b{font-size:17.5px;letter-spacing:2px}
.fph-go span{font-size:11.5px;font-weight:600}
.fph-go[disabled]{background:#3a3f4d;color:#9aa0b0;box-shadow:none;cursor:default}
.fph-slots{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:2px auto 8px;max-width:340px}
.fph-slotw{display:flex;flex-direction:column;align-items:stretch;gap:3px;min-width:0}
.fph-slotw .fpi-cell{max-width:96px;margin:0 auto}
.fph-slotl{text-align:center;font-size:11.5px;color:#aab;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fph-empty{position:relative;box-sizing:border-box;display:block;width:100%;max-width:96px;margin:0 auto;aspect-ratio:1/1;min-width:56px;min-height:56px;padding:0;border:2px dashed #4a4f5e;border-radius:10px;background:#1b1d24;color:#6c7284}
.fph-empty svg{position:absolute;left:50%;top:50%;width:56%;height:56%;transform:translate(-50%,-50%);opacity:.55}
.fph-sum{display:grid;grid-template-columns:1fr 1fr;gap:4px 14px;padding:8px 10px;border-radius:10px;background:#1b1d24;border:1px solid #3a3f4d}
.fph-kv{display:flex;justify-content:space-between;gap:8px;font-size:12.5px}
.fph-kv span{color:#aab}
.fph-kv b{color:#fff}
.fph-sets{margin-top:8px;padding:8px 10px;border-radius:10px;background:#1b1d24;border:1px solid #3a3f4d}
.fph-set{display:flex;justify-content:space-between;gap:8px;min-height:24px;align-items:center;font-size:12.5px;color:#6c7284}
.fph-set.fph-act{color:#2ee6c8}
.fph-set small{font-size:11.5px}
.fph-more{display:block;width:100%;min-height:42px;margin-top:8px;border:1px solid #3a3f4d;border-radius:10px;background:#2a2e3a;color:#fff;font-size:13px}
.fph-hint{margin:6px 2px 0;font-size:11.5px;color:#8a90a0}
.fph-soon{padding:30px 10px;text-align:center;color:#aab;font-size:12.5px}
.fph-tabs{pointer-events:auto;display:flex;box-sizing:border-box;background:#0c0e14;border-top:1px solid #3a3f4d;padding:0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
.fph-tab{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-height:50px;padding:4px 0;border:0;background:transparent;color:#8a90a0;font-size:11.5px;font-weight:700}
.fph-tab svg,.fph-gear svg{width:21px;height:21px;margin:0}
.fph-tab .fph-dot{position:absolute;top:6px;left:calc(50% + 8px);width:10px;height:10px;border-radius:5px;background:#ff5a5a;box-shadow:0 0 6px #ff5a5a}
.fph-tab.fph-sel{color:${ACCENT};background:linear-gradient(#ff9a2e22,#ff9a2e00)}
.fph-tab.fph-sel::before{content:"";position:absolute;left:22%;right:22%;top:0;height:3px;border-radius:0 0 3px 3px;background:${ACCENT}}
.fph-sheet{color:#eee;font:15px/1.45 system-ui,sans-serif}
.fph-sheet h3{margin:0 0 8px;font-size:18px}
.fph-sheet .fph-kv{min-height:28px;align-items:center}
.fph-sheet button{display:block;width:100%;min-height:48px;margin-top:12px;border:0;border-radius:10px;background:#3a3f4d;color:#fff;font-size:15px}
@media (orientation:landscape) and (max-height:560px){
.fph.fph-open{display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);grid-template-areas:"tabs top" "tabs body"}
.fph-top{grid-area:top;padding:calc(3px + env(safe-area-inset-top)) calc(8px + env(safe-area-inset-right)) 2px 8px}
.fph-body{grid-area:body}
.fph-tabs{grid-area:tabs;flex-direction:column;width:calc(64px + env(safe-area-inset-left));padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom) env(safe-area-inset-left);border-top:0;border-right:1px solid #3a3f4d}
.fph-tab{min-height:46px;padding:2px 0}
.fph-tab.fph-sel{background:linear-gradient(90deg,#ff9a2e22,#ff9a2e00)}
.fph-tab.fph-sel::before{left:0;right:auto;top:20%;bottom:20%;width:3px;height:auto;border-radius:0 3px 3px 0}
.fph-pane{height:100%;padding:4px calc(10px + env(safe-area-inset-right)) 4px 10px;background:#14161de8}
.fph-pane.fph-tall{overflow:hidden}
.fph-p-sortie.fph-on{display:grid;grid-template-columns:minmax(136px,28%) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto auto;column-gap:10px}
.fph-p-sortie .fph-seg{grid-column:1;grid-row:1}
.fph-p-sortie .fph-seg button{padding:0 2px;font-size:12px;min-height:40px;white-space:nowrap}
.fph-p-sortie .fph-seg svg{margin-right:.2em}
.fph-p-sortie .fph-scroll{grid-column:2;grid-row:1/-1}
.fph-p-sortie .fph-warn{grid-column:1;grid-row:3;align-self:end;margin:0 0 4px;padding:5px 8px}
.fph-p-sortie .fph-warn button{margin-top:3px}
.fph-p-sortie .fph-go{grid-column:1;grid-row:4;margin-top:0;min-height:52px}
.fph-p-sortie .fph-coop{grid-column:1;grid-row:2;align-self:end;margin:0 0 6px}
.fph-list{margin:0;gap:3px}
.fph-tier{min-height:40px;padding:2px 8px 2px 3px;line-height:1.25}
.fph-tn{width:30px;height:30px}
.fph-p-equip .fph-scroll{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);column-gap:10px;align-content:start}
.fph-p-equip .fph-slots{grid-column:1;grid-row:1/span 5;margin:0;max-width:none}
.fph-p-equip .fph-sum,.fph-p-equip .fph-sets,.fph-p-equip .fph-more,.fph-p-equip .fph-hint{grid-column:2}
.fph-p-equip .fph-sum{grid-template-columns:1fr;padding:5px 10px;gap:1px}
.fph-p-equip .fph-sets{margin-top:5px;padding:2px 10px}
.fph-p-equip .fph-set{min-height:20px}
.fph-p-equip .fph-set small{white-space:nowrap}
.fph-p-equip .fph-hint{margin-top:4px}
.fph-p-equip .fph-kv{line-height:1.2}
.fph-p-equip .fph-more{margin-top:5px;min-height:40px}
.fph-sheet .fph-kv{min-height:24px}
.fph-sheet button{position:sticky;bottom:0;margin-top:8px}
}
@media (orientation:landscape) and (max-width:600px){
.fph-p-sortie .fph-seg svg{display:none}
}
@media (orientation:landscape) and (max-height:340px){
.fph-p-equip .fph-hint{display:none}
}
@media (display-mode:fullscreen),(display-mode:standalone){.fph-tabs{padding-bottom:max(env(safe-area-inset-bottom),8px)}}
`;

function pct1(v) {
  return (Math.round(v * 10) / 10) + '%';
}

function pct0(v) {
  return Math.round(v * 100) + '%';
}

export function createHub(root, app) {
  injectCss('fph-css', CSS);
  const wrap = el('div', 'fph');
  root.appendChild(wrap);

  // 상단: 자원 줄과 설정 버튼
  const top = el('div', 'fph-top');
  const resBox = el('div', 'fph-res');
  const chipGold = el('div', 'fph-chip fph-gold');
  chipGold.appendChild(el('span', '', '골드'));
  const goldVal = el('b', '', '0');
  chipGold.appendChild(goldVal);
  resBox.appendChild(chipGold);
  const resVals = {};
  for (let i = 0; i < RES_LABELS.length; i++) {
    const chip = el('div', 'fph-chip');
    chip.appendChild(el('span', '', RES_LABELS[i][1]));
    resVals[RES_LABELS[i][0]] = el('b', '', '0');
    chip.appendChild(resVals[RES_LABELS[i][0]]);
    resBox.appendChild(chip);
  }
  top.appendChild(resBox);
  const gear = el('button', 'fph-gear');
  gear.type = 'button';
  gear.setAttribute('aria-label', '설정');
  gear.appendChild(icon('gear', { bare: true }));
  gear.addEventListener('click', () => { if (app.openSettings) app.openSettings(); });
  top.appendChild(gear);
  wrap.appendChild(top);

  // 가운데: 탭 내용
  const body = el('div', 'fph-body');
  wrap.appendChild(body);
  const panes = {};
  for (let i = 0; i < TAB_IDS.length; i++) {
    const id = TAB_IDS[i];
    panes[id] = el('div', 'fph-pane fph-p-' + id + (id === 'stash' || id === 'workshop' ? ' fph-tall' : ''));
    body.appendChild(panes[id]);
  }

  // 아래: 탭 막대
  const tabBar = el('div', 'fph-tabs');
  tabBar.setAttribute('role', 'tablist');
  const tabBtns = {};
  for (let i = 0; i < TAB_IDS.length; i++) {
    const id = TAB_IDS[i];
    const b = el('button', 'fph-tab');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.appendChild(icon(id, { fill: true, bare: true }));
    b.appendChild(el('span', '', TAB_LABELS[id]));
    b.addEventListener('click', () => switchTab(id));
    tabBar.appendChild(b);
    tabBtns[id] = b;
  }
  wrap.appendChild(tabBar);

  let tab = 'sortie';
  let shown = false;
  let curTier = 1;
  let stashTab = null;
  let workshopTab = null;
  let crewTab = null;
  let pendingFilter = null;
  const loading = { stash: false, workshop: false, crew: false };

  function save() { return app.save; }

  function persist() { if (app.persist) app.persist(); }

  function modeId() {
    const id = save().selectedMode;
    return MODES[id] ? id : 'normal';
  }

  function renderResources() {
    const s = save();
    goldVal.textContent = fmt(s.gold);
    for (let i = 0; i < RES_LABELS.length; i++) resVals[RES_LABELS[i][0]].textContent = fmt(s.materials[RES_LABELS[i][0]]);
  }

  // ---- 출격 탭 ----
  function pickTier(mode) {
    const s = save();
    if (mode.canEnter(s, s.selectedTier)) return s.selectedTier;
    for (let t = TIER_MAX; t >= 1; t--) if (mode.canEnter(s, t)) return t;
    return 0;
  }

  function renderSortie() {
    const pane = panes.sortie;
    clear(pane);
    const s = save();
    const id = modeId();
    const mode = MODES[id];
    curTier = pickTier(mode);

    const seg = el('div', 'fph-seg');
    seg.setAttribute('role', 'tablist');
    const ids = Object.keys(MODES);
    for (let i = 0; i < ids.length; i++) {
      const b = el('button', ids[i] === id ? 'fph-sel' : '', MODE_NAMES[ids[i]]);
      b.type = 'button';
      b.addEventListener('click', () => {
        if (s.selectedMode === ids[i]) return;
        s.selectedMode = ids[i];
        persist();
        renderSortie();
      });
      withIcon(b, ids[i] === 'infinite' ? 'deep' : 'flag');
      seg.appendChild(b);
    }
    pane.appendChild(seg);

    const scroll = el('div', 'fph-scroll');
    const list = el('div', 'fph-list');
    for (let i = 0; i < TIERS.length; i++) {
      const T = TIERS[i].tier;
      const open = mode.canEnter(s, T);
      const row = el('button', 'fph-tier' + (open ? '' : ' fph-lock') + (open && T === curTier ? ' fph-sel' : ''));
      row.type = 'button';
      row.appendChild(el('div', 'fph-tn', String(T)));
      const mid = el('div', 'fph-tm');
      // 이름 줄에 기록(심층 낙하)을 오른쪽으로 붙이고, 잠긴 줄은 능력 배율 대신 잠금 문구만 둬서 줄 높이를 낮춘다.
      const nameLine = el('div', 'fph-tl');
      nameLine.appendChild(el('div', 'fph-tt', TIERS[i].name));
      mid.appendChild(nameLine);
      const hp = Math.pow(TIER_HP_BASE, T - 1).toFixed(2);
      const dmg = Math.pow(TIER_DMG_BASE, T - 1).toFixed(2);
      if (!open) {
        mid.appendChild(el('div', 'fph-ts fph-tlock', id === 'infinite' ? '이 등급 원정을 완주하면 열림' : '앞 등급 원정을 완주하면 열림'));
        row.setAttribute('aria-disabled', 'true');
      } else {
        mid.appendChild(el('div', 'fph-ts', '적 체력 ×' + hp + ', 적 피해 ×' + dmg + ', 장비 레벨 ' + (5 * T - 4) + '~' + 5 * T));
      }
      if (open && id === 'infinite') {
        const rec = getInfRecord(s, T);
        const text = rec.bestDepth > 0
          ? '깊이 ' + rec.bestDepth + ', ' + fmtTime(rec.bestTimeSec) + ', 보상 ' + rec.claimed.length + '/' + INF_RECORD_REWARDS.length
          : '기록 없음, 보상 0/' + INF_RECORD_REWARDS.length;
        nameLine.appendChild(el('div', 'fph-ts fph-tr', text));
      }
      row.appendChild(mid);
      if (open) {
        row.addEventListener('click', () => {
          s.selectedTier = T;
          persist();
          renderSortie();
        });
      }
      list.appendChild(row);
    }
    scroll.appendChild(list);
    pane.appendChild(scroll);

    const blocked = !canSortie(s);
    if (blocked) {
      const warn = el('div', 'fph-warn', '보관함에 못 들어간 장비가 ' + s.overflow.length + '개 있습니다. 보관함을 정리해야 출격할 수 있습니다.');
      const go = el('button', '', '보관함 열기');
      go.type = 'button';
      withIcon(go, 'stash');
      go.addEventListener('click', () => switchTab('stash'));
      warn.appendChild(go);
      pane.appendChild(warn);
    }
    const btn = el('button', 'fph-go');
    btn.type = 'button';
    if (curTier === 0) {
      btn.disabled = true;
      btn.appendChild(withIcon(el('b', '', '출격'), 'sortie'));
      btn.appendChild(el('span', '', '열린 등급이 없습니다'));
    } else {
      btn.disabled = blocked;
      btn.appendChild(withIcon(el('b', '', '출격'), 'sortie'));
      const who = CHARACTERS[s.chars.selected] ? ', ' + CHARACTERS[s.chars.selected].name : '';
      btn.appendChild(el('span', '', MODE_NAMES[id] + ', 등급 ' + curTier + ' ' + TIERS[curTier - 1].name + who));
      btn.addEventListener('click', () => {
        if (blocked || curTier === 0) return;
        app.startRun(id, curTier);
      });
    }
    pane.appendChild(btn);
    // 함께하기(멀티플레이 설계 2장). 아직 시험 중이라 ?mp=1이나 로컬에서만 보인다
    if (app.mpEnabled) {
      const co = el('button', 'fph-coop', '함께하기');
      co.type = 'button';
      co.addEventListener('click', () => app.openCoop());
      pane.appendChild(co);
    }
  }

  // ---- 장비 탭 ----
  function statRows(st) {
    return [
      ['공격력', fmt(st.atk)],
      ['최대 체력', fmt(st.maxHp)],
      ['방어도', fmt(st.armor) + ' (' + pct0(st.dr) + ')'],
      ['치명타 확률 / 피해', pct0(st.critChance) + ' / ' + pct0(st.critDamage)],
      ['공격 속도', pct1(st.atkSpdPct)],
      ['이동 속도', pct1(st.moveSpdPct)],
    ];
  }

  function openAllStats(st) {
    const box = el('div', 'fph-sheet');
    box.appendChild(el('h3', '', '전체 능력치'));
    const rows = statRows(st).concat([
      ['스킬 대기시간 감소', pct1(st.cdrPct)],
      ['점멸 추진 대기시간 감소', pct1(st.dashCdrPct)],
      ['스킬 피해', pct1(st.skillDmgPct)],
      ['정예와 보스 피해', pct1(st.eliteDmgPct)],
      ['특수 효과 피해', pct1(st.procDmgPct)],
      ['범위 공격 반경', pct1(st.aoePct)],
      ['섬광 획득', pct1(st.fluxPct)],
      ['장비 발견', pct1(st.findPct)],
      ['처치 시 체력 회복', fmt(st.killHeal)],
      ['초당 체력 재생', fmt(st.regenFlat)],
    ]);
    for (let i = 0; i < rows.length; i++) {
      const r = el('div', 'fph-kv');
      r.appendChild(el('span', '', rows[i][0]));
      r.appendChild(el('b', '', rows[i][1]));
      box.appendChild(r);
    }
    const close = el('button', '', '닫기');
    close.type = 'button';
    withIcon(close, 'close');
    box.appendChild(close);
    const h = openSheet(box);
    close.addEventListener('click', () => h.close());
  }

  function renderEquip() {
    const pane = panes.equip;
    clear(pane);
    const s = save();
    const eq = equippedItems(s);
    const scroll = el('div', 'fph-scroll');
    const grid = el('div', 'fph-slots');
    for (let i = 0; i < SLOTS.length; i++) {
      const slot = SLOTS[i];
      const item = eq[slot];
      const w = el('div', 'fph-slotw');
      if (item) {
        w.appendChild(renderItemCell(item, { equipped: false, upgrade: false, onClick: () => openStash(slot) }));
      } else {
        const b = el('button', 'fph-empty');
        b.type = 'button';
        b.setAttribute('aria-label', SLOT_INFO[slot].name + ' 비어 있음');
        b.appendChild(createSlotIcon(slot, ''));
        b.addEventListener('click', () => openStash(slot));
        w.appendChild(b);
      }
      // 무기 칸은 지금 인양사의 계열을 함께 쓴다('무기(칼)')
      const slotName = slot === 'weapon' ? SLOT_INFO[slot].name + '(' + WEAPON_CLASSES[charClassOf(s.chars.selected)].name + ')' : SLOT_INFO[slot].name;
      w.appendChild(el('div', 'fph-slotl', item ? itemName(item) : slotName + ' 비어 있음'));
      grid.appendChild(w);
    }
    scroll.appendChild(grid);

    const st = computeStats(eq, 1, createEmptyStats());
    const sum = el('div', 'fph-sum');
    const rows = statRows(st);
    for (let i = 0; i < rows.length; i++) {
      const r = el('div', 'fph-kv');
      r.appendChild(el('span', '', rows[i][0]));
      r.appendChild(el('b', '', rows[i][1]));
      sum.appendChild(r);
    }
    scroll.appendChild(sum);

    const counts = setCounts(eq, emptySetCounts());
    const sets = el('div', 'fph-sets');
    const setIds = Object.keys(SETS);
    for (let i = 0; i < setIds.length; i++) {
      const n = counts[setIds[i]] || 0;
      if (n === 0 && SETS[setIds[i]].skill) continue;   // 전용 세트는 낀 부위가 있을 때만 줄을 그린다(세트가 8개라 줄이 넘친다)
      const row = el('div', 'fph-set' + (n > 0 ? ' fph-act' : ''));
      row.appendChild(el('span', '', setNameLine(setIds[i]) + ' ' + n + '/' + SET_SLOTS.length));
      row.appendChild(el('small', '', n >= 4 ? '4부위 효과' : n >= 2 ? '2부위 효과' : '효과 없음'));
      sets.appendChild(row);
    }
    scroll.appendChild(sets);

    const more = el('button', 'fph-more', '전체 능력치 보기');
    more.type = 'button';
    withIcon(more, 'list');
    more.addEventListener('click', () => openAllStats(st));
    scroll.appendChild(more);
    scroll.appendChild(el('div', 'fph-hint', '능력치는 원정을 시작할 때(레벨 1) 값입니다. 칸을 누르면 그 부위의 장비 목록이 열립니다.'));
    pane.appendChild(scroll);
  }

  function openStash(slot) {
    pendingFilter = slot;
    switchTab('stash');
  }

  // ---- 보관함, 공방 탭(다른 파일) ----
  function soon(pane, text) {
    clear(pane);
    pane.appendChild(el('div', 'fph-soon', text));
  }

  function loadStash() {
    if (stashTab || loading.stash) return;
    loading.stash = true;
    import('./hub_stash.js').then((m) => {
      clear(panes.stash);
      stashTab = m.createStashTab(panes.stash, app);
      loading.stash = false;
      if (pendingFilter) { stashTab.setFilter(pendingFilter); pendingFilter = null; }
      stashTab.refresh();
    }).catch(() => {
      loading.stash = false;
      soon(panes.stash, '보관함은 준비 중입니다.');
    });
  }

  function loadCrew() {
    if (crewTab || loading.crew) return;
    loading.crew = true;
    import('./hub_crew.js').then((m) => {
      clear(panes.crew);
      crewTab = m.createCrewTab(panes.crew, app);
      loading.crew = false;
      if (tab === 'crew') crewTab.refresh();
    }).catch(() => {
      loading.crew = false;
      soon(panes.crew, '인양사 목록은 준비 중입니다.');
    });
  }

  function loadWorkshop() {
    if (workshopTab || loading.workshop) return;
    loading.workshop = true;
    import('./hub_workshop.js').then((m) => {
      clear(panes.workshop);
      workshopTab = m.createWorkshopTab(panes.workshop, app);
      loading.workshop = false;
      workshopTab.refresh();
    }).catch(() => {
      loading.workshop = false;
      soon(panes.workshop, '공방은 준비 중입니다.');
    });
  }

  // ---- 탭 전환 ----
  function renderTab() {
    for (let i = 0; i < TAB_IDS.length; i++) {
      const id = TAB_IDS[i];
      const on = id === tab;
      panes[id].classList.toggle('fph-on', on);
      tabBtns[id].classList.toggle('fph-sel', on);
      tabBtns[id].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (tab !== 'crew' && crewTab) crewTab.leave();
    paintDot();
    if (tab === 'sortie') renderSortie();
    else if (tab === 'crew') { if (crewTab) crewTab.refresh(); else loadCrew(); }
    else if (tab === 'equip') renderEquip();
    else if (tab === 'stash') {
      if (stashTab) {
        if (pendingFilter) { stashTab.setFilter(pendingFilter); pendingFilter = null; }
        stashTab.refresh();
      } else loadStash();
    } else if (workshopTab) workshopTab.refresh();
    else loadWorkshop();
  }

  // 새로 합류했지만 아직 연출을 안 본 인양사가 있으면 인양사 탭에 점을 붙인다
  function paintDot() {
    const b = tabBtns.crew;
    const old = b.querySelector('.fph-dot');
    const want = tab !== 'crew' && unseenChars(save()).some((cid) => CHARACTERS[cid].ready);
    if (want && !old) b.appendChild(el('span', 'fph-dot'));
    else if (!want && old) old.remove();
    if (app.setHubTab) app.setHubTab(tab);
  }

  function switchTab(id) {
    tab = id;
    renderResources();
    renderTab();
  }

  app.gotoTab = (id) => switchTab(id);

  return {
    show() {
      shown = true;
      wrap.classList.add('fph-open');
      switchTab(tab);
    },
    hide() {
      shown = false;
      wrap.classList.remove('fph-open');
      if (crewTab) crewTab.leave();
    },
    refresh() {
      if (!shown) return;
      renderResources();
      renderTab();
    },
  };
}
