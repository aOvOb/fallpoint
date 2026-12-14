// icons/*.svg를 PNG로 그린다. 헤드리스 Chrome 1개만 쓴다. 사용: node tools/make_icons.mjs
// 만드는 것: 파비콘 32, 홈 화면 아이콘 192와 512, apple-touch-icon 180, maskable 192와 512
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// [원본 svg, 크기, 파일 이름]. 둥근 모서리 원본은 투명 배경, maskable과 apple-touch는 꽉 찬 배경이다.
const JOBS = [
  ['icon.svg', 32, 'favicon-32.png'],
  ['icon.svg', 192, 'icon-192.png'],
  ['icon.svg', 512, 'icon-512.png'],
  ['icon-maskable.svg', 180, 'apple-touch-icon.png'],
  ['icon-maskable.svg', 192, 'icon-maskable-192.png'],
  ['icon-maskable.svg', 512, 'icon-maskable-512.png'],
];

function connectCdp(wsUrl) {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(wsUrl);
    const waiting = new Map();
    let id = 0;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      const w = msg.id !== undefined ? waiting.get(msg.id) : null;
      if (!w) return;
      waiting.delete(msg.id);
      if (msg.error) w.fail(new Error(msg.error.message)); else w.ok(msg.result);
    });
    ws.addEventListener('error', () => fail(new Error('CDP 연결 실패')));
    ws.addEventListener('close', (ev) => {
      const error = new Error('CDP 연결 종료: ' + ev.code + ' ' + ev.reason);
      fail(error);
      for (const w of waiting.values()) w.fail(error);
      waiting.clear();
    });
    ws.addEventListener('open', () => ok({
      send(method, params = {}) {
        return new Promise((res, rej) => {
          const n = ++id;
          const timer = setTimeout(() => {
            waiting.delete(n);
            rej(new Error('CDP 응답 시간 초과: ' + method));
          }, 8000);
          waiting.set(n, {
            ok(value) { clearTimeout(timer); res(value); },
            fail(error) { clearTimeout(timer); rej(error); },
          });
          ws.send(JSON.stringify({ id: n, method, params }));
        });
      },
      close() { try { ws.close(); } catch { /* 무시 */ } },
    }));
  });
}

const userDir = await mkdtemp(join(tmpdir(), 'fallpoint-smoke-icons-'));
const args = ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${userDir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--window-size=600,600'];
if (process.env.FALLPOINT_ICONS_NO_SANDBOX === '1') args.push('--no-sandbox');
const child = spawn(CHROME, [...args, 'about:blank'], { stdio: 'ignore', windowsHide: true });
const kill = () => {
  if (!child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGKILL');
};
process.on('exit', kill);
let control;
let cdp;
try {
  let portText = null;
  for (let i = 0; i < 200 && !portText; i++) { try { portText = await readFile(join(userDir, 'DevToolsActivePort'), 'utf8'); } catch { await sleep(100); } }
  if (!portText) throw new Error('Chrome이 뜨지 않음');
  const port = Number(portText.split('\n')[0]);
  const browser = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  control = await connectCdp(browser.webSocketDebuggerUrl);
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch { /* 재시도 */ }
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('Chrome 페이지를 찾지 못함');
  cdp = await connectCdp(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  for (const [src, size, out] of JOBS) {
    const svg = (await readFile(join(ROOT, 'icons', src), 'utf8')).replace(/^<\?xml[^>]*>\s*/, '');
    const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`;
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    await cdp.send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) });
    await sleep(400);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
    await writeFile(join(ROOT, 'icons', out), Buffer.from(shot.data, 'base64'));
    console.log(`icons/${out} ${size}x${size}`);
  }
} finally {
  cdp?.close();
  if (control) {
    await control.send('Browser.close').catch(() => {});
    control.close();
  }
  kill();
  process.off('exit', kill);
  await sleep(300);
  await rm(userDir, { recursive: true, force: true }).catch(() => {});
}
process.exit(0);
