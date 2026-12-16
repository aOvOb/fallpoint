// 스킬 아이콘(24x24 인라인 SVG 문자열). 전투 화면의 스킬 버튼(input.js)과 거점 인양사 탭(hub_crew.js)이 같이 쓴다.
// 모두 이 파일의 고정 상수이므로 innerHTML에 넣어도 된다. 스킬 아이콘은 스킬 id가 키, 패시브 아이콘은 인양사 id가 키다.
import { SKILL_DEFS } from './skilldefs.js';

const ICON_ATTR = 'viewBox="0 0 24 24" aria-hidden="true"';
// 스킬 아이콘은 스킬 id가 키다. 버튼 칸(skillA, B, C)에 어떤 스킬이 들어가는지는 setKit이 정한다.
const ICONS = {
  // 폭발하는 탄: 불꽃 별 위에 탄 알맹이
  shatter: '<svg ' + ICON_ATTR + '><path d="M12 1l2 5.5L19.5 4 17 9.5 23 12l-6 2.5 2.5 5.5-5.5-2.5L12 23l-2-5.5L4.5 20 7 14.5 1 12l6-2.5L4.5 4 10 6.5z" fill="#ff8a3d"/><circle cx="12" cy="12" r="4.6" fill="#ffe08a"/><circle cx="12" cy="12" r="2" fill="#fff"/></svg>',
  // 내려꽂히는 빛기둥: 기둥, 끝 화살촉, 바닥 고리
  orbital: '<svg ' + ICON_ATTR + '><rect x="9.2" y="0.5" width="5.6" height="14" rx="1.5" fill="#8fe8ff"/><rect x="11" y="0.5" width="2" height="14" fill="#fff"/><path d="M5.5 13.5L12 20.5l6.5-7z" fill="#8fe8ff"/><ellipse cx="12" cy="21.8" rx="9.5" ry="1.8" fill="none" stroke="#8fe8ff" stroke-width="1.4"/></svg>',
  // 내리꽂기: 왼쪽 위에서 오른쪽 아래로 떨어지는 알맹이와 꼬리 두 줄, 닿는 곳의 반원 충격파 두 겹(호박색)
  dive: '<svg ' + ICON_ATTR + '><path d="M2.5 3.5l5.5 6M6.5 1.5l4.5 5" fill="none" stroke="#FFB347" stroke-width="1.8" stroke-linecap="round" opacity=".75"/><circle cx="12.5" cy="13" r="4.2" fill="#FFB347"/><circle cx="13" cy="13.4" r="1.8" fill="#fff"/><path d="M7.5 22a8 8 0 0 1 16 0" fill="none" stroke="#FFB347" stroke-width="1.6" stroke-linecap="round"/><path d="M11.5 22a4 4 0 0 1 8 0" fill="none" stroke="#FFB347" stroke-width="1.6" stroke-linecap="round"/></svg>',
  dash: '<svg ' + ICON_ATTR + '><path d="M3.5 5l8 7-8 7M12.5 5l8 7-8 7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // 활공: 펼친 날개 한 쌍과 몸통
  glide: '<svg ' + ICON_ATTR + '><path d="M12 8.5C9.5 7 5.5 7 1.5 9.5c2.5.3 4.5 1.4 5.5 3.4 1.4-1.2 3.2-1.9 5-1.9zM12 8.5c2.5-1.5 6.5-1.5 10.5 1-2.5.3-4.5 1.4-5.5 3.4-1.4-1.2-3.2-1.9-5-1.9z" fill="#8fe8ff"/><path d="M12 7v12" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>',
  jump: '<svg ' + ICON_ATTR + '><path d="M12 21V5M5 11.5L12 4.5l7 7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
// 노을의 스킬 아이콘(자홍). 다른 인양사의 아이콘은 단계마다 더하고, 없는 것은 이름 첫 글자 아이콘을 쓴다.
const MAG = '#FF6AD5';
ICONS.cleave = '<svg ' + ICON_ATTR + '><path d="M3 21C9 9 14 5 21 3 17 9 13 15 3 21z" fill="' + MAG + '"/><path d="M5 19L18 6" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';
ICONS.burst = '<svg ' + ICON_ATTR + '><path d="M12 2l4.5 10L12 22 7.5 12z" fill="' + MAG + '"/><path d="M12 6l2 6-2 6-2-6z" fill="#fff"/><path d="M2 12h4M18 12h4" stroke="' + MAG + '" stroke-width="2" stroke-linecap="round"/></svg>';
ICONS.whirl = '<svg ' + ICON_ATTR + '><path d="M12 3a9 9 0 0 1 8.5 6M12 21a9 9 0 0 1-8.5-6" fill="none" stroke="' + MAG + '" stroke-width="3" stroke-linecap="round"/><path d="M21.5 4.5v6h-6M2.5 19.5v-6h6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 이단 점프: 아래 발판 줄과 위로 겹친 꺾쇠 둘
ICONS.double = '<svg ' + ICON_ATTR + '><path d="M5 13l7-6 7 6M5 20l7-6 7 6" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 3.5h10" stroke="' + MAG + '" stroke-width="2.4" stroke-linecap="round"/></svg>';
ICONS.flit = '<svg ' + ICON_ATTR + '><path d="M3 7h8M1 12h10M3 17h8" stroke="' + MAG + '" stroke-width="2" stroke-linecap="round" opacity=".7"/><path d="M11 5l9 7-9 7" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 가람의 스킬 아이콘(호박)
const AMB = '#FFB02E';
ICONS.turret = '<svg ' + ICON_ATTR + '><path d="M4 21l2.5-7h11L20 21z" fill="' + AMB + '"/><rect x="9" y="5" width="6" height="9" rx="1" fill="#fff"/><rect x="10.5" y="2" width="3" height="5" fill="' + AMB + '"/></svg>';
ICONS.brace = '<svg ' + ICON_ATTR + '><path d="M12 2l5 10h-3.5v8h-3v-8H7z" fill="' + AMB + '"/><path d="M4 21h16" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
ICONS.barrage = '<svg ' + ICON_ATTR + '><circle cx="5" cy="18" r="3" fill="' + AMB + '"/><circle cx="12" cy="12" r="3.4" fill="' + AMB + '"/><circle cx="19" cy="6" r="3.8" fill="' + AMB + '"/><circle cx="19" cy="6" r="1.6" fill="#fff"/><path d="M7.5 15.5l2-2M14.5 9.5l2-2" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';
ICONS.recoil = '<svg ' + ICON_ATTR + '><path d="M3 20c4-1 6-4 9-9s5-6 9-6" fill="none" stroke="' + AMB + '" stroke-width="3" stroke-linecap="round"/><path d="M17 3l5 2-2 5z" fill="#fff"/><path d="M2 14l4 2M6 9l3 3" stroke="' + AMB + '" stroke-width="1.8" stroke-linecap="round" opacity=".7"/></svg>';
// 다온의 스킬 아이콘(연두)
const LIME = '#C6FF4A';
ICONS.seekers = '<svg ' + ICON_ATTR + '><path d="M3 20c4-1 6-4 7-8M3 20c3 1 7 0 10-3" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><path d="M14 4l4 4-4 4-4-4z" fill="' + LIME + '"/><path d="M20 12l3 3-3 3-3-3z" fill="' + LIME + '"/><path d="M8 13l2.5 2.5L8 18l-2.5-2.5z" fill="' + LIME + '"/></svg>';
ICONS.nest = '<svg ' + ICON_ATTR + '><path d="M12 2l8 4.6v9.2L12 20.4 4 15.8V6.6z" fill="none" stroke="' + LIME + '" stroke-width="2.4" stroke-linejoin="round"/><circle cx="12" cy="11" r="2.4" fill="#fff"/><circle cx="8" cy="8.5" r="1.2" fill="' + LIME + '"/><circle cx="16" cy="13.5" r="1.2" fill="' + LIME + '"/></svg>';
ICONS.ward = '<svg ' + ICON_ATTR + '><circle cx="12" cy="12" r="8" fill="none" stroke="' + LIME + '" stroke-width="2.2" stroke-dasharray="3.2 2.8"/><circle cx="12" cy="12" r="2.6" fill="#fff"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" stroke="' + LIME + '" stroke-width="2" stroke-linecap="round"/></svg>';
ICONS.lift = '<svg ' + ICON_ATTR + '><path d="M3 15c4-5 10-5 18 0" fill="none" stroke="' + LIME + '" stroke-width="2.8" stroke-linecap="round"/><path d="M21 15l-5.5-.5 2-4.5z" fill="#fff"/><circle cx="6" cy="19" r="1.6" fill="' + LIME + '"/><circle cx="12" cy="20" r="1.6" fill="' + LIME + '"/></svg>';
// 나래의 스킬 아이콘(박하)
const MINT = '#9DFFE0';
ICONS.quill = '<svg ' + ICON_ATTR + '><path d="M3 21L19 5" stroke="' + MINT + '" stroke-width="3" stroke-linecap="round"/><path d="M19 5l-1 6-5-5z" fill="#fff"/><path d="M7 17l-2-5M11 13l-2-5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>';
ICONS.twister = '<svg ' + ICON_ATTR + '><path d="M4 5h16M6 10h12M8 15h8M10 20h4" stroke="' + MINT + '" stroke-width="2.8" stroke-linecap="round"/><circle cx="12" cy="3.5" r="1.6" fill="#fff"/></svg>';
ICONS.strafe = '<svg ' + ICON_ATTR + '><path d="M5 3v6M12 3v6M19 3v6" stroke="' + MINT + '" stroke-width="2.6" stroke-linecap="round"/><circle cx="5" cy="15" r="2.6" fill="#fff"/><circle cx="12" cy="18" r="2.6" fill="#fff"/><circle cx="19" cy="15" r="2.6" fill="#fff"/></svg>';
ICONS.gust = '<svg ' + ICON_ATTR + '><path d="M12 2l7 9h-4.5v11h-5V11H5z" fill="' + MINT + '"/><path d="M4 21h16" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>';
ICONS.hover = '<svg ' + ICON_ATTR + '><path d="M12 9C9.5 7.5 5.5 7.5 1.5 10c2.5.3 4.5 1.4 5.5 3.4 1.4-1.2 3.2-1.9 5-1.9zM12 9c2.5-1.5 6.5-1.5 10.5 1-2.5.3-4.5 1.4-5.5 3.4-1.4-1.2-3.2-1.9-5-1.9z" fill="' + MINT + '"/><path d="M6 19h12" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
// 여울의 스킬 아이콘(보라)
const VIO = '#A98BFF';
ICONS.snare = '<svg ' + ICON_ATTR + '><circle cx="12" cy="13" r="7.5" fill="none" stroke="' + VIO + '" stroke-width="2.6"/><path d="M4.5 13l3-3.5 2 3.5 2.5-4 2.5 4 2-3.5 3 3.5" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M12 3v3" stroke="' + VIO + '" stroke-width="2.4" stroke-linecap="round"/></svg>';
ICONS.wire = '<svg ' + ICON_ATTR + '><path d="M2 18C8 6 16 6 22 18" fill="none" stroke="' + VIO + '" stroke-width="2.6" stroke-linecap="round"/><circle cx="2.5" cy="18" r="2.2" fill="#fff"/><circle cx="21.5" cy="18" r="2.2" fill="#fff"/><path d="M8 11l8 0" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';
ICONS.spring = '<svg ' + ICON_ATTR + '><path d="M12 2l2.2 6.5L21 8l-5 4.5 2.5 7L12 16l-6.5 3.5 2.5-7L3 8l6.8.5z" fill="' + VIO + '"/><circle cx="12" cy="11.5" r="2.6" fill="#fff"/></svg>';
ICONS.roll = '<svg ' + ICON_ATTR + '><path d="M19 12a7 7 0 1 1-3-5.7" fill="none" stroke="' + VIO + '" stroke-width="3" stroke-linecap="round"/><path d="M13 2.5l4.5 3.5-5 2.5z" fill="#fff"/><circle cx="12" cy="12" r="2.2" fill="#fff"/></svg>';
// 변형 스킬(SET_SKILL_DESIGN 5.1). 원래 스킬 아이콘의 모양을 남기고 한 가지만 바꾼다
// 번개 칼춤: 칼춤의 두 호 가운데에 번개 꺾임
ICONS.flurry = '<svg ' + ICON_ATTR + '><path d="M12 3a9 9 0 0 1 8.5 6M12 21a9 9 0 0 1-8.5-6" fill="none" stroke="' + MAG + '" stroke-width="3" stroke-linecap="round"/><path d="M14 4.5L9 12.5h5L9.5 19.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 노을 확장 변형(11.4, 11.5). 형태 규칙은 사선이다. 원래 아이콘의 모양에 한 가지만 더한다
// 되베기: 가르기 칼날에 되짚어 돌아오는 흰 꺾은 화살표
ICONS.recut = '<svg ' + ICON_ATTR + '><path d="M3 21C9 9 14 5 21 3 17 9 13 15 3 21z" fill="' + MAG + '"/><path d="M19 19L8 8M8 15V8h7" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 연쇄 낙인: 표식 터뜨리기의 마름모 옆에 작은 마름모 둘과 이음 줄
ICONS.brand = '<svg ' + ICON_ATTR + '><path d="M12 2l4.5 10L12 22 7.5 12z" fill="' + MAG + '"/><path d="M12 6l2 6-2 6-2-6z" fill="#fff"/><path d="M6 12H3.5M18 12h2.5" stroke="' + MAG + '" stroke-width="1.6" stroke-linecap="round"/><path d="M2 12l1.6-2.6L5.2 12l-1.6 2.6zM18.8 12l1.6-2.6L22 12l-1.6 2.6z" fill="' + MAG + '"/></svg>';
// 실금: 스침의 흰 꺾쇠 뒤에 사선 절단선 둘
ICONS.seam = '<svg ' + ICON_ATTR + '><path d="M2 21L11 3M7.5 22L15 8" stroke="' + MAG + '" stroke-width="2.2" stroke-linecap="round" opacity=".85"/><path d="M11 5l9 7-9 7" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 허공 베기: 이단 점프의 꺾쇠 위에 사선 칼날
ICONS.skycut = '<svg ' + ICON_ATTR + '><path d="M5 13l7-6 7 6M5 20l7-6 7 6" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 6L20 2" stroke="' + MAG + '" stroke-width="2.6" stroke-linecap="round"/></svg>';
// 쫓는 빛기둥: 가는 빛기둥과 지나온 자리의 바닥 고리 셋
ICONS.pillar = '<svg ' + ICON_ATTR + '><rect x="14" y="1" width="4" height="17" rx="1.2" fill="#8fe8ff"/><rect x="15.3" y="1" width="1.4" height="17" fill="#fff"/><ellipse cx="16" cy="20" rx="6" ry="1.8" fill="none" stroke="#8fe8ff" stroke-width="1.6"/><ellipse cx="6" cy="20.5" rx="3" ry="1" fill="none" stroke="#8fe8ff" stroke-width="1.2" opacity=".7"/><ellipse cx="2.5" cy="21" rx="1.6" ry=".7" fill="none" stroke="#8fe8ff" stroke-width="1" opacity=".45"/></svg>';
// 뜬 포대: 포대 몸에 날개, 바닥 대신 작은 고리
ICONS.escort = '<svg ' + ICON_ATTR + '><path d="M9 11L1.5 8.5 3 13h6zM15 11l7.5-2.5L21 13h-6z" fill="' + AMB + '"/><rect x="9" y="7" width="6" height="9" rx="1" fill="#fff"/><rect x="10.5" y="3" width="3" height="5" fill="' + AMB + '"/><ellipse cx="12" cy="21" rx="4" ry="1.4" fill="none" stroke="' + AMB + '" stroke-width="1.6"/></svg>';
// 바람길: 회오리의 줄을 눕혀 긴 길로, 끝에 흐르는 방향 꺾쇠
ICONS.windlane = '<svg ' + ICON_ATTR + '><path d="M2 6h17M2 18h17" stroke="' + MINT + '" stroke-width="2.8" stroke-linecap="round"/><path d="M5 12h9" stroke="' + MINT + '" stroke-width="2.4" stroke-linecap="round" opacity=".7"/><path d="M16 8.5l4.5 3.5-4.5 3.5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 덫 쏟아붓기: 몰아 터뜨리기의 별을 줄이고 던지는 호
ICONS.pour = '<svg ' + ICON_ATTR + '><path d="M2 21C4 11 9 6 13 6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-dasharray="2.6 2.4"/><path d="M17 2l1.7 4.8 5 -.4-3.8 3.4 1.9 5.2-4.8-2.6-4.8 2.6 1.9-5.2-3.8-3.4 5 .4z" fill="' + VIO + '"/><circle cx="17" cy="9" r="1.9" fill="#fff"/></svg>';
// 왕반디: 반디 마름모 하나를 크게, 둘레에 작은 반디 둘
ICONS.queen = '<svg ' + ICON_ATTR + '><path d="M12 4l7 8-7 8-7-8z" fill="' + LIME + '"/><path d="M12 9l2.5 3-2.5 3-2.5-3z" fill="#fff"/><path d="M3 3l2 2-2 2-2-2zM21 17l2 2-2 2-2-2z" fill="' + LIME + '"/></svg>';
// 과열 진지(육각 규칙): 버티기 자세의 화살표를 육각 고리 안에 넣는다
ICONS.overheat = '<svg ' + ICON_ATTR + '><path d="M12 2l8.7 5v10L12 22l-8.7-5V7z" fill="none" stroke="' + AMB + '" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 6l3.6 6h-2.4v5h-2.4v-5H8.4z" fill="' + AMB + '"/><path d="M7 20h10" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>';
// 삼각 올무(삼각 규칙): 올무 줄의 두 끝 점에 셋째 점을 더한 삼각형
ICONS.delta = '<svg ' + ICON_ATTR + '><path d="M3 19L12 4l9 15z" fill="none" stroke="' + VIO + '" stroke-width="2.6" stroke-linejoin="round"/><circle cx="3" cy="19" r="2.2" fill="#fff"/><circle cx="21" cy="19" r="2.2" fill="#fff"/><circle cx="12" cy="4" r="2.2" fill="#fff"/></svg>';
// 이동기, 공중 기술 변형 아이콘(11.5)
ICONS.trail = '<svg ' + ICON_ATTR + '><path d="M3 18L15 6" stroke="#7DF9FF" stroke-width="3" stroke-linecap="round"/><circle cx="4.5" cy="16.5" r="3" fill="#fff" opacity=".55"/><circle cx="10" cy="11" r="2.6" fill="#fff" opacity=".8"/><circle cx="18" cy="6" r="3.2" fill="#fff"/></svg>';
ICONS.after = '<svg ' + ICON_ATTR + '><circle cx="7" cy="15" r="3" fill="' + AMB + '"/><circle cx="7" cy="15" r="6" fill="none" stroke="' + AMB + '" stroke-width="1.8" stroke-dasharray="2.4 2"/><path d="M12 14c3-7 6-8 9-8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><path d="M18 3l3.5 3-3.5 3" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
ICONS.split = '<svg ' + ICON_ATTR + '><path d="M12 22V9" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><path d="M12 9L4 4M12 9l8-5" stroke="' + MINT + '" stroke-width="2.6" stroke-linecap="round"/><path d="M3 10l-1.5 4M21 10l1.5 4" stroke="' + MINT + '" stroke-width="1.8" stroke-linecap="round"/></svg>';
ICONS.knot = '<svg ' + ICON_ATTR + '><path d="M3 19c5-1 5-6 9-7s6-5 9-8" fill="none" stroke="' + VIO + '" stroke-width="2.6" stroke-linecap="round"/><circle cx="3.5" cy="19" r="2.2" fill="#fff"/><circle cx="20.5" cy="4.5" r="2.2" fill="#fff"/><path d="M10 8l4 8M14 8l-4 8" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>';
ICONS.wake = '<svg ' + ICON_ATTR + '><path d="M2 18h20" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 3"/><circle cx="6" cy="12" r="2.2" fill="' + LIME + '"/><circle cx="12" cy="9" r="2.6" fill="' + LIME + '"/><circle cx="18" cy="6" r="3" fill="#fff"/></svg>';
ICONS.string = '<svg ' + ICON_ATTR + '><path d="M5 3c-3 6-3 12 0 18" fill="none" stroke="' + MINT + '" stroke-width="2.2" stroke-linecap="round"/><path d="M5 12h16" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M17 8l4 4-4 4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
ICONS.glow = '<svg ' + ICON_ATTR + '><path d="M3 8c4 4 14 4 18 0" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="6" cy="17" r="2.4" fill="#7DF9FF"/><circle cx="12" cy="19" r="2.4" fill="#7DF9FF"/><circle cx="18" cy="17" r="2.4" fill="#7DF9FF"/></svg>';
// 쌍둥지: 나란한 작은 등지 둘
ICONS.pair = '<svg ' + ICON_ATTR + '><path d="M2 16c0-4 3-7 6-7s6 3 6 7z" fill="' + LIME + '"/><path d="M10 20c0-4 3-7 6-7s6 3 6 7z" fill="#fff"/><circle cx="8" cy="5" r="1.8" fill="' + LIME + '"/><circle cx="16" cy="9" r="1.8" fill="#fff"/></svg>';
// 겹덫: 겹쳐 터지는 두 겹 고리
ICONS.twin = '<svg ' + ICON_ATTR + '><circle cx="12" cy="12" r="4" fill="#fff"/><circle cx="12" cy="12" r="7.2" fill="none" stroke="' + VIO + '" stroke-width="2.2"/><circle cx="12" cy="12" r="10.4" fill="none" stroke="' + VIO + '" stroke-width="1.8" stroke-dasharray="3 2.6"/></svg>';
// 모이는 화살: 양쪽에서 한 점으로 접혀 모이는 두 줄
ICONS.fold = '<svg ' + ICON_ATTR + '><path d="M4 22L12 2M20 22L12 2" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><path d="M12 2l-3 4.5M12 2l3 4.5" stroke="' + MINT + '" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="13" r="2" fill="' + MINT + '"/></svg>';
// 교차 포격: 십자 네 끝과 가운데에 떨어지는 포탄
ICONS.cross = '<svg ' + ICON_ATTR + '><path d="M12 3v18M3 12h18" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="2 2.4"/><circle cx="12" cy="12" r="3.6" fill="#fff"/><circle cx="12" cy="4" r="2.2" fill="#7DF9FF"/><circle cx="12" cy="20" r="2.2" fill="#7DF9FF"/><circle cx="4" cy="12" r="2.2" fill="#7DF9FF"/><circle cx="20" cy="12" r="2.2" fill="#7DF9FF"/></svg>';
// 갈래 파쇄탄(번쩍임 규칙): 가운데 점에서 네 방향으로 갈라지는 폭발
ICONS.fork = '<svg ' + ICON_ATTR + '><circle cx="12" cy="12" r="3.4" fill="#fff"/><circle cx="12" cy="3.5" r="2.2" fill="#7DF9FF"/><circle cx="12" cy="20.5" r="2.2" fill="#7DF9FF"/><circle cx="3.5" cy="12" r="2.2" fill="#7DF9FF"/><circle cx="20.5" cy="12" r="2.2" fill="#7DF9FF"/><path d="M12 6v3M12 15v3M6 12h3M15 12h3" stroke="#7DF9FF" stroke-width="1.8" stroke-linecap="round"/></svg>';
// 균열 낙하: 위에서 내리꽂힌 점에서 한 줄 금이 앞으로 뻗는다
ICONS.rift = '<svg ' + ICON_ATTR + '><path d="M12 1.5v9" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><path d="M12 14l-2.5 3 3 2-1.5 3.5" fill="none" stroke="#7DF9FF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" fill="#7DF9FF"/></svg>';
// 깃 항로(깃 규칙): 깃 폭격의 폭탄 셋을 비스듬한 한 줄 항로로 잇는다
ICONS.route = '<svg ' + ICON_ATTR + '><path d="M2 20L22 4" stroke="' + MINT + '" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="4 3"/><circle cx="4" cy="19" r="2.4" fill="#fff"/><circle cx="12" cy="12" r="2.8" fill="#fff"/><circle cx="20" cy="5" r="3.4" fill="#fff"/><path d="M16 3.5l4 1.5-1.5 4" fill="none" stroke="' + MINT + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 되쏘기(점 무리 규칙): 지킴 고리 안쪽에 모은 반디 점 셋
ICONS.volley = '<svg ' + ICON_ATTR + '><circle cx="12" cy="12" r="9.5" fill="none" stroke="' + LIME + '" stroke-width="2" stroke-dasharray="3.2 2.8"/><circle cx="8.5" cy="13.5" r="2" fill="#fff"/><circle cx="13.5" cy="9" r="2.3" fill="' + LIME + '"/><circle cx="15" cy="15" r="1.8" fill="' + LIME + '"/><path d="M17 4l3 3-3 3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 아이콘이 없는 스킬(표에 없는 id)은 이름 첫 글자를 큰 글씨로 보인다
export function skillIcon(id) {
  if (ICONS[id]) return ICONS[id];
  const nm = SKILL_DEFS[id] ? SKILL_DEFS[id].name : '?';
  return '<svg ' + ICON_ATTR + '><circle cx="12" cy="12" r="10" fill="none" stroke="#fff" stroke-width="2"/><text x="12" y="17.5" text-anchor="middle" font-size="14" font-weight="800" fill="#fff" font-family="system-ui,sans-serif">' + nm.charAt(0) + '</text></svg>';
}export { ICONS as SKILL_ICONS };

// 인양사별 패시브 아이콘. 스킬 아이콘과 같은 방식(인양사 색 면 + 흰 포인트)이다.
export const PASSIVE_ICONS = {
  // 하람: 특별한 패시브가 없다. 장비와 카드로 큰다는 뜻으로 위로 자라는 화살표와 바닥 고리
  haram: '<svg ' + ICON_ATTR + '><path d="M12 3l7 8h-4.5v6h-5v-6H5z" fill="#7DF9FF"/><path d="M4 21h16" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>',
  // 노을 맞붙기: 방패 안의 다이아몬드
  noeul: '<svg ' + ICON_ATTR + '><path d="M12 2l8 3v6c0 5-3.5 8.6-8 11-4.5-2.4-8-6-8-11V5z" fill="' + MAG + '"/><path d="M12 7l3.5 5-3.5 5-3.5-5z" fill="#fff"/></svg>',
  // 가람 자리 잡기: 땅에 박히는 화살표와 바닥
  garam: '<svg ' + ICON_ATTR + '><path d="M12 2v12M6.5 9.5L12 15l5.5-5.5" fill="none" stroke="' + AMB + '" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 20h16" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/></svg>',
  // 나래 높이 뜨기: 겹친 위쪽 꺾쇠 둘과 꼭대기 점
  narae: '<svg ' + ICON_ATTR + '><path d="M5 14l7-7 7 7M5 21l7-7 7 7" fill="none" stroke="' + MINT + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="3.6" r="1.8" fill="#fff"/></svg>',
  // 여울 사냥감: 과녁 고리와 가운데 점, 사방 눈금
  yeoul: '<svg ' + ICON_ATTR + '><circle cx="12" cy="12" r="7" fill="none" stroke="' + VIO + '" stroke-width="2.8"/><circle cx="12" cy="12" r="2.6" fill="#fff"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke="' + VIO + '" stroke-width="2.2" stroke-linecap="round"/></svg>',
  // 다온 불어나는 떼: 점점 커지는 반디 셋
  daon: '<svg ' + ICON_ATTR + '><circle cx="5" cy="17" r="2.6" fill="' + LIME + '"/><circle cx="11.5" cy="12" r="3.6" fill="' + LIME + '"/><circle cx="18.5" cy="6.5" r="4.6" fill="' + LIME + '"/><circle cx="18.5" cy="6.5" r="1.9" fill="#fff"/><path d="M5 21h14" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".6"/></svg>',
};

export function passiveIcon(charId) {
  return PASSIVE_ICONS[charId] || PASSIVE_ICONS.haram;
}
