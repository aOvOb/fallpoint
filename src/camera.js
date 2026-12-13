// 카메라 시점 계산. 순수 모듈. 설계 4.12.
import { CAMERA_DIST, CAMERA_PITCH_MIN_DEG, CAMERA_PITCH_MAX_DEG } from './constants.js';
import { DEG, clamp } from './mathx.js';
import { heightAt } from './terrain.js';

const LOOK_RAD_PER_PX = 0.005;
const TARGET_HEIGHT = 1.6;
const CAMERA_LIFT = 2.4;
const GROUND_MARGIN = 0.5;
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

export function cameraPose(cam, layout, px, py, pz, out) {
  // @hot
  const sy = Math.sin(cam.yaw);
  const cy = Math.cos(cam.yaw);
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const tx = px;
  const ty = py + TARGET_HEIGHT;
  const tz = pz;
  const back = CAMERA_DIST * cp;
  const x = tx + sy * back;
  const z = tz + cy * back;
  let y = ty + CAMERA_DIST * sp + CAMERA_LIFT;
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
