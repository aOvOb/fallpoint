// 임시 진입점. 뼈대 확인용이며 실제 진입점이 들어오면 교체한다.
const errors = [];
let frames = 0;

window.addEventListener('error', (e) => { errors.push(String(e.message)); });
window.addEventListener('unhandledrejection', (e) => { errors.push(String(e.reason)); });

function tick() {
  frames += 1;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

window.__fp = {
  report() {
    return { frames, simTime: 0, calls: 0, depth: 0, geometries: 0, errors: errors.slice() };
  },
};
