// 레벨 업 카드 아이콘(24x24 인라인 SVG 문자열). 카드 id가 키다. 스킬 아이콘(skill_icons.js)과 같은 방식이다.
// 범주 색 면 + 흰 포인트. 공격은 주황, 생존은 초록, 기동은 하늘색(choice_ui.js의 범주 색과 같다).
// 모두 이 파일의 고정 상수이므로 innerHTML에 넣어도 된다.
const A = 'viewBox="0 0 24 24" aria-hidden="true"';
const OR = '#FF7A45';
const GR = '#5FD068';
const SK = '#4DD8FF';

const ICONS = {
  // 날 세우기: 위로 솟은 칼날과 반짝임
  edge: '<svg ' + A + '><path d="M18 2L8 14l2.5 2.5L21 5z" fill="' + OR + '"/><path d="M8 14l-4 6 6-4z" fill="#fff"/><path d="M3 7h4M5 5v4" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>',
  // 과충전: 둥근 고리 안의 번개
  overload: '<svg ' + A + '><circle cx="12" cy="12" r="10" fill="none" stroke="' + OR + '" stroke-width="2"/><path d="M13.5 3L6 13h5l-1.5 8L18 10.5h-5z" fill="' + OR + '"/><path d="M13 7l-2.5 4.5" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>',
  // 속사 조율: 오른쪽으로 날아가는 탄 세 개
  rapid: '<svg ' + A + '><path d="M2 6h9M2 12h13M2 18h9" stroke="' + OR + '" stroke-width="1.8" stroke-linecap="round" opacity=".6"/><path d="M12 3.5h7l3 2.5-3 2.5h-7zM16 9.5h4l2 2.5-2 2.5h-4zM12 15.5h7l3 2.5-3 2.5h-7z" fill="' + OR + '"/><path d="M18 6h3M19 12h1.5M18 18h3" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>',
  // 날 벼리기: 조준 고리와 한가운데 반짝
  keen: '<svg ' + A + '><circle cx="12" cy="12" r="7.5" fill="none" stroke="' + OR + '" stroke-width="2.2"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" stroke="' + OR + '" stroke-width="2" stroke-linecap="round"/><path d="M12 8l1.2 2.8L16 12l-2.8 1.2L12 16l-1.2-2.8L8 12l2.8-1.2z" fill="#fff"/></svg>',
  // 넓은 포구: 안에서 퍼지는 동심 고리
  widebore: '<svg ' + A + '><circle cx="12" cy="12" r="10" fill="none" stroke="' + OR + '" stroke-width="1.8" stroke-dasharray="3 2.4"/><circle cx="12" cy="12" r="6" fill="none" stroke="' + OR + '" stroke-width="2.2"/><circle cx="12" cy="12" r="2.6" fill="#fff"/></svg>',
  // 뒷바람: 공중에서 휘감는 바람줄 세 개와 아래로 향한 화살촉
  tailwind: '<svg ' + A + '><path d="M2 7h11a3 3 0 1 0-3-3M2 12h16a3.2 3.2 0 1 1-3.2 3.2M2 17h8a2.6 2.6 0 1 1-2.6 2.6" fill="none" stroke="' + OR + '" stroke-width="2.2" stroke-linecap="round"/><path d="M19 3.5l3 5h-6z" fill="#fff"/></svg>',
  // 서늘한 벌집: 육각 칸과 되감기 화살
  chill: '<svg ' + A + '><path d="M12 2l8.5 5v10L12 22l-8.5-5V7z" fill="none" stroke="' + OR + '" stroke-width="2.2" stroke-linejoin="round"/><path d="M16 12a4 4 0 1 1-1.2-2.8" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M16.5 6.8v3.4h-3.4z" fill="#fff"/></svg>',
  // 겹판: 겹쳐 쌓인 판 세 장
  plating: '<svg ' + A + '><path d="M3 5l9-3 9 3v3.5l-9 3-9-3z" fill="' + GR + '"/><path d="M3 10.5l9 3 9-3V14l-9 3-9-3z" fill="' + GR + '" opacity=".75"/><path d="M3 16l9 3 9-3v3.5l-9 2.5-9-2.5z" fill="' + GR + '" opacity=".5"/><path d="M7 6.5l5-1.6 5 1.6" stroke="#fff" stroke-width="1.5" stroke-linecap="round" fill="none"/></svg>',
  // 충격 흡수: 방패와 튕겨 나가는 화살
  buffer: '<svg ' + A + '><path d="M12 2l8 3v6c0 5-3.5 8.6-8 11-4.5-2.4-8-6-8-11V5z" fill="' + GR + '"/><path d="M12 6v8M8.5 11L12 14.5 15.5 11" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // 자가 수복: 십자와 순환 화살
  mend: '<svg ' + A + '><path d="M9.5 6h5v3.5H18v5h-3.5V18h-5v-3.5H6v-5h3.5z" fill="' + GR + '"/><path d="M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><path d="M18.5 2.5v4h-4M5.5 21.5v-4h4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // 피 거두기: 핏방울과 더하기
  drain: '<svg ' + A + '><path d="M12 2C16 8 19 11 19 15a7 7 0 0 1-14 0c0-4 3-7 7-13z" fill="' + GR + '"/><path d="M12 11v6M9 14h6" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>',
  // 질긴 매듭: 맞물린 고리 둘
  knot: '<svg ' + A + '><rect x="2" y="7.5" width="12" height="9" rx="4.5" fill="none" stroke="' + GR + '" stroke-width="2.6" transform="rotate(-25 8 12)"/><rect x="10" y="7.5" width="12" height="9" rx="4.5" fill="none" stroke="#fff" stroke-width="2.2" transform="rotate(25 16 12)"/></svg>',
  // 가벼운 발: 신발과 속도줄
  stride: '<svg ' + A + '><path d="M9 4h5v6l7 3.5V18H9z" fill="' + SK + '"/><path d="M9 18v2h12v-2z" fill="#fff"/><path d="M1.5 8h5M1 12h6M2.5 16h4" stroke="' + SK + '" stroke-width="1.8" stroke-linecap="round" opacity=".7"/></svg>',
  // 추진기 정비: 노즐과 불꽃
  thruster: '<svg ' + A + '><path d="M7 2h10l2 8H5z" fill="' + SK + '"/><path d="M8.5 10.5h7L12 22z" fill="#fff"/><path d="M12 12.5L10.6 16 12 19l1.4-3z" fill="' + SK + '"/><path d="M4 6l-2.5 1M20 6l2.5 1" stroke="' + SK + '" stroke-width="1.6" stroke-linecap="round"/></svg>',
  // 잔상: 점점 흐려지는 돌진 화살 셋
  afterimage: '<svg ' + A + '><path d="M2 5l6 7-6 7" fill="none" stroke="' + SK + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity=".35"/><path d="M8.5 5l6 7-6 7" fill="none" stroke="' + SK + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" opacity=".65"/><path d="M15 5l6.5 7-6.5 7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // 빠른 자리 잡기: 땅에 박히는 화살, 바닥, 옆의 빠름 표시
  anchorfoot: '<svg ' + A + '><path d="M10 2v11M5 8.5L10 14l5-5.5" fill="none" stroke="' + SK + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 20h14" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><path d="M18 3.5l-2.5 5h3.5l-2.5 5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // 긴 날개: 펼친 날개 한 쌍과 위로 향한 화살
  loft: '<svg ' + A + '><path d="M12 11C9.5 9.5 5.5 9.5 1.5 12c2.5.3 4.5 1.4 5.5 3.4 1.4-1.2 3.2-1.900 5-1.900zM12 11c2.5-1.5 6.5-1.5 10.5 1-2.5.3-4.5 1.4-5.5 3.4-1.4-1.2-3.2-1.900-5-1.900z" fill="' + SK + '"/><path d="M12 2v8M8.5 5.5L12 2l3.5 3.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 14v7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>',
};

export { ICONS as CARD_ICONS };

// 표에 없는 카드 id는 범주 색 고리만 보인다
export function cardIcon(id, cat) {
  if (ICONS[id]) return ICONS[id];
  const c = cat === 'survival' ? GR : cat === 'mobility' ? SK : OR;
  return '<svg ' + A + '><circle cx="12" cy="12" r="9" fill="none" stroke="' + c + '" stroke-width="2.4"/></svg>';
}
