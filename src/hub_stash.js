// 거점 보관함 탭. 브라우저 전용 모듈. 설계 4.29, 기획 5.2와 10.4.
// 120칸 격자, 슬롯 필터, 정렬, 일괄 분해, 임시 수령함. 저장 객체를 바꾸는 일은 모두 inventory.js가 한다.
import { STASH_SIZE } from './constants.js';
import { RARITIES, SLOTS, SLOT_INFO } from './data.js';
import { baseStatKind, baseStatValue } from './items.js';
import {
  findItem, isEquipped, equip, salvage, bulkSalvage, bulkSalvagePreview, toggleLock, claimOverflow,
} from './inventory.js';
import { renderItemCell, openItemSheet, itemTitle } from './ui_item.js';
import { el, clear, injectCss, openSheet, confirmDialog, fmt } from './dom.js';

const CSS = `
.fps-root{box-sizing:border-box;padding:8px;color:#eee;font:14px/1.4 system-ui,sans-serif}
.fps-bar{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
.fps-btn{box-sizing:border-box;min-height:44px;min-width:44px;padding:0 12px;border:0;border-radius:10px;background:#3a3f4d;color:#fff;font:14px system-ui,sans-serif;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.fps-btn:active{filter:brightness(1.25)}
.fps-btn[disabled]{opacity:.4;cursor:default}
.fps-btn.fps-on{background:#2a6a8a;font-weight:700}
.fps-btn.fps-main{background:#c9822b;font-weight:700}
.fps-count{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 0 8px;color:#aab;font-size:14px}
.fps-status{min-height:20px;margin:0 0 8px;color:#ffd24a;font-size:14px}
.fps-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}
.fps-grid .fpi-cell{min-width:0;min-height:0}
.fps-empty{box-sizing:border-box;aspect-ratio:1/1;border:1px dashed #333846;border-radius:10px}
.fps-over{margin:0 0 10px;padding:8px;border:1px solid #c9822b;border-radius:10px;background:#2a2118}
.fps-over h3{margin:0 0 4px;font-size:15px}
.fps-over p{margin:0 0 8px;color:#e8d5b8;font-size:14px}
.fps-sheet{color:#eee;font:15px/1.45 system-ui,sans-serif}
.fps-sheet h3{margin:0 0 8px;font-size:17px}
.fps-chk{display:flex;align-items:center;gap:10px;min-height:48px;cursor:pointer}
.fps-chk input{width:24px;height:24px;margin:0}
.fps-prev{margin:8px 0;padding:8px;border-radius:8px;background:#20232b;font-size:14px;white-space:pre-line}
.fps-row{display:flex;gap:10px;margin-top:12px}
.fps-row .fps-btn{flex:1;min-height:48px;font-size:15px}
@media (orientation:landscape) and (min-width:700px){.fps-grid{grid-template-columns:repeat(8,minmax(0,1fr))}}
`;

const SORTS = [
  { id: 'rarity', label: '희귀도' },
  { id: 'ilvl', label: '레벨' },
  { id: 'recent', label: '최근' },
];
const BULK_RARITIES = [0, 1, 2];

function yieldText(y) {
  const parts = [];
  if (y.scrap > 0) parts.push('고철 ' + fmt(y.scrap));
  if (y.dust > 0) parts.push('별가루 ' + fmt(y.dust));
  if (y.shard > 0) parts.push('궤도 핵편 ' + fmt(y.shard));
  if (y.glow > 0) parts.push('잔광 ' + fmt(y.glow));
  return parts.length > 0 ? parts.join(', ') : '없음';
}

export function createStashTab(container, app) {
  injectCss('fps-css', CSS);
  let filter = 'all';
  let sortId = 'rarity';
  let status = '';

  const root = el('div', 'fps-root');
  container.appendChild(root);

  // 장착 중인 같은 슬롯 장비보다 기본 능력치가 높은가
  function isUpgrade(item) {
    const curId = app.save.equipped[item.slot];
    if (!curId || curId === item.id) return false;
    const cur = findItem(app.save, curId);
    if (!cur || baseStatKind(cur.slot) !== baseStatKind(item.slot)) return false;
    return baseStatValue(item) > baseStatValue(cur) + 0.05;
  }

  function visibleItems() {
    const list = [];
    const stash = app.save.stash;
    for (let i = 0; i < stash.length; i++) {
      if (filter === 'all' || stash[i].slot === filter) list.push({ item: stash[i], order: i });
    }
    if (sortId === 'rarity') {
      list.sort((a, b) => b.item.rarity - a.item.rarity || b.item.ilvl - a.item.ilvl || b.order - a.order);
    } else if (sortId === 'ilvl') {
      list.sort((a, b) => b.item.ilvl - a.item.ilvl || b.item.rarity - a.item.rarity || b.order - a.order);
    } else {
      list.sort((a, b) => b.order - a.order);
    }
    return list;
  }

  function say(text) {
    status = text;
  }

  function changed(text) {
    say(text);
    app.persist();
    render();
  }

  function openSheetFor(item) {
    openItemSheet(item, {
      save: app.save,
      mode: 'stash',
      onEquip: (it) => {
        const r = equip(app.save, it.id);
        changed(r.ok ? itemTitle(it) + ' 장착' : r.reason);
      },
      onSalvage: (it) => {
        const r = salvage(app.save, it.id);
        changed(r.ok ? itemTitle(it) + ' 분해: ' + yieldText(r.yield) : r.reason);
      },
      onLock: (it) => {
        const locked = toggleLock(app.save, it.id);
        changed(itemTitle(it) + (locked ? ' 잠금' : ' 잠금 해제'));
      },
    });
  }

  function cellFor(item) {
    return renderItemCell(item, {
      equipped: isEquipped(app.save, item.id),
      upgrade: isUpgrade(item),
      onClick: openSheetFor,
    });
  }

  function openBulk() {
    const checked = new Set([0]);
    const box = el('div', 'fps-sheet');
    box.appendChild(el('h3', '', '일괄 분해'));
    box.appendChild(el('div', '', '잠금과 장착 중인 장비는 분해하지 않습니다.'));
    const preview = el('div', 'fps-prev');
    const doBtn = el('button', 'fps-btn fps-main', '분해');
    doBtn.type = 'button';
    const cancelBtn = el('button', 'fps-btn', '닫기');
    cancelBtn.type = 'button';
    const paint = () => {
      const rars = Array.from(checked);
      const p = bulkSalvagePreview(app.save, rars);
      preview.textContent = p.ids.length + '개 분해\n얻는 재료: ' + yieldText(p.yield);
      doBtn.disabled = p.ids.length === 0;
    };
    for (let i = 0; i < BULK_RARITIES.length; i++) {
      const r = BULK_RARITIES[i];
      const label = el('label', 'fps-chk');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = checked.has(r);
      cb.addEventListener('change', () => {
        if (cb.checked) checked.add(r);
        else checked.delete(r);
        paint();
      });
      const name = el('span', '', RARITIES[r].name);
      name.style.color = RARITIES[r].color;
      label.appendChild(cb);
      label.appendChild(name);
      box.appendChild(label);
    }
    box.appendChild(preview);
    const row = el('div', 'fps-row');
    row.appendChild(cancelBtn);
    row.appendChild(doBtn);
    box.appendChild(row);
    const handle = openSheet(box, {});
    cancelBtn.addEventListener('click', () => handle.close());
    doBtn.addEventListener('click', async () => {
      const rars = Array.from(checked);
      const p = bulkSalvagePreview(app.save, rars);
      if (p.ids.length === 0) return;
      const ok = await confirmDialog(
        p.ids.length + '개를 분해할까요?\n얻는 재료: ' + yieldText(p.yield), '분해', '취소',
      );
      if (!ok) return;
      const r = bulkSalvage(app.save, rars);
      handle.close();
      changed(r.count + '개 분해: ' + yieldText(r.yield));
    });
    paint();
  }

  function render() {
    clear(root);
    const save = app.save;

    // 필터와 정렬
    const filterBar = el('div', 'fps-bar');
    const filters = [{ id: 'all', label: '전체' }];
    for (let i = 0; i < SLOTS.length; i++) filters.push({ id: SLOTS[i], label: SLOT_INFO[SLOTS[i]].name });
    for (let i = 0; i < filters.length; i++) {
      const f = filters[i];
      const b = el('button', 'fps-btn' + (filter === f.id ? ' fps-on' : ''), f.label);
      b.type = 'button';
      b.addEventListener('click', () => { filter = f.id; render(); });
      filterBar.appendChild(b);
    }
    root.appendChild(filterBar);

    const sortBar = el('div', 'fps-bar');
    for (let i = 0; i < SORTS.length; i++) {
      const s = SORTS[i];
      const b = el('button', 'fps-btn' + (sortId === s.id ? ' fps-on' : ''), s.label);
      b.type = 'button';
      b.addEventListener('click', () => { sortId = s.id; render(); });
      sortBar.appendChild(b);
    }
    const bulkBtn = el('button', 'fps-btn', '일괄 분해');
    bulkBtn.type = 'button';
    bulkBtn.addEventListener('click', openBulk);
    sortBar.appendChild(bulkBtn);
    root.appendChild(sortBar);

    const count = el('div', 'fps-count');
    count.appendChild(el('span', '', '보관함 ' + save.stash.length + '/' + STASH_SIZE));
    root.appendChild(count);

    const st = el('div', 'fps-status', status);
    st.setAttribute('role', 'status');
    root.appendChild(st);

    // 임시 수령함
    if (save.overflow.length > 0) {
      const over = el('div', 'fps-over');
      over.appendChild(el('h3', '', '임시 수령함 ' + save.overflow.length + '개'));
      over.appendChild(el('p', '', '보관함이 가득 차서 넘친 장비입니다. 비우기 전에는 출격할 수 없습니다.'));
      const og = el('div', 'fps-grid');
      for (let i = 0; i < save.overflow.length; i++) og.appendChild(cellFor(save.overflow[i]));
      over.appendChild(og);
      const claim = el('button', 'fps-btn fps-main', '보관함으로 옮기기');
      claim.type = 'button';
      claim.style.marginTop = '8px';
      claim.disabled = save.stash.length >= STASH_SIZE;
      claim.addEventListener('click', () => {
        const moved = claimOverflow(save);
        const left = save.overflow.length;
        changed(moved + '개를 옮겼습니다.' + (left > 0 ? ' 보관함이 가득 차서 ' + left + '개가 남았습니다. 분해해서 비우세요.' : ''));
      });
      over.appendChild(claim);
      root.appendChild(over);
    }

    // 격자
    const grid = el('div', 'fps-grid');
    const list = visibleItems();
    for (let i = 0; i < list.length; i++) grid.appendChild(cellFor(list[i].item));
    if (filter === 'all') {
      for (let i = save.stash.length; i < STASH_SIZE; i++) grid.appendChild(el('div', 'fps-empty'));
    } else if (list.length === 0) {
      root.appendChild(el('p', 'fps-count', '이 슬롯의 장비가 없습니다.'));
    }
    root.appendChild(grid);
  }

  render();
  return {
    refresh() { render(); },
    setFilter(slot) {
      filter = slot && slot !== 'all' && SLOTS.indexOf(slot) >= 0 ? slot : 'all';
      render();
    },
  };
}
