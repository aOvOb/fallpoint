// 정적 파일 서버. Node 내장 모듈(node:http, node:fs/promises, node:path, node:url)만 쓴다.
import { createServer } from 'node:http';
import { stat, readFile } from 'node:fs/promises';
import { join, resolve, sep, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

// URL 경로를 ROOT 안의 파일 경로로 바꾼다. ".." 세그먼트나 ROOT 밖 경로는 null을 돌려준다.
function resolvePath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.split(/[\/]/).includes('..')) return null;
  const full = resolve(ROOT, '.' + decoded);
  if (full !== ROOT && !full.startsWith(ROOT + sep)) return null;
  return full;
}

async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  const { pathname } = new URL(req.url, 'http://localhost');
  let file = resolvePath(pathname);
  if (!file) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  let st = await stat(file).catch(() => null);
  if (st?.isDirectory()) {
    file = join(file, 'index.html');
    st = await stat(file).catch(() => null);
  }
  if (!st?.isFile()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-store' });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(await readFile(file));
}

// 서버를 띄우고 실제 포트와 종료 함수를 돌려준다. host는 127.0.0.1로 고정한다.
// opts.relay가 참이면 같은 포트의 /mp/ws에 협동 중계 서버(server/relay.mjs)를 붙인다(멀티플레이 설계 5장 3단계).
export async function startServer(port = 8123, opts = {}) {
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  let relay = null;
  if (opts.relay) {
    const { createRelay } = await import('../server/relay.mjs');
    relay = createRelay({ server, tickHz: opts.tickHz });
  }
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => {
      const { port: actual } = server.address();
      ok({
        port: actual,
        close: () => new Promise((done) => {
          if (relay) relay.close();
          server.close(() => done());
          server.closeAllConnections();
        }),
      });
    });
  });
}

// 직접 실행한 경우: node tools/serve.mjs --port 8123 [--relay]
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const i = process.argv.indexOf('--port');
  const port = i >= 0 ? Number(process.argv[i + 1]) : 8123;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('--port 값이 올바르지 않다');
    process.exit(1);
  }
  const withRelay = process.argv.includes('--relay');
  const server = await startServer(port, { relay: withRelay });
  console.log(`http://127.0.0.1:${server.port}${withRelay ? ' (협동 중계 /mp/ws 포함)' : ''}`);
}
