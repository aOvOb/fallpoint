// 카메라 시점 계산. 순수 모듈. 설계 4.12, 수직 설계 5장.
import { CAMERA_DIST, CAMERA_PITCH_MIN_DEG, CAMERA_PITCH_MAX_DEG, LAND_DIP_TIME } from './constants.js';
import { DEG, clamp } from './mathx.js';
import { heightAt } from './terrain.js';

const LOOK_RAD_PER_PX = 0.005;
const TARGET_HEIGHT = 1.6;        // 카메라 위치 계산의 기준 높이(발 위)
const LOOK_LIFT = 1.0;            // 시선 목표를 기준 높이보다 더 올리는 양
const CAMERA_LIFT = 1.4;
const GROUND_MARGIN = 0.5;
const PROBES = 8;                 // 플레이어에서 카메라까지 선분을 훑는 표본 수(지형 설계 6.6)
const PROBE_MARGIN = 0.3;
const REACH_MIN = 0.1;            // 카메라가 플레이어 머리 속으로 들어가지 않게 하는 안전 하한(원래 거리 대비)
const RESTORE_SPEED = 12;         // 줄인 거리를 되돌리는 속도(m/s)
const PITCH_MIN = CAMERA_PITCH_MIN_DEG * DEG;
const PITCH_MAX = CAMERA_PITCH_MAX_DEG * DEG;

// 자동 올려보기와 가장자리 내려보기(수직 설계 5장)
const LOOK_SAMPLES_0 = 8;         // 시선 방향 표본 거리(m)
const LOOK_SAMPLES_1 = 16;
const LOOK_SAMPLES_2 = 28;
const AUTO_UP_SLACK = 10 * DEG;   // 가장 큰 올려본각에서 빼는 양
const AUTO_UP_MAX = 12 * DEG;
const AUTO_RATE = 45 * DEG;       // 자동 기울임 속도(rad/s)
const EDGE_NEAR = 4;              // 가장자리 판정 표본 거리(m)
const EDGE_FAR = 8;
const EDGE_DROP = 7;              // 이만큼 낮으면 가장자리
const EDGE_DOWN = 8 * DEG;
const MANUAL_PAUSE = 2;           // 세로로 시점을 끈 뒤 자동 보정을 멈추는 시간(s)
const TILT_MARGIN = 12 * DEG;     // 세로 반시야각에서 빼는 여유(플레이어가 화면 밖으로 나가지 않게)
const DIST_RATE = 10;             // 카메라 거리가 목표 거리로 가는 속도(m/s). 부양구 비행 중 12 m로 벌어진다
const DIP_DEPTH = 0.7;            // 14 m 이상 낙하 착지 때 카메라가 눌리는 깊이(m)

// 오른쪽으로 끌면 오른쪽을 본다(yaw 감소). 아래로 끌면 아래를 본다(카메라가 올라가 pitch 증가).
export function applyLook(cam, input) {
  // @hot
  const k = LOOK_RAD_PER_PX * input.sensitivity;
  cam.yaw -= input.lookDX * k;
  cam.pitch = clamp(cam.pitch + input.lookDY * k, PITCH_MIN, PITCH_MAX);
  if (input.lookDY !== 0) cam.manualT = MANUAL_PAUSE;
  input.lookDX = 0;
  input.lookDY = 0;
  // @endhot
}

// 지면 높이 표본: 플레이어 위치에서 (sx, sz) 방향으로 d m 앞
function groundAhead(layout, px, pz, sx, sz, d) {
  // @hot
  return heightAt(layout, px + sx * d, pz + sz * d);
  // @endhot
}

// 시선 기울임(라디안, 위가 양수)의 자동 목표. 올려볼 곳이 없고 높은 곳 가장자리면 내려본다.
function autoTiltWant(layout, px, pz, fx, fz, ex, ey, ez) {
  // @hot
  let up = -1e9;
  for (let i = 0; i < 3; i++) {
    const d = i === 0 ? LOOK_SAMPLES_0 : i === 1 ? LOOK_SAMPLES_1 : LOOK_SAMPLES_2;
    const h = groundAhead(layout, px, pz, fx, fz, d);
    const hd = Math.hypot(px + fx * d - ex, pz + fz * d - ez);
    const a = Math.atan2(h - ey, hd);
    if (a > up) up = a;
  }
  const want = up - AUTO_UP_SLACK;
  if (want > 0) return want > AUTO_UP_MAX ? AUTO_UP_MAX : want;
  const gp = heightAt(layout, px, pz);
  if (gp - groundAhead(layout, px, pz, fx, fz, EDGE_NEAR) >= EDGE_DROP) return -EDGE_DOWN;
  if (gp - groundAhead(layout, px, pz, fx, fz, EDGE_FAR) >= EDGE_DROP) return -EDGE_DOWN;
  return 0;
  // @endhot
}

// dt는 줄인 거리를 되돌리고 자동 기울임을 움직이는 데 쓴다. 주지 않으면 한 번에 도착한다.
// 음수 pitch는 카메라 위치를 바꾸지 않고 시선만 위로 기울인다. 결과의 tx, ty, tz는 시선이 향하는 점이다.
export function cameraPose(cam, layout, px, py, pz, out, dt) {
  // @hot
  const sy = Math.sin(cam.yaw);
  const cy = Math.cos(cam.yaw);
  const pp = cam.pitch > 0 ? cam.pitch : 0;
  const cp = Math.cos(pp);
  const sp = Math.sin(pp);
  // 카메라 거리: cam.wantDist(없으면 기본)로 천천히 간다. 비행 중에는 player가 12 m를 준다.
  const wantD = cam.wantDist > 0 ? cam.wantDist : CAMERA_DIST;
  let dist = cam.dist > 0 ? cam.dist : wantD;
  if (dt === undefined) dist = wantD;
  else {
    const dd = DIST_RATE * dt;
    dist = wantD > dist + dd ? dist + dd : wantD < dist - dd ? dist - dd : wantD;
  }
  cam.dist = dist;
  const tx = px;
  const ty = py + TARGET_HEIGHT;
  const tz = pz;
  // 지면에 묻히는 첫 표본 바로 앞 표본까지 거리를 줄인다(표본 간격 1/PROBES). 줄인 비율은 초당 RESTORE_SPEED m로 되돌린다.
  const fullBack = dist * cp;
  const fullUp = dist * sp + CAMERA_LIFT;
  let limit = 1;
  for (let i = PROBES; i >= 1; i--) {
    const f = i / PROBES;
    const gx = tx + sy * fullBack * f;
    const gz = tz + cy * fullBack * f;
    if (ty + fullUp * f < heightAt(layout, gx, gz) + PROBE_MARGIN) limit = (i - 1) / PROBES;
  }
  if (limit < REACH_MIN) limit = REACH_MIN;
  let reach = cam.reach > 0 ? cam.reach : 1;
  if (limit < reach) reach = limit;
  else reach = dt === undefined ? limit : Math.min(limit, reach + (RESTORE_SPEED * dt) / dist);
  cam.reach = reach;
  const back = fullBack * reach;
  const x = tx + sy * back;
  const z = tz + cy * back;
  let y = ty + fullUp * reach;
  const minY = heightAt(layout, x, z) + GROUND_MARGIN;
  if (y < minY) y = minY;
  // 낙하 착지 눌림: 0.15초 동안 카메라가 내려갔다 돌아온다
  if (cam.dipT > 0) {
    y -= DIP_DEPTH * Math.sin((Math.PI * (LAND_DIP_TIME - cam.dipT)) / LAND_DIP_TIME);
    if (dt !== undefined) cam.dipT = cam.dipT > dt ? cam.dipT - dt : 0;
  }

  // 자동 기울임: 세로로 시점을 끈 직후에는 멈춘다
  if (cam.manualT > 0) {
    if (dt !== undefined) cam.manualT -= dt;
  } else if (cam.autoLook === false) {
    cam.autoTilt = 0;
  } else {
    const want = autoTiltWant(layout, px, pz, -sy, -cy, x, y, z);
    const cur = cam.autoTilt || 0;
    if (dt === undefined) cam.autoTilt = want;
    else {
      const step = AUTO_RATE * dt;
      cam.autoTilt = want > cur + step ? cur + step : want < cur - step ? cur - step : want;
    }
  }
  // 시선: 플레이어 위 TARGET_HEIGHT + LOOK_LIFT를 향하되 음수 pitch와 자동 기울임만큼 위로 든다
  const gy = ty + LOOK_LIFT;
  let dx = tx - x;
  let dy = gy - y;
  let dz = tz - z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  const hl = Math.sqrt(dx * dx + dz * dz) || 1;
  let tilt = (cam.autoTilt || 0) + (cam.pitch < 0 ? -cam.pitch : 0);
  const tiltMax = (cam.halfFovV > 0 ? cam.halfFovV : 0.52) - TILT_MARGIN;
  if (tilt > tiltMax) tilt = tiltMax;
  const el = Math.atan2(dy, hl) + tilt;
  const ce = Math.cos(el);
  dx = (dx / hl) * ce;
  dz = (dz / hl) * ce;
  dy = Math.sin(el);
  out.x = x;
  out.y = y;
  out.z = z;
  out.fx = dx;
  out.fy = dy;
  out.fz = dz;
  out.tx = x + dx * len;
  out.ty = y + dy * len;
  out.tz = z + dz * len;
  return out;
  // @endhot
}
