import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSave } from '../src/save.js';
import { ACCOUNT_KEY, BACKUP_KEY, SAVE_GEN, createAccount, decideSync, isPristine, mergeChars, progressOf, saveGenOf } from '../src/account.js';

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, v); return true; },
    removeItem: (k) => { m.delete(k); },
  };
}

function played(tier, runs) {
  const s = createDefaultSave();
  s.unlockedTier = tier;
  s.stats.runs = runs;
  return s;
}

// 서버 대역. 라우트 규칙은 server/fallpoint_api.py를 따른다.
function fakeServer(over = {}) {
  const srv = { session: true, health: { ok: true, version: '1', login: true }, saved: null, version: 0, calls: [], down: false, noApi: false, ...over };
  const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, text: async () => (data === undefined ? '' : JSON.stringify(data)) });
  srv.fetch = async (url, init) => {
    srv.calls.push(init.method + ' ' + url);
    if (srv.down) throw new Error('net');
    if (srv.noApi) return { ok: false, status: 404, text: async () => '<html>Not Found</html>' };
    if (url === '/api/health') return reply(200, srv.health);
    if (!srv.session) return reply(401, { error: 'no_session' });
    if (url === '/api/me' && init.method === 'GET') return reply(200, { user: { id: 7, createdAt: 1 }, hasSave: !!srv.saved, saveVersion: srv.version });
    if (url === '/api/me/save' && init.method === 'GET') {
      return srv.saved ? reply(200, { version: srv.version, updatedAt: srv.updatedAt, save: srv.saved }) : reply(404, { error: 'no_save' });
    }
    if (url === '/api/me/save' && init.method === 'PUT') {
      const b = JSON.parse(init.body);
      if (b.baseVersion !== srv.version) return reply(409, { error: 'conflict', version: srv.version });
      srv.version++; srv.saved = b.save; srv.updatedAt = b.updatedAt;
      return reply(200, { version: srv.version, updatedAt: b.updatedAt });
    }
    if (url === '/api/auth/logout') { srv.session = false; return reply(200, { ok: true }); }
    if (url === '/api/me' && init.method === 'DELETE') { srv.session = false; srv.saved = null; srv.version = 0; return reply(200, { ok: true }); }
    return reply(404, { error: 'not_found' });
  };
  return srv;
}

function make(srv, save, extra = {}) {
  const storage = extra.storage || memStorage();
  const loc = { search: '', pathname: '/', hash: '', href: '' };
  const log = { applied: 0, changes: 0 };
  const acc = createAccount({
    save, storage, fetchFn: srv.fetch, location: loc, now: () => extra.t || 1000,
    isBusy: () => !!extra.busy, onApplied: () => { log.applied++; }, onChange: () => { log.changes++; },
  });
  return { acc, storage, loc, log };
}

test('진행도: 등급, 심층 깊이 합, 원정 횟수 순으로 크다', () => {
  assert.ok(progressOf(played(2, 0)) > progressOf(played(1, 999)));
  const a = played(1, 5); a.infinite = { 1: { bestDepth: 4 }, 2: { bestDepth: 3 } };
  assert.ok(progressOf(a) > progressOf(played(1, 900)));
  assert.equal(isPristine(createDefaultSave()), true);
  assert.equal(isPristine(played(1, 1)), false);
});

test('충돌 규칙: 서버가 비어 있으면 올리되 새 게임 그대로면 올리지 않는다', () => {
  const m = { baseVersion: 0, localUpdatedAt: 0, dirty: false };
  assert.equal(decideSync(null, m, played(1, 3)).action, 'upload');
  assert.equal(decideSync(null, m, createDefaultSave()).action, 'none');
});

test('충돌 규칙: 처음 만남은 진행도가 큰 쪽, 같으면 서버, 진 쪽은 백업', () => {
  const m = { baseVersion: 0, localUpdatedAt: 0, dirty: true };
  const server = (s) => ({ version: 4, updatedAt: 10, save: s });
  assert.deepEqual(decideSync(server(played(1, 2)), m, played(3, 0)), { action: 'upload', base: 4, backup: 'server' });
  assert.deepEqual(decideSync(server(played(3, 0)), m, played(1, 2)), { action: 'download', base: 4, backup: 'local' });
  assert.equal(decideSync(server(played(2, 5)), m, played(2, 5)).action, 'download');
  assert.deepEqual(decideSync(server(played(3, 0)), m, createDefaultSave()), { action: 'download', base: 4, backup: null });
});

test('충돌 규칙: 이미 맞춘 기기는 변경 여부와 최근 updatedAt으로 정한다', () => {
  const s = (v, at) => ({ version: v, updatedAt: at, save: played(1, 1) });
  assert.equal(decideSync(s(3, 5), { baseVersion: 3, localUpdatedAt: 9, dirty: false }, played(1, 1)).action, 'none');
  assert.equal(decideSync(s(3, 5), { baseVersion: 3, localUpdatedAt: 9, dirty: true }, played(1, 1)).action, 'upload');
  assert.deepEqual(decideSync(s(4, 5), { baseVersion: 3, localUpdatedAt: 9, dirty: false }, played(1, 1)), { action: 'download', base: 4, backup: null });
  assert.deepEqual(decideSync(s(4, 5), { baseVersion: 3, localUpdatedAt: 9, dirty: true }, played(1, 1)), { action: 'upload', base: 4, backup: 'server' });
  assert.deepEqual(decideSync(s(4, 50), { baseVersion: 3, localUpdatedAt: 9, dirty: true }, played(1, 1)), { action: 'download', base: 4, backup: 'local' });
  assert.equal(decideSync(s(4, 9), { baseVersion: 3, localUpdatedAt: 9, dirty: true }, played(1, 1)).action, 'download');
  // 서버가 초기화되어 version이 base보다 작으면 처음 만남으로 본다
  assert.equal(decideSync(s(1, 5), { baseVersion: 6, localUpdatedAt: 9, dirty: false }, createDefaultSave()).action, 'download');
});

test('/api가 없으면(404 HTML) unavailable이고 UI를 숨긴다', async () => {
  const { acc } = make(fakeServer({ noApi: true }), createDefaultSave());
  await acc.init();
  assert.equal(acc.status, 'unavailable');
  assert.equal(acc.visible(), false);
});

test('서버에 닿지 않으면 offline이고 조용히 게스트로 돈다', async () => {
  const srv = fakeServer({ down: true });
  const { acc, loc } = make(srv, createDefaultSave());
  await acc.init();
  assert.equal(acc.status, 'offline');
  assert.equal(acc.login(), false);
  assert.equal(loc.href, '');
  acc.onSaved();
  await acc.flush();
  assert.equal(srv.calls.filter((c) => c.startsWith('PUT')).length, 0);
});

test('세션이 없으면 guest이고 로그인 버튼은 /api/auth/start로 이동한다', async () => {
  const { acc, loc } = make(fakeServer({ session: false }), createDefaultSave());
  await acc.init();
  assert.equal(acc.status, 'guest');
  assert.equal(acc.visible(), true);
  assert.equal(acc.login(), true);
  assert.equal(loc.href, '/api/auth/start');
});

test('판이 진행 중이면 로그인 이동을 막는다', async () => {
  const { acc, loc } = make(fakeServer({ session: false }), createDefaultSave(), { busy: true });
  await acc.init();
  assert.equal(acc.login(), false);
  assert.equal(loc.href, '');
});

test('서버가 로그인을 아직 열지 않았으면 이동하지 않고 안내만 남긴다', async () => {
  const { acc, loc } = make(fakeServer({ session: false, health: { ok: true, login: false } }), createDefaultSave());
  await acc.init();
  assert.equal(acc.login(), false);
  assert.equal(loc.href, '');
  assert.match(acc.takeNotice(), /준비 중/);
  assert.equal(acc.takeNotice(), '');
});

test('돌아온 주소의 login=fail&r=unavailable을 안내로 바꾸고 주소에서 지운다', async () => {
  const srv = fakeServer({ session: false });
  const storage = memStorage();
  const loc = { search: '?login=fail&r=unavailable&x=1', pathname: '/', hash: '', href: '' };
  const acc = createAccount({ save: createDefaultSave(), storage, fetchFn: srv.fetch, location: loc });
  let replaced = null;
  globalThis.history = { replaceState: (a, b, url) => { replaced = url; } };
  await acc.init();
  delete globalThis.history;
  assert.equal(replaced, '/?x=1');
  assert.match(acc.takeNotice(), /준비 중/);
});

test('로그인 직후 서버가 비어 있으면 이 기기 저장을 올린다', async () => {
  const srv = fakeServer();
  const save = played(2, 4);
  const { acc, storage } = make(srv, save);
  await acc.init();
  assert.equal(acc.status, 'online');
  assert.equal(srv.version, 1);
  assert.equal(srv.saved.unlockedTier, 2);
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_KEY)).baseVersion, 1);
});

test('처음 만났을 때 서버가 더 진행됐으면 내려받고 기기 저장은 백업에 남긴다', async () => {
  const srv = fakeServer({ saved: played(4, 0), version: 3, updatedAt: 50 });
  const save = played(1, 9);
  const { acc, storage, log } = make(srv, save);
  await acc.init();
  assert.equal(save.unlockedTier, 4);
  assert.equal(log.applied, 1);
  assert.equal(JSON.parse(storage.getItem(BACKUP_KEY)).stats.runs, 9);
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_KEY)).baseVersion, 3);
  assert.equal(srv.calls.filter((c) => c.startsWith('PUT')).length, 0);
});

test('판 진행 중에는 내려받은 저장을 미루고, 끝나면 적용한다', async () => {
  const srv = fakeServer({ saved: played(4, 0), version: 3, updatedAt: 50 });
  const save = played(1, 9);
  const state = { busy: true };
  const storage = memStorage();
  const acc = createAccount({ save, storage, fetchFn: srv.fetch, location: { search: '', pathname: '/', hash: '' }, isBusy: () => state.busy });
  await acc.init();
  assert.equal(save.unlockedTier, 1);
  state.busy = false;
  acc.applyPending();
  assert.equal(save.unlockedTier, 4);
});

test('저장이 바뀌면 디바운스 뒤 올리고, 같은 version을 기준으로 이어 올린다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const srv = fakeServer({ saved: createDefaultSave(), version: 1, updatedAt: 1 });
  const save = createDefaultSave();
  const storage = memStorage();
  storage.setItem(ACCOUNT_KEY, JSON.stringify({ uid: 7, baseVersion: 1, localUpdatedAt: 1, dirty: false }));
  const acc2 = make(srv, save, { storage }).acc;
  await acc2.init();
  assert.equal(srv.version, 1);
  save.gold = 99;
  acc2.onSaved();
  acc2.onSaved();
  t.mock.timers.tick(4999);
  assert.equal(srv.version, 1);
  t.mock.timers.tick(1);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(srv.version, 2);
  assert.equal(srv.saved.gold, 99);
});

test('다른 기기가 먼저 올렸다면(409) 다시 읽고 규칙대로 정한다', async () => {
  const srv = fakeServer({ saved: createDefaultSave(), version: 1, updatedAt: 1 });
  const save = played(2, 1);
  const storage = memStorage();
  storage.setItem(ACCOUNT_KEY, JSON.stringify({ uid: 7, baseVersion: 1, localUpdatedAt: 500, dirty: true }));
  // 첫 GET 뒤 PUT 전에 다른 기기가 version 2를 올린다
  const orig = srv.fetch;
  let first = true;
  srv.fetch = async (url, init) => {
    const r = await orig(url, init);
    if (first && url === '/api/me/save' && init.method === 'GET') { first = false; srv.version = 2; srv.updatedAt = 100; srv.saved = played(1, 0); }
    return r;
  };
  const acc2 = createAccount({ save, storage, fetchFn: srv.fetch, location: { search: '', pathname: '/', hash: '' }, now: () => 500 });
  await acc2.init();
  // 다시 읽은 서버(version 2, updatedAt 100)보다 기기(500)가 최근이라 기기 판이 이긴다
  assert.equal(srv.version, 3);
  assert.equal(srv.saved.unlockedTier, 2);
});

test('로그아웃은 게스트로 돌리고 이 기기 저장은 지우지 않는다', async () => {
  const srv = fakeServer({ saved: played(2, 0), version: 1, updatedAt: 1 });
  const save = played(2, 0);
  const { acc } = make(srv, save);
  await acc.init();
  const r = await acc.logout();
  assert.equal(r.ok, true);
  assert.equal(acc.status, 'guest');
  assert.equal(save.unlockedTier, 2);
});

test('계정 삭제는 서버 저장을 지우고 게스트로 돌린다', async () => {
  const srv = fakeServer({ saved: played(2, 0), version: 1, updatedAt: 1 });
  const { acc } = make(srv, played(2, 0));
  await acc.init();
  const r = await acc.deleteAccount();
  assert.equal(r.ok, true);
  assert.equal(srv.saved, null);
  assert.equal(acc.status, 'guest');
});

test('오프라인이면 로그아웃과 삭제는 실패 문구를 돌려준다', async () => {
  const srv = fakeServer({ saved: played(2, 0), version: 1, updatedAt: 1 });
  const { acc } = make(srv, played(2, 0));
  await acc.init();
  srv.down = true;
  assert.equal((await acc.logout()).ok, false);
  assert.equal((await acc.deleteAccount()).ok, false);
  assert.equal(acc.status, 'online');
});

test('mergeChars: 해금과 본 연출은 합집합, 세는 값은 큰 쪽, 고른 인양사는 이기는 쪽', () => {
  const win = createDefaultSave();
  const lose = createDefaultSave();
  win.chars.unlocked.push('noeul');
  win.chars.selected = 'noeul';
  win.chars.tally = { bossKills: 2, lookouts: 5, seals: 0 };
  lose.chars.unlocked.push('garam');
  lose.chars.seen.push('garam');
  lose.chars.tally = { bossKills: 4, lookouts: 1, seals: 3 };
  mergeChars(win, lose);
  assert.deepEqual(win.chars.unlocked, ['haram', 'noeul', 'garam']);
  assert.deepEqual(win.chars.seen, ['haram', 'garam']);
  assert.deepEqual(win.chars.tally, { bossKills: 4, lookouts: 5, seals: 3 });
  assert.equal(win.chars.selected, 'noeul');
  const again = JSON.stringify(win.chars);
  mergeChars(win, lose);
  assert.equal(JSON.stringify(win.chars), again);
});

test('저장 세대: 서버 저장이 이 앱보다 새 세대면 받지도 올리지도 않는다(stale)', () => {
  const newer = (s) => ({ version: 4, updatedAt: 5, save: { ...s, gen: SAVE_GEN + 1 } });
  const m = { baseVersion: 3, localUpdatedAt: 9, dirty: true };
  assert.deepEqual(decideSync(newer(played(1, 1)), m, played(2, 2)), { action: 'stale', base: 4, backup: null });
  assert.equal(decideSync(newer(played(1, 1)), { baseVersion: 0, localUpdatedAt: 0, dirty: false }, createDefaultSave()).action, 'stale');
  // 같은 세대, 세대가 없는 옛 저장은 전과 같다
  assert.equal(decideSync({ version: 4, updatedAt: 5, save: { ...played(1, 1), gen: SAVE_GEN } }, m, played(2, 2)).action, 'upload');
  assert.equal(decideSync({ version: 4, updatedAt: 5, save: played(1, 1) }, m, played(2, 2)).action, 'upload');
  // 앱 세대를 올리면 그 저장을 받아들인다
  assert.equal(decideSync(newer(played(1, 1)), m, played(2, 2), SAVE_GEN + 1).action, 'upload');
  assert.equal(saveGenOf({ gen: 2 }), 2);
  assert.equal(saveGenOf({ gen: 'x' }), 0);
  assert.equal(saveGenOf(null), 0);
});

test('저장 세대: 올린 저장에는 gen이 붙고, 더 새 세대 서버 저장은 덮어쓰지 않고 새로 고침을 안내한다', async () => {
  const srv = fakeServer();
  const save = played(2, 4);
  const { acc } = make(srv, save);
  await acc.init();
  assert.equal(srv.saved.gen, SAVE_GEN);
  assert.equal(save.gen, undefined);   // 기기 저장 자체에는 붙이지 않는다

  const srv2 = fakeServer({ saved: { ...played(1, 0), gen: SAVE_GEN + 1 }, version: 3, updatedAt: 50 });
  const save2 = played(3, 9);
  const { acc: acc2, storage, log } = make(srv2, save2);
  await acc2.init();
  assert.equal(acc2.stale, true);
  assert.match(acc2.takeNotice(), /새로 고침/);
  assert.equal(srv2.calls.filter((c) => c.startsWith('PUT')).length, 0);
  assert.equal(srv2.saved.gen, SAVE_GEN + 1);
  assert.equal(log.applied, 0);
  assert.equal(save2.unlockedTier, 3);
  assert.equal(storage.getItem(BACKUP_KEY), null);
  // 저장이 바뀌어 다시 맞춰도 올리지 않는다
  await acc2.sync();
  assert.equal(srv2.calls.filter((c) => c.startsWith('PUT')).length, 0);
});
