// 기획 12장 상수와 기술 상수, 열거값. 설계 2.1 그대로.

// 플레이어
export const BASE_HP = 200;
export const BASE_ATK = 10;
export const BASE_ARMOR = 0;
export const BASE_CRIT_CHANCE = 0.05;
export const BASE_CRIT_DAMAGE = 1.5;
export const BASE_MOVE_SPEED = 7;
export const BASE_REGEN_PCT = 0.005;
export const JUMP_HEIGHT = 2.2;
export const GRAVITY = 25;
export const ARMOR_K = 150;
export const DR_CAP = 0.75;
export const LEVEL_STAT_STEP = 0.04;
export const LEVEL_UP_HEAL = 0.25;
export const XP_BASE = 60;
export const XP_STEP = 60;
export const LEVEL_CAP = 20;
export const PICKUP_RADIUS = 3;
export const INTERACT_RADIUS = 4;
export const INTERACTABLE_COUNT = 19;   // 상호작용 물체 풀 크기. HUD 표식 풀도 이 값에서 만든다
export const BAG_SIZE = 30;
export const STASH_SIZE = 120;
export const CAMERA_DIST = 10;
export const CAMERA_HEIGHT = 4;
export const CAMERA_PITCH_MIN_DEG = -30;
export const CAMERA_PITCH_MAX_DEG = 55;
export const FOV_PORTRAIT = 80;
export const FOV_LANDSCAPE = 60;
export const AIM_CONE_DEG = 40;
export const AIM_FALLBACK_RANGE_MULT = 0.6;
export const AIM_RETARGET_INTERVAL = 0.2;
export const PLAYER_RADIUS = 0.5;
export const MUZZLE_HEIGHT = 1.4;
// 총구 위치(몸 기준). 그림의 총(view.js, 크기 1.21배)과 맞춘다. 탄 궤적 그림만 여기서 시작한다(판정은 MUZZLE_HEIGHT).
export const MUZZLE_RIGHT = 0.48;
export const MUZZLE_FWD = 1.3;
export const MUZZLE_Y = 1.31;

// 장비
export const ENHANCE_STEP = 0.06;
export const AFFIX_G_FLAT = 0.10;
export const AFFIX_G_PCT = 0.03;
export const ENHANCE_GOLD_K = 20;
export const ENHANCE_REFUND = 0.5;
export const REROLL_GOLD_K = 100;
export const REROLL_GOLD_GROWTH = 1.2;

// 능력치 상한
export const CAPS = Object.freeze({
  cdrPct: 50, dashCdrPct: 60, moveSpdPct: 40, atkSpdPct: 150, critChance: 1.0, dr: 0.75, findPct: 100
});

// 난이도
export const THREAT_PER_MIN = 0.08;
export const THREAT_PER_STAGE = 0.25;
export const THREAT_DMG_FACTOR = 0.35;
export const BOSS_DMG_MULT = 0.75; // 보스 피해 배율(초보 기준 난이도, 부록 H)
export const TIER_HP_BASE = 1.8;
export const TIER_DMG_BASE = 1.5;
export const TIER_Q_STEP = 0.5;
export const TIER_MAX = 6;
export const ENEMY_CAP = 40;
export const ENEMY_BASE_COUNT = 8;
export const ENEMY_PER_THREAT = 5;
export const ENEMY_PER_TIER = 2;
export const BEACON_SPAWN_MULT = 1.5;
export const EYE_CAP_BOSS = 4; // 보스가 살아 있는 동안 뜬눈 동시 수 상한(정예, 소환 포함)
export const SPAWN_TICK = 3;
export const SPAWN_DIST_MIN = 25;
export const SPAWN_DIST_MAX = 40;
export const SPAWN_TRIES = 5;
export const LEASH_DIST = 70;
export const ELITE_CHANCE_CAP = 0.35;
export const ELITE_PER_TIER = 0.02;
export const ELITE_PER_THREAT = 0.05;
export const ELITE_XP_MULT = 4;
export const ELITE_FLUX_MULT = 4;
export const ELITE_SCALE = 1.3;
export const BEACON_CHARGE_TIME = 60;
export const BEACON_HINT_TIME = 150; // 스테이지 시간이 이만큼 지나면 비컨 표식이 늘 보인다(초)
export const BEACON_MARK_NEAR = 30;  // 이 안이면 비컨 표식이 보인다(m)
export const CHEST_MARK_NEAR = 15;   // 이 안의 상자 위에 가격표가 뜬다(m)
export const SCANNER_RANGE = 80;     // 탐사 신호기 1개의 닫힌 상자 표식 거리(m)
export const BEACON_RADIUS = 30;
export const BEACON_RADIUS_FINAL = 40;
export const BOSS_SPAWN_DELAY = 2;
export const BOSS_SPAWN_DIST = 25;
export const COMPLETE_FADE_TIME = 3;
export const NORMAL_DEPTHS = 3; // modes.js만 쓴다
export const DEATH_DELAY = 1.5;

// 심층 낙하(기획 12.7)
export const INF_STAGE_CYCLE = Object.freeze([0, 1, 2]);
export const INF_DEPTH_Q_START = 3;
export const INF_DEPTH_Q_STEP = 0.25;
export const INF_DEPTH_Q_CAP = 1.5;
export const INF_ELITE_CAP = 0.50;
export const INF_UNIFIED_WEIGHTS_DEPTH = 4;
export const INF_UNIFIED_WEIGHTS_STAGE = 2;
export const INF_ENHANCED_BOSS_DEPTH = 4;

// 드롭과 경제
export const PITY_THRESHOLD = 3;
export const SEALED_ELITES = 3;
export const REPAIR_HEAL = 0.5;
export const DEBRIS_GOLD = Object.freeze([20, 40]);
export const DEBRIS_SCRAP = Object.freeze([3, 6]);
export const STAGE_CLEAR_GOLD = 150;
export const RUN_CLEAR_GOLD = 500;
export const BOSS_FLUX = 100;

// 기술
export const SIM_DT = 1 / 60;
export const MAX_STEPS_PER_FRAME = 4;
export const PIXEL_RATIO_CAP = 1.5;
export const WORLD_HALF = 80;
export const PLAY_HALF = 72;
export const GRID_RES = 128;
// 지형(지형 설계서 7.1)
export const TIER_H = 3.5;          // 한 단 높이
export const STEP_H = 1.75;         // 징검 단
export const FLOOR_H = 7;           // 한 층 높이(수직 설계 1장). 모든 높이는 TIER_H의 배수다
export const SLOPE_WALK_MAX = 1.0;  // 이보다 가파른 칸은 오르막으로 못 들어간다
export const AIR_LEDGE = 0.3;       // 공중에서 넘을 수 있는 턱
export const SLIDE_SPEED = 9;       // 가파른 면 위 미끄러짐 속도
export const COYOTE_TIME = 0.1;     // 가장자리에서 걸어 나간 뒤에도 점프가 되는 시간
export const NAV_RES = 64;          // 길찾기 격자 한 변 칸 수(칸 2.5 m)
export const NAV_REFRESH = 0.25;    // 흐름장 갱신 최소 간격
export const NAV_SPAWN_MAX = 70;    // 생성 지점에서 플레이어까지 걷는 길이 상한
export const NAV_LEASH = 90;        // 이보다 길게 돌아와야 하는 적은 다시 옮긴다
// 부양구(수직 설계 2장). 연결 간선 비용은 비행 시간 x PAD_COST_PER_S(7 m / 0.5 m 단위)
export const PAD_RADIUS = 2.0;       // 플레이어가 점프로 솟는 발동 반경
export const PAD_ENEMY_RADIUS = 1.0; // 적과 봇이 솟는 반경(부양구 중심에서)
export const PAD_TIME_BASE = 0.9;    // 비행 시간 = BASE + PER_M x 높이
export const PAD_TIME_PER_M = 0.04;
export const PAD_APEX = 2.5;         // 정점은 도착 높이 + 이만큼
export const PAD_ENEMY_GAP = 0.5;    // 부양구 하나에 적이 솟는 최소 간격
export const PAD_SHELL_STUN = 1.0;   // 돌등이 착지한 뒤 경직
export const PAD_COST_PER_S = 14;
export const PAD_MAX = 12;           // 스테이지당 연결 간선 상한
export const PAD_CAMERA_DIST = 12;   // 비행 중 카메라 거리
export const LAND_DIP_FALL = 14;     // 이 높이 이상 떨어져 착지하면 먼지와 카메라 눌림
export const LAND_DIP_TIME = 0.15;
export const BEAM_HEIGHT_TOL = 1.75; // 회전 광선 판정에서 플레이어와 보스 발밑 지면 높이 차 허용
export const ENEMY_SHOT_CAP = 60;
export const PLAYER_SHOT_CAP = 8;
export const STRIKE_CAP = 32;
export const ZONE_CAP = 12;
export const DEPLOY_CAP = 12;   // 놓는 것 풀 칸 수(포대, 덫, 등지, 반디, 회오리, 올무 줄). 설계 CHARACTER_DESIGN 5.2
export const DROP_CAP = 32;
export const FX_CAP = 256;
export const DMG_NUMBER_CAP = 20;
export const PARTICLE_CAP = 200;
export const BEAM_CAP = 32;
export const BEAM_VIS_TIME = 0.08;
export const ZONE_TICK = 0.5;
export const BURN_TICK = 0.5;

// 열거값
export const KIND = Object.freeze({ BASIC: 0, SKILL: 1, PROC: 2 });
export const PHASE = Object.freeze({ EXPLORE: 0, CHARGING: 1, COMPLETE: 2, DEAD: 3 });
export const BEACON = Object.freeze({ IDLE: 0, ARMING: 1, ACTIVE: 2, DONE: 3 });
export const OWNER = Object.freeze({ PLAYER: 0, ENEMY: 1 });
export const STRIKE = Object.freeze({ ORBITAL: 1, SHATTER_LAUNCH: 2, ENEMY_AREA: 3, DIVE: 4, CROSS: 5, HOOK: 6 });
export const ZONE = Object.freeze({ PLAYER_FIRE: 1, ENEMY_FIRE: 2 });
export const DEPLOY = Object.freeze({ TURRET: 1, TRAP: 2, NEST: 3, SEEKER: 4, AREA: 5, LINE: 6 });
// 놓는 것의 변형 동작(SET_SKILL_DESIGN 2.4~2.8). 0이면 원래 동작이다. 변형 스킬이 늘면 여기에 더한다
export const DEPLOY_MODE = Object.freeze({ BASE: 0, ESCORT: 1, CHASE: 2, QUEEN: 3, LANE: 4, DELTA: 5, TWIN: 6, PAIR: 7, COLUMN: 8 });
export const FX = Object.freeze({
  BEAM: 1, HIT: 2, CRIT: 3, EXPLODE: 4, DMG_NUM: 5, ENEMY_DIE: 6, PLAYER_HURT: 7,
  ITEM_DROP: 8, ITEM_PICKUP: 9, FLUX: 10, LEVEL_UP: 11, CHEST_OPEN: 12,
  BEACON_ON: 13, BEACON_DONE: 14, BOSS_SPAWN: 15, DASH: 16, SHATTER: 17,
  ORBITAL: 18, FIRE: 19, LIGHTNING: 20, ENEMY_SHOT: 21, SPAWN: 22, HEAL: 23, TOAST: 24, LAND: 25, PAD_LAUNCH: 26, DIVE: 27,
  SIDE_BEAM: 28, SIDE_BURST: 29, SIDE_HIT: 30, STACK_GAIN: 31, GLIDE: 32, WICK: 33,
  CAST: 40,   // 스킬 시전 알림(a는 스킬 칸 번호). 34~39는 스테이지 테마, 40~59는 캐릭터 작업이 쓴다
  // 부채꼴 베기 자국(x, y, z는 플레이어, a는 바라보는 각 atan2(dx, dz), b는 사거리, c는 호의 전체 각(라디안)).
  // ref는 숫자다: ref % 8이 모양(SLASH_STYLE), floor(ref / 8)이 맞힌 적 수(최대 15)
  SLASH: 41,
  THRUST: 42, // 직선 찌르기 자국(a는 바라보는 각, b는 길이, c는 폭)
  KIT_BEAM: 43, // 인양사 색 빛줄기(x, y, z에서 a, b, c까지)
  KIT_RING: 44, // 인양사 색 고리(a는 반경, b가 0이 아니면 속이 찬 번쩍임)
  MARK_POP: 45, // 표식이 터지는 자리(x, y, z)
  CUT_X: 46,    // 칼춤이 벤 적 위의 X자 자국(x, y, z, a는 바라보는 각)
  AIR_JUMP: 47, // 공중 점프(x, y, z는 발밑, a가 1이면 두 번째 공중 점프)
  // 번개 칼춤(SET_SKILL_DESIGN 2.3). ref 0~7은 한 번 베기(x, y, z는 벤 적 위, a, b, c는 줄기의 시작점), ref 8은 마무리(x, y, z는 끝 위치, a, b, c는 시전한 자리)
  FLURRY: 48,
  TEAM: 60,     // 협동 알림(멀티플레이 설계 3.5). a는 자리, b는 1 쓰러짐, 2 일어남
});
// FX.SLASH의 모양(ref % 8). 근접 3타 콤보의 1, 2, 3타, 가르기, 칼춤 마무리
export const SLASH_STYLE = Object.freeze({ RIGHT: 0, LEFT: 1, DOWN: 2, CLEAVE: 3, WHIRL_END: 4 });
export const DMG_STYLE = Object.freeze({ NORMAL: 0, CRIT: 1, PROC: 2, PLAYER: 3 });
export const MODE_IDS = Object.freeze(['normal', 'infinite']);
