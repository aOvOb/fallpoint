// 효과음. WebAudio 발진기와 잡음만으로 합성한다. 음원 파일은 쓰지 않는다.
// 기획 10.5, 설계 4.25.
import { FX, SLASH_STYLE } from './constants.js';
import { RARITY, WEAPON_TYPES } from './data.js';
import { MELEE_CHARS } from './kits.js';

export const SOUND_IDS = [
  'fire_rifle', 'fire_shotgun', 'fire_rail', 'hit', 'crit', 'shatter', 'orbital', 'dash', 'dive', 'dive_hit', 'hurt', 'enemy_die',
  'flux', 'chest', 'drop', 'drop_rare', 'levelup', 'beacon_on', 'beacon_done', 'boss', 'ui', 'enhance',
  'side_rifle', 'side_shotgun', 'side_rail', 'side_arc', 'stack', 'glide',
  'swing1', 'swing2', 'swing3', 'cut', 'blade_wave', 'whirl_end', 'flick',
];
// 근접 베기 휘두름 소리. 1, 2, 3타 순서(3타가 가장 낮고 무겁다)
const SWING_IDS = ['swing1', 'swing2', 'swing3'];

// 같은 소리는 이 창(초) 안에 최대 개수까지만 낸다.
const PLAY_WINDOW = 0.05;
const PLAY_MAX_IN_WINDOW = 4;
// 발사 소리는 WEAPON_TYPES 순서와 같다.
const FIRE_IDS = ['fire_rifle', 'fire_shotgun', 'fire_rail'];
const NOISE_SECONDS = 0.5;
const NEVER = -1e9;

let ctx = null;
let master = null;
let noiseBuf = null;
let inited = false;
let volume = 0.6;
let flickStep = 0;   // 번개 칼춤의 몇 번째 베기인가(소리 높이)

// 소리 이름마다 최근 시작 시각 4개를 담는다. 가장 오래된 값을 바꿔 쓴다.
const rings = {};
for (const id of SOUND_IDS) rings[id] = new Float64Array(PLAY_MAX_IN_WINDOW).fill(NEVER);

function clamp01(v) {
  if (!(v >= 0)) return 0;
  if (v > 1) return 1;
  return v;
}

// 사용자 입력 처리기 안에서 부른다. 두 번째 호출부터는 무시한다.
export function initAudio() {
  if (inited) {
    // 탭이 가려졌다 돌아온 뒤처럼 멈춘 문맥은 사용자 입력 때 다시 깨운다.
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
    return;
  }
  inited = true;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return;
  try {
    const c = new AC();
    const m = c.createGain();
    m.gain.value = volume;
    m.connect(c.destination);
    const len = Math.floor(c.sampleRate * NOISE_SECONDS);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    ctx = c;
    master = m;
    noiseBuf = buf;
    if (c.state === 'suspended') c.resume().catch(() => {});
  } catch (e) {
    ctx = null;
    master = null;
    noiseBuf = null;
  }
}

// 탭이 가려지면 멈춘다. 다시 깨우는 길은 initAudio(보일 때와 사용자 입력 때)다.
export function suspendAudio() {
  if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
}

export function setVolume(v) {
  volume = clamp01(v);
  if (master) master.gain.value = volume;
}

// 최근 시작 시각을 보고 이 소리를 낼 수 있으면 기록하고 true를 돌려준다.
function allowPlay(id, now) {
  const ring = rings[id];
  let oldest = 0;
  for (let i = 1; i < PLAY_MAX_IN_WINDOW; i++) {
    if (ring[i] < ring[oldest]) oldest = i;
  }
  if (now - ring[oldest] < PLAY_WINDOW) return false;
  ring[oldest] = now;
  return true;
}

// 발진기 하나. 주파수는 f0에서 f1까지 지수로 바꾼다. 음량은 짧은 감쇠 포락선을 따른다.
function osc(type, f0, f1, t, dur, peak) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

// 잡음 하나. 거름 종류와 차단 주파수를 f0에서 f1까지 바꾼다.
function noise(t, dur, peak, filterType, f0, f1) {
  const src = ctx.createBufferSource();
  const flt = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noiseBuf;
  flt.type = filterType;
  flt.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(flt);
  flt.connect(g);
  g.connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

// 같은 음을 step 간격으로 여러 번 낸다.
function arp(freqs, step, type, t, dur, peak) {
  for (let i = 0; i < freqs.length; i++) {
    osc(type, freqs[i], freqs[i], t + i * step, dur, peak);
  }
}

const SYNTH = {
  fire_rifle(t) {
    osc('square', 620, 260, t, 0.06, 0.07);
    noise(t, 0.03, 0.12, 'highpass', 2500, 2500);
  },
  fire_shotgun(t) {
    noise(t, 0.2, 0.5, 'lowpass', 1800, 300);
    osc('sine', 140, 50, t, 0.18, 0.4);
  },
  fire_rail(t) {
    osc('sawtooth', 1600, 200, t, 0.35, 0.12);
    osc('sine', 900, 120, t, 0.25, 0.2);
    noise(t, 0.05, 0.3, 'highpass', 3000, 3000);
  },
  hit(t) {
    noise(t, 0.05, 0.3, 'bandpass', 1800, 900);
    osc('triangle', 320, 180, t, 0.05, 0.15);
  },
  crit(t) {
    osc('square', 1200, 1200, t, 0.05, 0.1);
    osc('square', 1800, 1800, t + 0.04, 0.09, 0.1);
    noise(t, 0.08, 0.25, 'highpass', 2000, 2000);
  },
  shatter(t) {
    noise(t, 0.35, 0.6, 'lowpass', 1000, 200);
    osc('sine', 160, 45, t, 0.35, 0.5);
  },
  orbital(t) {
    osc('sine', 420, 80, t, 0.45, 0.35);
    noise(t + 0.35, 0.2, 0.4, 'lowpass', 700, 150);
  },
  dash(t) {
    noise(t, 0.16, 0.3, 'bandpass', 600, 3000);
  },
  dive(t) {
    noise(t, 0.3, 0.3, 'bandpass', 2500, 400);
    osc('sine', 700, 180, t, 0.3, 0.2);
  },
  dive_hit(t) {
    osc('sine', 150, 40, t, 0.3, 0.55);
    noise(t, 0.25, 0.5, 'lowpass', 1400, 150);
  },
  hurt(t) {
    osc('sawtooth', 240, 110, t, 0.2, 0.2);
    noise(t, 0.05, 0.2, 'lowpass', 900, 900);
  },
  enemy_die(t) {
    osc('square', 520, 90, t, 0.25, 0.14);
  },
  flux(t) {
    osc('sine', 880, 880, t, 0.07, 0.15);
    osc('sine', 1320, 1320, t + 0.06, 0.1, 0.15);
  },
  chest(t) {
    arp([523, 659, 784], 0.06, 'triangle', t, 0.12, 0.2);
  },
  drop(t) {
    osc('sine', 660, 660, t, 0.1, 0.18);
    osc('sine', 990, 990, t + 0.1, 0.14, 0.18);
  },
  drop_rare(t) {
    arp([523, 784, 1047, 1568], 0.08, 'triangle', t, 0.3, 0.2);
    osc('sine', 2093, 2093, t + 0.32, 0.4, 0.1);
  },
  levelup(t) {
    arp([523, 659, 784, 1047], 0.09, 'triangle', t, 0.2, 0.18);
  },
  beacon_on(t) {
    osc('sine', 200, 800, t, 0.6, 0.25);
    osc('triangle', 300, 1200, t, 0.6, 0.1);
  },
  beacon_done(t) {
    osc('sine', 400, 1200, t, 0.4, 0.25);
    osc('sine', 1600, 1600, t + 0.4, 0.3, 0.2);
  },
  boss(t) {
    osc('sawtooth', 55, 55, t, 0.9, 0.3);
    osc('sawtooth', 82.5, 60, t, 0.9, 0.2);
    noise(t + 0.3, 0.4, 0.25, 'lowpass', 300, 120);
  },
  ui(t) {
    osc('sine', 1000, 1000, t, 0.03, 0.12);
  },
  // 보조 무장(무기 스킬 설계 2.3)
  side_rifle(t) {
    osc('square', 1500, 1000, t, 0.05, 0.05);
  },
  side_shotgun(t) {
    noise(t, 0.16, 0.35, 'lowpass', 1200, 200);
    osc('sine', 110, 45, t, 0.14, 0.3);
  },
  side_rail(t) {
    osc('sine', 300, 1800, t, 0.12, 0.1);
    osc('sawtooth', 2200, 300, t + 0.1, 0.25, 0.1);
    noise(t + 0.1, 0.1, 0.25, 'highpass', 3500, 3500);
  },
  side_arc(t) {
    noise(t, 0.12, 0.25, 'bandpass', 3000, 1500);
    osc('sawtooth', 900, 400, t, 0.1, 0.06);
  },
  // 근접 베기(설계 CHARACTER_DESIGN 2.2): 칼바람 소리. 타수마다 음높이가 다르다
  swing1(t) {
    noise(t, 0.13, 0.32, 'bandpass', 1400, 4200);
  },
  swing2(t) {
    noise(t, 0.13, 0.32, 'bandpass', 1700, 5200);
  },
  swing3(t) {
    noise(t, 0.2, 0.42, 'bandpass', 700, 3000);
    osc('sine', 180, 70, t + 0.03, 0.16, 0.18);
  },
  // 베는 소리: 짧고 날카로운 금속성 찰과음
  cut(t) {
    noise(t, 0.06, 0.4, 'highpass', 3200, 1800);
    osc('triangle', 1900, 900, t, 0.06, 0.08);
  },
  // 근접 인양사의 보조 무장(칼 기운)
  blade_wave(t) {
    noise(t, 0.08, 0.14, 'bandpass', 2500, 5000);
  },
  // 번개 칼춤 한 번 베기: 지직거리는 짧은 번개 소리. 베기마다 음높이가 한 단(약 9%)씩 오른다(flickStep)
  flick(t) {
    const k = 1 + 0.09 * flickStep;
    osc('sawtooth', 2600 * k, 500 * k, t, 0.06, 0.07);
    noise(t, 0.05, 0.3, 'highpass', 4000 * k, 2500 * k);
  },
  whirl_end(t) {
    noise(t, 0.3, 0.5, 'bandpass', 500, 3500);
    osc('sine', 140, 50, t + 0.02, 0.25, 0.3);
  },
  glide(t) {
    noise(t, 0.3, 0.22, 'bandpass', 500, 2200);
    osc('sine', 330, 520, t, 0.25, 0.08);
  },
  stack(t) {
    arp([660, 880], 0.05, 'sine', t, 0.1, 0.12);
  },
  enhance(t) {
    osc('sine', 660, 990, t, 0.15, 0.2);
    osc('sine', 1320, 1320, t + 0.12, 0.25, 0.15);
  },
};

// 소리 하나를 지금 낸다. 소리 제한에 걸리거나 WebAudio가 없으면 아무 일도 하지 않는다.
export function play(id) {
  if (!ctx || !master) return;
  if (!rings[id]) return;
  const now = ctx.currentTime;
  if (!allowPlay(id, now)) return;
  try {
    SYNTH[id](now);
  } catch (e) {
    // 소리 오류가 게임을 멈추지 않게 삼킨다.
  }
}

// 발사 종류 ref(문자열 또는 WEAPON_TYPES 인덱스)를 발사 소리 인덱스로 바꾼다.
function weaponIndex(ref) {
  if (typeof ref === 'number') return ref;
  const i = WEAPON_TYPES.indexOf(ref);
  return i < 0 ? 0 : i;
}

// 한 프레임의 fx 기록을 읽어 소리를 낸다. run.fx를 바꾸지 않는다.
export function consumeFx(run) {
  // @hot
  if (!ctx) return;
  const list = run.fx.list;
  const n = run.fx.count;
  let sideRifle = false;   // 보조 무장은 한 발에 줄이 여럿이라 이 프레임에 종류마다 한 번만 낸다
  let sideRail = false;
  let sideArc = false;
  const melee = MELEE_CHARS[run.charId] === true;
  for (let i = 0; i < n; i++) {
    const r = list[i];
    switch (r.type) {
      case FX.SLASH:
        if (r.ref % 8 <= SLASH_STYLE.DOWN) play(SWING_IDS[r.ref % 8]);
        else if (r.ref % 8 === SLASH_STYLE.WHIRL_END) play('whirl_end');
        if (r.ref >= 8) play('cut');
        break;
      case FX.CUT_X: play('cut'); break;
      case FX.SIDE_BEAM:
        if (r.ref === 'arc') { if (!sideArc) { sideArc = true; play('side_arc'); } }
        else if (melee) { if (!sideRifle) { sideRifle = true; play('blade_wave'); } }
        else if (r.ref === 'rail') { if (!sideRail) { sideRail = true; play('side_rail'); } }
        else if (!sideRifle) { sideRifle = true; play('side_rifle'); }
        break;
      case FX.SIDE_BURST: play('side_shotgun'); break;
      case FX.STACK_GAIN: if (r.seat === run.player.seat) play('stack'); break;   // 협동: 쌓임 소리는 내 것만
      case FX.FIRE: play(FIRE_IDS[weaponIndex(r.ref)] || 'fire_rifle'); break;
      case FX.HIT: play('hit'); break;
      case FX.CRIT: play('crit'); break;
      case FX.SHATTER: play('shatter'); break;
      case FX.ORBITAL: play('orbital'); break;
      case FX.DASH: play('dash'); break;
      case FX.GLIDE: play('glide'); break;
      case FX.AIR_JUMP: play('blade_wave'); break;
      case FX.FLURRY: if (r.ref < 8) { flickStep = r.ref; play('flick'); play('cut'); } break;   // 마무리 소리는 같이 오는 FX.SLASH(칼춤 마무리)가 낸다
      case FX.WICK: play('dive_hit'); break;
      case FX.DIVE: play(r.a < 0.5 ? 'dive' : 'dive_hit'); break;
      case FX.PLAYER_HURT: play('hurt'); break;
      case FX.ENEMY_DIE: play('enemy_die'); break;
      case FX.FLUX: play('flux'); break;
      case FX.ITEM_DROP: play(r.a >= RARITY.LEGENDARY ? 'drop_rare' : 'drop'); break;
      case FX.CHEST_OPEN: play('chest'); break;
      case FX.LEVEL_UP: play('levelup'); break;
      case FX.BEACON_ON: play('beacon_on'); break;
      case FX.BEACON_DONE: play('beacon_done'); break;
      case FX.BOSS_SPAWN: play('boss'); break;
      default: break;
    }
  }
  // @endhot
}
