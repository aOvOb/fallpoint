// 작은 인라인 SVG 아이콘. 직접 그린 단순 도형이며 외부 아이콘 글꼴이나 이미지를 쓰지 않는다. 브라우저 전용 모듈.
// 선과 채움은 현재 글자색(currentColor)을 따른다. 단추 안 글자 앞에 붙이는 쓰임이 기본이다.
const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  // 탭
  sortie: ['M12 3v11', 'M7 10l5 6 5-6', 'M4 20h16'],
  equip: ['M3 6l5-3h8l5 3v6l-3 1v8H6v-8l-3-1z'],
  stash: ['M3 8l9-5 9 5v10l-9 4-9-4z', 'M3 8l9 5 9-5', 'M12 13v9'],
  workshop: ['M14 4a5 5 0 0 0-4 7L3 18l3 3 7-7a5 5 0 0 0 7-4l-3 3-3-1-1-3z'],
  crew: ['M12 4a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4z', 'M5.5 20c0-4 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5z'],
  gear: [
    'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    'M12 2l1.6 3 3.3-.8.8 3.3 3 1.6-1.9 2.8 1.9 2.8-3 1.6-.8 3.3-3.3-.8L12 22l-1.6-3-3.3.8-.8-3.3-3-1.6L5.2 12 3.3 9.2l3-1.6.8-3.3 3.3.8z',
  ],
  // 방식
  flag: ['M5 21V4', 'M5 4h12l-2.5 4L17 12H5'],
  deep: ['M6 5l6 6 6-6', 'M6 12l6 6 6-6'],
  // 단추
  play: ['M8 5v14l11-7z'],
  home: ['M4 11l8-7 8 7', 'M6 10v10h12V10'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  check: ['M5 12l5 5 9-10'],
  install: ['M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M12 8v6', 'M9.5 12l2.5 2.5 2.5-2.5'],
  share: ['M12 15V4', 'M8 8l4-4 4 4', 'M6 11H5v9h14v-9h-1'],
  list: ['M4 6h16', 'M4 12h16', 'M4 18h10'],
  sort: ['M4 7h16', 'M7 12h10', 'M10 17h4'],
  grid: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  spark: ['M12 3v5', 'M12 16v5', 'M3 12h5', 'M16 12h5', 'M6 6l3 3', 'M15 15l3 3', 'M18 6l-3 3', 'M9 15l-3 3'],
  up: ['M12 19V5', 'M6 11l6-6 6 6'],
  reroll: ['M20 12a8 8 0 1 1-2.5-5.8', 'M20 4v5h-5'],
  lock: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  swap: ['M5 8h14', 'M15 4l4 4-4 4', 'M19 16H5', 'M9 12l-4 4 4 4'],
};

export const ICON_NAMES = Object.freeze(Object.keys(PATHS));

// opts: fill(면을 옅게 채움), bare(글자 옆 여백 없음)
export function icon(name, opts) {
  const o = opts || {};
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  s.setAttribute('class', 'fp-mi');
  s.setAttribute('width', '1.2em');
  s.setAttribute('height', '1.2em');
  s.style.cssText = 'flex:none;vertical-align:-0.22em;' + (o.bare ? '' : 'margin-right:.38em;');
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('fill', o.fill ? 'currentColor' : 'none');
  g.setAttribute('fill-opacity', '0.25');
  g.setAttribute('stroke', 'currentColor');
  g.setAttribute('stroke-width', '2');
  g.setAttribute('stroke-linejoin', 'round');
  g.setAttribute('stroke-linecap', 'round');
  const list = PATHS[name] || [];
  for (let i = 0; i < list.length; i++) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', list[i]);
    g.appendChild(p);
  }
  s.appendChild(g);
  return s;
}

// 단추나 줄 앞쪽에 아이콘을 붙이고 그 노드를 돌려준다.
export function withIcon(node, name, opts) {
  node.insertBefore(icon(name, opts), node.firstChild);
  return node;
}
