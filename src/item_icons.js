// 인라인 도형은 icons/items와 icons/gear의 SVG와 같다. 아이콘 파일 요청 없이 그린다.
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);   // Object.hasOwn은 iOS 15.4 미만에 없다
const BOOST_ART = {
  core: '<path d="M32 5 53 17v29L32 59 11 46V17Z" fill="#81e6df"/><path d="m35 13-15 22h11l-3 16 16-23H33Z" fill="#e9f2ff"/>',
  head: '<circle cx="32" cy="32" r="24" fill="#81e6df"/><circle cx="32" cy="32" r="14" fill="#101a32"/><path d="M32 21v6m0 10v6M21 32h6m10 0h6" fill="none" stroke="#e9f2ff" stroke-width="4"/>',
  spring: '<circle cx="30" cy="33" r="21" fill="#e9f2ff"/><path d="M32 45c-17 2-19-19-5-22 12-3 17 15 5 15-5 0-6-6-2-7M44 15l9-5m-3 13 8-2" fill="none" stroke="#101a32" stroke-width="4"/>',
  rifle: '<path d="M12 47h12l12-15m-12 15 12 6M24 47l5-24" fill="none" stroke="#81e6df" stroke-width="6"/><path d="m25 23 1-10 9-7 2 11-6 9Zm10 6 9-9 12-1-4 11-12 6Zm1 19 12-3 10 4-7 8-14-2Z" fill="#ffad57"/>',
  shotgun: '<path d="m31 15 6 10 13-3-6 11 8 9-13 1-6 13-7-13-13 1 6-11-6-9 12 2Z" fill="#ffad57"/><path d="m9 7 9 3-4 9Zm46 3 3 10-10-3ZM6 48l11 1-6 9Z" fill="#e9f2ff"/>',
  module: '<path d="M15 8v8m17-8v8m17-8v8M15 48v8m17-8v8m17-8v8" fill="none" stroke="#81e6df" stroke-width="5"/><rect x="8" y="14" width="48" height="36" rx="7" fill="#e9f2ff"/><path d="M27 20h10v7h8v10h-8v7H27v-7h-8V27h8Z" fill="#81e6df"/>',
  body: '<path d="M32 7 55 15v14c0 14-9 23-23 29C18 52 9 43 9 29V15Z" fill="#e9f2ff"/><path d="m32 16 14 5v9c0 9-5 15-14 20-9-5-14-11-14-20v-9Z" fill="#81e6df"/><path d="m24 31 6 6 11-11" fill="none" stroke="#101a32" stroke-width="4"/>',
  sap: '<path d="M22 8h20v10l7 9v17c0 7-5 12-12 12H27c-7 0-12-5-12-12V27l7-9Z" fill="#e9f2ff"/><path d="M16 33c13-9 23 8 32 0v11c0 7-5 11-12 11h-8c-7 0-12-4-12-11Z" fill="#81e6df"/><rect x="21" y="7" width="22" height="10" rx="3" fill="#81e6df"/>',
  legs: '<path d="m23 8 17 2 10 19-16 12 13 7v9H23L13 40l17-14Z" fill="#81e6df"/><circle cx="38" cy="29" r="7" fill="#e9f2ff"/><path d="M10 18h9M6 27h9" fill="none" stroke="#e9f2ff" stroke-width="4"/>',
  magnet: '<path d="M9 21h13v18a10 10 0 0 0 20 0V21h13v18a23 23 0 0 1-46 0Z" fill="#ffad57"/><path d="M9 16h13v12H9Zm33 0h13v12H42Z" fill="#e9f2ff"/><path d="m32 5 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="#ffad57"/>',
  rail: '<path d="M12 21h8v22h-8Zm17-5h8v32h-8Zm17-5h8v42h-8Z" fill="#81e6df"/><path d="M5 27h45l10 5-10 5H5Z" fill="#e9f2ff"/>',
  arc: '<path d="m33 5-24 27h19l-4 14 30-29H36l5-12Z" fill="#81e6df"/><path d="m42 32-11 17h10l-3 10 18-17H45l6-10Z" fill="#e9f2ff"/><circle cx="12" cy="13" r="4" fill="#e9f2ff"/><circle cx="13" cy="49" r="4" fill="#e9f2ff"/>',
  eye: '<path d="M5 32c15-24 39-24 54 0-15 24-39 24-54 0Z" fill="#e9f2ff"/><path d="M32 18c-13 9-13 19 0 28 13-9 13-19 0-28Z" fill="#ffad57"/><path d="M32 27v10" fill="none" stroke="#101a32" stroke-width="4"/>',
  ring: '<path d="M32 7a25 25 0 1 1 0 50 25 25 0 1 1 0-50Zm0 12a13 13 0 1 0 0 26 13 13 0 1 0 0-26Z" fill="#81e6df" fill-rule="evenodd"/><path d="m32 7 9 9-9 10-9-10Z" fill="#e9f2ff"/>',
  coolant: '<circle cx="32" cy="32" r="23" fill="#81e6df"/><path d="M32 17v30M19 24l26 16m0-16L19 40" fill="none" stroke="#101a32" stroke-width="5"/><path d="m41 6 13 2-2 13-5-5Z" fill="#e9f2ff"/><path d="m23 58-13-2 2-13 5 5Z" fill="#e9f2ff"/>',
  fuel: '<rect x="19" y="10" width="26" height="37" rx="9" fill="#e9f2ff"/><path d="M19 22h26v13H19Z" fill="#ffad57"/><path d="m24 44 1 9 7 7 7-7 1-9Z" fill="#ffad57"/><rect x="26" y="5" width="12" height="10" rx="3" fill="#e9f2ff"/>',
  leech: '<path d="M32 4c9 14 18 22 18 34a18 18 0 0 1-36 0C14 26 23 18 32 4Z" fill="#ff6b81"/><path d="M32 22v26m-7-12 7 12 7-12" fill="none" stroke="#e9f2ff" stroke-width="5"/>',
  loader: '<rect x="10" y="17" width="44" height="35" rx="6" fill="#81e6df"/><path d="m16 22 7-13 7 13v22H16Zm18 0 7-13 7 13v22H34Z" fill="#ffad57"/><path d="M13 37h38" fill="none" stroke="#101a32" stroke-width="4"/>',
  amp: '<path d="M24 7h16v17h13L32 45 11 24h13Z" fill="#ffad57"/><path d="M8 44c-8 11 56 11 48 0" fill="none" stroke="#e9f2ff" stroke-width="5"/><path d="M18 57h28" fill="none" stroke="#ffad57" stroke-width="4"/>',
  wick: '<path d="M32 5c2 11 16 14 15 27-1 9-7 14-15 14-10 0-16-7-16-15 0-7 5-12 10-16 0 6 1 7 3 9Z" fill="#ffad57"/><path d="M32 25c-1 7-7 9-7 14 0 4 3 7 7 7s7-3 7-7c0-5-4-7-7-14Z" fill="#e9f2ff"/><rect x="20" y="45" width="24" height="12" rx="4" fill="#e9f2ff"/>',
  scanner: '<path d="M16 21a23 23 0 0 1 32 0M7 13a35 35 0 0 1 50 0" fill="none" stroke="#81e6df" stroke-width="5"/><path d="M32 24 47 56H17Z" fill="#e9f2ff"/><circle cx="32" cy="34" r="7" fill="#81e6df"/><path d="M12 57h40" fill="none" stroke="#81e6df" stroke-width="5"/>',
};

// 칼 계열(노을)이 보는 보조 무장 그림(WEAPON_CLASS_DESIGN 2.2). 자홍 초승달 칼 기운
const BLADE_BOOST_ART = {
  rifle: '<path d="M8 22c10-12 24-14 34-8-12-1-22 3-34 8Z" fill="#ff6ad5"/><path d="M14 40c10-12 24-14 34-8-12-1-22 3-34 8Z" fill="#e9f2ff"/><path d="M20 58c10-12 24-14 34-8-12-1-22 3-34 8Z" fill="#ff6ad5"/>',
  shotgun: '<path d="M32 6a26 26 0 1 1-26 26c4 10 14 18 26 18a18 18 0 0 0 0-36Z" fill="#ff6ad5"/><circle cx="32" cy="32" r="7" fill="#e9f2ff"/>',
  rail: '<path d="M4 36 52 30l8 3-8 3Z" fill="#e9f2ff"/><path d="M4 36h40" fill="none" stroke="#ff6ad5" stroke-width="5"/><path d="M8 26c6-4 12-5 18-4-6 2-11 4-18 4Zm0 20c6 4 12 5 18 4-6-2-11-4-18-4Z" fill="#ff6ad5"/>',
  arc: '<path d="M6 50 22 30l12 14 18-26" fill="none" stroke="#ff6ad5" stroke-width="6"/><circle cx="22" cy="30" r="5" fill="#e9f2ff"/><circle cx="34" cy="44" r="5" fill="#e9f2ff"/><circle cx="52" cy="18" r="5" fill="#e9f2ff"/>',
  loader: '<path d="M14 44c10-16 28-20 42-12-16-2-28 4-42 12Z" fill="#ff6ad5"/><path d="M8 30c10-14 26-18 38-10-14-2-26 3-38 10Z" fill="#e9f2ff"/><path d="M6 52h14M10 58h14" fill="none" stroke="#e9f2ff" stroke-width="4"/>',
};

const GEAR_ART = {
  weapon: '<path d="M9 15h42l7 7v12H40l-5 19H22l3-19H9Z" fill="#e9f2ff"/><path d="M9 20h42v9H9Z" fill="#81e6df"/>',
  head: '<path d="M9 45V29a23 23 0 0 1 46 0v16l-10 9H19Z" fill="#e9f2ff"/><path d="M9 28h46v13l-14 5H23L9 41Z" fill="#81e6df"/><path d="M24 34h16" fill="none" stroke="#101a32" stroke-width="4"/>',
  body: '<path d="m6 15 15-7 6 7h10l6-7 15 7-4 18-8 5-3 16H21l-3-16-8-5Z" fill="#e9f2ff"/><path d="m19 22 13 6 13-6-5 14-8 7-8-7Z" fill="#81e6df"/>',
  legs: '<path d="M14 8h36l-2 23 5 15v10H36l-4-24-4 24H11V46l5-15Z" fill="#e9f2ff"/><path d="M14 21h13l-2 10H16Zm23 0h13l-2 10h-9Z" fill="#81e6df"/>',
  core: '<path d="M32 5 54 17v30L32 59 10 47V17Z" fill="#e9f2ff"/><path d="m32 14 14 18-14 18-14-18Z" fill="#81e6df"/><path d="M18 32h28" fill="none" stroke="#101a32" stroke-width="4"/>',
  module: '<path d="M21 7v10m11-10v10m11-10v10M21 47v10m11-10v10m11-10v10M7 21h10m-10 11h10M7 43h10m30-22h10M47 32h10m-10 11h10" fill="none" stroke="#81e6df" stroke-width="4"/><rect x="13" y="13" width="38" height="38" rx="6" fill="#e9f2ff"/><rect x="22" y="22" width="20" height="20" rx="4" fill="#81e6df"/>',
  rifle: '<path d="M5 25h12l5-8h23v6h14v8H45l-4 7H30l-2 13H17l3-15H5Z" fill="#e9f2ff"/><path d="M26 32h10l5 12-9 5Z" fill="#81e6df"/><path d="M28 23h10" fill="none" stroke="#101a32" stroke-width="4"/>',
  shotgun: '<path d="M5 30h11l5-10h36v17H32l-5 9H13l3-7H5Z" fill="#e9f2ff"/><path d="M32 20h25v17H32Z" fill="#81e6df"/><path d="M36 28h21" fill="none" stroke="#101a32" stroke-width="4"/>',
  rail: '<path d="M5 19h48l6 5v5H29v6h30v5l-6 5H31l-5 8H14l3-12H5Z" fill="#e9f2ff"/><path d="M22 25h32v14H22Z" fill="#81e6df"/><path d="M35 20v24m9-24v24" fill="none" stroke="#101a32" stroke-width="4"/>',
};

// 총포가 아닌 무기 계열의 그림(WEAPON_CLASS_DESIGN 1.6). 계열마다 빠름, 넓음, 한 방 틀 하나씩이다. 없으면 총포 그림을 쓴다.
const CLASS_ART = {
  blade: {
    // 날랜 칼: 가늘고 짧은 날과 손잡이
    rifle: '<path d="M48 6 56 8 26 40 22 36Z" fill="#e9f2ff"/><path d="m17 37 10 10-3 3-10-10Z" fill="#81e6df"/><path d="m19 45-9 9" fill="none" stroke="#81e6df" stroke-width="6"/>',
    // 넓은 칼: 넓은 날과 굵은 손잡이
    shotgun: '<path d="M44 4c8 2 14 8 16 16L30 46 18 34Z" fill="#e9f2ff"/><path d="m40 14-18 18" fill="none" stroke="#81e6df" stroke-width="4"/><path d="m13 33 18 18-4 4L9 37Z" fill="#81e6df"/><path d="m16 48-9 9" fill="none" stroke="#e9f2ff" stroke-width="6"/>',
    // 찌르는 칼: 길고 곧은 날과 둥근 막이
    rail: '<path d="M59 5 30 40l-6-6Z" fill="#e9f2ff"/><circle cx="25" cy="39" r="8" fill="#81e6df"/><path d="m20 44-12 12" fill="none" stroke="#e9f2ff" stroke-width="6"/>',
  },
  bolt: {
    // 빠른 살: 짧은 화살 둘
    rifle: '<path d="M8 40 44 14M12 52l36-26" fill="none" stroke="#e9f2ff" stroke-width="5"/><path d="m44 6 12 2-4 12Zm4 12 12 2-4 12Z" fill="#81e6df"/>',
    // 갈래 살: 부채꼴로 퍼지는 화살 셋
    shotgun: '<path d="M10 54 30 12M10 54l38-24M10 54l44 0" fill="none" stroke="#e9f2ff" stroke-width="5"/><path d="m27 4 9 9-11 3Zm23 20 6 11-12 0Zm6 25 6 5-6 5Z" fill="#81e6df"/>',
    // 쇠살: 굵고 긴 쇠 살 하나
    rail: '<path d="M6 46 46 18" fill="none" stroke="#e9f2ff" stroke-width="9"/><path d="m42 8 18 4-8 16Z" fill="#81e6df"/><path d="m6 46 2 10 8-6Z" fill="#81e6df"/>',
  },
  hive: {
    // 침 벌통: 육각 통과 앞으로 나간 침 하나
    rifle: '<path d="M22 12 38 12 46 26 38 40 22 40 14 26Z" fill="#e9f2ff"/><path d="M22 20h16M20 28h20" fill="none" stroke="#81e6df" stroke-width="4"/><path d="m46 46 12 12" fill="none" stroke="#81e6df" stroke-width="5"/>',
    // 떼 벌통: 육각 통과 흩어진 반디 넷
    shotgun: '<path d="M18 18 32 18 39 30 32 42 18 42 11 30Z" fill="#e9f2ff"/><path d="M18 26h14M17 34h16" fill="none" stroke="#81e6df" stroke-width="4"/><circle cx="50" cy="12" r="5" fill="#81e6df"/><circle cx="55" cy="30" r="5" fill="#81e6df"/><circle cx="48" cy="48" r="5" fill="#81e6df"/><circle cx="32" cy="56" r="4" fill="#81e6df"/>',
    // 빛 벌통: 육각 통과 곧게 뻗는 빛줄기
    rail: '<path d="M10 22 24 22 31 34 24 46 10 46 3 34Z" fill="#e9f2ff"/><path d="M31 34h29" fill="none" stroke="#81e6df" stroke-width="7"/><path d="M31 34h29" fill="none" stroke="#e9f2ff" stroke-width="2.5"/>',
  },
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const activeArt = new WeakMap();

// blade가 참이면 칼 계열 판 그림이 있는 아이템은 그 그림을 쓴다
export function boostIconArt(id, blade = false) {
  if (blade && hasOwn(BLADE_BOOST_ART, id)) return BLADE_BOOST_ART[id];
  return hasOwn(BOOST_ART, id) ? BOOST_ART[id] : '';
}

export function gearIconArt(slot, weaponType, weaponClass) {
  if (slot === 'weapon' && (weaponType === 'rifle' || weaponType === 'shotgun' || weaponType === 'rail')) {
    if (weaponClass && hasOwn(CLASS_ART, weaponClass)) return CLASS_ART[weaponClass][weaponType];
    return GEAR_ART[weaponType];
  }
  return hasOwn(GEAR_ART, slot) ? GEAR_ART[slot] : GEAR_ART.weapon;
}

// 바닥 드롭과 줍기 이름표가 칼 판 그림을 쓸지(원정마다 HUD가 정한다)
let iconBlade = false;
export function setIconBlade(on) {
  iconBlade = on === true;
}

export function itemIconArt(item) {
  if (!item) return '';
  if (item.relic) return boostIconArt(item.relic, iconBlade);
  return item.slot ? gearIconArt(item.slot, item.weaponType, item.weaponClass) : '';
}

export function setItemIconArt(node, art) {
  if (activeArt.get(node) === art) return;
  activeArt.set(node, art);
  node.firstChild.innerHTML = art;
  node.style.display = art ? '' : 'none';
}

export function createItemIcon(art, className = '') {
  const node = document.createElementNS(SVG_NS, 'svg');
  node.setAttribute('viewBox', '0 0 64 64');
  node.setAttribute('aria-hidden', 'true');
  if (className) node.setAttribute('class', className);
  const shapes = document.createElementNS(SVG_NS, 'g');
  shapes.setAttribute('stroke', '#101a32');
  shapes.setAttribute('stroke-width', '3.5');
  shapes.setAttribute('stroke-linecap', 'round');
  shapes.setAttribute('stroke-linejoin', 'round');
  node.appendChild(shapes);
  setItemIconArt(node, art);
  return node;
}
