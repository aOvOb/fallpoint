// 입력. 터치 조이스틱, 시점 드래그, 터치 단추, 키보드와 마우스, 포인터 잠금. 브라우저 전용 모듈.
import { el, injectCss } from './dom.js';
import { vp, toLogical, toLogicalRect } from './viewport.js';
import { SKILLS } from './data.js';
import { SKILL_DEFS, aimKindOf } from './skilldefs.js';
import { CHARACTERS, DEFAULT_CHARACTER } from './kits.js';

const STICK_RADIUS = 60; // 바탕 지름 120 px(기획 10.2)
// 끌어서 시전(무기 스킬 설계 5장). 픽셀 값은 화면 배율 --fp-k를 곱해 쓴다.
const AIM_START = 14;     // 누른 점에서 이만큼 넘게 움직이면 조준 상태. 조준 중 이 안으로 돌아와 떼면 탭처럼 자동 조준
const AIM_RADIUS = 90;    // 끈 거리를 (u, v) 길이 1로 바꾸는 반경
const KEY_HOLD_MS = 180;  // 키보드 스킬 키를 이만큼 넘게 누르면 조준 상태

// 단추 크기와 여백은 --fp-k(main.js가 화면 짧은 변으로 정한 0.85~1 배율)를 곱한다.
const K = (n) => 'calc(' + n + 'px*var(--fp-k,1))';
const R = (n) => 'calc(' + K(n) + ' + env(safe-area-inset-right))';
const B = (n) => 'calc(' + K(n) + ' + env(safe-area-inset-bottom))';

const CSS = `
.fp-in{position:absolute;inset:0;pointer-events:none;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.fp-in[hidden],.fp-in [hidden]{display:none!important}
.fp-in-zone{position:absolute;pointer-events:auto;touch-action:none}
.fp-in-stick{left:0;bottom:0;width:45%;height:50%}
.fp-in-look{right:0;top:0;width:55%;height:100%}
.fp-in.fp-land .fp-in-stick{width:40%}
.fp-in.fp-land .fp-in-look{width:60%}
.fp-in-base{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;background:rgba(255,255,255,.12);border:2px solid rgba(255,255,255,.35);pointer-events:none}
.fp-in-knob{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px 0 0 -26px;border-radius:50%;background:rgba(255,255,255,.55);pointer-events:none}
.fp-in-btn{position:absolute;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border-radius:50%;border:2px solid rgba(255,255,255,.5);background:rgba(30,34,44,.55);color:#fff;font:600 13px/1 system-ui,sans-serif;pointer-events:auto;touch-action:none;padding:0;z-index:2}
.fp-in-btn.fp-down{background:rgba(255,200,90,.6)}
.fp-in-btn.fp-skill{flex-direction:column;gap:2px}
.fp-ic{display:block;width:calc(var(--fp-k,1)*26px);height:calc(var(--fp-k,1)*26px);pointer-events:none}
.fp-in-a .fp-ic{width:calc(var(--fp-k,1)*32px);height:calc(var(--fp-k,1)*32px)}
.fp-ic svg{display:block;width:100%;height:100%}
.fp-nm{font:700 10px/1 system-ui,sans-serif;white-space:nowrap;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.9)}
.fp-in-jump .fp-ic-air,.fp-in-jump .fp-nm-air{display:none}
.fp-in-jump.fp-air .fp-ic-ground,.fp-in-jump.fp-air .fp-nm-ground{display:none}
.fp-in-jump.fp-air .fp-ic-air{display:block}
.fp-in-jump.fp-air .fp-nm-air{display:inline}
.fp-in-btn.fp-air{border-color:#8fe8ff;background:rgba(40,110,140,.6)}
.fp-key{display:none;position:absolute;left:50%;top:-11px;transform:translateX(-50%);z-index:3;min-width:16px;padding:2px 4px;box-sizing:border-box;border-radius:6px;background:rgba(0,0,0,.75);border:1px solid rgba(255,255,255,.6);font:700 10px/1.1 system-ui,sans-serif;text-align:center;pointer-events:none}
@media (hover:hover) and (pointer:fine){.fp-in .fp-key{display:block}}
.fp-in-btn.fp-cool{border-color:rgba(255,255,255,.25)}
.fp-in-btn.fp-ready{border-color:#ffe08a;animation:fp-ready .45s ease-out 2}
@keyframes fp-ready{0%{box-shadow:0 0 0 0 rgba(255,224,138,.95)}100%{box-shadow:0 0 0 16px rgba(255,224,138,0)}}
@media (prefers-reduced-motion:reduce){.fp-in-btn.fp-ready{animation:none;box-shadow:0 0 0 4px rgba(255,224,138,.8)}}
.fp-in-a{width:${K(76)};height:${K(76)};right:${R(16)};bottom:${B(24)}}
.fp-in-c{width:${K(64)};height:${K(64)};right:${R(22)};bottom:${B(112)}}
.fp-in-b{width:${K(60)};height:${K(60)};right:${R(162)};bottom:${B(120)}}
.fp-in-dash{width:${K(64)};height:${K(64)};right:${R(92)};bottom:${B(106)}}
.fp-in-jump{width:${K(56)};height:${K(56)};right:${R(102)};bottom:${B(28)}}
.fp-in-interact{width:160px;height:56px;border-radius:14px;right:${R(16)};bottom:${B(190)}}
.fp-in.fp-land .fp-in-interact{right:${R(172)};bottom:${B(24)}}
.fp-in-pause{width:48px;height:48px;right:calc(8px + env(safe-area-inset-right));top:calc(8px + env(safe-area-inset-top))}
.fp-in-x{position:absolute;box-sizing:border-box;width:56px;height:56px;right:calc(8px + env(safe-area-inset-right));top:calc(64px + env(safe-area-inset-top));border-radius:50%;border:2px solid rgba(255,255,255,.6);background:rgba(30,34,44,.7);display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:2;transform-origin:100% 0;transition:transform .1s,background .1s}
.fp-in-x svg{display:block;width:26px;height:26px}
.fp-in-x.fp-on{transform:scale(1.25);background:rgba(229,72,77,.92);border-color:#fff}
.fp-in:not(.fp-land) .fp-in-x{top:calc(140px + env(safe-area-inset-top))}
@media (prefers-reduced-motion:reduce){.fp-in-x{transition:none}}
`;

// 스킬과 이동 단추의 아이콘(인라인 SVG), 이름, 데스크톱 키 표시
const ICON_ATTR = 'viewBox="0 0 24 24" aria-hidden="true"';
// 스킬 아이콘은 스킬 id가 키다. 단추 칸(skillA, B, C)에 어떤 스킬이 들어가는지는 setKit이 정한다.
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
// 아이콘이 아직 없는 스킬은 이름 첫 글자를 큰 글씨로 보인다
function iconOf(id) {
  if (ICONS[id]) return ICONS[id];
  const nm = SKILL_DEFS[id] ? SKILL_DEFS[id].name : '?';
  return '<svg ' + ICON_ATTR + '><circle cx="12" cy="12" r="10" fill="none" stroke="#fff" stroke-width="2"/><text x="12" y="17.5" text-anchor="middle" font-size="14" font-weight="800" fill="#fff" font-family="system-ui,sans-serif">' + nm.charAt(0) + '</text></svg>';
}
const NAMES = { dash: '대시', jump: '점프' };
const KEYS = { skillA: 'Q', skillB: 'E', skillC: 'R', dash: 'Shift', jump: 'Space' };
const SLOT_BUTTONS = ['skillA', 'skillB', 'skillC'];   // 스킬 칸 순서(캐릭터 표의 skills와 같다)
const KIT_DEFAULT = CHARACTERS[DEFAULT_CHARACTER].skills;

// 단추 이름에 해당하는 아이콘 키와 표시 이름. 스킬 칸은 ids의 스킬 id를 따른다.
function artKey(name, ids) {
  const slot = SLOT_BUTTONS.indexOf(name);
  return slot >= 0 ? ids[slot] : name;
}
// 단추에 쓰는 이름. 긴 이름은 단추(60 px 안팎)에 들어가도록 짧은 이름(short)이 있으면 그것을 쓴다.
function labelOf(id) {
  const d = SKILL_DEFS[id];
  return d.short !== undefined ? d.short : d.name;
}
function artName(name, ids) {
  const slot = SLOT_BUTTONS.indexOf(name);
  return slot >= 0 ? labelOf(ids[slot]) : NAMES[name];
}

const LABELS = { interact: '상호작용', pause: 'II' };
const CLASSES = { skillA: 'fp-in-a', skillB: 'fp-in-b', skillC: 'fp-in-c', dash: 'fp-in-dash', jump: 'fp-in-jump', interact: 'fp-in-interact', pause: 'fp-in-pause' };
const BUTTON_NAMES = ['skillA', 'skillB', 'skillC', 'dash', 'jump', 'interact', 'pause'];

export function createInput(root, input, canvas) {
  injectCss('fp-input-css', CSS);

  const wrap = el('div', 'fp-in');
  const stickZone = el('div', 'fp-in-zone fp-in-stick');
  const lookZone = el('div', 'fp-in-zone fp-in-look');
  const base = el('div', 'fp-in-base');
  const knob = el('div', 'fp-in-knob');
  base.appendChild(knob);
  base.hidden = true;
  stickZone.appendChild(base);
  wrap.appendChild(stickZone);
  wrap.appendChild(lookZone);
  // 조준 중에만 나오는 취소 구역(우측 상단). 손가락이 이 위에 있으면 강조되고, 거기서 떼면 취소다.
  const cancelZone = el('div', 'fp-in-x');
  cancelZone.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/></svg>'; // 고정 SVG
  cancelZone.hidden = true;
  wrap.appendChild(cancelZone);

  const buttons = {};
  const iconEls = {};
  const nameEls = {};
  let airIcon = null;    // 점프 단추의 공중 아이콘과 이름(활공, 체공)
  let airName = null;
  for (let i = 0; i < BUTTON_NAMES.length; i++) {
    const name = BUTTON_NAMES[i];
    const art = ICONS[artKey(name, KIT_DEFAULT)];
    const b = el('button', 'fp-in-btn ' + CLASSES[name] + (art ? ' fp-skill' : ''), art ? '' : LABELS[name]);
    if (art) {
      const ic = el('span', name === 'jump' ? 'fp-ic fp-ic-ground' : 'fp-ic');
      ic.innerHTML = art; // 위 상수의 고정 SVG만 넣는다
      const nm = el('span', name === 'jump' ? 'fp-nm fp-nm-ground' : 'fp-nm', artName(name, KIT_DEFAULT));
      b.appendChild(ic);
      b.appendChild(nm);
      if (name === 'jump') {   // 공중에서 활공이 가능하면 .fp-air로 날개 아이콘과 이름이 보인다
        const ia = el('span', 'fp-ic fp-ic-air');
        ia.innerHTML = ICONS.glide; // 위 상수의 고정 SVG만 넣는다
        b.appendChild(ia);
        airIcon = ia;
        airName = el('span', 'fp-nm fp-nm-air', SKILLS.glide.name);
        b.appendChild(airName);
      }
      b.appendChild(el('span', 'fp-key', KEYS[name]));
      b.setAttribute('aria-label', artName(name, KIT_DEFAULT));
      iconEls[name] = ic;
      nameEls[name] = nm;
    }
    b.type = 'button';
    b.dataset.tap = name;
    buttons[name] = b;
    wrap.appendChild(b);
  }
  root.appendChild(wrap);
  clearAimFields();

  const cleanups = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  // 조이스틱
  let stickId = -1;
  let stickX = 0;
  let stickY = 0;
  let stickL = 0;       // 조이스틱 영역의 논리 왼쪽, 위. pointerdown에서 한 번만 잰다
  let stickT = 0;
  let stickVX = 0;
  let stickVY = 0;
  const keys = { up: false, down: false, left: false, right: false };

  function applyMove() {
    let x;
    let y;
    if (stickId !== -1) {
      x = stickVX;
      y = stickVY;
    } else {
      x = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      y = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
      const len = Math.sqrt(x * x + y * y);
      if (len > 1) { x /= len; y /= len; }
    }
    input.moveX = x;
    input.moveY = y;
  }


  on(stickZone, 'pointerdown', (e) => {
    if (!input.enabled || e.pointerType === 'mouse' || stickId !== -1) return;
    e.preventDefault();
    stickId = e.pointerId;
    input.touch = true;
    toLogicalRect(stickZone);
    stickL = vp.rl;
    stickT = vp.rt;
    toLogical(e.clientX, e.clientY);
    stickX = vp.lx - stickL;
    stickY = vp.ly - stickT;
    stickVX = 0;
    stickVY = 0;
    base.style.left = stickX + 'px';
    base.style.top = stickY + 'px';
    knob.style.transform = '';
    base.hidden = false;
    if (stickZone.setPointerCapture) { try { stickZone.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ } }
    applyMove();
  });
  on(stickZone, 'pointermove', (e) => {
    if (e.pointerId !== stickId || !input.enabled) return;
    toLogical(e.clientX, e.clientY);
    let dx = vp.lx - (stickL + stickX);
    let dy = vp.ly - (stickT + stickY);
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > STICK_RADIUS) { dx = dx / len * STICK_RADIUS; dy = dy / len * STICK_RADIUS; }
    stickVX = dx / STICK_RADIUS;
    stickVY = -dy / STICK_RADIUS; // 화면 위쪽이 앞
    knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    applyMove();
  });
  const stickEnd = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = -1;
    stickVX = 0;
    stickVY = 0;
    base.hidden = true;
    applyMove();
  };
  on(stickZone, 'pointerup', stickEnd);
  on(stickZone, 'pointercancel', stickEnd);

  // 시점 드래그와 마우스
  let lookId = -1;
  let lastX = 0;
  let lastY = 0;
  on(lookZone, 'pointerdown', (e) => {
    if (!input.enabled) return;
    if (e.pointerType === 'mouse') {
      input.touch = false;
      if (e.button === 2) {
        if (aimName !== '' && input.aimMode === 2) cancelKeyAim(); // 키보드 조준 중 오른쪽 단추는 취소
        else fireSkill('skillA', 0, 0, 0);
      } else if (e.button === 0 && canvas && canvas.requestPointerLock && document.pointerLockElement !== canvas) {
        try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* 무시 */ } // alloc-ok: 입력 사건
      }
      return;
    }
    if (lookId !== -1) return;
    e.preventDefault();
    input.touch = true;
    lookId = e.pointerId;
    toLogical(e.clientX, e.clientY);
    lastX = vp.lx;
    lastY = vp.ly;
    if (lookZone.setPointerCapture) { try { lookZone.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ } }
  });
  on(lookZone, 'pointermove', (e) => {
    if (e.pointerId !== lookId || !input.enabled) return;
    toLogical(e.clientX, e.clientY);
    input.lookDX += vp.lx - lastX;
    input.lookDY += vp.ly - lastY;
    lastX = vp.lx;
    lastY = vp.ly;
  });
  const lookEnd = (e) => { if (e.pointerId === lookId) lookId = -1; };
  on(lookZone, 'pointerup', lookEnd);
  on(lookZone, 'pointercancel', lookEnd);
  on(lookZone, 'contextmenu', (e) => e.preventDefault());
  if (canvas) on(canvas, 'contextmenu', (e) => e.preventDefault());

  // 포인터 잠금 중 마우스 이동
  on(document, 'mousemove', (e) => {
    if (!input.enabled || !canvas || document.pointerLockElement !== canvas) return;
    input.lookDX += e.movementX || 0;
    input.lookDY += e.movementY || 0;
  });

  // 스킬 단추와 키보드 스킬 키: 뗄 때 시전한다(설계 5.1). 짧게 누르면 자동 조준(mode 0),
  // 드래그하면 지면 조준(mode 1), 키를 길게 누르면 화면 중심 조준(mode 2)이다.
  // 입력 칸: castModes, castUs, castVs(칸별 시전 요청), aimSlot, aimU, aimV, aimMode(조준 표시용, aimSlot -1이면 조준 아님)
  const sk = {};        // 단추 이름 -> 누름 상태
  const keySk = {};     // 키 코드 -> 누름 상태
  const savedLabel = {};
  let aimName = '';
  const slotAim = ['point', 'point', 'point'];   // 스킬 칸마다 조준 방식(point, dir, none). setKit이 채운다

  function clearAimFields() {
    input.aimSlot = -1;
    input.aimU = 0;
    input.aimV = 0;
    input.aimMode = 0;
  }
  function clearAim() {
    aimName = '';
    clearAimFields();
    if (!cancelZone.hidden) {
      cancelZone.hidden = true;
      cancelZone.classList.remove('fp-on');
    }
  }
  function setCancelLabel(name, flag) {
    const nm = nameEls[name];
    if (!nm) return;
    if (flag) {
      if (savedLabel[name] === undefined) { savedLabel[name] = nm.textContent; nm.textContent = '취소'; }
    } else if (savedLabel[name] !== undefined) {
      nm.textContent = savedLabel[name];
      delete savedLabel[name];
    }
  }
  function fireSkill(name, mode, u, v) {
    const slot = SLOT_BUTTONS.indexOf(name);
    input.castModes[slot] = mode;
    input.castUs[slot] = u;
    input.castVs[slot] = v;
    input[name] = true;
  }
  function pxScale() {   // 누를 때 한 번만 읽는다. 움직임마다 읽지 않는다.
    const k = parseFloat(getComputedStyle(wrap).getPropertyValue('--fp-k'));
    return k > 0 ? k : 1;
  }
  // 조준 중인 모든 단추, 키를 지우고 시전하지 않는다. 카드 화면, 일시정지, 사망, 창 포커스 잃음에서 부른다.
  function cancelAim() {
    for (const name in sk) {   // 사망 중 매 프레임 불리므로 배열을 만들지 않는다
      const s = sk[name];
      if (s.captured && buttons[name].releasePointerCapture) { try { buttons[name].releasePointerCapture(s.id); } catch (err) { /* 무시 */ } }
      buttons[name].classList.remove('fp-down');
      setCancelLabel(name, false);
      delete sk[name];
    }
    for (const code in keySk) {
      if (keySk[code].timer) clearTimeout(keySk[code].timer);
      delete keySk[code];
    }
    clearAim();
  }
  function finishSkill(name, release) {
    const s = sk[name];
    if (!s) return;
    delete sk[name];
    buttons[name].classList.remove('fp-down');
    setCancelLabel(name, false);
    if (aimName === name) clearAim();
    if (s.captured && buttons[name].releasePointerCapture) { try { buttons[name].releasePointerCapture(s.id); } catch (err) { /* 무시 */ } }
    if (!release || !input.enabled) return;
    if (!s.aiming) fireSkill(name, 0, 0, 0);
    else if (s.auto) fireSkill(name, 0, 0, 0);
    else if (!s.cancel) fireSkill(name, 1, s.u, s.v);
  }
  function skillDown(name, e) {
    if (sk[name]) return;
    const b = buttons[name];
    toLogical(e.clientX, e.clientY);
    const s = { id: e.pointerId, x0: vp.lx, y0: vp.ly, aiming: false, auto: false, cancel: false,
      noAim: b.classList.contains('fp-cool'), captured: false, u: 0, v: 0, k: pxScale() }; // alloc-ok: 입력 사건
    sk[name] = s;
    b.classList.add('fp-down');
    if (b.setPointerCapture) { try { b.setPointerCapture(e.pointerId); s.captured = true; } catch (err) { /* 무시 */ } }
  }
  function skillMove(name, e) {
    const s = sk[name];
    if (!s || e.pointerId !== s.id || !input.enabled) return;
    const k = s.k;
    toLogical(e.clientX, e.clientY);
    const px = vp.lx;
    const py = vp.ly;
    const dx = px - s.x0;
    const dy = py - s.y0;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (!s.aiming) {
      if (s.noAim || d <= AIM_START * k) return;
      if (aimName !== '' && aimName !== name) { s.noAim = true; return; } // 조준은 한 번에 하나
      s.aiming = true;
      aimName = name;
      cancelZone.hidden = false;
    }
    toLogicalRect(cancelZone);
    const over = px >= vp.rl && px <= vp.rr && py >= vp.rt && py <= vp.rb;
    s.cancel = over;
    cancelZone.classList.toggle('fp-on', over);
    setCancelLabel(name, over);
    if (over) { clearAimFields(); return; }   // 취소 구역 위: 조준 표시를 지운다
    s.auto = d <= AIM_START * k;               // 출발점 근처로 되돌려 떼면 탭처럼 자동 조준
    if (s.auto) { clearAimFields(); return; }
    let u = dx / (AIM_RADIUS * k);
    let v = -dy / (AIM_RADIUS * k);
    const len = Math.sqrt(u * u + v * v);
    if (len > 1) { u /= len; v /= len; }
    s.u = u;
    s.v = v;
    input.aimSlot = SLOT_BUTTONS.indexOf(name);
    input.aimU = u;
    input.aimV = v;
    input.aimMode = 1;
  }

  // 단추
  for (let i = 0; i < BUTTON_NAMES.length; i++) {
    const name = BUTTON_NAMES[i];
    const b = buttons[name];
    if (SLOT_BUTTONS.indexOf(name) >= 0) {
      on(b, 'pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!input.enabled) return;
        if (e.pointerType !== 'mouse') input.touch = true;
        if (slotAim[SLOT_BUTTONS.indexOf(name)] === 'none') {   // 끌기가 없는 스킬은 대시처럼 누르는 순간 나간다
          fireSkill(name, 0, 0, 0);
          b.classList.add('fp-down');
          return;
        }
        skillDown(name, e);
      });
      on(b, 'pointermove', (e) => skillMove(name, e));
      on(b, 'pointerup', (e) => { if (sk[name] && sk[name].id === e.pointerId) finishSkill(name, true); else b.classList.remove('fp-down'); });
      on(b, 'pointercancel', (e) => { if (sk[name] && sk[name].id === e.pointerId) finishSkill(name, false); });
      on(b, 'pointerleave', (e) => { if (sk[name] && sk[name].id === e.pointerId && !sk[name].captured) finishSkill(name, false); });
      on(b, 'contextmenu', (e) => e.preventDefault());
      continue;
    }
    on(b, 'pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!input.enabled) return;
      if (e.pointerType !== 'mouse') input.touch = true;
      input[name] = true;
      b.classList.add('fp-down');
    });
    const up = () => {
      b.classList.remove('fp-down');
    };
    on(b, 'pointerup', up);
    on(b, 'pointercancel', up);
    on(b, 'pointerleave', up);
    on(b, 'contextmenu', (e) => e.preventDefault());
  }

  // 키보드
  const KEYMAP = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  const ACTION = { KeyQ: 'skillA', KeyE: 'skillB', KeyR: 'skillC', ShiftLeft: 'dash', ShiftRight: 'dash', Space: 'jump', KeyF: 'interact', Tab: 'bag', Escape: 'pause' };
  const SKILL_KEYS = { KeyQ: 'skillA', KeyE: 'skillB', KeyR: 'skillC' };
  function keySkillDown(code) {
    if (keySk[code]) return;
    const name = SKILL_KEYS[code];
    const st = { name, timer: 0, aiming: false, cancel: false, fired: false }; // alloc-ok: 입력 사건
    keySk[code] = st;
    if (slotAim[SLOT_BUTTONS.indexOf(name)] === 'none') {   // 끌기가 없는 스킬은 누르는 순간 나간다
      st.fired = true;
      if (input.enabled) fireSkill(name, 0, 0, 0);
      return;
    }
    if (buttons[name].classList.contains('fp-cool')) return;
    st.timer = setTimeout(() => {
      st.timer = 0;
      if (keySk[code] !== st || aimName !== '') return;
      st.aiming = true;
      aimName = name;
      input.aimSlot = SLOT_BUTTONS.indexOf(name);
      input.aimU = 0;
      input.aimV = 0;
      input.aimMode = 2;
    }, KEY_HOLD_MS);
  }
  function keySkillUp(code) {
    const st = keySk[code];
    if (!st) return;
    delete keySk[code];
    if (st.timer) clearTimeout(st.timer);
    if (st.fired) return;
    if (aimName === st.name && st.aiming) clearAim();
    if (!input.enabled) return;
    if (!st.aiming) fireSkill(st.name, 0, 0, 0);
    else if (!st.cancel) fireSkill(st.name, 2, 0, 0);
  }
  function cancelKeyAim() {
    for (const code of Object.keys(keySk)) if (keySk[code].aiming) keySk[code].cancel = true;
    clearAim();
  }
  on(window, 'keydown', (e) => {
    if (!input.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = KEYMAP[e.code];
    const act = ACTION[e.code];
    if (!dir && !act) return;
    e.preventDefault();
    input.touch = false;
    if (dir) {
      keys[dir] = true;
      applyMove();
    } else if (!e.repeat) {
      if (SKILL_KEYS[e.code]) keySkillDown(e.code);
      else input[act] = true;
    }
  });
  on(window, 'keyup', (e) => {
    const dir = KEYMAP[e.code];
    if (SKILL_KEYS[e.code]) { keySkillUp(e.code); return; }
    if (!dir) return;
    keys[dir] = false;
    applyMove();
  });
  const releasePointers = () => {
    cancelAim();
    keys.up = keys.down = keys.left = keys.right = false;
    stickId = -1;
    lookId = -1;
    stickVX = 0;
    stickVY = 0;
    knob.style.transform = '';
    base.hidden = true;
    applyMove();
  };
  on(window, 'blur', releasePointers);
  on(document, 'visibilitychange', () => { if (document.hidden) releasePointers(); });

  function resetState() {
    cancelAim();
    input.castModes[0] = 0; input.castModes[1] = 0; input.castModes[2] = 0;
    keys.up = keys.down = keys.left = keys.right = false;
    stickId = -1;
    lookId = -1;
    stickVX = 0;
    stickVY = 0;
    base.hidden = true;
    input.moveX = 0;
    input.moveY = 0;
    input.lookDX = 0;
    input.lookDY = 0;
    for (let i = 0; i < BUTTON_NAMES.length; i++) {
      input[BUTTON_NAMES[i]] = false;
      buttons[BUTTON_NAMES[i]].classList.remove('fp-down');
    }
    input.bag = false;
  }

  return {
    buttons,
    cancelAim,
    setEnabled(flag) {
      input.enabled = !!flag;
      wrap.hidden = !flag;
      if (!flag) {
        resetState();
        if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
      }
    },
    // 스킬 단추 칸(A, B, C), 이동기, 공중 단추의 아이콘과 이름을 인양사 표 한 줄(CHARACTERS[id])로 채운다.
    // 스킬마다 조준 방식(point, dir, none)도 여기서 정한다. 배열(스킬 id 3개)을 주면 칸 3개만 채운다.
    setKit(ch) {
      const skillIds = Array.isArray(ch) ? ch : ch.skills;
      for (let i = 0; i < SLOT_BUTTONS.length; i++) {
        const name = SLOT_BUTTONS[i];
        const id = skillIds[i];
        if (!SKILL_DEFS[id]) continue;
        iconEls[name].innerHTML = iconOf(id); // 위 상수의 고정 SVG만 넣는다
        nameEls[name].textContent = labelOf(id);
        buttons[name].setAttribute('aria-label', SKILL_DEFS[id].name);
        slotAim[i] = aimKindOf(id);
      }
      if (!Array.isArray(ch)) {
        if (SKILL_DEFS[ch.dash]) {
          iconEls.dash.innerHTML = ch.dash === 'dash' ? ICONS.dash : iconOf(ch.dash); // 위 상수의 고정 SVG만 넣는다
          nameEls.dash.textContent = ch.dash === 'dash' ? NAMES.dash : labelOf(ch.dash);
          buttons.dash.setAttribute('aria-label', nameEls.dash.textContent);
        }
        if (airIcon && SKILL_DEFS[ch.air]) {
          airIcon.innerHTML = ch.air === 'glide' ? ICONS.glide : iconOf(ch.air); // 위 상수의 고정 SVG만 넣는다
          airName.textContent = SKILL_DEFS[ch.air].name;
        }
      }
    },
    setLayout(orientation) {
      wrap.classList.toggle('fp-land', orientation === 'landscape');
    },
    dispose() {
      for (let i = 0; i < cleanups.length; i++) cleanups[i]();
      cleanups.length = 0;
      resetState();
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    },
  };
}
