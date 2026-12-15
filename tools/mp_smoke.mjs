// 협동 두 창 시험(멀티플레이 설계 5장 3단계). 정적 서버에 중계 서버를 붙여 띄우고, 헤드리스 Chrome 2개(창마다 따로)로
// 한 창은 방을 만들고 한 창은 그 방에 들어가 봇으로 일반 원정을 끝까지 한다. 두 창의 턴별 상태 해시가 같은지 본다.
//   node tools/mp_smoke.mjs [--size 320x180] [--minutes 30] [--headed] [--gpu] [--n 2] [--ui] [--shots 경로접두사] [--extra 질의]
// Chrome은 이 도구가 띄운 것만 PID로 끈다. 일반 Chrome 창은 건드리지 않는다.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './serve.mjs';

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function argOf(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const size = argOf('--size', '320x180');
const minutes = Number(argOf('--minutes', '30'));
const headed = process.argv.includes('--headed');
const gpu = process.argv.includes('--gpu');   // 헤드리스에서도 GPU로 그린다(swiftshader보다 fps가 높다. 윈도에서 d3d11)
const shots = argOf('--shots', '');
const extra = argOf('--extra', '');
const nWin = Math.max(2, Math.min(4, Number(argOf('--n', '2'))));
const ui = process.argv.includes('--ui');   // 대기실과 결과 화면을 버튼 누르기로 진행한다(화면만으로 되는지 확인). 캐릭터는 봇이 움직인다

const pids = [];
function killAll() {
  for (const pid of pids.splice(0)) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else { try { process.kill(pid, 'SIGKILL'); } catch { /* 이미 끝남 */ } }
  }
}
process.on('exit', killAll);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.once(sig, () => { killAll(); process.exit(1); });

async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`${what} 대기 시간 초과`);
    await sleep(200);
  }
}

function connectCdp(wsUrl, onEvent) {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(wsUrl);
    const waiting = new Map();
    let id = 0;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id !== undefined) {
        const w = waiting.get(msg.id);
        if (!w) return;
        waiting.delete(msg.id);
        if (msg.error) w.fail(new Error(msg.error.message)); else w.ok(msg.result);
      } else onEvent(msg.method, msg.params);
    });
    ws.addEventListener('error', () => fail(new Error('CDP 연결 실패')));
    ws.addEventListener('open', () => ok({
      send(method, params = {}) {
        return new Promise((res, rej) => {
          const n = ++id;
          waiting.set(n, { ok: res, fail: rej });
          ws.send(JSON.stringify({ id: n, method, params }));
        });
      },
      close() { try { ws.close(); } catch { /* 무시 */ } },
    }));
  });
}

async function openChrome(tag) {
  const [w, h] = size.split('x').map(Number);
  const userDir = await mkdtemp(join(tmpdir(), 'fallpoint-smoke-mp' + tag + '-'));
  const args = [
    ...(headed ? [] : ['--headless=new']),
    '--remote-debugging-port=0', `--user-data-dir=${userDir}`, '--no-first-run', '--no-default-browser-check',
    ...(gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), `--window-size=${w},${h}`,
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    'about:blank',
  ];
  const child = spawn(process.env.CHROME_PATH || DEFAULT_CHROME, args, { stdio: 'ignore', windowsHide: true });
  pids.push(child.pid);
  const portText = await waitFor(async () => { try { return await readFile(join(userDir, 'DevToolsActivePort'), 'utf8'); } catch { return null; } }, 20000, 'DevToolsActivePort');
  const dport = Number(portText.split('\n')[0]);
  const target = await waitFor(async () => {
    try { return (await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json()).find((t) => t.type === 'page' && t.webSocketDebuggerUrl); } catch { return null; }
  }, 20000, '페이지 대상');
  const errors = [];
  const cdp = await connectCdp(target.webSocketDebuggerUrl, (method, p) => {
    if (method === 'Runtime.exceptionThrown') errors.push(`예외: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
    else if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) errors.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  const evalJs = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.value;
  return { cdp, errors, evalJs, pid: child.pid };
}

const HAS_BTN = (t, enabled) => `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.offsetParent !== null); return !!b${enabled ? ' && !b.disabled' : ''}; })()`;
const CLICK = (t) => `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.offsetParent !== null); if (b) b.click(); return !!b; })()`;
async function shot(w, name) {
  if (!shots) return;
  const png = await w.cdp.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${shots}-${name}.png`, Buffer.from(png.data, 'base64'));
}

async function main() {
  const server = await startServer(0, { relay: true });
  const base = `http://127.0.0.1:${server.port}/index.html?mp=1&autoplay=1&fx=low${extra ? '&' + extra : ''}`;
  const t0 = Date.now();
  const wins = [];
  try {
    const a = await openChrome('a');
    wins.push(a);
    let code;
    if (ui) {
      await a.cdp.send('Page.navigate', { url: `${base}&mpui=1&room=new&slot=1` });
      await waitFor(() => a.evalJs(HAS_BTN('방 만들기')), 30000, '함께하기 첫 화면');
      await a.evalJs(`document.querySelector('.fpl-input').value = '방장'`);
      await shot(a, 'lobby-entry');
      await a.evalJs(CLICK('방 만들기'));
      code = await waitFor(() => a.evalJs(`(document.querySelector('.fpl-big') || {}).textContent`), 30000, '방 코드');
      const link = await a.evalJs(`location.origin + location.pathname + '?mp=1&room=' + document.querySelector('.fpl-big').textContent`);
      console.log(`방 ${code} 초대 링크 ${link}`);
      for (let i = 1; i < nWin; i++) {
        const b = await openChrome(String.fromCharCode(97 + i));
        wins.push(b);
        // 초대 링크로 연다(시험용 질의만 덧붙인다)
        await b.cdp.send('Page.navigate', { url: `${link}&autoplay=1&fx=low&mpui=1&slot=${i + 1}${extra ? '&' + extra : ''}` });
        await waitFor(() => b.evalJs(HAS_BTN('들어가기')), 30000, '초대 링크 첫 화면');
        if (i === 1) await shot(b, 'lobby-invite');
        await b.evalJs(`document.querySelector('.fpl-input').value = '동료${i}'`);
        await b.evalJs(CLICK('들어가기'));
        await waitFor(() => b.evalJs(HAS_BTN('준비')), 30000, '대기실');
        await b.evalJs(CLICK('준비'));
      }
      await waitFor(() => a.evalJs(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '출격'); return b && !b.disabled; })()`), 30000, '모두 준비');
      await shot(a, 'lobby-room');
      await a.evalJs(CLICK('출격'));
    } else {
      await a.cdp.send('Page.navigate', { url: `${base}&room=new&mpn=${nWin}&slot=1&nick=A` });
      code = await waitFor(() => a.evalJs('window.__fp && window.__fp.room'), 30000, '방 코드');
      console.log(`방 ${code}`);
      for (let i = 1; i < nWin; i++) {
        const b = await openChrome(String.fromCharCode(97 + i));
        wins.push(b);
        await b.cdp.send('Page.navigate', { url: `${base}&room=${code}&slot=${i + 1}&nick=${String.fromCharCode(65 + i)}` });
      }
    }
    const report = (w) => w.evalJs('JSON.stringify(window.__fp && window.__fp.report())').then((s) => (s ? JSON.parse(s) : null));
    let last = [];
    let shotN = 0;
    let maxCalls = 0;
    let resultShot = false;
    let endShot = false;
    const end = t0 + minutes * 60000;
    for (;;) {
      await sleep(5000);
      last = await Promise.all(wins.map(report));
      const line = last.map((r, i) => r ? `${i}: ${r.state} 깊이${r.depth} 턴${r.mp?.turn} 지연${r.mp?.delay} 멈춤${r.mp?.stalls} fps${r.fps} 끝${r.mp?.ended}` : `${i}: -`).join(' | ');
      console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${line}`);
      if (shots && shotN < 2 && last.every((r) => r && r.mp && r.mp.turn > 900 + shotN * 9000)) {
        for (let i = 0; i < wins.length; i++) await shot(wins[i], `run${shotN}-${i}`);
        shotN++;
      }
      maxCalls = Math.max(maxCalls, ...last.map((r) => (r && r.state === 'coop' ? r.calls : 0)));
      // 결과 화면: 버튼으로 계속한다(처음 한 번은 찍는다)
      if (ui) {
        for (let i = 0; i < wins.length; i++) {
          if (await wins[i].evalJs(HAS_BTN('계속', true))) {
            if (!resultShot) { resultShot = true; await shot(wins[i], 'result'); }
            await wins[i].evalJs(CLICK('계속'));
          }
        }
      }
      if (last.every((r) => r && r.state === 'run_end') && !endShot) { endShot = true; await shot(wins[0], 'end'); }
      if (last.every((r) => r && (r.state === 'run_end' || (r.mp && r.mp.ended)))) break;
      if (Date.now() > end) break;
    }
    const hashes = await Promise.all(wins.map((w) => w.evalJs('JSON.stringify(window.__fp.mpHashes())').then((s) => JSON.parse(s || '{}'))));
    let compared = 0;
    let first = -1;
    for (const k of Object.keys(hashes[0])) {
      for (let i = 1; i < hashes.length; i++) {
        if (!(k in hashes[i])) continue;
        compared++;
        if (hashes[i][k] !== hashes[0][k] && (first < 0 || Number(k) < first)) first = Number(k);
      }
    }
    const errors = wins.map((w) => w.errors);
    const ok = first < 0 && compared > 0 && errors.every((e) => e.length === 0) && last.every((r) => r && r.state === 'run_end');
    console.log(JSON.stringify({ ok, maxCalls, compared, firstMismatch: first, minutes: ((Date.now() - t0) / 60000).toFixed(1), reports: last, errors }));
    return ok ? 0 : 1;
  } finally {
    for (const w of wins) w.cdp.close();
    killAll();
    await server.close();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e); killAll(); process.exit(1); });
