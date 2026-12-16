# 낙하점 기술 설계서

문서 버전 1.1, 작성일 2026-12-13. 기준 기획서: `docs/GAME_DESIGN.md` 1.1(커밋 09e1b01, 무한 모드 포함).
이 문서는 구현의 계약서다. 파일 이름, 함수 이름, 인자, 반환, 공유 상태 필드 이름은 여기 적힌 그대로 쓴다. 바꿔야 하면 구현하지 말고 아키텍트에게 보고한다.

읽는 법: "기획 N.N"은 `GAME_DESIGN.md`의 절 번호다. "확인 필요"는 아직 검증하지 못한 가정이나 기획에 없는 임시 결정이다.

---

## 0. 설계 원칙

1. **시뮬레이션과 그리기를 나눈다.** 게임 규칙(이동, 전투, 적 행동, 드롭, 비컨)은 THREE와 DOM을 쓰지 않는 순수 모듈이 숫자 필드만 바꾼다. 그리기 모듈은 매 프레임 그 상태를 읽어 메시에 옮긴다.
   - 근거: 순수 모듈은 `node --test`로 원정 전체를 돌려 볼 수 있다. 그리기 담당과 규칙 담당이 서로 기다리지 않는다.
2. **진행 규칙은 원정 방식 객체 한 곳에 둔다.** 스테이지 수, 다음 스테이지 종류, 깊이 보정, 정예 상한, 무리 가중치, 오르문 강화 여부, 완주 보상 여부는 `modes.js`의 `normal`, `infinite` 객체만 안다. 다른 모듈은 숫자 3이나 `mode === 'infinite'` 비교를 쓰지 않는다(기획 13.8).
   - 근거: 일반 원정도 "깊이 3에서 끝나는 원정"으로 같은 코드를 탄다. 심층 낙하는 객체 하나를 더하는 일로 끝난다.
3. **갱신 루프 안에서는 할당하지 않는다.** 객체, 배열, 클로저, 문자열 연결을 루프 안에서 만들지 않는다. 모든 풀은 `createRunState`에서 한 번 만든다.
4. **고정 시간 간격.** 시뮬레이션은 `SIM_DT = 1/60`초. 한 프레임에 최대 4번 돌리고 남는 시간은 버린다.
   - 근거: 결정적이라 시험이 재현되고, 30fps 휴대폰에서는 프레임당 2번 돈다.
5. **순환 import 금지.** 의존 방향은 1.3을 따른다.
6. **CSS는 모듈이 직접 주입한다.** UI 모듈마다 CSS 문자열을 갖고 `injectCss(id, css)`로 넣는다. 공용 스타일 파일을 여러 사람이 동시에 고치지 않게 한다.
7. **스테이지가 바뀔 때 스테이지 자원을 모두 해제한다.** 지형, 소품, 스테이지 전용 재질은 `dispose()`한다. 공용 지오메트리와 재질, 객체 풀은 원정 내내 유지한다(기획 13.8).

### 0.1 좌표와 단위

- 길이 m, 시간 초, 각도 라디안(상수 이름에 `_DEG`가 붙은 것만 도).
- y가 위. 맵 범위 `-80..80`, 이동 가능 범위 `-72..72`(`PLAY_HALF`).
- `yaw` 0이면 -z를 본다. 앞 벡터 `(-sin yaw, 0, -cos yaw)`, 오른쪽 벡터 `(cos yaw, 0, -sin yaw)`.
- 카메라 `pitch`는 카메라가 대상점 위로 올라간 각. 기획 10.1의 -20도~60도.
- **깊이 `depth`**: 원정 안에서 몇 번째 스테이지인지. 1부터. 일반 원정은 1~3, 심층 낙하는 상한 없음. 기획의 스테이지 번호 s와 깊이 d는 모두 `run.depth`다.
- **스테이지 정의 번호 `stageIndex`**: `STAGES` 배열 인덱스(0 재의 평원, 1 유리 숲, 2 가라앉은 정거장). 깊이에서 원정 방식 객체가 정한다.

### 0.2 할당 규칙과 검사 표시

- 갱신 함수 본문은 `// @hot`과 `// @endhot` 주석으로 감싼다. `tools/lint.mjs`가 그 사이에서 `new `, `[]`, `{}` 리터럴, `=>`, `function`, `.map(`, `.filter(`, `.slice(`, `.concat(`, `.forEach(`, 템플릿 문자열, 문자열 `+` 연결을 찾으면 실패한다.
- 꼭 필요한 줄은 줄 끝에 `// alloc-ok: 이유`를 붙인다(장비 생성, 능력치 재계산처럼 드문 사건).
- 질의 함수는 결과를 호출자가 준 배열에 쓰고 개수를 반환한다. 벡터 결과는 호출자가 준 `out` 객체에 쓴다.

### 0.3 순수 모듈 규칙

1.2의 "순수" 파일은 다음을 지킨다. `tools/lint.mjs`가 검사한다.
- `THREE`, `document`, `window`, `localStorage`, `performance`, `requestAnimationFrame`을 쓰지 않는다. 예외: `save.js`의 `createStorage()`만 `globalThis.localStorage`를 try/catch 안에서 쓴다.
- 순수 모듈은 순수 모듈만 import한다.
- 난수는 `Math.random` 대신 인자로 받은 `rng`를 쓴다.

---

## 1. 파일 구조

배포 파일은 `index.html`과 `src/` 아래 파일뿐이다. `src/`에는 하위 폴더를 두지 않는다.
- 근거: 아티팩트가 중첩 폴더를 지원하는지 확인 필요다. 한 단계만 쓰면, 안 될 때 `src/` 파일을 루트로 옮기고 `index.html`의 경로 하나만 고친다. 모듈끼리는 모두 `./x.js`로 import한다.

### 1.1 루트, 도구, 시험

| 파일 | 책임 |
|---|---|
| `index.html` | 캔버스, UI 루트 요소, three r128 CDN 스크립트, `src/main.js` 모듈 로드, 최소 기본 CSS |
| `package.json` | `{"type":"module","private":true}`와 scripts(5.6). 의존 패키지 없음 |
| `tools/serve.mjs` | `node:http` 정적 서버. `startServer(port)` 내보내기, 직접 실행 가능 |
| `tools/smoke.mjs` | 헤드리스 Chrome 1개로 페이지를 열어 콘솔 오류와 진행 보고를 검사(5.4) |
| `tools/lint.mjs` | 순수 모듈 규칙과 `@hot` 구역 할당 검사(5.5) |
| `test/*.test.js` | node:test 시험. 순수 모듈만 import |
| `dev/*.html` | 그리기 모듈 단독 확인 페이지. 배포하지 않음 |

### 1.2 `src/` 모듈

| 파일 | 순수 | 책임 |
|---|---|---|
| `constants.js` | 순수 | 기획 12장 상수(12.7 포함), 기술 상수, 열거값 |
| `data.js` | 순수 | 희귀도, 슬롯, 무기, 스킬, 옵션, 전설, 세트, 적, 정예, 보스, 스테이지, 상자, 등급, 드롭 출처, 기록 보상 표 |
| `rng.js` | 순수 | 시드 난수 생성기 |
| `mathx.js` | 순수 | clamp, 각도, 거리, 선분과 원 교차 |
| `pool.js` | 순수 | 고정 크기 객체 풀 |
| `state.js` | 순수 | 공유 상태 생성 함수(입력, 원정, 플레이어, 적, 풀 레코드), fx 기록 |
| `items.js` | 순수 | 장비 생성(기획 9.1), 옵션 굴림, 분해, 강화 비용, 다시 뽑기 비용과 후보, 장비 이름 |
| `stats.js` | 순수 | 능력치 합산, 레벨 배수, 경험치 식, 피해 굴림, 능력치 비교 |
| `save.js` | 순수 | 저장 구조, 기본 저장, 검증과 빈 값 채우기, 읽기, 쓰기, 저장소 어댑터 |
| `modes.js` | 순수 | 원정 방식 객체 `normal`, `infinite`. 깊이별 스테이지, 끝 판정, 깊이 보정, 정예 상한, 가중치, 보스 강화, 입장 조건, 기록과 기록 보상 |
| `inventory.js` | 순수 | 거점 조작: 장착, 분해, 일괄 분해, 잠금, 강화, 다시 뽑기, 임시 수령함 |
| `runlogic.js` | 순수 | 위협도, 적 목표 수, 정예 확률, 가방 규칙, 원정 시작, 깊이 완료 정산, 원정 종료 정산, 닫힘 복구 |
| `terrain.js` | 순수 | 스테이지 높이장(128칸), 단과 경사로와 협곡, 소품, 후보 지점, 높이 조회, 가파른 면 이동 규칙, 소품 충돌, 시야 판정, 생성 검증기 |
| `nav.js` | 순수 | 길찾기 격자(64칸), 걷는 칸과 방향 간선, 흐름장, 직진 판정 |
| `camera.js` | 순수 | 시점 입력 적용, 카메라 위치와 정면 벡터 |
| `combat.js` | 순수 | 피해 적용, 범위 질의, 광선 질의, 처치 처리, 플레이어 피격, 사건 발행, 지연 타격과 지대 생성 |
| `effects.js` | 순수 | 기획 4.9 사건 처리기, 전설 L1~L10, 세트 2종 |
| `player.js` | 순수 | 이동, 점프, 점멸, 자동 조준, 무기 3종, 파쇄탄, 궤도 낙하, 지연 타격과 지대 갱신 |
| `enemies.js` | 순수 | 일반 적 5종 행동, 정예 변형, 적 탄환, 적 생성과 회수 |
| `spawner.js` | 순수 | 무리 생성 주기, 생성 위치, 먼 적 재배치 |
| `bosses.js` | 순수 | 오르문, 에이론 패턴 |
| `stage.js` | 순수 | 깊이 시작, 상자와 상호작용, 비컨, 드롭 줍기, 깊이 완료, 사망 판정 |
| `sim.js` | 순수 | 원정 생성, 한 단계 진행 순서, 다음 깊이, 능력치 갱신 묶음 |
| `autopilot.js` | 순수 | 자동 플레이 봇. 입력 상태를 채운다 |
| `engine.js` | 브라우저 | 렌더러, 카메라, 화면 크기와 방향, 프레임 루프, 화면 좌표 변환 |
| `world.js` | 브라우저 | 스테이지 지형 메시, 벽, 소품 InstancedMesh, 안개와 하늘, 거점 배경, 해제 |
| `view.js` | 브라우저 | 플레이어, 적 5종, 정예 테두리, 보스 2종, 발밑 그림자 |
| `view_fx.js` | 브라우저 | 탄환, 지연 타격 예고 원, 지대, 드롭 빛기둥, 상자, 비컨, 빛줄기, 입자 |
| `input.js` | 브라우저 | 터치 조이스틱, 시점 끌기, 터치 버튼, 키보드와 마우스, 포인터 잠금 |
| `audio.js` | 브라우저 | WebAudio 효과음 20종, fx 소비 |
| `dom.js` | 브라우저 | DOM 도우미, CSS 주입, 확인 대화상자, 아래 시트 |
| `hud.js` | 브라우저 | 원정 HUD, 깊이 표시, 피해 숫자, 방향 표시, 줍기 이름표, 버튼 대기시간, 안내 글 |
| `ui_item.js` | 브라우저 | 장비 칸, 장비 상세 시트, 비교, 옵션 문구 |
| `hub.js` | 브라우저 | 거점 틀(자원 줄, 탭 막대), 출격 탭(방식 전환, 기록 표시), 장비 탭 |
| `hub_stash.js` | 브라우저 | 보관함 탭(격자, 필터, 정렬, 일괄 분해), 임시 수령함 |
| `hub_workshop.js` | 브라우저 | 공방 탭(강화, 다시 뽑기) |
| `screens.js` | 브라우저 | 시작 화면, 일시정지, 깊이 결과, 원정 종료, 설정, 복구 안내 |
| `main.js` | 브라우저 | 부팅, 화면 상태 기계, 프레임 흐름, 저장 시점, 자동 플레이와 진단 훅 |

### 1.3 의존 방향

위 줄 모듈은 아래 줄 모듈만 import한다.

```
main
screens, hub, hub_stash, hub_workshop, hud, view, view_fx, world, audio, input, engine
ui_item
dom
sim, autopilot
stage
bosses
spawner
effects
player, enemies
combat
runlogic, inventory
modes, camera
terrain
nav
stats
save
items
state
rng, mathx, pool
constants, data
```

- `combat.js`는 `effects.js`를 import하지 않는다. 처리기 목록은 `run.effects`에 있고 combat은 호출만 한다.
- 브라우저 모듈은 순수 모듈을 import해도 된다. 반대는 안 된다.
- `view.js`는 `view_fx.js`를 import한다. `hub.js`는 `hub_stash.js`, `hub_workshop.js`를 import한다.

---

## 2. 상수와 데이터 형식

### 2.1 `constants.js`

기획 12장 이름이 있으면 그 이름을 쓴다. 각도는 도 값 그대로 두고 이름에 `_DEG`를 붙인다.

플레이어: `BASE_HP=200, BASE_ATK=10, BASE_ARMOR=0, BASE_CRIT_CHANCE=0.05, BASE_CRIT_DAMAGE=1.5, BASE_MOVE_SPEED=7, BASE_REGEN_PCT=0.005, JUMP_HEIGHT=2.2, GRAVITY=25, ARMOR_K=150, DR_CAP=0.75, LEVEL_STAT_STEP=0.08, LEVEL_UP_HEAL=0.25, XP_BASE=60, XP_STEP=60, LEVEL_CAP=20, PICKUP_RADIUS=3, INTERACT_RADIUS=4, BAG_SIZE=30, STASH_SIZE=120, CAMERA_DIST=9, CAMERA_HEIGHT=4, CAMERA_PITCH_MIN_DEG=-20, CAMERA_PITCH_MAX_DEG=60, FOV_PORTRAIT=80, FOV_LANDSCAPE=60, AIM_CONE_DEG=40, AIM_FALLBACK_RANGE_MULT=0.6, AIM_RETARGET_INTERVAL=0.2, PLAYER_RADIUS=0.5, MUZZLE_HEIGHT=1.4`

장비: `ENHANCE_STEP=0.06, AFFIX_G_FLAT=0.10, AFFIX_G_PCT=0.03, ENHANCE_GOLD_K=20, ENHANCE_REFUND=0.5, REROLL_GOLD_K=100, REROLL_GOLD_GROWTH=1.2`
상한: `CAPS = { cdrPct: 50, dashCdrPct: 60, moveSpdPct: 40, atkSpdPct: 150, critChance: 1.0, dr: 0.75, findPct: 100 }`

난이도: `THREAT_PER_MIN=0.08, THREAT_PER_STAGE=0.25, THREAT_DMG_FACTOR=0.5, TIER_HP_BASE=1.8, TIER_DMG_BASE=1.5, TIER_Q_STEP=0.5, TIER_MAX=6, ENEMY_CAP=40, ENEMY_BASE_COUNT=8, ENEMY_PER_THREAT=5, ENEMY_PER_TIER=2, BEACON_SPAWN_MULT=1.5, SPAWN_TICK=3, SPAWN_DIST_MIN=25, SPAWN_DIST_MAX=40, SPAWN_TRIES=5, LEASH_DIST=70, ELITE_CHANCE_CAP=0.35, ELITE_PER_TIER=0.02, ELITE_PER_THREAT=0.05, ELITE_XP_MULT=4, ELITE_FLUX_MULT=4, ELITE_SCALE=1.3, BEACON_CHARGE_TIME=60, BEACON_RADIUS=30, BEACON_RADIUS_FINAL=40, BOSS_SPAWN_DELAY=2, BOSS_SPAWN_DIST=25, COMPLETE_FADE_TIME=3, NORMAL_DEPTHS=3, DEATH_DELAY=1.5`

`NORMAL_DEPTHS`는 `modes.js`만 쓴다.

심층 낙하(기획 12.7): `INF_STAGE_CYCLE=[0,1,2], INF_DEPTH_Q_START=3, INF_DEPTH_Q_STEP=0.25, INF_DEPTH_Q_CAP=1.5, INF_ELITE_CAP=0.50, INF_UNIFIED_WEIGHTS_DEPTH=4, INF_UNIFIED_WEIGHTS_STAGE=2, INF_ENHANCED_BOSS_DEPTH=4`

드롭과 경제: `ENEMY_DROP_CHANCE=0.02, ELITE_DROP_CHANCE=0.30, BOSS_DROPS_NORMAL=2, BOSS_DROPS_FINAL=3, PITY_THRESHOLD=3, LARGE_EXTRA_CHANCE=0.30, SEALED_ELITES=3, REPAIR_HEAL=0.5, DEBRIS_GOLD=[20,40], DEBRIS_SCRAP=[3,6], STAGE_CLEAR_GOLD=150, RUN_CLEAR_GOLD=500, BOSS_FLUX=100`

보스 장비 수: 에이론(가라앉은 정거장 보스)은 3개, 오르문은 2개로 둔다. 기획 9.2의 "스테이지 3 보스 3개"를 보스 종류 기준으로 읽었다. 심층 낙하의 깊이 3, 6, 9 에이론도 3개다(확인 필요).

기술: `SIM_DT=1/60, MAX_STEPS_PER_FRAME=4, PIXEL_RATIO_CAP=1.5, WORLD_HALF=80, PLAY_HALF=72, GRID_RES=64, ENEMY_SHOT_CAP=60, PLAYER_SHOT_CAP=8, STRIKE_CAP=32, ZONE_CAP=12, DROP_CAP=32, FX_CAP=256, DMG_NUMBER_CAP=20, PARTICLE_CAP=200, BEAM_CAP=24, BEAM_VIS_TIME=0.08, ZONE_TICK=0.5, BURN_TICK=0.5`

열거값(모두 `Object.freeze`):

```js
export const KIND = { BASIC: 0, SKILL: 1, PROC: 2 };
export const PHASE = { EXPLORE: 0, CHARGING: 1, COMPLETE: 2, DEAD: 3 };
export const BEACON = { IDLE: 0, ARMING: 1, ACTIVE: 2, DONE: 3 };
export const OWNER = { PLAYER: 0, ENEMY: 1 };
export const STRIKE = { ORBITAL: 1, SHATTER_LAUNCH: 2, ENEMY_AREA: 3 };
export const ZONE = { PLAYER_FIRE: 1, ENEMY_FIRE: 2 };
export const FX = {
  BEAM: 1, HIT: 2, CRIT: 3, EXPLODE: 4, DMG_NUM: 5, ENEMY_DIE: 6, PLAYER_HURT: 7,
  ITEM_DROP: 8, ITEM_PICKUP: 9, FLUX: 10, LEVEL_UP: 11, CHEST_OPEN: 12,
  BEACON_ON: 13, BEACON_DONE: 14, BOSS_SPAWN: 15, DASH: 16, SHATTER: 17,
  ORBITAL: 18, FIRE: 19, LIGHTNING: 20, ENEMY_SHOT: 21, SPAWN: 22, HEAL: 23, TOAST: 24
};
export const DMG_STYLE = { NORMAL: 0, CRIT: 1, PROC: 2, PLAYER: 3 };
export const MODE_IDS = ['normal', 'infinite'];
```

### 2.2 `data.js`

한국어 이름은 화면 표시용 `name` 필드에 넣는다. `...`로 줄인 곳은 기획서 표를 그대로 채운다. 설명 문구 `desc`는 기획 4.7, 4.8 문장 그대로.

```js
export const RARITY = { COMMON: 0, UNCOMMON: 1, RARE: 2, EPIC: 3, LEGENDARY: 4, SET: 5 };
export const RARITY_RANK = [0, 1, 2, 3, 4, 4];   // "희귀도가 낮은 것" 비교와 최소 희귀도 판정
export const RARITIES = [ // 인덱스 = rarity
  { name: '일반', color: '#C8CCD0', baseMult: 1.0, affixCount: 0, maxEnh: 2,  baseWeight: 60  },
  { name: '고급', color: '#5FD068', baseMult: 1.1, affixCount: 1, maxEnh: 4,  baseWeight: 28  },
  { name: '희귀', color: '#4AA3FF', baseMult: 1.2, affixCount: 2, maxEnh: 6,  baseWeight: 9.5 },
  { name: '영웅', color: '#B06CFF', baseMult: 1.3, affixCount: 4, maxEnh: 8,  baseWeight: 2.0 },
  { name: '전설', color: '#FF9A2E', baseMult: 1.4, affixCount: 3, maxEnh: 10, baseWeight: 0.2 },
  { name: '세트', color: '#2EE6C8', baseMult: 1.3, affixCount: 3, maxEnh: 10, baseWeight: 0.3 },
];   // Q 적용 식(기획 9.3)은 items.js의 rarityWeights에 직접 쓴다
export const SLOTS = ['weapon', 'head', 'body', 'legs', 'core', 'module'];
export const SLOT_INFO = {   // 기본값 = a + b x ilvl
  weapon: { name: '무기', weight: 20, base: 'atk',    a: 10, b: 3,   category: 'weapon',  icon: '◆' },
  head:   { name: '머리', weight: 16, base: 'hp',     a: 20, b: 6,   category: 'armor',   icon: '▲' },
  body:   { name: '몸통', weight: 16, base: 'armor',  a: 5,  b: 3,   category: 'armor',   icon: '■' },
  legs:   { name: '다리', weight: 16, base: 'hp',     a: 15, b: 4,   category: 'armor',   icon: '▼' },
  core:   { name: '코어', weight: 16, base: 'atkPct', a: 4,  b: 0.4, category: 'trinket', icon: '●' },
  module: { name: '모듈', weight: 16, base: 'hpPct',  a: 4,  b: 0.4, category: 'trinket', icon: '⬢' },
};
export const WEAPON_TYPES = ['rifle', 'shotgun', 'rail'];
export const WEAPONS = {
  rifle:   { name: '연사총', interval: 0.25, coef: 1.0, pellets: 1, spreadDeg: 0,  range: 28, pierce: false, procCoef: 1.0, critBonus: 0 },
  shotgun: { name: '산탄포', interval: 0.9,  coef: 0.5, pellets: 8, spreadDeg: 12, range: 14, pierce: false, procCoef: 0.3, critBonus: 0 },
  rail:    { name: '레일건', interval: 1.2,  coef: 5.2, pellets: 1, spreadDeg: 0,  range: 40, pierce: true,  procCoef: 2.5, critBonus: 0.10 },
};
export const SKILLS = {
  shatter: { name: '파쇄탄',    cd: 5,  coef: 4.5, radius: 5, speed: 60, procCoef: 1.0 },
  orbital: { name: '궤도 낙하', cd: 14, coef: 9.0, radius: 7, delay: 0.8, stun: 1.0, procCoef: 1.0 },
  dash:    { name: '점멸 추진', cd: 4,  dist: 8, time: 0.2, invuln: 0.3 },
};
export const AFFIXES = {   // 키 = 옵션 번호, 표 순서 유지
  A1: { name: '공격력', stat: 'atkFlat', min: 3, max: 6, g: 0.10, pct: false, slots: ['weapon', 'core', 'module'] },
  // A2 atkPct, A3 atkSpdPct, A4 critChancePct, A5 critDmgPct, A6 skillDmgPct, A7 cdrPct,
  // A8 eliteDmgPct, A9 procDmgPct, A10 aoePct, A11 killHeal,
  // D1 hpFlat, D2 hpPct, D3 armorFlat, D4 regenFlat, D5 moveSpdPct, D6 dashCdrPct, U1 fluxPct, U2 findPct
  // 범위, g, 슬롯은 기획 4.4 표. pct=false는 A1, A11, D1, D3, D4
};
export const AFFIX_IDS = Object.keys(AFFIXES);
export const LEGENDARIES = {   // 모든 항목: name, slot, weaponType(무기 외 null), axis, desc, p
  L1:  { name: '천둥새김',      slot: 'weapon', weaponType: 'rifle',   p: { chance: 0.20, coef: 0.8, radius: 10, jumps: 4 } },
  L2:  { name: '잿불 아가리',   slot: 'weapon', weaponType: 'shotgun', p: { radius: 5, coef: 2.0, burnTime: 3, burnCoef: 0.4, maxDepth: 5 } },
  L3:  { name: '긴 침묵',       slot: 'weapon', weaponType: 'rail',    p: { critDmg: 0.60, stackCrit: 0.25 } },
  L4:  { name: '별지기의 눈',   slot: 'head',   p: { count: 3, dmgMult: 0.6, interval: 0.4, radius: 12 } },
  L5:  { name: '굶주린 관',     slot: 'head',   p: { atkSpd: 4, maxStacks: 10, time: 5 } },
  L6:  { name: '가시 용광로',   slot: 'body',   p: { radius: 6, armorCoef: 4.0, icd: 0.5 } },
  L7:  { name: '이중 약실',     slot: 'body',   p: { charges: 2, fireTime: 4, fireRadius: 5, fireCoef: 0.8 } },
  L8:  { name: '꼬리별 추진기', slot: 'legs',   p: { fireTime: 3, fireCoef: 1.5, fireRadius: 1.5, dmgPerMovePct: 1 } },
  L9:  { name: '쌍둥이 심장',   slot: 'core',   p: { chance: 0.25 } },
  L10: { name: '메아리 상자',   slot: 'module', p: { chance: 0.30, delay: 0.5, dmgMult: 0.5 } },
};   // L11, L12는 MVP 밖이라 넣지 않는다
export const SETS = {
  storm: { name: '폭풍 전령', pieces: { head: '폭풍 전령의 투구', body: '폭풍 전령의 흉갑', legs: '폭풍 전령의 각반', core: '폭풍 전령의 심장석' },
           two: { atkSpdPct: 15 }, four: { hits: 10, radius: 4, coef: 3.0 }, desc2, desc4 },
  ash:   { name: '잿더미 순례자', pieces: { head: '잿더미 순례자의 두건', body: '잿더미 순례자의 외투', legs: '잿더미 순례자의 장화', core: '잿더미 순례자의 향로' },
           two: { skillDmgPct: 20 }, four: { cdrOnKill: 0.4, buffTime: 4, dmgPct: 25 }, desc2, desc4 },
};
export const SET_SLOTS = ['head', 'body', 'legs', 'core'];
export const ENEMIES = {
  crack:   { name: '깨진이', hp: 60,  dmg: 8,  speed: 6.0, interval: 1.0, range: 1.5, pack: 4, xp: 4,  flux: 3,  radius: 0.6, height: 1.2 },
  spitter: { name: '침꾼',   hp: 90,  dmg: 12, speed: 4.0, interval: 2.5, keepMin: 15, keepMax: 22, shotSpeed: 18, pack: 2, xp: 6, flux: 4, radius: 0.6, height: 1.6 },
  shell:   { name: '돌등',   hp: 400, dmg: 25, chargeDmg: 35, speed: 3.5, chargeSpeed: 20, chargeTime: 1.2, windup: 1.0, recover: 1.5,
             chargeCd: 6, chargeMin: 10, chargeMax: 18, interval: 2.0, range: 2.5, pack: 1, xp: 18, flux: 12, radius: 1.2, height: 1.4 },
  eye:     { name: '뜬눈',   hp: 70,  dmg: 6,  speed: 7.0, interval: 3.0, burst: 3, burstGap: 0.2, aimTime: 0.5, orbit: 12, hover: 8, pack: 3, xp: 6, flux: 4, radius: 0.7, height: 1.4 },
  seed:    { name: '씨앗폭', hp: 45,  dmg: 30, speed: 8.5, fuse: 1.0, trigger: 3, blast: 5, pack: 3, xp: 4, flux: 3, radius: 0.5, height: 1.0 },
};
export const ENEMY_TYPES = ['crack', 'spitter', 'shell', 'eye', 'seed'];
export const ELITES = {
  blaze:  { name: '작열', color: '#FF6A2B', hpMult: 4.0, dmgMult: 1.5, burnTime: 3, burnPct: 0.20, deathFireTime: 3, deathFireRadius: 3, deathFireDps: 10 },
  frost:  { name: '서리', color: '#8FD8FF', hpMult: 4.0, dmgMult: 1.5, slowPct: 0.30, slowTime: 2, deathDelay: 2, deathRadius: 6, deathDmg: 30 },
  shield: { name: '차폐', color: '#FFD84D', hpMult: 3.0, dmgMult: 1.5, shieldPct: 0.5, regenDelay: 5, auraRadius: 8, auraReduce: 0.30 },
};
export const ELITE_TYPES = ['blaze', 'frost', 'shield'];
export const BOSSES = {
  ormun: { name: '고리 파수체 오르문', hp: 5000, speed: 4, hover: 6, ringRadius: 4, xp: 150, flux: 100, gap: 2.5, drops: 2,
           beamDmg: 30, beamLen: 35, beamHeight: 1, beamTime: 5, beamWarn: 1, shardDmg: 40, shardRadius: 4, shardDelay: 1.2,
           shardCount: 3, shardCountEnhanced: 5, beamCount: 1, beamCountEnhanced: 2, summonType: 'crack', summonCount: 4 },
  eiron: { name: '추락핵 에이론', hp: 9000, speed: 0, hover: 10, size: 6, xp: 300, flux: 100, gap: 2.0, drops: 3,
           orbDmg: 25, orbSpeed: 9, orbDirs: 12, orbDirsPhase2: 16, orbVolleys: 3, orbGap: 0.8, orbTurnDeg: 15,
           bombDmg: 45, bombRadius: 5, bombCount: 5, bombGap: 0.6, bombDelay: 1.0,
           beamDmg: 35, beamLen: 35, beamHeight: 1, beamTime: 5, beamWarn: 1, summonElites: 2 },
};
export const STAGES = [   // 색, 안개, 소품은 기획 1.4 표. props: [{ kind, count, radius, height, color, blocksSight }]
  { id: 'plains',  name: '재의 평원',       seed: 1101, terrain: { kind: 'plains', ... }, maxHeight: 12,  sky, ground: [c1, c2], fog: { color, near: 40, far: 140 },
    weights: { crack: 50, spitter: 30, shell: 0, eye: 0, seed: 20 },   boss: 'ormun', beaconRadius: 30, fixedBeacon: false, props },
  { id: 'forest',  name: '유리 숲',         seed: 2251, terrain: { kind: 'forest', ... }, maxHeight: 15, ...
    weights: { crack: 35, spitter: 20, shell: 15, eye: 20, seed: 10 }, boss: 'ormun', beaconRadius: 30, fixedBeacon: false },
  { id: 'station', name: '가라앉은 정거장', seed: 3307, terrain: { kind: 'station', ... }, maxHeight: 13, ...
    weights: { crack: 25, spitter: 20, shell: 20, eye: 20, seed: 15 }, boss: 'eiron', beaconRadius: 40, fixedBeacon: true },
];
export const TIERS = [ { tier: 1, name: '미풍' }, { tier: 2, name: '소나기' }, { tier: 3, name: '폭풍' },
                       { tier: 4, name: '낙뢰' }, { tier: 5, name: '유성우' }, { tier: 6, name: '붕괴' } ];
export const CHESTS = {
  small:  { name: '소형 보급함', count: 8, cost: 30, source: 'small'  },
  large:  { name: '대형 보급함', count: 2, cost: 80, source: 'large'  },
  typed:  { name: '지정 보급함', count: 2, cost: 50, source: 'typed'  },
  sealed: { name: '봉인함',      count: 1, cost: 0,  source: 'sealed' },
  debris: { name: '잔해 더미',   count: 4, cost: 0,  source: null     },
  repair: { name: '수리 기둥',   count: 2, cost: 20, source: null     },
};
export const CHEST_KINDS = ['small', 'large', 'typed', 'sealed', 'debris', 'repair'];
export const DROP_SOURCES = {
  enemy: { q: 0,   minRarity: null }, elite:  { q: 1.0, minRarity: null },
  small: { q: 0,   minRarity: null }, typed:  { q: 0.5, minRarity: null },
  large: { q: 2.0, minRarity: 2 },    sealed: { q: 3.0, minRarity: 2 },
  boss:  { q: 3.0, minRarity: 2 },    clear:  { q: 4.0, minRarity: 3 },
};
export const SALVAGE = [   // rarity 인덱스 순. scrap은 T를 곱하는 계수
  { scrap: 1, dust: 0, shard: 0, glow: 0 },  { scrap: 3, dust: 0, shard: 0, glow: 0 },
  { scrap: 6, dust: 1, shard: 0, glow: 0 },  { scrap: 10, dust: 3, shard: 1, glow: 0 },
  { scrap: 15, dust: 6, shard: 3, glow: 1 }, { scrap: 15, dust: 6, shard: 3, glow: 1 },
];
export const INF_RECORD_REWARDS = [   // 기획 12.7, 13.6. gold는 T를 곱하는 값
  { depth: 4,  gold: 400,  glow: 1, item: false },
  { depth: 6,  gold: 800,  glow: 1, item: true  },
  { depth: 8,  gold: 1200, glow: 2, item: false },
  { depth: 10, gold: 1600, glow: 2, item: true  },
  { depth: 12, gold: 2000, glow: 3, item: false },
];
export const THREAT_LABELS = [ { min: 0, name: '잔잔함' }, { min: 1.5, name: '거셈' }, { min: 2.0, name: '사나움' }, { min: 2.5, name: '붕괴' } ];
export const MATERIAL_NAMES = { scrap: '고철', dust: '별가루', shard: '궤도 핵편', glow: '잔광' };
export const MODE_NAMES = { normal: '원정', infinite: '심층 낙하' };
```

---

## 3. 공유 상태

모든 생성 함수는 `state.js`에 있다. 필드는 생성 때 모두 만들고, 실행 중에 추가하거나 지우지 않는다. 개발 중에는 `createRunState`, `createPlayer`, `createEnemy` 결과에 `Object.seal`을 건다(없는 필드에 쓰면 엄격 모드 오류).

### 3.1 입력 상태 `Input`

`createInputState()`가 만든다. `input.js`, `autopilot.js`가 쓰고 `player.js`, `stage.js`, `main.js`가 읽는다.

| 필드 | 형 | 뜻 |
|---|---|---|
| `moveX`, `moveY` | 수 -1..1 | 조이스틱. x 오른쪽, y 앞. 크기 1 이하 |
| `lookDX`, `lookDY` | 수 | 지난 소비 뒤 누적된 시점 끌기 픽셀. `applyLook`이 읽고 0으로 |
| `sensitivity` | 수 | 설정값 복사. 기본 1.0 |
| `jump`, `dash`, `skillA`, `skillB`, `interact` | 불 | 눌린 순간 true. 소비한 모듈이 false로 |
| `pause`, `bag` | 불 | 눌린 순간 true. `main.js`가 소비 |
| `touch` | 불 | 마지막 입력이 터치였는지(안내 문구 선택) |
| `enabled` | 불 | false면 `input.js`가 값을 쓰지 않는다 |

소비 책임: `jump`, `dash`, `skillA`, `skillB`는 `stepPlayer`, `interact`는 `stepStage`, `pause`, `bag`은 `main.js`.

### 3.2 저장 `Save`와 아이템 `Item`

기획 11.6(1.1판)을 그대로 쓴다. 기술상 추가 필드는 `pendingReroll`, `tutorial`, `hints`다. `validateSave`가 빠진 필드를 채운다.

```js
Save = {
  version: 1, gold, materials: { scrap, dust, shard, glow },
  unlockedTier, selectedTier,
  clearedTier,                      // 일반 원정으로 완주한 최고 등급. 없으면 unlockedTier - 1
  selectedMode: 'normal',           // 출격 탭 전환 상태. 기획 10.4 기본값 "원정"
  equipped: { weapon, head, body, legs, core, module },   // 장비 id 또는 null
  stash: Item[], overflow: Item[], pity,
  settings: { autoSalvage: 'off'|'common'|'uncommon', lookSensitivity, sfxVolume,
              portraitPlay: false /* 세로 화면에서도 플레이 */,
              orientation: 'auto'|'off' /* 화면 방향: auto는 가로 고정 시도와 강제 가로 표시 */ },
  stats: { runs, clears, deaths, bestTier, infiniteRuns },
  infinite: { '1': InfRecord, ... },   // 없는 등급은 키 없음. 읽을 때 getInfRecord로 기본값
  pendingRun: null | { mode, tier, depth, timeSec, securedItems: Item[], gold },
  // 추가 필드
  pendingReroll: null | { id, index, options: [Affix, Affix] },   // 굴렸지만 아직 고르지 않은 다시 뽑기 후보. Affix = { id, value }
  tutorial: { controls: false, chest: false, beacon: false },
  hints: { autoSalvage: false, infiniteUnlocked: false },   // 한 번만 띄우는 안내
}
InfRecord = { bestDepth: 0, bestTimeSec: 0, bestKills: 0, claimed: [] }   // claimed: 받은 기록 보상 깊이
Item = { id, slot, weaponType, rarity, ilvl, affixes: [{ id, value }], uniqueId, setId, enh, rerollIndex, rerollCount, locked }
```

- `pendingRun`은 깊이를 완료할 때마다 갱신한다. `depth`는 완료한 깊이, `timeSec`은 그때의 `run.runTime`, `gold`는 그때의 섬광 보유량이다. `gold`의 뜻은 기획에 없어 이렇게 정했다(확인 필요).
- `pendingReroll`은 `rerollRoll`이 저장하고 `rerollChoose`가 지운다. `options`는 새 후보이고(보통 2개, 후보 풀이 모자라면 1개), 현재 옵션은 `id`의 `affixes[index]`다. 새로고침 뒤에도 후보 고르기 화면이 이어지게 하려는 필드다. `validateSave`는 장비가 `stash`나 `overflow`에 있고, `index === rerollIndex`이고, 후보의 옵션 슬롯과 값 범위가 맞을 때만 남기고 아니면 null로 만든다. 값 범위는 `items.js`의 `affixValueRange`로 검사한다(save가 items 위 층).
- 장착 중인 장비는 `stash` 안에 있고 `equipped`는 id만 가리킨다.

### 3.3 능력치 `Stats`

`computeStats(equipped, level, out)`가 채운다. 장착이나 레벨이 바뀔 때만 다시 계산한다. `%` 필드는 백분율 수(15는 15%).

| 필드 | 계산 |
|---|---|
| `atk` | 기획 4.5 식 |
| `maxHp` | `(BASE_HP + 머리 기본 + 다리 기본 + D1합) x (1 + (모듈 기본% + D2합)/100) x 레벨 배수` |
| `armor` | `몸통 기본 + D3합` |
| `dr` | `min(DR_CAP, armor/(armor+ARMOR_K))` |
| `critChance` | `BASE + A4합/100`. 무기 추가분과 L3 쌓임은 판정 때 더한다 |
| `critDamage` | `1.5 + A5합/100 + (L3면 0.6)` |
| `atkSpdPct` | `A3합 + (폭풍 2부위면 15)`. L5 쌓임은 판정 때 더하고 상한 150 적용 |
| `moveSpdPct` | `min(40, D5합)` |
| `cdrPct` | `min(50, A7합)` |
| `dashCdrPct` | `min(60, A7합 + D6합)` |
| `skillDmgPct` | `A6합 + (잿더미 2부위면 20)` |
| `eliteDmgPct`, `procDmgPct`, `aoePct`, `fluxPct` | A8, A9, A10, U1 합 |
| `findPct` | `min(100, U2합)` |
| `killHeal`, `regenFlat`, `regenPct` | A11합, D4합, `BASE_REGEN_PCT` |
| `condDmgPct` | 상시 조건 피해%. `L8이면 moveSpdPct` |
| `weaponType` | 무기 없으면 `'rifle'`(무기 기본 공격력 0) |
| `uniques` | `{ L1: false, ..., L10: false }` |
| `setCounts` | `{ storm: 0, ash: 0 }` |
| `level`, `levelMult` | 계산에 쓴 레벨 |

- 체력과 방어도 식은 기획 4.5 공격력 식과 같은 꼴로 정했다(확인 필요). 시작 장비 확인값: 공격력 23, 최대 체력 226, 방어도 8.

### 3.4 원정 방식 `RunMode`

`modes.js`의 `MODES.normal`, `MODES.infinite`. 상태 없는 객체이고, 원정 상태는 `run`에 있다.

```js
RunMode = {
  id: 'normal' | 'infinite',
  name,                                     // MODE_NAMES
  showDepth: bool,                          // HUD와 결과 화면에 깊이를 보일지. normal false, infinite true
  hasClearReward: bool,                     // 완주 골드, 완주 보상 상자, pity 증감
  unlocksTier: bool,                        // 완주로 등급 해금
  canEnter(save, tier) -> bool,             // normal: tier <= unlockedTier, infinite: tier <= clearedTier
  stageIndexFor(depth) -> 0..2,             // normal: depth - 1, infinite: (depth - 1) % 3
  isFinalDepth(depth) -> bool,              // normal: depth >= NORMAL_DEPTHS, infinite: 항상 false
  depthQBonus(depth) -> 수,                 // normal: 0, infinite: min(1.5, 0.25 x max(0, depth - 3))
  eliteCap(depth) -> 수,                    // normal: 0.35, infinite: 0.50
  spawnWeights(depth, stageIndex) -> 가중치 객체   // normal: STAGES[stageIndex].weights, infinite: depth >= 4면 STAGES[2].weights
  bossEnhanced(depth, stageIndex) -> bool   // 오르문 강화. normal: stageIndex === 1, infinite: stageIndex === 1 또는 depth >= 4
  bossDrops(bossKey) -> 수                  // BOSSES[key].drops
  onDepthComplete(save, run, rng) -> DepthReport   // 기록 갱신과 기록 보상. normal은 빈 보고
  previewNext(save, run) -> NextPreview     // 결과 화면용 다음 깊이 정보
}
DepthReport = { recordUpdated: bool, rewards: [{ depth, gold, glow, item: Item|null }] }
NextPreview = { depth, stageName, qBonus, bestDepth, nextRewardDepth: 수|null, remaining: 수|null }
// 시작 위협도는 modes.js가 계산하지 않는다(runlogic을 import하면 순환). screens.js가 threatValue(run.threatTime, depth)로 계산한다
```

### 3.5 원정 상태 `RunState`

`createRunState({ tier, seed, input, mode })`가 모든 풀을 만든다.

```js
run = {
  tier, seed, rng, mode,                // mode는 RunMode 참조
  debug: { god: false, fastClear: false },   // 시험용. fastClear면 비컨 충전 5초, 보스 체력 1%
  input,
  // 진행
  depth: 1,                             // 1부터. 상한 없음
  stageIndex: 0,                        // mode.stageIndexFor(depth)
  stageDef: null, layout: null,
  // 깊이마다 startStage가 mode에서 받아 채우는 값(전투 코드는 이것만 읽는다)
  qBonus: 0, eliteCap: 0.35, spawnWeights: null, bossEnhanced: false,
  phase: PHASE.EXPLORE,
  outcome: null,                        // null | 'stageResult' | 'dead'
  pendingSettle: false,                 // 깊이 완료 순간 true. main이 settleDepthComplete 후 false
  lastReport: null,                     // settleDepthComplete가 채운 DepthReport(결과 화면용)
  saveDirty: false,
  // 시간
  runTime: 0,                           // 결과 화면 제외 원정 경과. HUD와 기록 시간
  threatTime: 0,                        // 위협도용. COMPLETE 이후 멈춤
  stageTime: 0, threat: 1, deadT: 0,
  // 자원
  flux: 0,
  loot: { gold: 0, scrap: 0, dust: 0, shard: 0, glow: 0 },   // 즉시 확보 자원. 정산 때 save로 옮긴다
  bagStage: [], bagSecured: [],         // 합계 최대 BAG_SIZE
  autoSalvage: 'off',
  equipped: { weapon: null, ... },      // Item 참조
  // 통계
  stageKills: 0, totalKills: 0,
  // 개체
  player,
  camera: { yaw: 0, pitch: 0.2, halfFovH: 0.8, pose: { x, y, z, fx, fy, fz, tx, ty, tz } },
  enemies: Enemy[ENEMY_CAP], aliveCount: 0,
  boss: Enemy,                          // 보스 전용 레코드 1개
  enemyShots: EnemyShot[ENEMY_SHOT_CAP],
  playerShots: PlayerShot[PLAYER_SHOT_CAP],
  strikes: Strike[STRIKE_CAP],
  zones: Zone[ZONE_CAP],
  drops: Drop[DROP_CAP],
  interactables: Interactable[19],      // 한 번 만들고 깊이마다 다시 채운다
  beacon: Beacon,
  prompt: { active: false, label: '', cost: 0, affordable: true, target: null },
  spawn: { timer: 0 },
  shieldElites: Enemy[ENEMY_CAP], shieldEliteCount: 0,
  effects: { onFire: [], onHit: [], onCrit: [], onKill: [], onSkillUse: [], onDamaged: [], onDash: [] },
  ev: { target: null, x: 0, y: 0, z: 0, kind: 0, procCoef: 0, isCrit: false, damage: 0,
        chainDepth: 0, skill: '', fromX: 0, fromZ: 0, toX: 0, toZ: 0, extraShot: false },
  fx: { list: FxRecord[FX_CAP], count: 0 },
  scratch: { aim: Enemy[48], combat: Enemy[48], effect: Enemy[48], ray: Enemy[48], rayDist: Float32Array(48) },
}
```

- `ev`는 사건을 발행할 때마다 덮어쓴다. 처리기는 `ev`를 보관하지 않는다. 처리기 안에서 다시 발행해야 하면(L2 연쇄) 필요한 값을 지역 변수로 먼저 읽는다.
- `run.depth`가 커져도 늘어나는 배열은 `bagSecured`뿐이고, 이것도 `BAG_SIZE`로 막힌다.

### 3.6 플레이어 `Player`

```js
player = {
  x, y, z, vx, vy, vz, yaw, onGround,
  hp, stats: Stats,
  level: 1, xp: 0, xpNext: 60,
  target: null, retargetT: 0, fireT: 0,
  cd: { shatter: 0, orbital: 0, dash: 0 },
  cdMax: { shatter: 5, orbital: 14, dash: 4 },   // 감소 적용 후(HUD 채움용)
  shatterCharges: 1, shatterMax: 1,              // L7이면 2
  dashT: 0, dashDirX: 0, dashDirZ: 0, dashFromX: 0, dashFromZ: 0, invulnT: 0,
  slowT: 0, slowPct: 0, burnT: 0, burnDps: 0, burnTickT: 0, regenAcc: 0,
  railStacks: 0, hungerStacks: 0, hungerT: 0, stormHits: 0, ashBuffT: 0, thornsT: 0,
  fireShotCount: 0, hurtFlashT: 0,
}
```

### 3.7 적 `Enemy`(보스 공용)

```js
enemy = {
  index, alive: false, serial: 0,      // serial: 재사용마다 1 증가. view가 바뀐 개체를 안다
  type: 'crack',                       // ENEMY_TYPES 또는 'ormun' | 'eiron'
  isBoss: false, isElite: false, variant: null,
  x, y, z, vx, vz, yaw, radius, height, scale,
  hp, maxHp, shield, shieldMax, shieldRegenT,
  dmg, speed,                          // 생성 순간의 등급, 위협도, 정예 배수를 곱한 값
  ai: 0, aiT: 0, attackT: 0, burstLeft: 0,
  tele: 0, teleKind: 0,                // 예고 세기 0..1, 종류(0 없음, 1 돌진 예고, 2 조준선, 3 도화선)
  aimX, aimY, aimZ,
  stunT: 0, slowT: 0, burnT: 0, burnDps: 0, burnTickT: 0,
  hitFlashT: 0, despawnT: 0,           // despawnT > 0이면 사라지는 중(보상 없음)
  sealRef: null, orbitDir: 1,
  // 보스 전용
  pattern: 0, patternT: 0, patternStep: 0, phase2: false, summoned: false, fixedC: 1, enhanced: false,
  beams: [ { active: false, warn: false, angle: 0, speed: 0, hitT: 0 }, { ... } ],
  orbAngle: 0,
}
```

### 3.8 풀 레코드

| 이름 | 필드 |
|---|---|
| `EnemyShot` | `active, x, y, z, vx, vy, vz, life, dmg, radius, variant` |
| `PlayerShot` | `active, x, y, z, dx, dy, dz, travel, maxTravel, coef, radius, kind, procCoef, echo` |
| `Strike` | `active, owner, kind, x, y, z, radius, delay, total, coef, dmg, procCoef, stun, variant, chainIndex` |
| `Zone` | `active, owner, kind, ax, az, bx, bz, radius, t, dps, tickT` |
| `Drop` | `active, item, x, y, z, age` |
| `Interactable` | `active, kind, x, y, z, cost, category, used, sealAlive, label` |
| `Beacon` | `x, y, z, state, t, charge, radius, bossSpawned, bossDead, fadeT` |
| `FxRecord` | `type, x, y, z, a, b, c, ref` |

- `Strike.delay`가 0 이하가 되면 터진다. `owner` PLAYER면 적에게 `coef`, ENEMY면 플레이어에게 `dmg`.
- `Zone`은 선분 `(ax,az)-(bx,bz)` 주변 `radius` 안을 판정한다. 원형은 두 끝점을 같게. `ZONE_TICK`마다 `dps x ZONE_TICK`. 가득 차면 남은 시간이 가장 짧은 것을 덮어쓴다.
- `Interactable.category`는 지정 보급함만 `'weapon' | 'armor' | 'trinket'`.

### 3.9 fx 기록

`pushFx(run, type, x, y, z, a, b, c, ref)`가 `run.fx.list[count]`에 쓰고 `count`를 올린다. 가득 차면 버린다. 소비자(`view_fx`, `hud`, `audio`)는 한 프레임의 모든 단계가 끝난 뒤 읽고, `main.js`가 `clearFx`로 비운다.

| type | x, y, z | a | b | c | ref |
|---|---|---|---|---|---|
| BEAM | 시작점 | 끝 x | 끝 y | 끝 z | 무기 종류 |
| HIT, CRIT | 맞은 곳 | | | | |
| EXPLODE | 중심 | 반경 | 0 아군, 1 적 | | |
| DMG_NUM | 위치 | 피해값 | DMG_STYLE | | |
| ENEMY_DIE | 위치 | 크기 | | | 적 type |
| PLAYER_HURT | 플레이어 | 피해 | | | |
| ITEM_DROP, ITEM_PICKUP | 위치 | rarity | | | Item |
| FLUX | 위치 | 양 | | | |
| LEVEL_UP, DASH, SHATTER, ORBITAL, HEAL | 위치 | 값 | | | |
| FIRE | 총구 | | | | 무기 종류 |
| LIGHTNING | 시작점 | 끝 x | 끝 y | 끝 z | |
| CHEST_OPEN, BEACON_ON, BEACON_DONE, BOSS_SPAWN, ENEMY_SHOT, SPAWN | 위치 | | | | |
| TOAST | | | | | 미리 만든 고정 문구 |

---

## 4. 모듈별 공개 인터페이스

표기: `함수(인자) -> 반환`. 여기 없는 내보내기는 만들어도 되지만 다른 모듈이 의존하면 안 된다.

### 4.1 `rng.js`

```
createRng(seed) -> Rng                 // mulberry32
Rng.next() -> [0,1)
Rng.range(min, max) -> 실수 [min,max)
Rng.int(min, max) -> 정수, 양끝 포함
Rng.chance(p) -> bool
Rng.pick(arr) -> 원소
Rng.weighted(weights) -> 인덱스        // 배열 또는 Float64Array. 합 0이면 -1
Rng.weightedKeys(obj, keys) -> 키      // obj[key] 가중치로 keys 중 하나. 합 0이면 null
```

### 4.2 `mathx.js`

```
clamp(v, lo, hi), lerp(a, b, t), approach(cur, target, maxDelta)
wrapAngle(a) -> -π..π, angleDiff(a, b) -> -π..π
dist2XZ(ax, az, bx, bz), distXZ(ax, az, bx, bz)
segPointDist2(ax, az, bx, bz, px, pz)
raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) -> 처음 닿는 t 또는 -1   // d는 단위 벡터
DEG = Math.PI / 180
```

### 4.3 `pool.js`

```
createPool(capacity, factory) -> T[]   // 길이 고정 배열. 각 항목에 active 필드 필요
acquire(arr) -> active=false인 첫 항목을 active=true로 바꿔 반환, 없으면 null
releaseAll(arr) -> void
countActive(arr) -> 수
```

### 4.4 `state.js`

```
createInputState() -> Input
createEmptyStats() -> Stats
createPlayer() -> Player
createEnemy(index) -> Enemy
createRunState({ tier, seed, input, mode }) -> RunState
pushFx(run, type, x, y, z, a, b, c, ref) -> void
clearFx(run) -> void
resetStagePools(run) -> void           // 적, 보스, 탄환, 타격, 지대, 드롭 비활성, aliveCount=0, 상호작용 물체 비활성
```

### 4.5 `items.js`

```
rarityWeights(Q, minRarity, out:Float64Array(6)) -> out       // 기획 9.3. minRarity는 null 또는 RARITY_RANK 기준
rollRarity(rng, Q, minRarity) -> rarity
rollSlot(rng, category) -> slot                               // category null이면 기획 9.4 가중치
rollIlvl(rng, tier, high) -> ilvl                             // high면 5T-1 또는 5T
affixValueRange(affixId, ilvl) -> { min, max }
rollAffixValue(rng, affixId, ilvl) -> 값                      // 정수 옵션 반올림, % 옵션 소수 첫째
rollAffixes(rng, slot, count, ilvl, excludeIds) -> Affix[]
createItem(rng, { slot, weaponType, rarity, ilvl, uniqueId, setId }) -> Item   // 옵션 자동 굴림
rollDrop(rng, source, tier, findPct, qBonus, opts) -> Item
    // Q = tierQ + DROP_SOURCES[source].q + findPct/100 + qBonus
    // opts = { category: null|'weapon'|'armor'|'trinket', forceRarity: null|rarity, ilvl: null|수 }
    // 보스와 clear 출처는 high ilvl
rollClearReward(rng, tier, findPct, pity) -> { item, pity }  // 보정 장치 포함
rollLegendaryOrSet(rng, ilvl) -> Item                         // 각 50%. 심층 낙하 기록 보상과 보정 장치 공용
baseStatValue(item) -> 수                                     // 희귀도 배수와 강화 포함
baseStatKind(slot) -> 'atk'|'hp'|'armor'|'atkPct'|'hpPct'
salvageYield(item) -> { scrap, dust, shard, glow }            // 강화 환급 포함
enhanceCost(item) -> { gold, scrap, dust, shard, glow } | null
spentEnhanceScrap(item) -> 수
rerollCost(item) -> { gold, dust, glow }
rerollCandidates(rng, item, index) -> [Affix, Affix]
newItemId(rng) -> 'i' + 8자리 36진 문자열
itemName(item) -> 문자열
```

- 티어 계수 `T = ceil(ilvl / 5)`.
- 전설: 슬롯이 무기면 L1~L3 중 고르게 뽑고 `weaponType`은 그 전설을 따른다. 다른 슬롯은 그 슬롯 전설 중 고르게.
- 세트인데 슬롯이 무기나 모듈이면 `SET_SLOTS`에서 다시 고르게.
- 일반 무기의 `weaponType`은 3종 중 고르게.
- ilvl은 깊이와 관계없이 등급 범위다. `rollDrop`은 깊이를 받지 않고 `qBonus`만 받는다(기획 13.4).

### 4.6 `stats.js`

```
levelMult(L) -> 1 + 0.08(L-1)
xpToNext(L) -> 60 + 50(L-1)
setCounts(equipped, out) -> out
computeStats(equipped, level, out?) -> Stats        // equipped = { slot: Item|null }
damageReduction(armor) -> 수
attackInterval(stats, extraAtkSpdPct) -> 초         // 무기 간격 / (1 + min(150, atkSpdPct+extra)/100)
skillCooldown(stats, key) -> 초                     // key: 'shatter'|'orbital'|'dash'
rollHit(stats, rng, coef, kind, isEliteOrBoss, condPct, extraCrit, out) -> out   // out = { damage, crit }. 기획 4.5
    // rollHit이 안에서 stats.condDmgPct를 더한다. 인자 condPct는 상황에 따라 붙는 값만 받는다(예: 잿더미 세트 4부위 버프 +25)
compareStats(before, after, out) -> out             // 장착 시 변화 6줄과 세트 변화 줄
    // 각 줄 { key, label, before, after, dir: 1|0|-1 }
```

### 4.7 `save.js`

```
SAVE_KEY = 'nakhajeom.save.v1'
createStorage() -> { getItem(k), setItem(k, v) -> bool, removeItem(k) }   // localStorage를 try/catch로 감쌈. 실패하면 메모리 Map
createDefaultSave() -> Save          // 시작 장비 3개 장착. id 'start-weapon', 'start-head', 'start-body'
validateSave(obj) -> Save            // 빠진 필드 채움(clearedTier = unlockedTier - 1, infinite = {}), 범위 보정, 잘못된 장비 제거
loadSave(storage) -> { save, status: 'new' | 'ok' | 'corrupt' }
writeSave(storage, save) -> bool
resetSave(storage) -> Save
getInfRecord(save, tier) -> InfRecord   // 없으면 만들어 넣고 반환
```

### 4.8 `modes.js`

```
MODES = { normal: RunMode, infinite: RunMode }   // 3.4
getMode(id) -> RunMode
```

- `infinite.onDepthComplete(save, run, rng)`: 기획 13.6.
  - 기록: 완료한 깊이 `run.depth`가 `bestDepth`보다 크면 `bestDepth`, `bestTimeSec = floor(run.runTime)`, `bestKills = run.totalKills`. 같은 깊이이고 시간이 더 짧으면 시간과 처치 수 갱신.
  - 보상: `INF_RECORD_REWARDS`에서 `depth === run.depth`이고 `claimed`에 없는 항목. 골드 `gold x T`와 잔광은 `save`에 바로 더한다. 장비는 `rollLegendaryOrSet(rng, 5T)`로 만들어 `run.bagSecured`에 넣고, 가방이 차 있으면 `save.overflow`에 넣는다. `claimed`에 깊이를 추가한다.
  - 기록 갱신은 그 깊이에 처음 도달했을 때만 보상을 준다. 깊이는 한 칸씩만 오르므로 "여러 보상 깊이를 지나면 모두 받는다"는 깊이마다 이 함수가 불리는 것으로 충족된다.
- `normal.onDepthComplete`는 `{ recordUpdated: false, rewards: [] }`를 돌려준다(할당은 깊이 완료 때 한 번이라 허용).
- `previewNext`: 다음 깊이 `run.depth + 1`의 스테이지 이름, `depthQBonus`, 이 등급 `bestDepth`, 다음 보상 깊이와 남은 깊이. 시작 위협도는 화면에서 계산한다.
- `modes.js`는 `constants`, `data`, `items`, `save`만 import한다.

### 4.9 `inventory.js`

모두 `save`를 직접 바꾼다. 파일 쓰기는 호출자가 한다. `ok`가 false면 `reason`(한국어 문구)을 담는다.

```
findItem(save, id) -> Item | null
isEquipped(save, id) -> bool
equippedItems(save) -> { weapon: Item|null, ... }
equip(save, id) -> { ok, prevId }
salvage(save, id) -> { ok, yield }                    // 잠금, 장착 중이면 거부. 다시 뽑기 대기 중인 장비면 pendingReroll도 지운다
bulkSalvagePreview(save, rarities) -> { ids, yield }
bulkSalvage(save, rarities) -> { count, yield }       // 대기 중인 장비가 포함되면 pendingReroll도 지운다
toggleLock(save, id) -> bool
enhanceCheck(save, id) -> { ok, cost, missing: string[] }
enhance(save, id) -> { ok }
rerollCheck(save, id, index) -> { ok, cost, missing, reason }   // save.pendingReroll이 있으면(어느 장비든) 거부
rerollRoll(save, id, index, rng) -> { ok, candidates: [현재, 후보1, 후보2] }   // 비용 차감, rerollIndex 고정, rerollCount++, save.pendingReroll 저장
rerollChoose(save, id, index, affix) -> { ok }        // affix는 현재 옵션이나 pendingReroll.options 중 하나여야 한다. 성공하면 pendingReroll을 지운다
claimOverflow(save) -> 옮긴 수
canSortie(save) -> bool                               // overflow가 비었는지
addMaterials(save, yieldObj) -> void
equipFromBag(save, bag, bagIndex) -> { ok }
    // 결과 화면용. 가방 장비를 보관함에 넣고 장착. 원래 장착 장비는 보관함에서 빼서 bag[bagIndex]에 넣는다
    // 원래 장착이 없으면 가방에서 제거. 보관함 수는 늘지 않는다
```

### 4.10 `runlogic.js`

```
threatValue(threatTimeSec, depth) -> C              // 1 + 0.08 x 분 + 0.25 x (depth - 1). 상한 없음
threatLabel(C) -> 문자열
targetEnemyCount(C, tier, charging) -> N
eliteChance(C, tier, cap) -> p                       // cap은 run.eliteCap
tierHpMult(T), tierDmgMult(T), tierQ(T)
enemyHpScale(tier, C), enemyDmgScale(tier, C)
beginRun(save, mode, tier, seed, input) -> RunState      // mode는 RunMode 객체. runlogic은 modes.js를 import하지 않는다
    // createRunState, equipped 복사, autoSalvage 복사, 레벨 1, refreshPlayerStats. 효과 목록은 sim이 채움
refreshPlayerStats(run) -> void                      // computeStats, cdMax, shatterMax, hp 비율 유지
addToBag(run, item) -> { kept, salvaged }            // 자동 분해 설정, 가득이면 기획 9.5 규칙. 재료는 run.loot
grantXp(run, amount) -> 오른 레벨 수                  // 레벨업 회복(hp가 0 이하면 회복 없음), refreshPlayerStats, fx LEVEL_UP
settleDepthComplete(save, run, rng) -> DepthReport
    // save.gold += 150T, run.loot를 save로 옮기고 0으로, bagStage를 bagSecured로,
    // run.mode.onDepthComplete(save, run, rng), pendingRun 갱신({ mode, tier, depth, timeSec, securedItems, gold: flux })
    // 결과를 run.lastReport에도 넣는다
secureStage(save, run) -> 가방에 남은 장비 수          // 완료 뒤 장비 확보. 아래 설명
refreshRun(run, save) -> void                        // 결과 화면 장착 반영. 아래 설명
settleRunEnd(save, run, how, rng) -> RunSummary      // how: 'clear'|'return'|'abandon'|'death'. 같은 run에 두 번째 호출은 첫 결과를 그대로 반환
recoverPendingRun(save) -> RunSummary | null         // 부팅 때 귀환으로 처리
RunSummary = { how, modeId, tier, depth, timeSec, kills, items, lostItems, gold, fluxConverted,
               rewardItem, unlockedTier, recordUpdated, toOverflow }
```

정산 규칙(기획 2.3, 13.5):
- 공통: `run.loot`를 save에 더하고, 가방 장비를 보관함 빈칸까지 `stash`, 나머지 `overflow`. `pendingRun = null`.
- clear(`mode.isFinalDepth(depth)`인 깊이를 끝내고 결과 화면에서 확정할 때만): 가방 전부, 섬광 1:1. `mode.hasClearReward`면 `500 x T`, `rollClearReward`, pity 갱신. `mode.unlocksTier`면 `unlockedTier = max(unlockedTier, min(6, T+1))`, `clearedTier = max(clearedTier, T)`, `stats.clears++`. T가 1이고 `hints.infiniteUnlocked`가 false면 summary에 안내 표시를 넣는다.
- return: 확보 장비 전부(결과 화면에서만 고를 수 있으므로 `bagStage`는 비어 있다), 섬광 1:1.
- abandon(일시정지의 원정 포기): 확보 장비만, 섬광은 `pendingRun.gold`(마지막 확보 시점)만 환전. 브라우저 닫힘과 같은 처리. 기획에 정의가 없어 정했다(확인 필요).
- death: 확보 장비만, 섬광 0, `stats.deaths++`.
- `secureStage`(기획 2.2의 6~7번): 깊이 완료 뒤 바닥에 남은 드롭(`run.drops` 중 active, 보스 장비 포함)을 `addToBag` 규칙으로 가방에 넣고 드롭을 비운다. 이어서 `bagStage`를 `bagSecured`로 옮기고, 그 사이 쌓인 `run.loot`를 저장에 반영하고, `pendingRun`(`securedItems`, `gold = flux`)을 다시 쓴다. 골드, 기록, 기록 보상(`settleDepthComplete`)은 COMPLETE 순간에 이미 끝났으므로 하지 않는다. 방어로 `settleRunEnd`의 return도 `bagStage`를 장비에 합친다.
- `refreshRun`: 결과 화면에서 `equipFromBag`으로 장착을 바꾼 뒤 부른다. `save.equipped`의 id를 `stash`에서 찾아 `run.equipped`를 다시 채우고(`inventory.js`와 같은 층이라 직접 찾는다) `refreshPlayerStats`를 부르고 `pendingRun.securedItems = bagSecured.slice()`로 맞춘다. `equipFromBag`이 빠진 옛 장비를 `bagSecured`에 넣으므로, 이렇게 맞춰야 복구 때 장비가 중복되거나 사라지지 않는다. `effects.js`는 `combat`을 거쳐 `runlogic`을 import하므로 runlogic이 `buildEffects`를 부를 수 없다. main이 `refreshRun` 다음에 `buildEffects(run.player.stats, run.effects)`를 부른다.
- 중복 정산 방어: `settleRunEnd`는 run마다 첫 결과를 기억하고, 같은 run에 다시 부르면 저장을 바꾸지 않고 그 결과를 돌려준다. 마지막 깊이 완료 때 main이 결과 화면 진입에서 `secureStage` 다음에 바로 `settleRunEnd('clear')`를 불러도, 뒤따르는 귀환 호출이 섬광과 장비를 두 번 지급하지 않는다. `recoverPendingRun`은 정산 뒤 `pendingRun`이 null이라 아무것도 하지 않는다.
- main 호출 순서(깊이 완료): `settleDepthComplete` -> (결과 화면 진입) `secureStage` -> 마지막 깊이면 `settleRunEnd('clear')` -> 저장. 결과 화면에서 장착을 바꿀 때마다 `equipFromBag` -> `refreshRun` -> `buildEffects` -> 저장. 마지막 깊이에서 이미 정산했다면 가방 장비는 이미 `stash`에 있으므로 `equip(save, id)`를 쓴다. 비마지막 깊이의 귀환은 `settleRunEnd('return')`.
- 심층 낙하 출격은 `main.js`가 `stats.infiniteRuns++`, 일반 원정은 `stats.runs++`.
- 기록과 기록 보상은 `settleDepthComplete`에서 이미 저장했으므로 종료 정산과 복구에서 다시 계산하지 않는다(기획 11.6).

### 4.11 `terrain.js`

```
buildStageLayout(stageDef, variant = 0) -> Layout    // 같은 stageDef와 변주면 같은 결과. 검증에 실패하면 시드에 1을 더해 8번까지 다시 만들고, 변주 1 이상이 끝내 실패하면 변주 0으로 돌아간다
Layout = {
  res: 128, cell: 1.25, heights: Float32Array(129*129),   // 1/64 m 단위로 맞춘 높이
  zone: Uint8Array(129*129), steep: Uint8Array(128*128),  // zone: 0 들판, 1 고원 윗면, 2 낮은 바닥, 3 경사로, 4 징검 단. steep: 가파른 칸
  props: [{ kind, x, z, radius, height, rotY, scale }],
  colliders: Float32Array(n*3), colliderCount,            // x, z, r. 시야를 막는 소품과 아치 기둥
  starts: [{x,z}] 4개, beacons: [{x,z,kind}] 6개,
  spots: [{x,z,tag,top,cliff}] 40개,                      // tag: open, high, low, ledge
  sealSpots: [{x,z}], center: { x: 0, z: 0 }, craterRadius: 0 | 40,
  ramps, steps, arches, variant, navWalk, navEdges, problems, stats, attempt,
}
heightAt(layout, x, z) -> 높이                       // 쌍선형 보간
slopeAt(layout, x, z, out) -> |기울기|               // out.gx, out.gz
steepAt(layout, x, z) -> bool                        // 가파른 칸(경사 1.0 초과) 안인가
moveBody(layout, x, z, y, nx, nz, grounded, out) -> out   // 오르막 가파른 면은 막고 등고선 성분만 남김, 내리막 가파른 면으로 나가면 out.fall
slideBody(layout, x, z, dt, out) -> bool             // 가파른 칸 위면 내리막으로 SLIDE_SPEED 미끄러짐
resolveCollision(layout, x, z, radius, out) -> out   // 원기둥 밀어내기, PLAY_HALF 안으로 자르기
segmentBlocked(layout, ax, ay, az, bx, by, bz) -> bool   // 지형 1.25 m 간격 표본(최대 48개) + 원기둥 교차
validateLayout(layout) -> [사유 문자열]              // 생성기와 시험이 부른다
```

- 높이: 스테이지마다 뼈대(요소 목록)를 합성한다. 재의 평원은 고원 셋과 마른 물길, 유리 숲은 3.5 m 단 4개와 협곡, 외딴 고원, 정거장은 3단 원형 분화구다. 단 높이는 `TIER_H`(3.5 m)의 배수, 경사로는 경사 0.5, 징검 단은 1.75 m. 절벽은 1칸(1.25 m) 폭에서 바뀐다. `|x|` 또는 `|z|`가 `PLAY_HALF`를 넘으면 높이 12의 벽.
- 몸의 이동은 `moveBody`와 `slideBody`를 플레이어와 적이 함께 쓴다(지형 설계 2.3). 가파른 면 위에 서면 점프가 안 되고 미끄러진다. 걸어서 떨어진 뒤 `COYOTE_TIME` 안에는 점프가 된다.
- 후보: 시작 4곳, 비컨 6곳, 상자류 40곳(서로 6 m 이상, 원기둥과 겹치지 않음, 걷는 면이고 가파른 칸에서 1.5 m 이상). `fixedBeacon`이면 비컨은 `center`. 모든 시작 지점마다 60 m 이상 떨어진 비컨 후보가 하나 이상 있어야 한다.
- 변주 번호는 `mode.terrainVariantFor(depth)`가 정한다. 일반 원정은 0, 심층 낙하는 `floor((depth - 1) / 3)`. 지형 시드는 `def.seed + 7919 * variant`.
- 검증기: 금지 경사 구간 비율, 수직 단 높이(1.9~3.3 m 금지), 걷는 칸 연결, 시작과 비컨과 후보의 걷는 면 여부, 시작 터 평탄, 비컨 조건, 경사로 폭, 절벽 우회 길이(외딴 고원 주변과 낮은 바닥은 뺀다).

### 4.11a `nav.js`

```
buildNavWalk(layout) -> Uint8Array(4096)             // 걷는 칸(높이 격자 2x2가 모두 걷는 면이고 충돌 소품이 없음)
buildNavEdges(layout) -> Uint8Array(4096)            // 칸마다 8방향 간선 비트. 내리막은 가파른 면이 있어도 통과
createFlow() -> { dist: Uint16Array, queue: Uint16Array, inq: Uint8Array, cell: -1, t: 0, edges: null }
updateFlow(layout, flow, x, z, dt) -> void           // 목표 칸이 바뀌고 NAV_REFRESH가 지났을 때만 다시 계산(거꾸로 SPFA)
flowDist(layout, flow, x, z) -> m                    // 걷는 거리. 닿지 못하면 Infinity
flowDir(layout, flow, x, z, out) -> bool             // 다음 칸 쪽 단위 방향
straightWalkable(layout, ax, az, bx, bz) -> bool     // 1.25 m 간격으로 12 m까지 오르막 가파른 면이 없는가
nearestWalkable(layout, x, z, out) -> bool           // 주변 4칸 안의 가장 가까운 걷는 칸 중심
```

- `navEdges`가 없는 배치(손으로 만든 평면)는 평지로 보고 직진한다.
- 흐름장은 `run.nav`(플레이어 목표)와 `autopilot.js`의 봇 전용 하나가 있다. `state.js`는 nav 아래 층이라 `run.nav`를 같은 모양으로 직접 만든다.

### 4.12 `camera.js`

```
applyLook(cam, input) -> void          // lookDX, lookDY를 yaw, pitch에 반영(픽셀당 0.005 rad x sensitivity)하고 0으로. pitch 상하한
cameraPose(cam, layout, px, py, pz, out) -> out   // out = { x, y, z, fx, fy, fz, tx, ty, tz }
    // 대상점 t = 플레이어 + (0, 1.6, 0). 카메라 = t + 뒤쪽 x 9 x cos(pitch) + 위 x (9 x sin(pitch) + 2.4)
    // 카메라 y는 heightAt + 0.5 아래로 내려가지 않는다. f는 카메라에서 t로 가는 단위 벡터
```

### 4.13 `combat.js`

```
emit(run, name, ev) -> void              // run.effects[name] 처리기를 순서대로 (run, ev)로 호출
queryEnemies(run, x, z, radius, out, includeBoss) -> 개수
raycastEnemies(run, ox, oy, oz, dx, dy, dz, range, out, outDist) -> 개수   // 가까운 순
lineOfSight(run, ax, ay, az, bx, by, bz) -> bool
playerHit(run, target, coef, kind, procCoef, flags) -> 입힌 피해
    // flags: NO_EVENTS=1. 순서: rollHit → 차폐 오라 감소 → 보호막 → hp → DMG_NUM → onCrit
    //        → (kind가 PROC가 아니고 NO_EVENTS 아니면) onHit → 처치면 killEnemy
explode(run, x, y, z, radius, coef, kind, procCoef, stun, chainDepth) -> 맞은 수   // 반경에 aoePct, 보스 기절 면역
flatDamage(run, target, amount, kind) -> 입힌 피해       // L6처럼 공격력 대신 고정값. 치명타 판정 포함
applyBurn(run, enemy, dps, time) -> void                 // 같은 적에는 큰 값으로 덮어쓰기
killEnemy(run, enemy, chainDepth) -> void
    // grantXp, 섬광 x (1+fluxPct/100), 정예 4배, 보스 BOSS_FLUX. 드롭 확률(dropLoot), 봉인함 sealAlive 감소,
    // 정예 사망 효과, killHeal, onKill, fx. 보스면 beacon.bossDead = true, mode.bossDrops 개수 드롭
damagePlayer(run, amount, source, variant) -> 받은 피해  // 무적, god, dr, 작열 화상, 서리 감속, onDamaged
healPlayer(run, amount) -> void
spawnDrop(run, item, x, z) -> void                       // 드롭 풀이 가득이면 즉시 addToBag
dropLoot(run, source, x, z, count) -> void               // rollDrop(..., run.qBonus, ...)
spawnStrike(run, owner, kind, x, z, radius, delay, coef, dmg, procCoef, stun) -> Strike|null
spawnZone(run, owner, kind, ax, az, bx, bz, radius, time, dps) -> Zone
stepEnemyStatus(run, dt) -> void                         // 적 화상 틱, 기절, 감속, hitFlash, 보호막 재충전
```

`combat.js`는 `runlogic.js`의 `grantXp`, `addToBag`을 import한다.

### 4.14 `effects.js`

```
buildEffects(stats, effectsOut) -> void   // run.effects 배열들을 비우고 장착 효과의 처리기를 넣는다(장착 변경 때만)
UNIQUE_HANDLERS, SET_HANDLERS             // 시험용 내보내기
```

처리기는 모듈 최상위 함수로 정의한다(클로저를 매번 만들지 않는다). 신호는 `(run, ev)`.

| 효과 | 사건 | 구현 |
|---|---|---|
| L1 | onHit | `rng.chance(0.2 x ev.procCoef)`면 대상에서 10 m 안 가장 가까운 아직 안 맞은 적으로 최대 4번 튄다. 각 `playerHit(0.8, PROC)`. fx LIGHTNING |
| L2 | onKill | `ev.chainDepth < 5`면 처치 위치 `explode(5, 2.0, PROC, chainDepth+1)`, 맞은 적에 `applyBurn(atk x 0.4, 3)` |
| L3 | onCrit | 기본 공격 발사 결과가 치명타 아님이면 `railStacks++`, 치명타면 0. 판정 추가 확률 `0.25 x railStacks`. 치명타 피해 +60%는 computeStats |
| L4 | onSkillUse | 궤도 낙하면 기본 낙하 대신 0.4초 간격 3번, 각 coef x 0.6. 2, 3번째는 반경 12 m 안 다른 적 위치(없으면 같은 위치) |
| L5 | onKill | `hungerStacks = min(10, +1)`, `hungerT = 5`. 공격 간격 계산 때 `+4 x stacks` |
| L6 | onDamaged | `thornsT <= 0`이면 반경 6 m 적에게 `flatDamage(armor x 4.0, PROC)`, `thornsT = 0.5` |
| L7 | onSkillUse | 파쇄탄 충전 최대 2(refreshPlayerStats). 파쇄탄 폭발 위치에 PLAYER_FIRE 지대 4초, 반경 5, 초당 atk x 0.8 |
| L8 | onDash | 점멸 시작점과 끝점 선분에 지대 3초, 반경 1.5, 초당 atk x 1.5. 피해 +% 는 computeStats의 condDmgPct |
| L9 | onFire | `ev.extraShot`이 false일 때 25%로 같은 대상에 `fireWeapon(run, target, true)` |
| L10 | onSkillUse | 30%로 0.5초 뒤 같은 스킬 50% 피해. 파쇄탄은 SHATTER_LAUNCH 타격, 궤도 낙하는 delay 1.3의 ORBITAL 타격 |
| 폭풍 4 | onHit | 기본 공격 적중이면 `stormHits++`, 10이면 0으로 하고 대상 위치 `explode(4, 3.0, PROC)` |
| 잿더미 4 | onKill, onSkillUse | 처치: `cd.shatter`, `cd.orbital` 각 0.4 감소(0 아래로 안 내려감). 스킬 사용: `ashBuffT = 4`. 버프 중 조건 피해 +25 |

- 발동 피해(PROC)는 onHit을 부르지 않는다. 처치는 피해 종류와 관계없이 onKill을 부른다. L2 연쇄는 chainDepth 5에서 멈춘다.
- L7, L8 지대 피해 종류는 기획에 없어 PROC로 정했다(확인 필요).
- 처리기 안의 질의는 `run.scratch.effect`를 쓴다.

### 4.15 `player.js`

```
stepPlayer(run, dt) -> void
    // 순서: 상태 시간 감소 → applyLook → 이동과 점멸 → 점프와 중력 → 충돌 → 재생, 화상 → 조준 → 발사 → 스킬 입력
selectTarget(run) -> Enemy|null          // 기획 3.2. AIM_CONE_DEG는 원뿔 전체 각(반각 20도)으로 해석(확인 필요)
fireWeapon(run, target, extraShot) -> void   // onFire, 무기별 판정, BEAM fx
castShatter(run, coefMult) -> bool
castOrbital(run, x, z, coefMult) -> void
stepPlayerShots(run, dt) -> void         // 파쇄탄 이동. 적이나 지면에 닿거나 목표 거리에서 explode
stepStrikes(run, dt) -> void             // 아군과 적 지연 타격
stepZones(run, dt) -> void               // 아군 지대는 적에게, 적 지대는 플레이어에게
```

- 이동은 카메라 기준, 속도 `BASE_MOVE_SPEED x (1 + moveSpdPct/100) x (1 - 감속)`, 가속 없음.
- 점프 초속 `sqrt(2 x GRAVITY x JUMP_HEIGHT)`.
- 산탄포: 반각 6도 안 무작위 방향 8발, 각 발 `raycastEnemies` 첫 적. 레일건: 관통. 연사총: 대상에 바로 적중.
- 스킬 대상이 없으면 카메라 정면 20 m 지점.

### 4.16 `enemies.js`

```
spawnEnemy(run, type, x, z, variant) -> Enemy|null     // 빈 칸 없으면 null
forceSpawn(run, type, x, z, variant) -> Enemy          // 빈 칸 없으면 가장 먼 일반 적을 지우고 사용
stepEnemies(run, dt) -> void            // 종류별 행동, 서로 밀어내기(O(n²)), 사라지기, 차폐 목록 재계산
stepEnemyShots(run, dt) -> void
fadeAllEnemies(run) -> void             // 깊이 완료 때 despawnT = COMPLETE_FADE_TIME
```

- 체력과 피해는 생성 순간 `enemyHpScale`, `enemyDmgScale`, 정예 배수를 곱한다. 정예는 크기 1.3, 차폐는 보호막 = 최대 체력 x 0.5.
- 행동은 기획 7.1, 수치는 `ENEMIES`. 뜬눈 조준선은 `tele`, `teleKind = 2`, `aimX..Z`로 노출.

### 4.17 `spawner.js`

```
stepSpawner(run, dt) -> void
    // phase가 EXPLORE나 CHARGING일 때만. SPAWN_TICK마다 aliveCount < N이면 무리 하나
    // 종류는 rng.weightedKeys(run.spawnWeights, ENEMY_TYPES). 무리 크기 = min(pack, ENEMY_CAP - aliveCount)
    // 정예 확률 eliteChance(C, tier, run.eliteCap), 변형 3종 고르게. LEASH_DIST 넘는 적은 새 위치로(체력 유지)
findSpawnPoint(run, out) -> bool        // 25~40 m. 카메라 yaw 기준 halfFovH+0.2 밖을 5번 먼저, 그다음 아무 방향
```

### 4.18 `bosses.js`

```
spawnBoss(run, key, x, z) -> Enemy      // run.boss를 채운다. fixedC = run.threat, enhanced = run.bossEnhanced
stepBoss(run, dt) -> void
```

- 오르문 광선 수와 파편 수는 `enhanced`로 고른다. 스테이지 번호를 보지 않는다.
- 광선 판정: 보스 중심 기준 플레이어 각도와 광선 각도 차가 `0.6 / 거리` 라디안 이내, 거리 35 이하, 플레이어 발이 지면 + 1 아래이고, 플레이어와 보스의 발밑 지면 높이 차가 1.75 이하면 맞는다. view는 같은 수평면(보스 밑 지면 + 1)에 그린다. 광선마다 재피격 대기 0.5초.
- 파편 낙하와 궤도 포격은 `spawnStrike(ENEMY, ENEMY_AREA)`, 탄막은 적 탄환, 소환은 `forceSpawn`. 보스는 기절과 감속을 무시한다.
- `run.debug.fastClear`면 보스 최대 체력을 1%로 만든다.

### 4.19 `stage.js`

```
startStage(run, depth) -> void
    // run.depth = depth, stageIndex = mode.stageIndexFor(depth), stageDef, layout,
    // qBonus, eliteCap, spawnWeights, bossEnhanced를 mode에서 받아 채움,
    // resetStagePools, 시작 지점과 비컨과 상자 배치(run.rng), 플레이어 hp 유지,
    // phase EXPLORE, stageTime 0, stageKills 0, beacon 초기화, outcome null
stepStage(run, dt) -> void
    // prompt 갱신, interact 소비, 상자 열기, 수리, 잔해(골드와 고철은 run.loot),
    // 비컨 ARMING(2초) → 보스 생성(BOSS_SPAWN_DIST) → ACTIVE(반경 안에서만 charge 증가)
    // charge 1과 bossDead가 모두 참이면 COMPLETE: fadeAllEnemies, pendingSettle = true, fx BEACON_DONE
    // COMPLETE 뒤 비컨 상호작용 → outcome = 'stageResult'
    // 드롭 줍기(PICKUP_RADIUS), 사망 판정(hp<=0 → DEAD, DEATH_DELAY 뒤 outcome = 'dead')
interactableLabel(it) -> 문자열         // 고정 문구 캐시
```

- `stage.js`와 그 아래 모듈은 깊이 숫자를 비교하지 않는다. 깊이에 따른 차이는 모두 `startStage`가 채운 `run.qBonus`, `eliteCap`, `spawnWeights`, `bossEnhanced`와 `stageDef`로 들어온다.
- 보스 종류는 `stageDef.boss`, 비컨 반경은 `stageDef.beaconRadius`, 비컨 고정은 `stageDef.fixedBeacon`.
- 섬광이 모자라면 prompt는 보이되 `affordable = false`, 눌러도 열리지 않고 fx TOAST.
- 봉인함: 열면 `forceSpawn`으로 정예 3마리(`sealRef` 연결), `sealAlive`가 0이 되면 그 자리에 sealed 드롭.
- `debug.fastClear`면 충전 시간 5초.
- 배치 캐시 열쇠는 (stageIndex, 지형 변주 번호)다. 변주 0은 세 장이 남고, 변주 1 이상은 가장 최근 세 장만 남긴다. 상자는 `spots`의 자리 종류(tag)로 배분하고 봉인함은 `sealSpots`에서 뽑는다. 보스 등장 점은 걷는 면이고 비컨과 높이 차가 3.5 m 이하가 되게 각도를 돌린다.

### 4.20 `sim.js`, `autopilot.js`

```
newRun(save, modeId, tier, seed, input) -> RunState    // getMode(modeId) → beginRun + buildEffects + startStage(run, 1)
refreshRun(run) -> void                     // refreshPlayerStats + buildEffects(결과 화면 장착 뒤)
nextDepth(run) -> void                      // startStage(run, run.depth + 1). 호출자는 mode.isFinalDepth가 false일 때만 부른다
isRunFinished(run) -> bool                  // run.mode.isFinalDepth(run.depth) && phase === COMPLETE
stepSim(run, dt) -> void
    // outcome이 null이 아니면 아무것도 안 함. phase DEAD면 stepStage만.
    // 순서: 시간 갱신(runTime, threatTime은 COMPLETE 전까지, threat = threatValue(threatTime, depth))
    //       → stepPlayer → stepPlayerShots → stepSpawner → stepEnemies → stepBoss → stepEnemyShots
    //       → stepEnemyStatus → stepStrikes → stepZones → stepStage
autopilotStep(run, input, dt) -> void
    // 가장 가까운 적과 8~12 m를 두고 옆걸음, 시점은 대상 쪽으로 lookDX.
    // 스킬 A, B는 대기시간이 끝나고 대상이 있으면. 체력 40% 아래면 대시.
    // 섬광이 충분하면 가까운 상자로 가서 interact. stageTime 90초 뒤나 상자를 다 열면 비컨으로 가서 작동.
    // 충전 중에는 비컨 반경 안에 머문다. COMPLETE면 비컨으로 가서 interact.
```

### 4.21 `engine.js`

```
createEngine(canvas) -> Engine
Engine = {
  renderer, camera, scene,
  setScene(scene) -> void
  start(onFrame) -> void, stop() -> void     // rAF 루프. onFrame(dtReal), dtReal 최대 0.1
  resize() -> void                           // 픽셀 비율 min(dpr, 1.5), 세로 FOV 80, 가로 60
  orientation: 'portrait' | 'landscape'
  halfFovH                                   // 가로 반시야각. main이 run.camera.halfFovH에 복사
  applyCameraPose(pose) -> void
  project(x, y, z, out) -> out { sx, sy, behind }   // CSS 픽셀
  info() -> { calls, triangles, geometries, textures }   // renderer.info
  onResize(fn) -> void
}
```

### 4.22 `world.js`

```
createStageScene(stageDef, layout) -> { scene, dispose() }
    // 지형 BufferGeometry(129x129 정점, 높이와 경사에 따른 정점 색, 아치 상자를 같은 버퍼에 이어 붙임), 벽 4개, 소품 kind마다 InstancedMesh 1개,
    // Fog, background 색, HemisphereLight 1개 + DirectionalLight 1개(그림자 없음)
    // dispose()는 이 장면이 만든 지오메트리와 재질을 모두 해제한다
createHubScene() -> { scene, update(dt), dispose() }
```

### 4.23 `view.js`, `view_fx.js`

```
createRunView(scene) -> RunView         // 공용 지오메트리와 재질은 모듈 범위에서 한 번 만든다
RunView.sync(run, dt) -> void
RunView.consumeFx(run) -> void          // fx를 읽기만 한다
RunView.attach(scene) -> void           // 깊이가 바뀌어 새 장면이 오면 메시를 옮겨 붙인다
RunView.dispose() -> void               // 원정이 끝날 때만
createFxView(scene) -> FxView           // 같은 네 함수. createRunView가 내부에서 만든다
```

- 원정 하나에 RunView 하나. 깊이 전환 때는 `world` 장면만 새로 만들고 `attach`로 옮긴다. 심층 낙하에서 깊이마다 적 메시를 새로 만들지 않기 위해서다.
- 적: 종류마다 부품 3~6개를 각각 `InstancedMesh(공용 지오메트리, 공용 재질, ENEMY_CAP)`로. 매 프레임 살아 있는 적의 행렬을 쓰고 `count`를 맞춘다. 모듈 범위 `Object3D`, `Matrix4` 하나씩만 재사용.
- 정예 테두리: InstancedMesh 하나에 `setColorAt`(r128 지원 확인 필요. 안 되면 변형 3색 InstancedMesh 3개).
- 발밑 그림자: 원판 InstancedMesh 1개.
- view_fx: 적 탄환(60), 파쇄탄(8), 예고 원 고리(32, 색 속성), 지대(12), 드롭 빛기둥(32, 희귀도 색), 상자 종류별, 비컨과 반경 고리, 빛줄기 `LineSegments` 1개(BEAM_CAP 선분), 입자(200). 모두 InstancedMesh.
- 그리기 호출 목표: 지형과 벽 5, 소품 6, 적 25, 보스 8, 플레이어 6, fx 20. 합계 약 70.

### 4.24 `input.js`

```
createInput(root, input, canvas) -> InputCtl
InputCtl = { buttons: { skillA, skillB, dash, jump, interact, pause }, setEnabled(bool), setLayout(orientation), dispose() }
```

- 기획 10.2 표의 크기와 위치, 떠다니는 조이스틱, `pointerId`로 손가락을 따로 추적, 버튼은 `pointerdown`에서 기록, `touch-action: none`.
- 포인터 잠금은 원정 중 캔버스 클릭 때 요청한다.

### 4.25 `audio.js`

```
initAudio() -> void                     // 사용자 입력 처리기 안에서. 두 번째부터 무시
setVolume(v) -> void
play(id) -> void                        // 같은 소리는 50 ms 안에 4개까지
consumeFx(run) -> void
SOUND_IDS = ['fire_rifle','fire_shotgun','fire_rail','hit','crit','shatter','orbital','dash','hurt','enemy_die',
             'flux','chest','drop','drop_rare','levelup','beacon_on','beacon_done','boss','ui','enhance']
```
`AudioContext`가 없거나 실패하면 모든 함수가 아무 일도 하지 않는다.

### 4.26 `dom.js`

```
el(tag, className, text) -> HTMLElement
clear(node) -> void
injectCss(id, cssText) -> void
confirmDialog(message, okLabel, cancelLabel) -> Promise<boolean>   // alert, confirm 대신
openSheet(contentEl, { onClose }) -> { close() }   // 아래 시트, 높이 최대 70vh
fmt(n) -> 천 단위 쉼표 문자열
fmtTime(sec) -> 'mm:ss'
```

### 4.27 `hud.js`

```
createHud(root, inputCtl, engine) -> Hud
Hud.update(run, save) -> void           // 이전 값과 같으면 DOM을 건드리지 않는다
Hud.consumeFx(run) -> void              // 피해 숫자(20개 풀), 줍기 이름표, 레벨업 글
Hud.setVisible(bool), Hud.setLayout(orientation)
Hud.showHint(key) -> void               // 'controls'|'chest'|'beacon'
```

- 위 가운데: 시간, 위협도 단계. `run.mode.showDepth`가 참이면 "깊이 d"를 함께 보인다.
- 방향 표시: 비컨은 항상, 닫힌 유료 상자는 40 m 안. 화면 밖이면 가장자리 화살표. 요소 12개 풀.
- 체력 30% 이하면 가장자리 붉은 깜빡임.

### 4.28 `ui_item.js`

```
affixText(affix) -> '공격 속도 +8.2%'
itemTitle(item) -> '천둥새김 +4'
itemSubtitle(item) -> '전설 연사총  ilvl 18'
uniqueText(item), setText(item) -> 문자열 | ''
renderItemCell(item, { equipped, upgrade, onClick }) -> HTMLElement
openItemSheet(item, ctx) -> { close() }
    // ctx = { save, mode: 'stash'|'bag', onEquip, onSalvage, onLock }. compareStats로 "장착 시 변화"
```

### 4.29 `hub.js`, `hub_stash.js`, `hub_workshop.js`, `screens.js`

```
createHub(root, app) -> { show(), hide(), refresh() }
    // app = { save, storage, persist(), startRun(modeId, tier), openSettings(), rng }
createStashTab(container, app) -> { refresh(), setFilter(slot) }
createWorkshopTab(container, app) -> { refresh() }
createScreens(root, app) -> Screens
Screens = {
  showTitle(onStart), hideTitle(),
  showPause(run, { onResume, onAbandon, onSettings }),
  showStageResult(run, { onEquip(bagIndex), onContinue, onReturn }),
  showRunEnd(summary, onClose),
  showSettings(app, onClose),
  showRecovered(summary, onClose),
  showNotice(text, onClose),
  hideAll(),
}
```

- 출격 탭(기획 10.4, 13.7): 위에 "원정", "심층 낙하" 전환(`save.selectedMode`). 등급 줄마다 `MODES[id].canEnter(save, tier)`로 잠금. 심층 낙하면 줄에 `getInfRecord`의 "깊이 7, 31:20, 보상 2/5". 잠긴 줄 문구 "이 등급 원정을 완주하면 열림". 출격 버튼은 `app.startRun(selectedMode, selectedTier)`.
- 깊이 결과 화면(기획 10.3): `run.mode.isFinalDepth(run.depth)`면 완주 화면("거점으로" 버튼 하나, 누르면 clear 정산). 아니면 "계속"(심층 낙하는 "더 깊이")과 "귀환". `run.mode.showDepth`면 제목 "깊이 d 완료", `run.mode.previewNext(save, run)`과 `threatValue`로 다섯 줄, `run.lastReport.rewards`가 있으면 맨 위에 보상.
- 원정 종료 화면: summary의 도달 깊이, 시간, 처치 수, 갱신한 기록, 가져가는 장비 목록.

### 4.30 `main.js`

화면 상태: `TITLE → HUB → RUN ⇄ PAUSE → STAGE_RESULT → RUN 또는 RUN_END → HUB`.

RUN 프레임 흐름:

```
acc += dtReal; steps = 0
while (acc >= SIM_DT && steps < MAX_STEPS_PER_FRAME) { autopilot면 autopilotStep; stepSim(run, SIM_DT); acc -= SIM_DT; steps++ }
if (steps === MAX_STEPS_PER_FRAME) acc = 0
if (run.pendingSettle) { settleDepthComplete(save, run, rng); writeSave; run.pendingSettle = false }
if (run.saveDirty) { writeSave; run.saveDirty = false }
cameraPose → engine.applyCameraPose; view.sync; view.consumeFx; hud.update; hud.consumeFx; audio.consumeFx; clearFx(run)
if (run.outcome) 화면 전환
```

- 부팅: `createStorage`, `loadSave`, `recoverPendingRun`이 있으면 저장 후 `showRecovered`, 엔진과 입력과 HUD 생성, 시작 화면.
- 출격 `startRun(modeId, tier)`: `canSortie`와 `MODES[modeId].canEnter` 확인, 통계 증가, `selectedTier`, `selectedMode` 저장, `newRun`, `createStageScene`, `createRunView`.
- STAGE_RESULT의 "계속": `nextDepth(run)`, 이전 world 장면 `dispose()`, 새 `createStageScene`, `view.attach(newScene)`. 완주 화면의 "거점으로": `settleRunEnd(clear)`. "귀환": `confirmDialog` 후 `settleRunEnd(return)`.
- 원정 종료 때 RunView와 world 장면을 모두 `dispose`한다.
- URL 질의 훅: `?autoplay=1&mode=normal|infinite&tier=1&seed=7&god=1&fast=1`. `autoplay=1`이면 시작 화면과 거점을 건너뛰고 바로 출격하고, 결과 화면에서 자동으로 "계속"을 누른다. `fast=1`은 `debug.fastClear`. 메모리 저장소를 써서 실제 저장을 건드리지 않는다. 오디오는 만들지 않는다.
- 진단 훅: 항상 `window.__fp = { app, report() }`. `report()`는 `{ frames, simTime, fps, calls, geometries, textures, alive, kills, depth, phase, outcome, hp, webgl, errors }`. `errors`는 `window.onerror`와 `unhandledrejection`에서 모은 문자열.
- `visibilitychange`로 탭이 숨으면 일시정지.

---

## 5. 시험 전략

### 5.1 순수 로직 시험(node:test)

명령: `node --test "test/**/*.test.js"`. `node:test`와 `node:assert/strict`만 쓴다. 난수는 고정 시드.

| 파일 | 확인할 값(최소) |
|---|---|
| `data.test.js` | 옵션 19개와 슬롯 목록이 기획 4.4와 같음, 전설 10개 슬롯, 세트 부위 이름 8개, 적 5종 체력 60/90/400/70/45, 희귀도 배수와 옵션 수와 최대 강화, 유료 상자 비용 합(개수와 비용의 곱의 합), 기록 보상 5줄 |
| `core.test.js` | 같은 시드 같은 수열, `int` 양끝 포함, `weighted` 비율(10만 번, 오차 1%), 풀 가득이면 null, `createRunState` 풀 길이, `Object.seal` 적용 |
| `items.test.js` | Q=0 일반 60%, Q=1 일반 42.2%, 최소 희귀도, 세트는 무기와 모듈 안 나옴, 옵션 중복 없음, ilvl 30 A1 값 12~23, 강화 비용 ilvl 30 +9→+10 = 골드 6000 고철 240 별가루 12 핵편 3 잔광 2, ilvl 18 희귀 분해 고철 24 별가루 1, ilvl 10 다시 뽑기 k=2 골드 1440 별가루 4, 보정 장치 3번 실패 뒤 4번째 전설 또는 세트, `qBonus` 1.5가 Q에 더해짐, 어떤 qBonus에서도 ilvl이 `5T-4..5T` |
| `stats.test.js` | 시작 장비 레벨 1: 공격력 23, 최대 체력 226, 방어도 8. 방어도 150이면 경감 0.5, 레벨 5 배수 1.32, xpToNext(1)=60, (2)=110, 공격 속도 상한 150 |
| `save.test.js` | 기본 저장, 쓰기 후 읽기 동일, 깨진 JSON이면 corrupt, `clearedTier`와 `infinite`가 없는 저장에 `unlockedTier-1`과 `{}` 채움, 장비 150개 저장 60 KB 이하, 저장소 예외에도 멈추지 않음 |
| `modes.test.js` | normal: `stageIndexFor(1..3)` = 0,1,2, `isFinalDepth(3)` 참. infinite: `stageIndexFor(4)`=0, `(6)`=2, `isFinalDepth(100)` 거짓, `depthQBonus` 1~3은 0, 4는 0.25, 9는 1.5, 20은 1.5, `eliteCap` 0.5, 깊이 4부터 가중치가 정거장 표, 오르문 강화(깊이 2, 4, 5 참, 1 거짓). 기록: 깊이 4 완료 시 골드 400T, 잔광 1, claimed [4], 같은 깊이 두 번째는 보상 없음, 깊이 6 장비가 전설 또는 세트이고 ilvl 5T, 가방이 차면 overflow로. `canEnter` 입장 조건 |
| `inventory.test.js` | 잠금과 장착 장비 분해 거부, 일괄 분해 수와 재료, 강화 재료 부족 거부, 다시 뽑기 칸 고정, 후보에 다른 칸 옵션 없음, `equipFromBag` 뒤 보관함 수 불변 |
| `runlogic.test.js` | C(3.5분, 깊이 1)=1.28, C(14분, 깊이 3)=2.62, C(27분, 깊이 6)=4.41(기획 13.3 표), N(C=1,T=1)=15, 충전 중 상한 40, 정예 확률 0.02와 상한 인자, 가방 30칸 규칙, 자동 분해, 정산 4종(사망은 현재 깊이 장비와 섬광 소실), 완주 시 해금과 clearedTier, 심층 낙하 종료는 해금과 pity를 바꾸지 않음, `recoverPendingRun`이 기록을 다시 계산하지 않음 |
| `terrain.test.js` | 같은 정의 같은 높이, 높이 범위, 후보 개수, 상자 후보 간격 6 m, 시작마다 60 m 밖 비컨 후보 존재, 정거장 중심이 우묵함 |
| `camera.test.js` | pitch 0에서 카메라가 플레이어 뒤 9 m, 위 4 m. pitch 상하한 |
| `combat.test.js` | 보호막이 먼저 깎임, 차폐 오라 -30%, explode 반경 안만, PROC 피해는 onHit 안 부름, 처치 경험치와 섬광, 정예 4배, 드롭에 run.qBonus 전달 |
| `effects.test.js` | 효과마다 하나 이상. L2 연쇄 5단계 정지, L5 10중첩, L6 0.5초 대기, 폭풍 4 10번째 적중, 잿더미 4 대기시간 0.4 감소 |
| `player.test.js` | 이동 7 m/s, 점프 최고점 2.2 m(오차 0.05), 점멸 8 m, 조준이 원뿔 안 화면 중심 가까운 적, 시야 막힌 적 제외 |
| `enemies.test.js` | 깨진이 접근, 침꾼 거리 유지, 생성 수 상한 40, 70 m 밖 재배치, 정예 체력 배수, `run.spawnWeights`의 0 가중치 종류는 안 나옴 |
| `bosses.test.js` | 보스 체력 = 기본 x 등급 x 고정 C, 50%에서 소환 한 번, 광선 점프 회피, `enhanced`면 광선 2줄과 파편 5개 |
| `stage.test.js` | 섬광 부족 시 안 열림, 봉인함 정예 3마리 처치 뒤 드롭, 반경 밖 충전 정지, 충전과 보스 처치 둘 다 있어야 COMPLETE, 사망 처리, `startStage(run, 7)`이 infinite에서 stageIndex 0과 qBonus 1.0을 채움 |
| `sim.test.js` | 5.2 |

### 5.2 노드 통합 시험 `test/sim.test.js`

자동 플레이로 시뮬레이션 전체를 브라우저 없이 돌린다.

1. normal, 등급 1, 시드 7, 120초(7,200단계): 예외 없음, 플레이어와 활성 적 좌표에 NaN 없음, `aliveCount <= 40`, 적 탄환 60 이하, 처치 10 이상.
2. normal, 등급 1, 시드 11, `god`, 깊이마다 최대 900초: 깊이 1~3 모두 `outcome === 'stageResult'`에 닿고, 깊이 3 뒤 `isRunFinished` 참. 각 깊이 사이에 `settleDepthComplete`와 `nextDepth`를 부른다.
3. infinite, 등급 1, 시드 5, `god`, `fastClear`: 깊이 1~10을 지난다. 깊이 4, 6, 8, 10 보상을 받고 `bestDepth`가 10, `stageIndex`가 0,1,2,0,... 순서, 깊이 10의 C가 `0.25 x 9` 이상 반영. 깊이를 지나도 `run.enemies.length`, 풀 길이, `bagSecured.length <= 30` 유지.
4. normal, 등급 6, 시드 3, 60초: 예외 없음(Infinity, NaN 없음).

2번은 봇 성능에 달렸다. 실패하면 `depth`, `phase`, `beacon.state`, `charge`, `boss.hp`를 출력해 봇 문제와 규칙 문제를 가른다.

### 5.3 메모리 시험(심층 낙하 대비)

깊이가 바뀔 때 스테이지 자원이 해제되는지 브라우저에서 확인한다.
- `node tools/smoke.mjs --url "/index.html?autoplay=1&mode=infinite&god=1&fast=1&seed=5" --seconds 60 --min-depth 6 --max-geo-growth 2`
- smoke는 `report()`를 5초마다 읽어 깊이가 바뀐 직후의 `geometries`, `textures`를 기록한다. 깊이 2 진입 때 값과 그 뒤 깊이 진입 때 값의 차이가 `--max-geo-growth` 이하여야 한다. 스테이지 6종은 정적 메시를 합친 수(`world.js`의 `mergeStatic`)가 달라 같은 깊이 순서에서도 1~2 차이가 난다. 같은 스테이지가 돌아오면 값이 같다(100초 실행으로 확인). 그래서 허용은 2다.

### 5.4 브라우저 스모크 `tools/smoke.mjs`

```
node tools/smoke.mjs [--url 경로] [--seconds 15] [--size 412x915] [--min-frames 60] [--min-sim 8]
                     [--max-calls 150] [--min-depth 0] [--max-geo-growth -1] [--headed]
```

1. `tools/serve.mjs`의 `startServer(0)`으로 빈 포트에 서버.
2. 새 임시 사용자 폴더(`os.tmpdir()` 아래)로 Chrome **1개만** 띄운다: `--headless=new --remote-debugging-port=0 --user-data-dir=<임시> --no-first-run --no-default-browser-check --use-angle=swiftshader --enable-unsafe-swiftshader --window-size=<size> about:blank`. 경로 기본값 `C:\Program Files\Google\Chrome\Application\chrome.exe`, 환경 변수 `CHROME_PATH`로 바꿀 수 있다.
3. 임시 폴더의 `DevToolsActivePort`에서 포트를 읽고 `/json/list`에서 페이지 대상의 WebSocket 주소를 얻어 Node 내장 `WebSocket`으로 CDP 연결.
4. `Runtime.enable`, `Log.enable`, `Page.enable` 뒤 `Page.navigate`. `Runtime.exceptionThrown`, `Runtime.consoleAPICalled`(error, assert), `Log.entryAdded`(error, 404 포함)를 오류로 모은다.
5. 기다리는 동안 5초마다 `Runtime.evaluate`로 `JSON.stringify(window.__fp && window.__fp.report())`를 읽는다.
6. 판정: 오류 0개, 마지막 report의 `frames >= min-frames`, `simTime >= min-sim`, `calls <= max-calls`, `depth >= min-depth`, `errors` 비어 있음, 5.3의 메모리 조건. JSON 한 줄을 출력하고 성공 0, 실패 1로 끝낸다. `webgl: false`면 그 사실을 따로 출력한다.
7. `finally`에서 Chrome 종료. Windows는 `taskkill /PID <pid> /T /F`로 자식까지. 임시 폴더 삭제. 전체 제한 시간은 `seconds + 30`초.

- Chrome 동시 실행 상한은 5개다. 스모크는 Chrome 1개만 쓰고, 여러 스모크를 병렬로 돌리지 않는다.
- three.js를 cdnjs에서 받으므로 인터넷이 필요하다.
- `dev/*.html`도 같은 도구로 확인한다(`--min-sim 0`).

표준 스모크 묶음(runner가 차례로):
1. `node tools/smoke.mjs --url "/index.html?autoplay=1&god=1&seed=7" --seconds 20 --min-sim 8`
2. 같은 것을 `--size 915x412`(가로)
3. `node tools/smoke.mjs --url "/index.html" --seconds 5 --min-sim 0`(시작 화면만)
4. 5.3의 메모리 시험

기본 `smoke`의 `--min-sim`은 10에서 8로 낮췄다. 소프트웨어 GL(GPU 없는 헤드리스)에서는 프레임 속도가 흔들려 20초 동안의 simTime이 9.1~10.7초로 나오고, 10 기준에서는 같은 코드가 가끔 실패했다. 8은 "시뮬레이션이 멈추지 않고 돈다"를 확인하는 하한이다.

### 5.5 정적 검사 `tools/lint.mjs`

`node tools/lint.mjs`: 0.2와 0.3 규칙. 순수 모듈 목록은 1.2의 "순수" 파일을 lint 안에 상수로 둔다. 추가로 `stage.js`, `spawner.js`, `bosses.js`, `enemies.js`, `combat.js`, `player.js`에서 `'infinite'`, `'normal'` 문자열과 `depth`라는 이름이 나오면 실패한다(`stage.js`의 `startStage`는 `// mode-ok` 표시로 예외). 위반마다 `파일:줄 규칙` 한 줄, 위반이 있으면 1로 끝낸다.

### 5.6 `package.json` scripts

```json
{ "test": "node --test \"test/**/*.test.js\"", "lint": "node tools/lint.mjs",
  "smoke": "node tools/smoke.mjs --url \"/index.html?autoplay=1&god=1&seed=7\" --seconds 20 --min-sim 8",
  "smoke:mem": "node tools/smoke.mjs --url \"/index.html?autoplay=1&mode=infinite&god=1&fast=1&seed=5\" --seconds 60 --min-depth 6 --max-geo-growth 2",
  "serve": "node tools/serve.mjs --port 8123" }
```

---

## 6. 구현 작업 목록

### 6.1 작업 지시 공통 규칙(모든 작업 지시문에 붙인다)

- 맡은 파일만 만든다. 다른 파일을 고쳐야 하면 고치지 말고 보고한다.
- 이 문서 3장과 4장의 이름과 시그니처를 그대로 쓴다. 바꿔야 하면 멈추고 보고한다.
- 갱신 함수 본문은 `// @hot` 구역으로 감싸고 할당하지 않는다.
- 스테이지 수 3, 깊이 비교, 방식 이름 비교를 전투와 진행 코드에 쓰지 않는다. 필요한 값은 `run.mode`나 `startStage`가 채운 `run` 필드에서 읽는다.
- 화면 문구는 한국어. 가운뎃점 문자와 긴 대시 문자를 쓰지 않고 쉼표를 쓴다.
- `alert`, `confirm`, `prompt` 금지(`confirmDialog` 사용). localStorage는 `save.js`만.
- 완료 전에 해당 시험 명령과 `node tools/lint.mjs`(T03 이후)를 직접 실행해 통과를 확인한다.
- Chrome(헤드리스 포함)은 동시에 최대 5개. 스모크는 한 번에 하나만. 끝나면 남은 헤드리스 Chrome이 없는지 확인하고, 사용자의 일반 Chrome 창은 건드리지 않는다.
- 작업 하나가 끝나면 그 작업 파일만 커밋한다(예: `feat(items): 장비 생성과 비용 계산`).

### 6.2 기획 11.4 덩어리와 작업 대응

| 덩어리 | 작업 |
|---|---|
| 1 상수와 데이터 | T01 |
| 2 장비 생성과 능력치 | T07, T08 |
| 3 저장 | T09 |
| 4 엔진 바탕 | T02, T04, T10, T14 |
| 5 입력 | T05 |
| 6 플레이어 | T19 |
| 7 적과 생성 관리 | T20 |
| 8 효과 사건 | T12(사건 발행), T21 |
| 9 스테이지 진행 | T13(정산), T25, T26 |
| 10 원정 HUD | T15, T16, T18 |
| 11 거점 화면 | T11, T17, T22, T23, T24 |
| 12 효과음 | T06 |
| 13 심층 낙하 | T31(규칙과 기록), T18, T22, T24의 심층 낙하 표시 부분, T27 통합 시험, T29 메모리 시험 |

13번의 규칙 부분(T31)은 기획의 "먼저 필요한 것"보다 앞(웨이브 3)에 둔다. 9번(T26)이 처음부터 원정 방식 객체를 받아 쓰게 하기 위해서다. 인터페이스가 4.8에 고정돼 있으므로 순서를 당겨도 된다. 화면 부분은 각 화면 작업에 처음부터 넣어, 나중에 같은 파일을 다시 열지 않게 한다.

### 6.3 웨이브

같은 웨이브 안의 작업은 서로 다른 파일을 만들므로 병렬로 진행한다. 다음 웨이브는 앞 웨이브의 관문 검사(G)가 통과한 뒤 시작한다.

#### 웨이브 0

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T00 | runner | `package.json`, `index.html`, `src/main.js`(임시), `tools/serve.mjs` | 1.1, 5.6. 임시 main은 rAF로 프레임을 세고 `window.__fp.report()`가 `{frames, simTime:0, calls:0, depth:0, geometries:0, errors:[]}`를 돌려준다. index.html은 `#app > canvas#gl, #hud, #controls, #screens, #sheet`, three r128 CDN 스크립트, `<script type="module" src="src/main.js">` | 10.1 | `node tools/serve.mjs --port 8123`을 띄운 뒤 `curl -s -o /dev/null -w "%{http_code} %{content_type}" http://127.0.0.1:8123/src/main.js`가 `200 text/javascript`로 시작 |

`serve.mjs`: MIME 표(`.html .js .mjs .css .json .png .svg`), `..` 경로 거부, `startServer(port) -> Promise<{ port, close() }>` 내보내기, 직접 실행 시 `--port`.

#### 웨이브 1

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T01 | coder | `src/constants.js`, `src/data.js`, `test/data.test.js` | 2.1, 2.2 | 4, 6, 7, 8.2, 9, 12, 12.7 | `node --test test/data.test.js` |
| T02 | coder | `src/rng.js`, `src/mathx.js`, `src/pool.js`, `src/state.js`, `test/core.test.js` | 3, 4.1~4.4 | 11.5 | `node --test test/core.test.js` |
| T03 | coder | `tools/smoke.mjs`, `tools/lint.mjs` | 5.4, 5.5 | | `node tools/smoke.mjs --url /index.html --seconds 3 --min-sim 0 --max-calls 999` 성공, 끝난 뒤 `tasklist \| findstr chrome`에 스모크가 띄운 Chrome 없음, `node tools/lint.mjs` 성공 |
| T04 | coder | `src/engine.js`, `src/camera.js`, `test/camera.test.js`, `dev/engine.html` | 4.12, 4.21 | 10.1 | `node --test test/camera.test.js`, `node tools/smoke.mjs --url /dev/engine.html --min-sim 0`(돌아가는 상자와 카메라 궤도) |
| T05 | coder | `src/input.js`, `src/dom.js`, `dev/input.html` | 3.1, 4.24, 4.26 | 10.2 | `node tools/smoke.mjs --url /dev/input.html --min-sim 0` |
| T06 | coder | `src/audio.js`, `dev/audio.html` | 4.25 | 10.5 | `node tools/smoke.mjs --url /dev/audio.html --min-sim 0`(버튼마다 소리) |

T03과 T04, T05, T06은 smoke 도구가 필요하다. T03보다 먼저 끝나면 T03 완료 뒤 같은 담당이 스모크만 돌린다.

G1(runner): `npm test`, `npm run lint`, T03~T06 스모크.

#### 웨이브 2

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T07 | coder | `src/items.js`, `test/items.test.js` | 4.5 | 4.1~4.4, 5.2~5.4, 9, 13.4 | `node --test test/items.test.js` |
| T08 | coder | `src/stats.js`, `test/stats.test.js` | 3.3, 4.6 | 3.1, 4.4, 4.5, 4.8 | `node --test test/stats.test.js` |
| T09 | coder | `src/save.js`, `test/save.test.js` | 3.2, 4.7 | 11.6 | `node --test test/save.test.js` |
| T10 | coder | `src/terrain.js`, `test/terrain.test.js` | 4.11 | 1.4, 8.1 | `node --test test/terrain.test.js` |

G2(runner): `npm test`, `npm run lint`.

#### 웨이브 3

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T31 | coder | `src/modes.js`, `test/modes.test.js` | 3.4, 4.8 | 13.2~13.6, 12.7 | `node --test test/modes.test.js` |
| T11 | coder | `src/inventory.js`, `test/inventory.test.js` | 4.9 | 5, 9.5 | `node --test test/inventory.test.js` |
| T13 | coder | `src/runlogic.js`, `test/runlogic.test.js` | 4.10 | 2.3, 3.1, 6, 9.5, 13.3, 13.5 | `node --test test/runlogic.test.js`. 시험은 RunMode 모양의 가짜 객체를 직접 만들어 쓴다(modes.js를 import하지 않음) |
| T14 | coder | `src/world.js`, `dev/world.html` | 4.22 | 1.4, 8.1, 13.8 | `dev/world.html?stage=0`, `1`, `2` 각각 `node tools/smoke.mjs --url ... --min-sim 0 --max-calls 40`. dev 페이지가 장면을 10번 만들고 버린 뒤 `renderer.info.memory.geometries`가 처음과 같은지 report에 넣는다 |
| T15 | coder | `src/view.js`, `dev/view.html` | 3.6, 3.7, 4.23 | 1.4, 3.1, 7 | 가짜 run 상태(적 40, 정예 3종, 보스 1)를 원 운동. `node tools/smoke.mjs --url /dev/view.html --min-sim 0 --max-calls 60` |
| T16 | coder | `src/view_fx.js`, `dev/view_fx.html` | 3.8, 3.9, 4.23 | 1.4, 8.2, 11.5 | 각 풀을 가득 채워 그림. `--max-calls 40` |
| T17 | coder | `src/ui_item.js`, `dev/item.html` | 4.28 | 10.4 | 희귀도 6종 칸과 상세 시트, 스모크 오류 없음 |
| T18 | coder | `src/hud.js`, `dev/hud.html` | 4.27 | 10.2, 13.7 | 가짜 run(일반 원정, 심층 낙하 깊이 7 두 가지)으로 세로 `--size 412x915`, 가로 `--size 915x412` 스모크 오류 없음 |

T12(combat)는 T13의 `grantXp`, `addToBag`을 쓰므로 웨이브 4로 둔다.

G3(runner): `npm test`, `npm run lint`, T14~T18 스모크 차례로.

#### 웨이브 4

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T12 | coder | `src/combat.js`, `test/combat.test.js` | 3.5~3.9, 4.13 | 4.5, 7.2, 9.2 | `node --test test/combat.test.js` |
| T22 | coder | `src/hub.js`, `dev/hub.html` | 4.29 | 2.4, 6.2, 10.4, 13.7(출격 탭 전환과 기록) | 메모리 저장소로 거점을 띄우고, 심층 낙하 기록이 있는 저장과 없는 저장 두 가지로 스모크 오류 없음 |
| T23 | coder | `src/hub_stash.js`, `src/hub_workshop.js` | 4.29 | 5, 10.4 | `dev/hub.html`(T22)에 붙인 상태로 스모크 오류 없음. T22가 늦으면 자체 `dev/stash.html` |
| T24 | coder | `src/screens.js`, `dev/screens.html` | 4.29 | 2.2, 2.3, 10.3, 13.5, 13.7 | 일반 결과, 완주, 심층 낙하 결과(보상 있음과 없음), 종료, 일시정지, 설정 화면을 차례로 띄우는 dev 페이지 스모크 오류 없음 |

G4(runner): `npm test`, `npm run lint`, T22~T24 스모크.

#### 웨이브 5

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T19 | coder | `src/player.js`, `test/player.test.js` | 3.6, 4.15 | 3 | `node --test test/player.test.js` |
| T20 | coder | `src/enemies.js`, `src/spawner.js`, `test/enemies.test.js` | 3.7, 4.16, 4.17 | 6.1, 7.1, 7.2 | `node --test test/enemies.test.js` |
| T21 | coder | `src/effects.js`, `test/effects.test.js` | 4.14 | 4.7~4.9 | `node --test test/effects.test.js`. player.js가 아직 없으면 L9 시험은 `fireWeapon`을 흉내 낸 가짜로 |

G5(runner): `npm test`, `npm run lint`.

#### 웨이브 6

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T25 | coder | `src/bosses.js`, `test/bosses.test.js` | 4.18 | 7.3, 13.2 | `node --test test/bosses.test.js` |

#### 웨이브 7

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T26 | coder | `src/stage.js`, `test/stage.test.js` | 4.19 | 2.2, 8.2, 8.3, 13.2 | `node --test test/stage.test.js`, `npm run lint`(깊이와 방식 이름 금지 규칙 포함) |

#### 웨이브 8

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T27 | coder | `src/sim.js`, `src/autopilot.js`, `test/sim.test.js` | 4.20, 5.2 | 2.2, 13 | `node --test test/sim.test.js`(4개 시나리오) |
| T28 | coder | `src/main.js`(임시 교체) | 4.30 | 2, 10, 13.7, 13.8 | `npm run smoke`, 가로 스모크, 시작 화면 스모크, `npm run smoke:mem` |

T28은 T27과 함께 시작해도 된다. 4.20 인터페이스만 쓰므로 T27이 끝난 뒤 스모크로 확인한다.

#### 웨이브 9

| ID | 담당 | 파일 | 인터페이스 | 기획 | 완료 기준 |
|---|---|---|---|---|---|
| T29 | runner | 없음(보고만) | 5 | 11.5, 13.8 | `npm test`, `npm run lint`, 5.4 표준 스모크 4개 결과와 `report()`의 `fps`, `calls`, `geometries`를 보고. 실패 항목마다 파일과 증상 한 줄 |
| T30 | coder | T29가 지목한 파일 | 해당 절 | 해당 절 | T29의 실패 항목 재실행 통과 |

그 뒤 휴대폰 실기 확인(조작감, 프레임, 안전 영역, 장시간 심층 낙하에서 탭이 죽지 않는지)은 사람이 아티팩트로 게시해 한다.

---

## 7. 위험 요소

1. **아티팩트의 하위 폴더와 MIME.** `src/` 폴더와 `.js` 모듈이 아티팩트에서 동작하는지 확인 필요. 안 되면 1장 대책대로 평탄화한다. T00 직후 파일 2개짜리 시험 게시로 먼저 확인하는 것을 권한다.
2. **헤드리스 Chrome의 WebGL.** SwiftShader가 막히면 WebGL 생성이 실패한다. `report().webgl`로 따로 보고하고, 소프트웨어 렌더라 `min-frames`는 60으로 낮게 둔다.
3. **스모크의 인터넷 의존.** cdnjs가 막히면 THREE가 없다. 대책 후보: CDP `Fetch.enable`로 cdnjs 요청을 로컬 캐시 파일(저장소에 넣지 않음)로 응답하는 `--offline` 선택. MVP 필수는 아니다.
4. **r128 기능.** `InstancedMesh.setColorAt`은 r122 이후 지원으로 알고 있으나 확인 필요. 안 되면 색마다 InstancedMesh를 나눈다.
5. **휴대폰 성능.** 그리기 호출은 약 70이지만 정점 색 지형, 입자 200개가 저사양 GPU에서 무거울 수 있다. T29의 `fps`와 실기 확인으로 판단하고, 입자 상한과 픽셀 비율을 먼저 줄인다.
6. **심층 낙하의 장시간 누수.** 깊이 10 이상이면 40분 넘게 돈다. 장면 해제 누락, `bagSecured` 외의 배열 증가, DOM 요소 누적(피해 숫자, 이름표)이 쌓이면 휴대폰 브라우저가 탭을 죽인다. 대책: 원정당 RunView 하나와 `attach`, 5.3 메모리 시험, HUD 요소 풀 고정. JS 힙 증가는 headless에서 `performance.memory`로 참고값만 본다.
7. **깊은 깊이의 수치.** C가 8을 넘고 등급 6 배수(18.9)와 곱해지면 적 체력이 수백만이 된다. 부동소수점 문제는 없지만 피해 숫자 표기가 길어진다. `hud`의 피해 숫자는 1만 이상을 "12.3만" 꼴로 줄인다.
8. **자동 조준 시야 판정 비용.** 0.2초마다 최대 41개체 x (지형 8표본 + 원기둥 최대 40개). 문제없을 것으로 보지만 유리 숲 소품이 늘면 원기둥 검사를 격자로 나눈다.
9. **자동 플레이 통합 시험의 불안정.** 봇이 지형이나 보스 패턴에 막혀 제한 시간 안에 못 끝낼 수 있다. god과 fastClear로 규칙 검증과 봇 성능을 떼어 놓았다.
10. **모듈 계약 어긋남.** 병렬 작성이라 필드 이름 오타가 `undefined`로 퍼질 수 있다. 대책: 생성 함수가 모든 필드를 만들고 `Object.seal`을 건다.
11. **localStorage 쓰기 끊김.** 45 KB 쓰기는 휴대폰에서 수 ms. 전투 중에는 쓰지 않고 깊이 완료, 결과 화면, 거점 조작 때만 쓴다. 잔해와 자동 분해 자원은 `run.loot`에 모았다가 정산 때 옮긴다. 심층 낙하 기록 보상도 깊이 완료 순간(`pendingSettle`)에 함께 쓴다.
12. **기획 미정 항목(확인 필요, 임시 결정으로 구현).**
    - `pendingRun.gold`의 뜻: 마지막 깊이 완료 시점 섬광(3.2).
    - 원정 포기: 브라우저 닫힘과 같은 귀환 처리(4.10).
    - L7, L8 지대 피해 종류: 발동 효과(4.14).
    - 자동 조준 40도: 원뿔 전체 각(4.15).
    - 최대 체력과 방어도 합산 식: 공격력 식과 같은 꼴(3.3).
    - 일반 적의 C: 생성 순간 값으로 고정(보스는 기획대로).
    - 보스 장비 수: 보스 종류 기준(에이론 3, 오르문 2). 심층 낙하 깊이 3의 배수도 3개(2.1).
    - 기록 시간: 깊이 완료 순간의 `runTime`(결과 화면 시간 제외, 완료 뒤 상자 여는 시간 포함).
    - 심층 낙하 결과 화면의 "시작 위협도": 지금의 `threatTime`에 다음 깊이를 넣은 값(screens.js가 계산).
