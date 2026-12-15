// 계정: 구글 로그인 상태와 저장 동기화. 설계는 docs/ACCOUNT_DESIGN.md.
// 게스트가 기본이다. /api가 없거나(정적 파일만 있는 환경) 서버가 닿지 않으면 조용히 게스트로 동작한다.
// 구글 클라이언트 ID는 이 코드에 없다. 서버가 /api/auth/start 에서 처리한다.
import { createDefaultSave, validateSave, writeSave } from './save.js';
import { applyUnlocks } from './unlocks.js';
import { settleClassWeapons } from './wclass.js';

export const ACCOUNT_KEY = 'nakhajeom.account.v1';
export const BACKUP_KEY = 'nakhajeom.save.backup.v1';
export const UPLOAD_DEBOUNCE_MS = 5000;
export const UPLOAD_MAX_WAIT_MS = 30000;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_SYNC_ROUNDS = 3;
// 저장 세대. 이 앱이 올린 저장을 옛 앱이 읽으면 잃는 것이 생길 때(새 장비 id 등) 1 올린다.
// 올릴 때 저장 사본에 gen으로 붙인다. 서버 저장의 gen이 이 값보다 크면 덮어쓰지 않고 새로 고침을 안내한다
export const SAVE_GEN = 1;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// 진행도: 해금 등급이 가장 크게, 다음이 심층 낙하 최고 깊이의 합, 마지막이 원정 횟수.
export function progressOf(save) {
  let depth = 0;
  if (isObj(save.infinite)) {
    for (const k of Object.keys(save.infinite)) {
      const r = save.infinite[k];
      if (isObj(r) && typeof r.bestDepth === 'number') depth += r.bestDepth;
    }
  }
  const runs = isObj(save.stats) && typeof save.stats.runs === 'number' ? save.stats.runs : 0;
  const tier = typeof save.unlockedTier === 'number' ? save.unlockedTier : 1;
  return tier * 1000000 + depth * 1000 + runs;
}

// 인양사 해금 합치기(설계 CHARACTER_DESIGN 3.5). winner의 chars에 loser의 해금을 더한다. winner를 제자리에서 고친다.
// unlocked와 seen은 합집합, tally는 값마다 큰 쪽, selected는 winner의 것이다. 해금은 줄지 않는 값이라 합쳐도 안전하다.
export function mergeChars(winner, loser) {
  if (!isObj(winner.chars) || !isObj(loser.chars)) return winner;
  const w = winner.chars;
  const l = loser.chars;
  for (const key of ['unlocked', 'seen']) {
    if (!Array.isArray(l[key])) continue;
    for (let i = 0; i < l[key].length; i++) {
      if (w[key].indexOf(l[key][i]) < 0) w[key].push(l[key][i]);
    }
  }
  if (isObj(l.tally)) {
    for (const k of Object.keys(w.tally)) {
      if (typeof l.tally[k] === 'number' && l.tally[k] > w.tally[k]) w.tally[k] = l.tally[k];
    }
  }
  return winner;
}

// 새 게임 그대로인가(올릴 가치가 없는 저장인가)
export function isPristine(save) {
  return JSON.stringify(save) === JSON.stringify(createDefaultSave());
}

// 저장에 붙은 세대(없으면 0, SAVE_GEN 전의 앱이 올린 저장)
export function saveGenOf(raw) {
  return isObj(raw) && Number.isInteger(raw.gen) && raw.gen > 0 ? raw.gen : 0;
}

// 동기화 결정. 순수 함수다.
//   server: null 또는 { version, updatedAt, save }
//   meta: { baseVersion, localUpdatedAt, dirty }  (이 계정과 마지막으로 맞춘 기록. 처음이면 baseVersion 0)
//   local: 이 기기의 저장
//   gen: 이 앱의 저장 세대(기본 SAVE_GEN)
// 돌려주는 값: { action: 'none' | 'upload' | 'download' | 'stale', base, backup }
//   base: 올릴 때 보낼 baseVersion, backup: 지는 쪽을 백업 키에 남길지('local' | 'server' | null)
//   stale: 서버 저장이 이 앱보다 새 세대다. 받지도 올리지도 않는다(새로 고침 안내)
export function decideSync(server, meta, local, gen) {
  if (!server) {
    return { action: isPristine(local) ? 'none' : 'upload', base: 0, backup: null };
  }
  if (saveGenOf(server.save) > (gen === undefined ? SAVE_GEN : gen)) return { action: 'stale', base: server.version, backup: null };
  const firstMeeting = !(meta.baseVersion > 0) || server.version < meta.baseVersion;
  if (firstMeeting) {
    if (isPristine(local)) return { action: 'download', base: server.version, backup: null };
    const lp = progressOf(local);
    const sp = progressOf(validateSave(server.save));
    if (lp > sp) return { action: 'upload', base: server.version, backup: 'server' };
    return { action: 'download', base: server.version, backup: 'local' };
  }
  if (server.version === meta.baseVersion) {
    return { action: meta.dirty ? 'upload' : 'none', base: server.version, backup: null };
  }
  // 서버가 앞서 있다
  if (!meta.dirty) return { action: 'download', base: server.version, backup: null };
  if (meta.localUpdatedAt > server.updatedAt) return { action: 'upload', base: server.version, backup: 'server' };
  return { action: 'download', base: server.version, backup: 'local' };
}

function loadMeta(storage) {
  let m = null;
  try {
    m = JSON.parse(storage.getItem(ACCOUNT_KEY));
  } catch (e) {
    m = null;
  }
  const o = isObj(m) ? m : {};
  return {
    uid: Number.isInteger(o.uid) && o.uid > 0 ? o.uid : 0,
    baseVersion: Number.isInteger(o.baseVersion) && o.baseVersion > 0 ? o.baseVersion : 0,
    localUpdatedAt: typeof o.localUpdatedAt === 'number' && Number.isFinite(o.localUpdatedAt) ? o.localUpdatedAt : 0,
    dirty: o.dirty === true,
  };
}

// 요청 한 번. 항상 이행되고 { ok, status, data, netError } 를 돌려준다.
function makeRequest(fetchFn) {
  return async function request(method, path, body) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS) : 0;
    const init = { method, credentials: 'same-origin', cache: 'no-store' };
    if (ctl) init.signal = ctl.signal;
    if (method !== 'GET') {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body === undefined ? {} : body);
    }
    try {
      const r = await fetchFn('/api/' + path, init);
      const text = await r.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
      return { ok: r.ok, status: r.status, data, netError: false };
    } catch (e) {
      return { ok: false, status: 0, data: null, netError: true };
    } finally {
      clearTimeout(timer);
    }
  };
}

const NOTICES = {
  unavailable: '로그인 기능을 준비 중입니다. 지금은 이 기기에만 저장합니다.',
  default: '로그인하지 못했습니다. 다시 시도해 주세요.',
  stale: '다른 기기에서 더 새 판으로 저장했습니다. 새로 고침해서 새 판을 받아 주세요. 그때까지 이 기기의 진행은 서버에 올리지 않습니다.',
};

// opts: { save, storage, isBusy(), onChange(), onApplied(), fetchFn, now(), location }
//   save: 게임이 들고 있는 저장 객체(제자리에서 바꾼다), storage: save.js의 저장소
//   isBusy(): 판이 진행 중이면 true(로그인 이동과 저장 덮어쓰기를 미룬다)
export function createAccount(opts) {
  const save = opts.save;
  const storage = opts.storage;
  const isBusy = opts.isBusy || (() => false);
  const listeners = opts.onChange ? [opts.onChange] : [];
  const onChange = () => { for (const f of listeners.slice()) f(); };
  const onApplied = opts.onApplied || (() => {});
  const now = opts.now || (() => Date.now());
  const loc = opts.location || (typeof location !== 'undefined' ? location : null);
  const request = makeRequest(opts.fetchFn || ((...a) => fetch(...a)));
  const meta = loadMeta(storage);

  const A = {
    // 'checking' 확인 중, 'unavailable' /api 없음(UI 숨김), 'offline' 서버에 못 닿음, 'guest' 로그아웃 상태, 'online' 로그인됨
    status: 'checking',
    loginReady: true, // 서버가 구글 로그인을 열었는가(health의 login)
    notice: '',
    syncing: false,
    stale: false,     // 서버 저장이 이 앱보다 새 세대라 동기화를 멈췄다(새로 고침 안내)
  };
  let pendingDownload = null;
  let pendingTimer = 0;
  let uploadTimer = 0;
  let firstDirtyAt = 0;
  let running = false;
  let seq = 0;

  function setStatus(s) {
    if (A.status === s) return;
    A.status = s;
    onChange();
  }

  function saveMeta() {
    try {
      storage.setItem(ACCOUNT_KEY, JSON.stringify(meta));
    } catch (e) { /* 저장소를 못 쓰면 이번 실행에서만 유지 */ }
  }

  // 상태가 바뀔 때 부르는 함수를 더한다. 해제 함수를 돌려준다.
  A.subscribe = (fn) => {
    listeners.push(fn);
    return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
  };
  A.loggedIn = () => A.status === 'online';
  // 메뉴에 로그인 UI를 보일지(/api가 없는 환경에서는 숨긴다)
  A.visible = () => A.status !== 'unavailable' && A.status !== 'checking';

  // ---- 저장이 바뀌었을 때(main.js의 persist가 부른다)
  A.onSaved = () => {
    meta.localUpdatedAt = now();
    meta.dirty = true;
    seq++;
    saveMeta();
    if (A.status !== 'online') return;
    if (!firstDirtyAt) firstDirtyAt = now();
    clearTimeout(uploadTimer);
    const wait = Math.max(0, Math.min(UPLOAD_DEBOUNCE_MS, firstDirtyAt + UPLOAD_MAX_WAIT_MS - now()));
    uploadTimer = setTimeout(() => { A.sync(); }, wait);
  };

  // 탭을 숨기거나 닫을 때 바로 올린다
  A.flush = () => {
    if (A.status === 'online' && meta.dirty) {
      clearTimeout(uploadTimer);
      return A.sync();
    }
    return Promise.resolve();
  };

  // ---- 시작과 재확인
  A.init = async () => {
    readLoginResult();
    return A.check();
  };

  function readLoginResult() {
    if (!loc || typeof URLSearchParams === 'undefined') return;
    try {
      const qs = new URLSearchParams(loc.search);
      const lr = qs.get('login');
      if (lr !== 'ok' && lr !== 'fail') return;
      if (lr === 'fail') A.notice = NOTICES[qs.get('r')] || NOTICES.default;
      qs.delete('login');
      qs.delete('r');
      const rest = qs.toString();
      if (typeof history !== 'undefined') history.replaceState(null, '', loc.pathname + (rest ? '?' + rest : '') + loc.hash);
    } catch (e) { /* 무시 */ }
  }

  // 한 번 읽고 지운다
  A.takeNotice = () => {
    const n = A.notice;
    A.notice = '';
    return n;
  };

  A.check = async () => {
    const h = await request('GET', 'health');
    if (h.netError) { setStatus('offline'); return; }
    if (!h.ok || !h.data || h.data.ok !== true) { setStatus('unavailable'); return; }
    A.loginReady = h.data.login !== false;
    const r = await request('GET', 'me');
    if (r.netError) { setStatus('offline'); return; }
    if (r.status === 401 && r.data && r.data.error) {
      if (meta.uid) { meta.uid = 0; meta.baseVersion = 0; meta.dirty = false; saveMeta(); }
      setStatus('guest');
      return;
    }
    if (r.ok && r.data && r.data.user) {
      if (meta.uid !== r.data.user.id) {
        meta.uid = r.data.user.id;
        meta.baseVersion = 0;      // 다른 계정이면 처음 만나는 것으로 본다
        saveMeta();
      }
      setStatus('online');
      await A.sync();
      return;
    }
    setStatus(r.status >= 500 ? 'offline' : 'unavailable');
  };

  A.onOnline = () => { if (A.status === 'offline') A.check(); };
  A.onOffline = () => { if (A.status === 'online') setStatus('offline'); };

  // ---- 로그인, 로그아웃, 삭제
  // 판이 진행 중이면 막는다(구글로 이동하면 페이지가 끝난다). 이동하면 true.
  A.login = () => {
    if (isBusy()) return false;
    if (A.status !== 'guest') return false;
    if (!A.loginReady) { A.notice = NOTICES.unavailable; onChange(); return false; }
    if (loc) loc.href = '/api/auth/start';
    return true;
  };

  function toGuest() {
    meta.uid = 0;
    meta.baseVersion = 0;
    meta.dirty = false;
    saveMeta();
    clearTimeout(uploadTimer);
    firstDirtyAt = 0;
    setStatus('guest');
  }

  A.logout = async () => {
    if (A.status === 'online' && meta.dirty) await A.flush();
    const r = await request('POST', 'auth/logout', {});
    if (r.netError) return { ok: false, error: '인터넷에 연결되지 않아 로그아웃할 수 없습니다.' };
    if (!r.ok && r.status !== 401) return { ok: false, error: '로그아웃하지 못했습니다. 다시 시도해 주세요.' };
    toGuest();
    return { ok: true };
  };

  // 서버의 계정과 저장을 지운다. 이 기기의 저장은 남는다.
  A.deleteAccount = async () => {
    const r = await request('DELETE', 'me', { confirm: 'DELETE' });
    if (r.netError) return { ok: false, error: '인터넷에 연결되지 않아 계정을 삭제할 수 없습니다.' };
    if (!r.ok && r.status !== 401) return { ok: false, error: '계정을 삭제하지 못했습니다. 다시 시도해 주세요.' };
    toGuest();
    return { ok: true };
  };

  // ---- 동기화
  function backup(which, serverSave) {
    // 지는 쪽을 하나만 남긴다
    const data = which === 'local' ? JSON.stringify(save) : JSON.stringify(serverSave);
    try {
      storage.setItem(BACKUP_KEY, data);
    } catch (e) { /* 무시 */ }
  }

  function applyServerSave(serverSave) {
    const next = validateSave(serverSave);
    mergeChars(next, save);   // 이 기기에서만 연 인양사가 사라지지 않게 합친다
    applyUnlocks(next);
    settleClassWeapons(next);   // 합쳐서 연 인양사의 계열에 무기가 없으면 하나 준다(WEAPON_CLASS_DESIGN 1.8)
    for (const k of Object.keys(save)) delete save[k];
    Object.assign(save, next);
    writeSave(storage, save);
    onApplied();
  }

  // 판이 끝나면 미룬 덮어쓰기를 적용한다
  function tryApplyPending() {
    if (!pendingDownload) return;
    if (isBusy()) {
      if (!pendingTimer) pendingTimer = setTimeout(() => { pendingTimer = 0; tryApplyPending(); }, 2000);
      return;
    }
    const p = pendingDownload;
    pendingDownload = null;
    if (p.backup) backup(p.backup, p.save);
    applyServerSave(p.save);
    meta.baseVersion = p.version;
    meta.localUpdatedAt = p.updatedAt;
    meta.dirty = false;
    saveMeta();
  }
  A.applyPending = tryApplyPending;

  A.sync = async () => {
    if (running || A.status !== 'online') return;
    running = true;
    A.syncing = true;
    try {
      for (let round = 0; round < MAX_SYNC_ROUNDS; round++) {
        const g = await request('GET', 'me/save');
        if (g.netError || (g.status >= 500)) { return; }
        if (g.status === 401) { toGuest(); return; }
        let server = null;
        if (g.ok && g.data && isObj(g.data.save)) server = g.data;
        else if (g.status !== 404) return;
        const d = decideSync(server, meta, save);
        if (d.action === 'stale') {
          if (!A.stale) { A.stale = true; A.notice = NOTICES.stale; }
          return;
        }
        if (d.action === 'none') {
          if (server && meta.baseVersion !== server.version) { meta.baseVersion = server.version; saveMeta(); }
          return;
        }
        if (d.action === 'download') {
          pendingDownload = { save: server.save, version: server.version, updatedAt: server.updatedAt, backup: d.backup };
          tryApplyPending();
          return;
        }
        // upload
        if (d.backup === 'server') backup('server', server.save);
        if (server) { mergeChars(save, validateSave(server.save)); applyUnlocks(save); settleClassWeapons(save); writeSave(storage, save); }
        const mark = seq;
        const at = meta.localUpdatedAt || now();
        const p = await request('PUT', 'me/save', { baseVersion: d.base, updatedAt: at, save: { ...save, gen: SAVE_GEN } });
        if (p.ok && p.data) {
          meta.baseVersion = p.data.version;
          meta.dirty = seq !== mark;       // 올리는 동안 또 바뀌었으면 아직 올릴 것이 있다
          saveMeta();
          firstDirtyAt = 0;
          if (meta.dirty) A.onSaved();
          return;
        }
        if (p.status === 409) continue;    // 다른 기기가 먼저 올렸다. 다시 읽고 규칙대로 정한다
        if (p.status === 401) { toGuest(); return; }
        return;                            // 413, 429, 네트워크 오류 등은 다음 저장 때 다시 시도한다
      }
    } finally {
      running = false;
      A.syncing = false;
      onChange();
    }
  };

  A.meta = () => ({ ...meta });
  return A;
}
