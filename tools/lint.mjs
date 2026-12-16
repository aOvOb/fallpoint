// 정적 검사. 순수 모듈 규칙(설계 0.3), @hot 구역 할당 규칙(0.2), 모드 이름 금지 규칙(5.5)을 본다.
// Node 내장 모듈만 쓴다. 사용: node tools/lint.mjs
import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = resolve(fileURLToPath(new URL('../src', import.meta.url)));

// 설계 1.2에서 "순수"로 표시된 파일
const PURE = new Set([
  'constants', 'data', 'rng', 'mathx', 'pool', 'state', 'items', 'stats', 'save', 'modes',
  'inventory', 'runlogic', 'nav', 'terrain', 'camera', 'combat', 'effects', 'player', 'enemies',
  'spawner', 'bosses', 'stage', 'sim', 'autopilot', 'kits', 'sidearm', 'theme_parts', 'skilldefs', 'unlocks', 'wclass', 'char_parts',
  'kit_core', 'kit_noeul', 'kit_garam', 'kit_narae', 'kit_yeoul', 'kit_daon', 'kit_move', 'dmath', 'statehash', 'coop', 'netcode', 'lockstep', 'mproto',
].map((n) => n + '.js'));

// 설계 1.3의 의존 방향 표. 위 줄은 아래 줄만 import한다. 같은 줄끼리와 위 줄 import는 위반이다.
const LAYERS = [
  ['main'],
  ['screens', 'lobby', 'hud_team', 'hub', 'hub_stash', 'hub_workshop', 'hud', 'view', 'view_fx', 'char_view', 'view_kitfx', 'hub_crew', 'world', 'audio', 'input', 'engine', 'choice_ui', 'diag_overlay'],
  ['glow'],
  ['ui_item'],
  ['coop_client'],
  ['account'],
  ['net', 'dom', 'gl_dedupe', 'icons', 'install', 'item_icons', 'skill_icons', 'card_icons', 'kit_text'],
  ['viewport'],
  ['lockstep'],
  ['sim', 'autopilot', 'statehash'],
  ['stage'],
  ['bosses'],
  ['spawner'],
  ['effects'],
  ['kit_noeul', 'kit_garam', 'kit_narae', 'kit_yeoul', 'kit_daon', 'kit_move'],
  ['kit_core'],
  ['player', 'enemies'],
  ['sidearm'],
  ['combat'],
  ['coop'],
  ['runlogic', 'inventory'],
  ['modes', 'camera'],
  ['theme_parts'],
  ['terrain'],
  ['nav'],
  ['stats'],
  ['save'],
  ['unlocks'],
  ['wclass'],
  ['items'],
  ['state'],
  ['mproto'],
  ['rng', 'mathx', 'pool', 'skilldefs', 'netcode'],
  ['dmath'],
  ['constants', 'data', 'kits', 'char_parts'],
];
// 설계 1.3 아래 글에 적힌 예외. 같은 줄 import를 허용한다.
const SAME_ROW_OK = new Set(['view.js>view_fx.js', 'view.js>char_view.js', 'view.js>view_kitfx.js', 'hub.js>hub_crew.js', 'hub.js>hub_stash.js', 'hub.js>hub_workshop.js']);
const LAYER_OF = new Map();
LAYERS.forEach((row, i) => row.forEach((n) => LAYER_OF.set(n + '.js', i)));

// 모드 이름과 depth 이름을 쓰면 안 되는 파일
const NO_MODE = new Set(['stage.js', 'spawner.js', 'bosses.js', 'enemies.js', 'combat.js', 'player.js']);

const BACKSLASH = String.fromCharCode(92);

const PURE_BANNED = ['THREE', 'document', 'window', 'localStorage', 'performance', 'requestAnimationFrame'];

// 소스를 읽어 주석을 지운 글(strings 유지)과 주석과 문자열 내용을 지운 글(code)을 만든다.
// 줄 번호가 유지되도록 줄바꿈은 그대로 둔다. 백틱 문자열이 있던 줄 번호는 templates에 모은다.
function scan(src) {
  let plain = '';
  let code = '';
  const templates = new Set();
  let line = 1;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i++;
    } else if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') { plain += '\n'; code += '\n'; line++; }
        i++;
      }
      i += 2;
    } else if (c === '"' || c === "'" || c === '`') {
      if (c === '`') templates.add(line);
      plain += c;
      code += c;
      i++;
      while (i < n && src[i] !== c) {
        if (src[i] === BACKSLASH) {
          plain += src[i] + (src[i + 1] ?? '');
          code += '  ';
          i += 2;
          continue;
        }
        plain += src[i];
        if (src[i] === '\n') { code += '\n'; line++; } else code += ' ';
        i++;
      }
      plain += c;
      code += c;
      i++;
    } else {
      plain += c;
      code += c;
      if (c === '\n') line++;
      i++;
    }
  }
  return { plain: plain.split('\n'), code: code.split('\n'), templates };
}

const HOT_RULES = [
  [/\bnew\s/, 'hot: new 금지'],
  [/\bfunction\b/, 'hot: function 금지'],
  [/=>/, 'hot: 화살표 함수 금지'],
  [/\.(map|filter|slice|concat|forEach)\s*\(/, 'hot: 배열 복사 메서드 금지'],
  [/(^|[^\w$)\]])\s*\[/, 'hot: 배열 리터럴 금지'],
  [/(^|[=(,:?\[]|\breturn)\s*\{/, 'hot: 객체 리터럴 금지'],
  [/(["'])\s*\+|\+\s*(["'])/, 'hot: 문자열 + 연결 금지'],
];

function lintFile(name, text, out) {
  const raw = text.split('\n');
  const { plain, code, templates } = scan(text);
  const add = (ln, rule) => out.push(`src/${name}:${ln} ${rule}`);
  const pure = PURE.has(name);

  // @hot 구역
  let hot = false;
  for (let k = 0; k < raw.length; k++) {
    const ln = k + 1;
    if (/\/\/\s*@endhot\b/.test(raw[k])) { hot = false; continue; }
    if (/\/\/\s*@hot\b/.test(raw[k])) { hot = true; continue; }
    if (!hot || /\/\/\s*alloc-ok\b/.test(raw[k])) continue;
    // @hot 표시가 함수 선언 줄 위에 있으면 선언 줄은 건너뛴다
    if (/^\s*(export\s+)?(default\s+)?(async\s+)?function\b/.test(raw[k])) continue;
    if (templates.has(ln)) add(ln, 'hot: 템플릿 문자열 금지');
    const seen = new Set();
    for (const [re, rule] of HOT_RULES) {
      if (!seen.has(rule) && re.test(code[k])) { seen.add(rule); add(ln, rule); }
    }
  }
  if (hot) add(raw.length, 'hot: @endhot 없음');

  // localStorage는 save.js만
  if (name !== 'save.js') {
    for (let k = 0; k < code.length; k++) {
      if (/\blocalStorage\b/.test(code[k])) add(k + 1, 'localStorage는 save.js만');
    }
  }

  if (pure) {
    for (let k = 0; k < code.length; k++) {
      for (const w of PURE_BANNED) {
        if (name === 'save.js' && w === 'localStorage') continue;
        if (new RegExp(BACKSLASH + "b" + w + BACKSLASH + "b").test(code[k])) add(k + 1, `순수 모듈에서 ${w} 금지`);
      }
      if (/\bMath\.random\b/.test(code[k])) add(k + 1, '순수 모듈에서 Math.random 금지, rng 사용');
      // 기기마다 마지막 비트가 다를 수 있는 함수는 mathx의 msin 등을 쓴다(멀티플레이 설계 4.5)
      if (name !== 'mathx.js' && name !== 'dmath.js' && /\bMath\.(sin|cos|tan|atan|atan2|asin|acos|exp|expm1|pow|hypot|log|log2|log10|log1p|cbrt|sinh|cosh|tanh)\b/.test(code[k])) {
        add(k + 1, '순수 모듈에서 Math 초월 함수 금지, mathx의 msin 등 사용');
      }
      // 내 자리(run.me)는 그리기용이다. 시뮬레이션은 읽지 않는다(멀티플레이 설계 4.1)
      if (/\brun\.me\b/.test(code[k])) add(k + 1, '순수 모듈에서 run.me 금지(그리기용)');
      // 화려함 설정은 그림에만 쓴다. 저장(save.js) 말고는 시뮬레이션이 읽으면 안 된다(미술 방향 2.10)
      if (name !== 'save.js' && /\bfxLevel\b/.test(code[k])) add(k + 1, '순수 모듈에서 fxLevel 금지(그림 설정)');
      const m = /\bfrom\s*(["'])([^"']+)\1|\bimport\s*(["'])([^"']+)\3/.exec(plain[k]);
      if (m) {
        const spec = m[2] ?? m[4];
        const base = spec.startsWith('./') ? spec.slice(2) : null;
        if (!base || !PURE.has(base)) add(k + 1, `순수 모듈이 순수가 아닌 모듈 import: ${spec}`);
      }
    }
  }

  // import 방향
  const myLayer = LAYER_OF.get(name);
  if (myLayer === undefined) add(1, '층 표(설계 1.3)에 없는 파일');
  for (let k = 0; k < code.length; k++) {
    const m = /\bfrom\s*(["'])([^"']+)\1|\bimport\s*(["'])([^"']+)\3/.exec(plain[k]);
    if (!m || myLayer === undefined) continue;
    const spec = m[2] ?? m[4];
    if (!spec.startsWith('./')) continue;
    const target = LAYER_OF.get(spec.slice(2));
    if (target === undefined) add(k + 1, `층 표에 없는 모듈 import: ${spec}`);
    else if (target <= myLayer && !SAME_ROW_OK.has(name + '>' + spec.slice(2))) add(k + 1, `import 방향 위반: ${name}(${myLayer}층)이 ${spec}(${target}층)를 import`);
  }

  if (NO_MODE.has(name)) {
    for (let k = 0; k < raw.length; k++) {
      if (name === 'stage.js' && /\/\/\s*mode-ok\b/.test(raw[k])) continue;
      if (/(["'`])(infinite|normal)\1/.test(plain[k])) add(k + 1, "'infinite'와 'normal' 문자열 금지");
      if (/\bdepth\b/.test(code[k])) add(k + 1, 'depth 이름 금지');
    }
  }
}

const files = (await readdir(SRC)).filter((f) => f.endsWith('.js')).sort();
const out = [];
for (const f of files) lintFile(f, await readFile(join(SRC, f), 'utf8'), out);
// 문법 검사: 시험이 불러오지 않는 화면 모듈도 문법이 깨지면 여기서 잡는다(문자열 안의 실제 줄바꿈 등).
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', join(SRC, f)], { encoding: 'utf8' });
  if (r.status !== 0) out.push(`${f}: 문법 오류\n${(r.stderr || '').split('\n').slice(0, 4).join('\n')}`);
}
if (out.length) {
  console.error(out.join('\n'));
  console.error(`검사 실패: 위반 ${out.length}건`);
  process.exit(1);
}
console.log(`검사 통과: 파일 ${files.length}개`);
