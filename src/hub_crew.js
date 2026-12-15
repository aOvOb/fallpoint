// 거점의 인양사 탭. 카드 6장, 고른 인양사의 설명, 잠긴 인양사의 조건과 진행, 합류 연출 호출. 브라우저 전용 모듈.
// 설계 CHARACTER_DESIGN 3.2, 3.3. hub_stash.js, hub_workshop.js와 같은 방식으로 hub.js가 처음 열 때 불러온다.
// 왼쪽(세로 화면은 위쪽)은 비워 둔다. 거기에 3D 미리 보기(world.js의 createHubScene preview)가 비쳐 보인다.
// app.preview: { show(id, locked), celebrate(id), setVisible(v) }. 없으면 3D 없이 목록만 동작한다.
import { el, clear, injectCss } from './dom.js';
import { CHARACTERS, CHARACTER_ORDER, UNLOCKS } from './kits.js';
import { WEAPON_CLASSES } from './data.js';
import { syncWeaponSlot } from './wclass.js';
import { SKILL_DEFS } from './skilldefs.js';
import { isUnlocked, unlockProgress, unseenChars } from './unlocks.js';
import { icon } from './icons.js';
import { skillIcon, passiveIcon } from './skill_icons.js';
import { BASE_DESC, PASSIVE_DESC } from './kit_text.js';
import { vp, toLogical } from './viewport.js';
import { equippedItems } from './inventory.js';
import { computeStats } from './stats.js';
import { SETS, SET_SLOTS } from './data.js';
import { airJumpText, setOwner } from './ui_item.js';

// 받침(끝 글자의 받침)이 있으면 '이', 없으면 '가'
function iga(name) {
  const c = name.charCodeAt(name.length - 1) - 0xAC00;
  return c >= 0 && c < 11172 && c % 28 !== 0 ? '이' : '가';
}
const BAR_LABELS = ['체력', '화력', '속도'];
// 앞의 네 명 중 한 명이라도 열리기 전까지 다온 칸은 "?"로 둔다
const FIRST_FOUR = ['noeul', 'garam', 'narae', 'yeoul'];

const CSS = `
.fph-p-crew.fph-on{display:flex;background:transparent;padding:0;flex-direction:column;overflow:hidden}
.fphc-spacer{flex:none;height:38%;touch-action:none}
.fphc-main{flex:1;min-height:0;display:flex;flex-direction:column;box-sizing:border-box;padding:6px calc(10px + env(safe-area-inset-right)) 6px calc(10px + env(safe-area-inset-left));background:#14161df2;border-top:1px solid #3a3f4d;overflow:hidden}
.fphc-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.fphc-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
.fphc-card{position:relative;box-sizing:border-box;min-height:52px;padding:3px 5px;display:flex;align-items:center;gap:5px;text-align:left;color:#eee;border:2px solid #3a3f4d;border-radius:10px;background:linear-gradient(100deg,#2a2e3a,#1d2028)}
.fphc-card.fphc-sel{border-color:var(--fx);box-shadow:0 0 10px var(--fx)}
.fphc-card.fphc-lock{background:#10131b;color:#9aa0b0}
.fphc-fig{flex:none;width:26px;height:37px;color:var(--fx)}
.fphc-card.fphc-lock .fphc-fig{color:#0e1420;filter:drop-shadow(0 0 0 #000) drop-shadow(0 1px 0 var(--fx))}
.fphc-ct{min-width:0}
.fphc-cn{font-size:13px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fphc-card.fphc-lock .fphc-cn{color:#aab}
.fphc-cs{font-size:11.5px;color:#aab;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fphc-new{position:absolute;top:4px;right:4px;width:10px;height:10px;border-radius:5px;background:#ff5a5a;box-shadow:0 0 6px #ff5a5a}
.fphc-det{margin-top:6px}
.fphc-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.fphc-name{font-size:17px;font-weight:800;color:#fff}
.fphc-title{font-size:12.5px;color:var(--fx)}
.fphc-concept{margin:1px 0 4px;font-size:12.5px;color:#cfd3dc}
.fphc-bars{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px 8px;margin-bottom:4px}
.fphc-bar{display:flex;align-items:center;gap:6px;font-size:11.5px;color:#aab}
.fphc-pips{display:flex;gap:2px}
.fphc-pip{width:8px;height:8px;border-radius:2px;background:#3a3f4d}
.fphc-pip.fphc-on{background:var(--fx)}
.fphc-slots{display:flex;gap:4px;flex-wrap:wrap}
.fphc-slot{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-width:40px;min-height:40px;padding:2px 7px;border:1px solid #3a3f4d;border-radius:9px;background:#1b1d24;color:#cfd3dc;font-size:11.5px;line-height:1.15;font-weight:700;white-space:nowrap}
.fphc-sic{display:block;width:20px;height:20px}
.fphc-sic svg{display:block;width:100%;height:100%}
.fphc-slot.fphc-sel .fphc-sic{filter:drop-shadow(0 0 3px var(--fx))}
.fphc-slot.fphc-sel{border-color:var(--fx);color:#fff;background:#262a36}
.fphc-desc{min-height:2.6em;margin:4px 0 0;font-size:11.5px;line-height:1.35;color:#cfd3dc;white-space:pre-line}
.fphc-setb{font-size:10px;color:#ffd36b;line-height:1}
.fphc-cond{margin-top:2px;padding:8px 10px;border-radius:10px;background:#1b1d24;border:1px solid #3a3f4d;font-size:12.5px;color:#eee}
.fphc-prog{display:flex;align-items:center;gap:8px;margin-top:6px}
.fphc-track{flex:1;height:10px;border-radius:5px;background:#0c0e14;overflow:hidden}
.fphc-fill{height:100%;background:var(--fx)}
.fphc-soon{margin-top:6px;font-size:11.5px;color:#ffb86b}
.fphc-go{flex:none;display:flex;align-items:center;justify-content:center;gap:6px;width:100%;min-height:44px;margin-top:6px;border:0;border-radius:10px;background:linear-gradient(#ffa63a,#c9822b);color:#1a1206;font-size:14px;font-weight:800}
.fphc-go[disabled]{background:#3a3f4d;color:#9aa0b0;cursor:default}
.fphc-toast{position:absolute;left:50%;top:14%;transform:translateX(-50%);max-width:80%;padding:8px 14px;border-radius:10px;background:rgba(10,14,24,.92);border:1px solid var(--fx);color:#fff;font-size:13px;font-weight:700;text-align:center;pointer-events:none}
@media (orientation:landscape) and (max-height:560px){
.fph-p-crew.fph-on{display:grid;grid-template-columns:minmax(150px,34%) minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.fphc-spacer{height:auto;grid-column:1}
.fphc-main{grid-column:2;border-top:0;border-left:1px solid #3a3f4d;background:#14161de8;padding:5px calc(10px + env(safe-area-inset-right)) 5px 10px}
.fphc-cards{gap:4px}
.fphc-card{min-height:40px;padding:2px 5px}
.fphc-fig{width:20px;height:29px}
.fphc-det{margin-top:5px}
.fphc-concept{margin-bottom:3px}
.fphc-go{min-height:42px;margin-top:5px}
.fphc-toast{left:27%;top:10%;max-width:30%}
}
@media (orientation:landscape) and (max-height:340px){
.fphc-desc{min-height:1.35em}
.fphc-cards{grid-template-columns:repeat(6,minmax(0,1fr));gap:3px}
.fphc-card{justify-content:center;padding:2px 2px;text-align:center}
.fphc-fig,.fphc-cs{display:none}
.fphc-ct{width:100%}
.fphc-cn{font-size:12px}
.fphc-card:not(.fphc-lock) .fphc-cn{color:var(--fx)}
.fphc-det{display:grid;grid-template-columns:auto minmax(0,1fr);margin-top:3px}
.fphc-head{grid-column:1;grid-row:1}
.fphc-bars{grid-column:2;grid-row:1;justify-self:end;align-self:center;margin:0;gap:2px 6px}
.fphc-pip{width:6px;height:8px}
.fphc-concept{grid-column:1/-1;margin:0 0 2px}
.fphc-slots,.fphc-desc,.fphc-cond{grid-column:1/-1}
.fphc-slot{padding:2px 4px}
.fphc-go{min-height:40px;margin-top:4px}
}
`;

// 카드의 실루엣 그림. 잠긴 카드는 검은 단색으로 보이고 열린 카드는 이펙트 색을 입는다.
function figure() {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 34 48');
  s.setAttribute('class', 'fphc-fig');
  s.setAttribute('aria-hidden', 'true');
  const d = [
    'M17 3a5 5 0 1 1 0 10 5 5 0 0 1 0-10z',
    'M9 16h16l3 14-4 1-1 15h-4l-1-12-1 12h-4l-1-15-4-1z',
  ];
  for (let i = 0; i < d.length; i++) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d[i]);
    p.setAttribute('fill', 'currentColor');
    s.appendChild(p);
  }
  return s;
}

// 스킬 한 칸의 짧은 이름(칩), 아이콘(고정 SVG 문자열), 설명. 칩 이름은 전투 버튼과 같은 짧은 이름(short)을 쓴다.
// st는 지금 저장의 장착으로 계산한 능력치다. 전용 세트 4부위면 변형 스킬을, 2부위면 원래 스킬에 세트 줄을 더해 보인다(SET_SKILL_DESIGN 5.3)
function slotInfo(ch, slot, st) {
  if (slot === 4) return { name: '패시브', icon: passiveIcon(ch.id), desc: PASSIVE_DESC[ch.id] || '', set: false };
  if (slot === 5) {   // 활공 자리의 공중 기술(나래의 체공). 모듈 전설 L13이면 변형이다
    const av = st && st.uniques.L13 && CHARACTERS[ch.id].airVariant ? CHARACTERS[ch.id].airVariant : '';
    const aid = av || ch.air;
    return { name: SKILL_DEFS[aid].name, icon: skillIcon(aid), desc: (SKILL_DEFS[aid].desc || '') + (av ? '\n원래 기술: ' + SKILL_DEFS[ch.air].name : ''), set: !!av };
  }
  if (slot === 3 && st && st.uniques.L12 && CHARACTERS[ch.id].dashVariant) {   // 이동기. 모듈 전설 L12이면 변형이다
    const dv = SKILL_DEFS[CHARACTERS[ch.id].dashVariant];
    return { name: dv.name, icon: skillIcon(CHARACTERS[ch.id].dashVariant), desc: (dv.desc || '') + '\n원래 기술: ' + SKILL_DEFS[ch.dash].name, set: true };
  }
  const base = slot === 3 ? ch.dash : ch.skills[slot];
  const sw = slot < 3 && st ? st.setSwap[base] : '';
  const id = sw ? sw : base;
  const d = SKILL_DEFS[id];
  let desc = d.desc || BASE_DESC[id] || '';
  if (sw) desc += '\n원래 스킬: ' + SKILL_DEFS[base].name;
  else if (slot < 3 && st && st.setDmg[base] > 0) desc += '\n세트 2부위: 피해 +' + st.setDmg[base] + '%, 대기시간 ' + st.setCdr[base] + '% 감소';
  return { name: d.short !== undefined ? d.short : d.name, icon: skillIcon(id), desc, set: !!sw };
}

// 이 인양사의 전용 세트 줄("전용 세트: 번개 걸음 (2/4)"). 가진 부위 수는 보관함과 장착을 합쳐 서로 다른 부위로 센다
function ownSetLines(save, charId) {
  const out = [];
  for (const id of Object.keys(SETS)) {
    if (setOwner(id) !== charId) continue;
    const have = {};
    for (let i = 0; i < save.stash.length; i++) if (save.stash[i].setId === id) have[save.stash[i].slot] = true;
    if (Object.keys(have).length === 0) continue;   // 가진 부위가 없는 세트는 숨긴다(SF_CYBER_DIRECTION 11.7)
    out.push('전용 세트: ' + SETS[id].name + ' (' + Object.keys(have).length + '/' + SET_SLOTS.length + ')');
  }
  return out;
}

export function createCrewTab(pane, app) {
  injectCss('fph-crew-css', CSS);
  const save0 = () => app.save;
  let viewId = save0().chars.selected;   // 지금 설명을 보이는 인양사(처음에는 고른 인양사)
  let slot = -1;          // 눌러서 설명을 보이는 스킬 칸(-1이면 없음)
  let celebrating = false;
  let toastTimer = 0;
  let ceremonyTimer = 0;

  const save = () => app.save;
  const preview = () => app.preview || null;

  function isMystery(id) {
    if (id !== 'daon') return false;
    for (let i = 0; i < FIRST_FOUR.length; i++) if (isUnlocked(save(), FIRST_FOUR[i])) return false;
    return !isUnlocked(save(), 'daon');
  }

  // 지금 쓸 수 있는가(열렸고 구현이 끝났는가)
  function usable(id) {
    return isUnlocked(save(), id) && CHARACTERS[id].ready;
  }

  function showToast(text, color) {
    const old = pane.querySelector('.fphc-toast');
    if (old) old.remove();
    const t = el('div', 'fphc-toast', text);
    t.style.setProperty('--fx', color);
    pane.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (t.parentNode) t.parentNode.removeChild(t); }, 2600);
  }

  function pick(id) {
    viewId = id;
    slot = -1;
    render();
  }

  function render() {
    clear(pane);
    const s = save();
    const unseen = unseenChars(s);
    const spacer = el('div', 'fphc-spacer');
    spacer.setAttribute('aria-hidden', 'true');
    // 끌면 미리 보기 모델이 돈다
    let lastX = 0;
    let dragging = false;
    // 세로 화면을 가로로 돌려 그리는 경우가 있어 끈 거리는 논리 좌표로 잰다
    spacer.addEventListener('pointerdown', (e) => { dragging = true; toLogical(e.clientX, e.clientY); lastX = vp.lx; if (spacer.setPointerCapture) spacer.setPointerCapture(e.pointerId); });
    spacer.addEventListener('pointermove', (e) => { if (!dragging) return; toLogical(e.clientX, e.clientY); const pv = preview(); if (pv) pv.drag(vp.lx - lastX); lastX = vp.lx; });
    const end = () => { dragging = false; };
    spacer.addEventListener('pointerup', end);
    spacer.addEventListener('pointercancel', end);
    pane.appendChild(spacer);
    const main = el('div', 'fphc-main');
    pane.appendChild(main);
    // 카드와 설명은 body 안에서 (넘치면 그 안에서만) 스크롤하고, 고르기 버튼은 아래에 고정한다.
    const body = el('div', 'fphc-body');
    main.appendChild(body);

    // 카드 6장(3 x 2)
    const cards = el('div', 'fphc-cards');
    for (let i = 0; i < CHARACTER_ORDER.length; i++) {
      const id = CHARACTER_ORDER[i];
      const ch = CHARACTERS[id];
      const open = usable(id);
      const mystery = isMystery(id);
      const b = el('button', 'fphc-card' + (open ? '' : ' fphc-lock') + (id === viewId ? ' fphc-sel' : ''));
      b.type = 'button';
      b.style.setProperty('--fx', ch.fx);
      b.setAttribute('aria-label', mystery ? '아직 모르는 인양사' : ch.name);
      b.appendChild(figure());
      const t = el('div', 'fphc-ct');
      t.appendChild(el('div', 'fphc-cn', mystery ? '?' : ch.name));
      let sub = ch.title;
      if (mystery) sub = '조건 보기';
      else if (!open) {
        const pr = unlockProgress(s, id);
        sub = ch.ready || !pr.done ? pr.have + ' / ' + pr.need : '준비 중';
      } else if (s.chars.selected === id) sub = '선택됨';
      t.appendChild(el('div', 'fphc-cs', sub));
      b.appendChild(t);
      if (open && unseen.indexOf(id) >= 0) b.appendChild(el('span', 'fphc-new'));
      b.addEventListener('click', () => pick(id));
      cards.appendChild(b);
    }
    body.appendChild(cards);

    // 설명
    const ch = CHARACTERS[viewId];
    const open = usable(viewId);
    const det = el('div', 'fphc-det');
    det.style.setProperty('--fx', ch.fx);
    const mystery = isMystery(viewId);
    const head = el('div', 'fphc-head');
    head.appendChild(el('span', 'fphc-name', mystery ? '?' : ch.name));
    if (!mystery) head.appendChild(el('span', 'fphc-title', ch.title));
    det.appendChild(head);
    if (open) {
      det.appendChild(el('p', 'fphc-concept', ch.concept + ' 무기: ' + WEAPON_CLASSES[ch.weaponClass].name + ' 계열'));
      const bars = el('div', 'fphc-bars');
      for (let i = 0; i < 3; i++) {
        const row = el('div', 'fphc-bar');
        row.appendChild(el('span', '', BAR_LABELS[i]));
        const pips = el('span', 'fphc-pips');
        for (let k = 0; k < 5; k++) pips.appendChild(el('span', 'fphc-pip' + (k < ch.bars[i] ? ' fphc-on' : '')));
        row.appendChild(pips);
        bars.appendChild(row);
      }
      det.appendChild(bars);
      const st = computeStats(equippedItems(s), 1, null, null, null, ch);
      const extra = ownSetLines(s, viewId);
      if (st.uniques.L11) extra.push(airJumpText(viewId));
      for (let i = 0; i < extra.length; i++) det.appendChild(el('p', 'fphc-concept', extra[i]));
      const slots = el('div', 'fphc-slots');
      const slotN = ch.air !== 'glide' ? 6 : 5;   // 활공이 아닌 공중 기술(나래의 체공)은 칸을 하나 더 둔다
      for (let i = 0; i < slotN; i++) {
        const info = slotInfo({ ...ch, id: viewId }, i, st);
        const b = el('button', 'fphc-slot' + (i === slot ? ' fphc-sel' : ''));
        b.type = 'button';
        const ic = el('span', 'fphc-sic');
        ic.innerHTML = info.icon; // skill_icons.js의 고정 SVG만 넣는다
        b.appendChild(ic);
        b.appendChild(el('span', '', info.name));
        if (info.set) b.appendChild(el('small', 'fphc-setb', '세트'));
        b.setAttribute('aria-label', i === 4 ? '패시브' : i === 5 ? SKILL_DEFS[ch.air].name : SKILL_DEFS[i === 3 ? ch.dash : ch.skills[i]].name);
        b.addEventListener('click', () => { slot = slot === i ? -1 : i; render(); });
        slots.appendChild(b);
      }
      det.appendChild(slots);
      const info = slot >= 0 ? slotInfo({ ...ch, id: viewId }, slot, st) : null;
      det.appendChild(el('p', 'fphc-desc', info ? info.desc : '버튼을 누르면 설명이 나옵니다.'));
    } else {
      // 잠겼거나 준비 중: 조건과 진행을 보인다. 능력치와 스킬은 숨긴다.
      const u = UNLOCKS[viewId];
      const pr = unlockProgress(s, viewId);
      const cond = el('div', 'fphc-cond');
      cond.appendChild(el('div', '', u ? u.text : ''));
      const prog = el('div', 'fphc-prog');
      const track = el('div', 'fphc-track');
      const fill = el('div', 'fphc-fill');
      fill.style.width = Math.round(pr.have / pr.need * 100) + '%';
      track.appendChild(fill);
      prog.appendChild(track);
      prog.appendChild(el('b', '', pr.have + ' / ' + pr.need));
      cond.appendChild(prog);
      if (!ch.ready) cond.appendChild(el('div', 'fphc-soon', '준비 중입니다. 조건을 채워도 아직 합류하지 않습니다.'));
      det.appendChild(cond);
    }
    body.appendChild(det);

    // 고르기 버튼
    const go = el('button', 'fphc-go');
    go.type = 'button';
    if (open) {
      const cur = s.chars.selected === viewId;
      go.disabled = cur;
      go.appendChild(cur ? icon('check', { bare: true }) : icon('play', { bare: true }));
      go.appendChild(el('span', '', cur ? ch.name + iga(ch.name) + ' 출격 인양사입니다' : '이 인양사로 정하기'));
      go.addEventListener('click', () => {
        s.chars.selected = viewId;
        syncWeaponSlot(s);   // 이 인양사 계열에 마지막으로 낀 무기가 저절로 장착된다
        if (app.persist) app.persist();
        render();
        if (app.gotoTab) app.gotoTab('sortie');
      });
    } else {
      go.disabled = true;
      go.appendChild(icon('lock', { bare: true }));
      go.appendChild(el('span', '', ch.ready ? '아직 합류하지 않았습니다' : '준비 중'));
    }
    main.appendChild(go);

    const pv = preview();
    if (pv) { pv.setVisible(true); if (!celebrating) pv.show(viewId, !open); }
  }

  // 새로 합류한 인양사가 있으면 그 인양사에 초점을 두고 합류 연출을 한 번 보인다. 여럿이면 한 명씩 이어서 보인다.
  function startCeremony() {
    const s = save();
    const list = unseenChars(s).filter((id) => CHARACTERS[id].ready);
    if (list.length === 0) return;
    const id = list[0];
    viewId = id;
    slot = -1;
    celebrating = true;
    render();
    const pv = preview();
    const ch = CHARACTERS[id];
    if (pv) pv.celebrate(id);
    if (app.playSound) app.playSound('enhance');
    showToast(ch.name + iga(ch.name) + ' 등불호에 합류했습니다.', ch.fx);
    // 연출을 본 인양사만 다시 보이지 않게 한다
    if (s.chars.seen.indexOf(id) < 0) s.chars.seen.push(id);
    if (app.persist) app.persist();
    clearTimeout(ceremonyTimer);
    ceremonyTimer = setTimeout(() => {
      celebrating = false;
      if (unseenChars(save()).some((x) => CHARACTERS[x].ready)) startCeremony();
      else if (pv) render();
    }, 1300);
  }

  return {
    refresh() {
      if (unseenChars(save()).some((id) => CHARACTERS[id].ready)) startCeremony();
      else render();
    },
    leave() {
      clearTimeout(ceremonyTimer);   // 탭을 떠나면 이어질 연출을 멈춘다(남은 인양사는 다음에 열 때 이어 본다)
      clearTimeout(toastTimer);
      celebrating = false;
      const pv = preview();
      if (pv) pv.setVisible(false);
      const old = pane.querySelector('.fphc-toast');
      if (old) old.remove();
    },
  };
}
