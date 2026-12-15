// 앱 설치와 서비스 워커. 브라우저 전용 모듈.
// 설치 안내는 세 가지다. 'prompt'는 브라우저가 설치 창을 열 수 있는 때, 'ios'는 iPhone과 iPad의 Safari에서 공유 버튼으로 직접 추가해야 하는 때, 'hidden'은 이미 설치했거나 설치할 수 없는 때다.
let deferred = null;
let installed = false;
const listeners = new Set();

function emit() {
  for (const cb of Array.from(listeners)) cb(installState());
}

export function isStandalone() {
  try {
    if (window.navigator.standalone === true) return true;
    if (!window.matchMedia) return false;
    return window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches;
  } catch (e) {
    return false;
  }
}

export function isIosSafari() {
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!ios) return false;
  return /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram|Line\//.test(ua);
}

export function installState() {
  if (installed || isStandalone()) return 'hidden';
  if (deferred) return 'prompt';
  if (isIosSafari()) return 'ios';
  return 'hidden';
}

// beforeinstallprompt는 일찍 올 수 있으므로 앱이 시작할 때 바로 부른다.
export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    emit();
  });
}

export function onInstallChange(cb) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

// 브라우저 설치 창을 연다. 열었으면 true.
export async function promptInstall() {
  if (!deferred) return false;
  const d = deferred;
  deferred = null;
  try {
    d.prompt();
    await d.userChoice;
  } catch (e) { /* 무시 */ }
  emit();
  return true;
}

export const IOS_GUIDE = '아래 순서로 설치합니다.\n1. 화면의 공유 버튼을 누릅니다.\n2. "홈 화면에 추가"를 고릅니다.';

// 서비스 워커 등록. 실패해도(아티팩트 같은 제한된 환경 포함) 조용히 넘어간다.
// 개발 서버(localhost)에서는 옛 파일이 남지 않도록 force가 참일 때만 등록한다.
export function registerSw(force) {
  try {
    if (!('serviceWorker' in navigator)) return;
    const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (local ? !force : location.protocol !== 'https:') return;
    const p = navigator.serviceWorker.register('sw.js');
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* 무시 */ }
}
