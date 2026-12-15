// 거점 공방 탭. 브라우저 전용 모듈. 설계 4.29, 기획 5.3과 5.4, 10.4.
// 강화와 옵션 다시 뽑기. 저장 객체를 바꾸는 일은 모두 inventory.js가 한다.
import { baseStatKind, baseStatValue, swapSetChoices } from './items.js';
import { SETS } from './data.js';
import {
  findItem, isEquipped, enhanceCheck, enhance, rerollCheck, rerollRoll, rerollChoose, swapSetCheck, swapSet,
} from './inventory.js';
import { renderItemCell, itemTitle, itemSubtitle, affixText } from './ui_item.js';
import { el, clear, injectCss, openSheet, fmt } from './dom.js';
import { withIcon } from './icons.js';

const CSS = `
.fpw-root{box-sizing:border-box;padding:6px;color:#eee;font:12.5px/1.4 system-ui,sans-serif}
.fpw-bar{display:flex;gap:6px;margin-bottom:8px}
.fpw-bar .fpw-btn{flex:1}
.fpw-btn{box-sizing:border-box;min-height:42px;min-width:40px;padding:0 10px;border:0;border-radius:10px;background:#3a3f4d;color:#fff;font:13px system-ui,sans-serif;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.fpw-btn:active{filter:brightness(1.25)}
.fpw-btn[disabled]{opacity:.4;cursor:default}
.fpw-btn.fpw-on{background:#2a6a8a;font-weight:700}
.fpw-btn.fpw-main{background:#c9822b;font-weight:700;font-size:14px}
.fpw-status{min-height:20px;margin:0 0 8px;color:#ffd24a;font-size:12.5px}
.fpw-pick{display:flex;align-items:center;gap:10px;margin-bottom:10px;padding:8px;border-radius:10px;background:#20232b}
.fpw-pick .fpi-cell{width:64px;height:64px;min-width:64px;min-height:64px;flex:none}
.fpw-pick .fpw-info{flex:1;min-width:0}
.fpw-name{font-weight:700;font-size:13px;word-break:keep-all}
.fpw-sub{color:#aab;font-size:12.5px}
.fpw-card{margin-bottom:10px;padding:10px;border-radius:10px;background:#20232b}
.fpw-card h3{margin:0 0 6px;font-size:13px}
.fpw-line{display:flex;justify-content:space-between;gap:8px;min-height:24px}
.fpw-line .fpw-l{min-width:0}
.fpw-line .fpw-r{text-align:right;flex:none}
.fpw-up{color:#5fd068}
.fpw-short{color:#ff6a5f;font-weight:700}
.fpw-note{margin:6px 0 0;color:#aab;font-size:12.5px}
.fpw-slot{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;margin-bottom:6px;text-align:left}
.fpw-slot.fpw-on{background:#2a6a8a}
.fpw-cands{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:10px}
.fpw-cand{box-sizing:border-box;min-height:88px;padding:8px 6px;border:2px solid #3a3f4d;border-radius:10px;background:#20232b;color:#eee;font:12.5px/1.35 system-ui,sans-serif;cursor:pointer;touch-action:manipulation;word-break:keep-all}
.fpw-cand:active{filter:brightness(1.25)}
.fpw-cand.fpw-cur{border-color:#8a8f9c}
.fpw-cand b{display:block;margin-bottom:4px;color:#ffd24a}
.fpw-sheet{color:#eee;font:15px/1.45 system-ui,sans-serif}
.fpw-sheet h3{margin:0 0 8px;font-size:17px}
.fpw-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}
.fpw-grid .fpi-cell{min-width:0;min-height:0}
.fpw-left,.fpw-right{min-width:0}
.fpw-right>.fpw-btn.fpw-main{position:sticky;bottom:0}
@media (orientation:landscape) and (max-height:560px){
.fpw-root{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);column-gap:12px;height:100%;padding:0}
.fpw-left,.fpw-right{min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.fpw-pick{flex-wrap:wrap;margin-bottom:0}
.fpw-pick .fpw-info{flex:1 1 90px}
.fpw-pick>.fpw-btn{flex:1 0 100%}
.fpw-status{min-height:0}
.fpw-status:empty{display:none}
.fpw-cands{grid-template-columns:repeat(auto-fit,minmax(110px,1fr))}
}
`;

const COST_ROWS = [
  { key: 'gold', label: '골드' },
  { key: 'scrap', label: '고철' },
  { key: 'dust', label: '별가루' },
  { key: 'shard', label: '궤도 핵편' },
  { key: 'glow', label: '잔광' },
];

function have(save, key) {
  return key === 'gold' ? save.gold : save.materials[key];
}

export function createWorkshopTab(container, app) {
  injectCss('fpw-css', CSS);
  let mode = 'enhance';
  let selectedId = null;
  let status = '';
  let rerollIndex = -1; // 고른 옵션 칸
  let swapTo = null;    // 세트 바꾸기에서 고른 세트 id

  // 굴렸지만 아직 고르지 않은 결과는 save.pendingReroll에 있다(새로고침 뒤에도 이어진다).
  // 있으면 다시 뽑기 탭에서 그 장비와 칸을 바로 연다.
  if (app.save.pendingReroll && findItem(app.save, app.save.pendingReroll.id)) {
    mode = 'reroll';
    selectedId = app.save.pendingReroll.id;
    rerollIndex = app.save.pendingReroll.index;
  }

  const root = el('div', 'fpw-root');
  container.appendChild(root);
  let right = root; // 가로 화면에서는 오른쪽 칸. render가 만든다.

  function say(text) {
    status = text;
  }

  function changed(text) {
    say(text);
    app.persist();
    render();
  }

  function selectedItem() {
    if (!selectedId) return null;
    const it = findItem(app.save, selectedId);
    if (!it) selectedId = null;
    return it;
  }

  function costCard(cost, check) {
    const card = el('div', 'fpw-card');
    card.appendChild(el('h3', '', '비용과 보유'));
    for (let i = 0; i < COST_ROWS.length; i++) {
      const r = COST_ROWS[i];
      const need = cost[r.key] || 0;
      if (need <= 0) continue;
      const owned = have(app.save, r.key);
      const row = el('div', 'fpw-line');
      row.appendChild(el('span', 'fpw-l', r.label));
      const short = need > owned;
      row.appendChild(el('span', 'fpw-r' + (short ? ' fpw-short' : ''), fmt(need) + ' / 보유 ' + fmt(owned) + (short ? ' (부족)' : '')));
      card.appendChild(row);
    }
    if (check && !check.ok && check.reason && check.missing.length === 0) card.appendChild(el('p', 'fpw-note', check.reason));
    return card;
  }

  function openPicker() {
    const box = el('div', 'fpw-sheet');
    box.appendChild(el('h3', '', '장비 고르기'));
    const grid = el('div', 'fpw-grid');
    const list = app.save.stash.map((it, order) => ({ it, order }));
    list.sort((a, b) => b.it.rarity - a.it.rarity || b.it.ilvl - a.it.ilvl || b.order - a.order);
    let handle = null;
    for (let i = 0; i < list.length; i++) {
      const it = list[i].it;
      grid.appendChild(renderItemCell(it, {
        equipped: isEquipped(app.save, it.id),
        onClick: (x) => {
          selectedId = x.id;
          rerollIndex = -1;
          swapTo = null;
          say('');
          if (handle) handle.close();
          render();
        },
      }));
    }
    box.appendChild(grid);
    handle = openSheet(box, {});
  }

  function pickCard(item) {
    const pick = el('div', 'fpw-pick');
    if (item) {
      pick.appendChild(renderItemCell(item, { equipped: isEquipped(app.save, item.id), onClick: openPicker }));
      const info = el('div', 'fpw-info');
      info.appendChild(el('div', 'fpw-name', itemTitle(item)));
      info.appendChild(el('div', 'fpw-sub', itemSubtitle(item)));
      pick.appendChild(info);
    } else {
      const info = el('div', 'fpw-info', '장비를 골라 주세요.');
      pick.appendChild(info);
    }
    const btn = el('button', 'fpw-btn', item ? '바꾸기' : '장비 고르기');
    btn.type = 'button';
    withIcon(btn, 'swap');
    btn.addEventListener('click', openPicker);
    pick.appendChild(btn);
    return pick;
  }

  function renderEnhance(item) {
    const check = enhanceCheck(app.save, item.id);
    const kind = baseStatKind(item.slot);
    const pct = kind === 'atkPct' || kind === 'hpPct';
    const showVal = (v) => (pct ? v.toFixed(1) + '%' : fmt(v));

    const card = el('div', 'fpw-card');
    card.appendChild(el('h3', '', '강화'));
    const lvl = el('div', 'fpw-line');
    lvl.appendChild(el('span', 'fpw-l', '단계'));
    lvl.appendChild(el('span', 'fpw-r', check.cost ? '+' + item.enh + ' → +' + (item.enh + 1) : '+' + item.enh + ' (최대)'));
    card.appendChild(lvl);
    const base = el('div', 'fpw-line');
    base.appendChild(el('span', 'fpw-l', '기본 능력치'));
    if (check.cost) {
      const next = Object.assign({}, item, { enh: item.enh + 1 });
      base.appendChild(el('span', 'fpw-r', showVal(baseStatValue(item)) + ' → ' + showVal(baseStatValue(next))));
      base.lastChild.className += ' fpw-up';
    } else {
      base.appendChild(el('span', 'fpw-r', showVal(baseStatValue(item))));
    }
    card.appendChild(base);
    card.appendChild(el('p', 'fpw-note', '실패 없이 단계마다 기본 능력치가 6% 오릅니다. 옵션은 오르지 않습니다.'));
    right.appendChild(card);

    if (check.cost) right.appendChild(costCard(check.cost, check));
    else right.appendChild(el('p', 'fpw-note', check.reason));

    const btn = el('button', 'fpw-btn fpw-main', '강화');
    btn.type = 'button';
    withIcon(btn, 'up');
    btn.style.width = '100%';
    btn.disabled = !check.ok;
    btn.addEventListener('click', () => {
      const r = enhance(app.save, item.id);
      changed(r.ok ? itemTitle(findItem(app.save, item.id)) + ' 강화 완료' : r.reason);
    });
    right.appendChild(btn);
  }

  function renderReroll(item) {
    if (item.affixes.length === 0) {
      right.appendChild(el('p', 'fpw-note', '옵션이 없는 장비는 다시 뽑을 수 없습니다.'));
      return;
    }
    if (item.rerollIndex !== null) rerollIndex = item.rerollIndex;
    const pending = app.save.pendingReroll;
    const has = !!pending && pending.id === item.id;
    if (has) rerollIndex = pending.index;

    const card = el('div', 'fpw-card');
    card.appendChild(el('h3', '', '다시 뽑을 옵션 칸'));
    for (let i = 0; i < item.affixes.length; i++) {
      const locked = item.rerollIndex !== null && item.rerollIndex !== i;
      const b = el('button', 'fpw-btn fpw-slot' + (rerollIndex === i ? ' fpw-on' : ''));
      b.type = 'button';
      b.disabled = locked || has;
      b.appendChild(el('span', '', affixText(item.affixes[i])));
      b.appendChild(el('span', '', locked ? '고정됨' : rerollIndex === i ? '선택' : ''));
      b.addEventListener('click', () => { rerollIndex = i; render(); });
      card.appendChild(b);
    }
    card.appendChild(el('p', 'fpw-note', item.rerollIndex === null
      ? '처음 고른 칸이 이 장비의 다시 뽑기 칸으로 고정됩니다. 새 후보 2개와 기존 옵션 중 하나를 고릅니다.'
      : '이 장비는 ' + (item.rerollIndex + 1) + '번째 칸만 다시 뽑을 수 있습니다.'));
    right.appendChild(card);

    if (has) {
      right.appendChild(el('div', 'fpw-sub', '하나를 골라 주세요.'));
      const wrap = el('div', 'fpw-cands');
      const candidates = [item.affixes[pending.index]].concat(pending.options);
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const b = el('button', 'fpw-cand' + (i === 0 ? ' fpw-cur' : ''));
        b.type = 'button';
        b.appendChild(el('b', '', i === 0 ? '기존' : '새 후보 ' + i));
        b.appendChild(el('span', '', affixText(c)));
        b.addEventListener('click', () => {
          const r = rerollChoose(app.save, item.id, pending.index, c);
          if (r.ok) {
            changed('옵션을 바꿨습니다: ' + affixText(c));
          } else {
            changed('고를 수 없는 후보입니다.');
          }
        });
        wrap.appendChild(b);
      }
      right.appendChild(wrap);
      return;
    }

    if (pending) {
      right.appendChild(el('p', 'fpw-note', '다른 장비에 고르지 않은 다시 뽑기 후보가 있습니다. 먼저 그 후보를 고르세요.'));
      const go = el('button', 'fpw-btn fpw-main', '후보 고르러 가기');
      go.type = 'button';
      go.style.width = '100%';
      go.addEventListener('click', () => {
        selectedId = pending.id;
        rerollIndex = pending.index;
        say('');
        render();
      });
      right.appendChild(go);
      return;
    }

    const check = rerollIndex >= 0 ? rerollCheck(app.save, item.id, rerollIndex) : null;
    const cost = check ? check.cost : null;
    if (cost) right.appendChild(costCard(cost, check));
    else if (rerollIndex < 0) right.appendChild(el('p', 'fpw-note', '옵션 칸을 먼저 고르세요.'));
    const btn = el('button', 'fpw-btn fpw-main', '굴리기');
    btn.type = 'button';
    withIcon(btn, 'reroll');
    btn.style.width = '100%';
    btn.disabled = !check || !check.ok;
    btn.addEventListener('click', () => {
      const r = rerollRoll(app.save, item.id, rerollIndex, app.rng);
      if (r.ok) {
        changed('후보 ' + (r.candidates.length - 1) + '개가 나왔습니다. 하나를 고르세요.');
      } else {
        changed(r.reason);
      }
    });
    right.appendChild(btn);
  }

  // 바꿀 수 있는 전용 세트 장비가 하나라도 있으면 세트 바꾸기 탭을 보인다(확장 장비가 꺼져 있으면 없다)
  function hasSwap() {
    const list = app.save.stash;
    for (let i = 0; i < list.length; i++) if (swapSetChoices(list[i].setId).length > 0) return true;
    return false;
  }

  function renderSwap(item) {
    const choices = swapSetChoices(item.setId);
    if (choices.length === 0) {
      right.appendChild(el('p', 'fpw-note', '같은 인양사의 다른 전용 세트가 있는 전용 세트 장비만 세트를 바꿀 수 있습니다.'));
      return;
    }
    if (swapTo !== null && choices.indexOf(swapTo) < 0) swapTo = null;
    const card = el('div', 'fpw-card');
    card.appendChild(el('h3', '', '바꿀 세트'));
    for (let i = 0; i < choices.length; i++) {
      const s = SETS[choices[i]];
      const b = el('button', 'fpw-btn fpw-slot' + (swapTo === choices[i] ? ' fpw-on' : ''));
      b.type = 'button';
      b.appendChild(el('span', '', s.name));
      b.appendChild(el('span', '', swapTo === choices[i] ? '선택' : ''));
      b.addEventListener('click', () => { swapTo = choices[i]; render(); });
      card.appendChild(b);
      card.appendChild(el('p', 'fpw-note', '2부위: ' + s.desc2 + ' 4부위: ' + s.desc4));
    }
    card.appendChild(el('p', 'fpw-note', '세트 이름과 효과만 바뀝니다. 장비 레벨, 강화 단계, 옵션은 그대로입니다.'));
    right.appendChild(card);
    const check = swapTo !== null ? swapSetCheck(app.save, item.id, swapTo) : null;
    if (check && check.cost) right.appendChild(costCard(check.cost, check));
    else right.appendChild(el('p', 'fpw-note', '바꿀 세트를 먼저 고르세요.'));
    const btn = el('button', 'fpw-btn fpw-main', '세트 바꾸기');
    btn.type = 'button';
    withIcon(btn, 'swap');
    btn.style.width = '100%';
    btn.disabled = !check || !check.ok;
    btn.addEventListener('click', () => {
      const r = swapSet(app.save, item.id, swapTo);
      if (r.ok) swapTo = null;
      changed(r.ok ? '세트를 바꿨습니다: ' + itemTitle(findItem(app.save, item.id)) : r.reason);
    });
    right.appendChild(btn);
  }

  function render() {
    clear(root);
    const left = el('div', 'fpw-left');
    right = el('div', 'fpw-right');
    root.appendChild(left);
    root.appendChild(right);
    const bar = el('div', 'fpw-bar');
    const modes = [{ id: 'enhance', label: '강화', ic: 'up' }, { id: 'reroll', label: '다시 뽑기', ic: 'reroll' }];
    if (hasSwap()) modes.push({ id: 'swap', label: '세트 바꾸기', ic: 'swap' });
    else if (mode === 'swap') mode = 'enhance';
    for (let i = 0; i < modes.length; i++) {
      const m = modes[i];
      const b = el('button', 'fpw-btn' + (mode === m.id ? ' fpw-on' : ''), m.label);
      b.type = 'button';
      withIcon(b, m.ic);
      b.addEventListener('click', () => { mode = m.id; swapTo = null; say(''); render(); });
      bar.appendChild(b);
    }
    left.appendChild(bar);

    const st = el('div', 'fpw-status', status);
    st.setAttribute('role', 'status');
    left.appendChild(st);

    const item = selectedItem();
    left.appendChild(pickCard(item));
    if (!item) return;
    if (mode === 'enhance') renderEnhance(item);
    else if (mode === 'swap') renderSwap(item);
    else renderReroll(item);
  }

  render();
  return {
    refresh() {
      if (selectedId && !findItem(app.save, selectedId)) selectedId = null;
      render();
    },
  };
}
