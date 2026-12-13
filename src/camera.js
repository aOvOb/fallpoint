// 카메라 시점 계산. 순수 모듈. 설계 4.12.
import { CAMERA_DIST, CAMERA_PITCH_MIN_DEG, CAMERA_PITCH_MAX_DEG } from './constants.js';
import { DEG, clamp } from './mathx.js';
import { heightAt } from './terrain.js';

const LOOK_RAD_PER_PX = 0.005;
const TARGET_HEIGHT = 1.6;
const CAMERA_LIFT = 2.4;
const GROUND_MARGIN = 0.5;
const PROBES = 8;                 // 플레이어에서 카메라까지 선분을 훑는 표본 수(지형 설계 6.6)
const PROBE_MARGIN = 0.3;
const REACH_MIN = 0.1;            // 카메라가 플레이어 머리 속으로 들어가지 않게 하는 안전 하한(원래 거리 대비)
const RESTORE_SPEED = 12;         // 줄인 거리를 되돌리는 속도(m/s)
const PITCH_MIN = CAMERA_PITCH_MIN_DEG * DEG;
const PITCH_MAX = CAMERA_PITCH_MAX_DEG * DEG;

// 오른쪽으로 끌면 오른쪽을 본다(yaw 감소). 아래로 끌면 아래를 본다(카메라가 올라가 pitch 증가).
export function applyLook(cam, input) {
  // @hot
  const k = LOOK_RAD_PER_PX * input.sensitivity;
  cam.yaw -= input.lookDX * k;
  cam.pitch = clamp(cam.pitch + input.lookDY * k, PITCH_MIN, PITCH_MAX);
  input.lookDX = 0;
  input.lookDY = 0;
  // @endhot
}

// dt는 줄인 거리를 되돌리는 데 쓴다. 주지 않으면 한 번에 되돌린다.
export function cameraPose(cam, layout, px, py, pz, out, dt) {
  // @hot
  const sy = Math.sin(cam.yaw);
  const cy = Math.cos(cam.yaw);
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const tx = px;
  const ty = py + TARGET_HEIGHT;
  const tz = pz;
  // 지면에 묻히는 첫 표본 바로 앞 표본까지 거리를 줄인다(표본 간격 1/PROBES). 줄인 비율은 초당 RESTORE_SPEED m로 되돌린다.
  const fullBack = CAMERA_DIST * cp;
  const fullUp = CAMERA_DIST * sp + CAMERA_LIFT;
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
  else reach = dt === undefined ? limit : Math.min(limit, reach + (RESTORE_SPEED * dt) / CAMERA_DIST);
  cam.reach = reach;
  const back = fullBack * reach;
  const x = tx + sy * back;
  const z = tz + cy * back;
  let y = ty + fullUp * reach;
  const minY = heightAt(layout, x, z) + GROUND_MARGIN;
  if (y < minY) y = minY;
  let dx = tx - x;
  let dy = ty - y;
  let dz = tz - z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;
  out.x = x;
  out.y = y;
  out.z = z;
  out.fx = dx;
  out.fy = dy;
  out.fz = dz;
  out.tx = tx;
  out.ty = ty;
  out.tz = tz;
  return out;
  // @endhot
}
