// 随机赛道入口（docs/r5/random-track.mjs）— 纯逻辑 + 静态契约 + 伪 DOM 行为测试。
// 单一真实注册来源（游戏 showCourses 渲染的赛道网格）；不维护任何固定名单。
// 隔离纯 Node，零外网、零生产写入、零浏览器依赖；真实浏览器链路见 tests/random-track.e2e.mjs。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const read = rel => readFileSync(path.join(DOCS, rel));
const text = rel => read(rel).toString('utf8');
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const lfHash = rel => sha256(read(rel).toString('utf8').replace(/\r\n/g, '\n'));

const mod = await import('../docs/r5/random-track.mjs');
const {
  LAST_KEY, AUTO_PARAM, AUTO_VALUE, RANDOM_TRACK_API, RANDOM_TRACK_VERSION,
  resolveMode, requestedTrackFromSearch, buildAutoSearch, pickRandomTrack,
  isOpenRegularTrackButton, readTrackPool, readCurrentTrack, installRandomTrack,
} = mod;

const BUNDLE_REL = 'assets/index-Cam3Integrated.js';
const BUNDLE_SHA = 'ad634ac5efdfe6ffc60ac6910e1f54e9e1270cd60dbf033c3b63f4c587492ebb';
const REAL3 = [{id: 'viejo'}, {id: 'expreso'}, {id: 'beach'}];

/* ------------------------------------------------------------------ */
/* 1. 单一真实注册来源：模块无固定名单，bundle 注册表未改动               */
/* ------------------------------------------------------------------ */

test('T1 模块不维护第二份固定赛道名单：源码不含任何具体赛道 id/白名单数组', () => {
  const src = text('r5/random-track.mjs');
  for (const banned of ['viejo', 'expreso', 'beach', 'ice-canyon', 'PLAYABLE_TRACKS', 'DEFAULT_TRACK']) {
    assert.equal(src.includes(banned), false, '模块不得硬编码固定名单或具体赛道 id: ' + banned);
  }
  assert.equal(RANDOM_TRACK_API, 'r5-random-track-v2');
  assert.equal(RANDOM_TRACK_VERSION, '2.2.0');
  assert.equal(mod.PLAYABLE_TRACKS, undefined, '不再导出固定池常量');
  assert.equal(src.includes("querySelectorAll('.course[data-id]')"), true, '池来源=游戏渲染的赛道网格');
});

test('T2 四条常规赛道使用同一个正式注册表，核对家庭存档版资源摘要', () => {
  const bundle = text(BUNDLE_REL);
  assert.equal(sha256(read(BUNDLE_REL)), BUNDLE_SHA, '游戏包应与已核验版本一致');
  assert.equal(sha256(read(BUNDLE_REL)), mod.RANDOM_TRACK_STATIC.bundleSha256);
  assert.ok(bundle.includes('Gs=[...Us,Ws,{id:`aurora`'));
  assert.equal(bundle.includes('showCourses(Gs,tp.id,'), true, '原有赛道网格渲染入口保留');
  const start = bundle.indexOf('Us=[');
  const end = bundle.indexOf('];function Ks(',start);
  assert.ok(start > 0 && end > start);
  const registry = bundle.slice(start, end + 2);
  // 老城、高速、沙滩与冰雪赛道共用同一注册表
  assert.match(registry, /^Us=\[\{id:`viejo`/);
  assert.ok(registry.includes('},{id:`expreso`'));
  assert.ok(registry.includes('Ws={id:`beach`'));
  assert.equal(registry.split('id:`aurora`').length, 2, '冰雪赛道仅注册一次');
  assert.equal(registry.includes('random-track'), false, 'bundle 不含本模块');
});

test('T3 仅 index.html 接入本模块；入口顺序 资格→存档→计时→游戏包→随机赛道（P0 7826862371：bundle 顶层初始化完成后再安装捕获监听）；原入口标记不变', () => {
  const html = text('index.html');
  const guard = text('r5/race-guard.mjs'), core = text('r5/guard-core.mjs');
  assert.match(guard, /beforeStart: async.*!await prepareFamilyPreview\(\).*startRequested = true;/s);
  assert.match(core, /await gate\.status\(\).*await opts\.beforeStart\(\).*await session\.begin\(\)/s);
  assert.match(html, /race-guard\.mjs\?pair=1".*if \(await ready\).*family-preview\.mjs\?pair=1.*watchFamilySave\(\).*await import\("\.\/assets\/index-/s);
  assert.match(html, /await import\("\.\/assets\/index-[^"]+\?pair=1"\);\s*const \{installRandomTrack\} = await import\("\.\/r5\/random-track\.mjs\?pair=1"\); installRandomTrack\(\);/s);
  assert.ok(html.includes('const {installRandomTrack} = await import("./r5/random-track.mjs?pair=1"); installRandomTrack();'));
  assert.equal(html.includes('data-r5-entry="./assets/index-Cam3Integrated.js"'), true);
  const m = html.match(/data-r5-original="([A-Za-z0-9+/=]+)"/);
  assert.ok(m);
  assert.equal(Buffer.from(m[1], 'base64').toString('utf8'),
    '<script type="module" crossorigin src="./assets/index-C6YUYqdI.js"></script>');
  for (const f of readdirSync(DOCS).filter(n => n.endsWith('.html'))) {
    if (f === 'index.html') continue;
    const h = text(f);
    assert.equal(h.includes('random-track.mjs'), false, f + ' 不应加载随机赛道模块');
    assert.equal(h.includes('installRandomTrack'), false, f + ' 不应安装随机赛道模块');
  }
});

test('T4 自由探索维持隔离，入口与审核版本一致；清单登记新模块与入口哈希', () => {
  const manifest = JSON.parse(text('production-sha256.json'));
  const baseline = {
    // 家长单局授权在点击开始时移交，核对守卫、会话 SDK 与发布清单。
    'r5/race-guard.mjs': 'a67af5e173591de903a0b570d5b4455e125148664020c76cb4111c4349961947',
    'r5/r5-online.mjs': '5c44a43b44f22fb20ed03cdced5729384c4c90ffa5f6a9517ec52c286c74212a',
    'r5/config.mjs': null,
    'r5/grant.mjs': null,
  };
  for (const [k, v] of Object.entries(baseline)) {
    assert.ok(k in manifest, '清单缺少 ' + k);
    assert.match(manifest[k], /^[0-9a-f]{64}$/);
    if (v) {
      assert.equal(manifest[k], v, k + ' 清单哈希与验收版本一致');
      assert.equal(lfHash(k), v, k + ' 文件与清单一致');
    }
  }
  const explore = readdirSync(DOCS).filter(n => /^explore-.*\.html$/.test(n));
  assert.ok(explore.length >= 5, '探索入口应保持存在');
  for (const f of explore) {
    const h = text(f);
    assert.equal(h.includes('random-track'), false, f + ' 不应依赖随机赛道');
  }
  const manifestAfter = JSON.parse(text('production-sha256.json'));
  assert.equal(manifestAfter['r5/random-track.mjs'], lfHash('r5/random-track.mjs'));
  assert.equal(manifestAfter['index.html'], lfHash('index.html'));
  assert.equal(manifestAfter[BUNDLE_REL], BUNDLE_SHA);
});

test('T5 模块静态边界：零联网 / 零生产域名 / 零存档金币写入 / 零外部依赖', () => {
  const src = text('r5/random-track.mjs');
  assert.equal(/^\s*import\s/m.test(src), false, '模块不应导入其他模块（尤其网关/存档模块）');
  for (const banned of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'EventSource',
    'indexedDB', 'document.cookie', 'localStorage', 'tcloudbase', '/v1/', 'eval(', 'new Function']) {
    assert.equal(src.includes(banned), false, '随机赛道模块不得含: ' + banned);
  }
  assert.ok(src.includes('sessionStorage'));
  assert.ok(src.includes('safeGet(storage, LAST_KEY)'));
});

/* ------------------------------------------------------------------ */
/* 2. 入口模式与纯函数                                                  */
/* ------------------------------------------------------------------ */

test('T6 入口模式：常规入口随机；?course= / ?chapter= 深链与故事入口保持原样；r5track=1 为抽中他道后的自动启动', () => {
  assert.equal(resolveMode(''), 'random');
  assert.equal(resolveMode('?foo=bar'), 'random');
  assert.equal(resolveMode('?learn=https%3A%2F%2Fx.invalid%2Fv6'), 'random');
  assert.equal(resolveMode('?course=viejo'), 'explicit');
  assert.equal(resolveMode('?course=expreso'), 'explicit');
  assert.equal(resolveMode('?course=beach'), 'explicit');
  assert.equal(resolveMode('?chapter=chapter-02'), 'explicit');
  assert.equal(resolveMode('?course=beach&chapter=chapter-02'), 'explicit');
  assert.equal(resolveMode('?course=beach&r5track=1'), 'auto');
  assert.equal(resolveMode('?r5track=1&course=expreso&learn=x'), 'auto');
  assert.equal(resolveMode('?r5track=1'), 'random');
  assert.equal(resolveMode('?course=beach&chapter=chapter1&r5track=1'), 'explicit');
  assert.equal(resolveMode('?course=../bad&r5track=1'), 'explicit');
  assert.equal(resolveMode('?course=&r5track=1'), 'explicit');
});

test('T7 自动启动 URL 构造（保留无关参数、丢弃 chapter、编码安全）', () => {
  assert.equal(buildAutoSearch('', 'beach'), '?course=beach&r5track=1');
  assert.equal(buildAutoSearch('', 'aurora', 'normal'), '?course=aurora&r5track=1&raceMode=normal');
  assert.equal(buildAutoSearch('?raceMode=normal', 'beach', 'kids'), '?course=beach&r5track=1');
  const s = buildAutoSearch('?learn=https%3A%2F%2Fel.invalid%2Fv6&x=1&course=viejo&chapter=chapter-02', 'expreso');
  const q = new URLSearchParams(s.slice(1));
  assert.equal(q.get('course'), 'expreso');
  assert.equal(q.get('r5track'), '1');
  assert.equal(q.get('learn'), 'https://el.invalid/v6');
  assert.equal(q.get('x'), '1');
  assert.equal(q.has('chapter'), false);
});

test('T8 抽取纯函数：等概率、连续不重复、边界/空池/非法池安全', () => {
  assert.equal(pickRandomTrack([], null, () => 0), null);
  assert.equal(pickRandomTrack(null, null, () => 0), null);
  assert.equal(pickRandomTrack(['../bad', 'UPPER', ''], null, () => 0), null);
  assert.equal(pickRandomTrack(['solo'], 'solo', () => 0.9), 'solo', '仅剩 1 条时允许重复');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], null, () => 0), 'a');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], null, () => 0.999999), 'c');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], 'a', () => 0), 'b');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], 'a', () => 0.5), 'c');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], 'a', () => 1), 'c');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], 'a', () => NaN), 'b');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], 'a', () => -3), 'b');
  assert.equal(pickRandomTrack(['a', 'a', 'b', 'c'], 'b', () => 0), 'a');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], 'zzz', () => 0), 'a');
  let seed = 0x12345678;
  const lcg = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
  let last = null;
  const counts = {a: 0, b: 0, c: 0};
  for (let i = 0; i < 3000; i++) {
    const picked = pickRandomTrack(['a', 'b', 'c'], last, lcg);
    assert.ok(picked in counts);
    if (last) assert.notEqual(picked, last, '连续两局不得重复同一条赛道');
    counts[picked] += 1;
    last = picked;
  }
  for (const id of Object.keys(counts)) assert.ok(counts[id] > 750 && counts[id] < 1250, id + ' 频率应接近均匀: ' + counts[id]);
});

test('T9 注册网格读取：只取开放常规赛道；未开放/锁定/隐藏/剧情/探索/非法 id 均排除；当前赛道取 .on', () => {
  const mk = (id, opts = {}) => {
    const cls = new Set(['course', ...(opts.cls || [])]);
    const dataset = {id, ...(opts.ds || {})};
    return {
      dataset, disabled: !!opts.disabled, hidden: !!opts.hidden, ariaDisabled: opts.aria || null,
      classList: {contains: c => cls.has(c), add: c => cls.add(c), remove: c => cls.delete(c)},
      getAttribute(n) {
        if (n === 'disabled') return this.disabled ? '' : null;
        if (n === 'hidden') return this.hidden ? '' : null;
        if (n === 'aria-disabled') return this.ariaDisabled;
        if (n.startsWith('data-')) { const k = n.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); return k in dataset ? String(dataset[k]) : null; }
        return null;
      },
    };
  };
  assert.equal(isOpenRegularTrackButton(mk('alpha')), true);
  assert.equal(isOpenRegularTrackButton(mk('alpha', {disabled: true})), false);
  assert.equal(isOpenRegularTrackButton(mk('alpha', {cls: ['locked']})), false);
  assert.equal(isOpenRegularTrackButton(mk('alpha', {hidden: true})), false);
  assert.equal(isOpenRegularTrackButton(mk('alpha', {ds: {open: 'false'}})), false);
  assert.equal(isOpenRegularTrackButton(mk('alpha', {aria: 'true'})), false);
  assert.equal(isOpenRegularTrackButton(mk('alpha', {ds: {mode: 'story'}})), false);
  assert.equal(isOpenRegularTrackButton(mk('alpha', {ds: {mode: 'explore'}})), false);
  assert.equal(isOpenRegularTrackButton(mk('Bad Id!')), false);
  assert.equal(isOpenRegularTrackButton(null), false);

  const nodes = [
    mk('alpha', {cls: ['on']}),
    mk('beta'),
    mk('gamma', {disabled: true, ds: {open: 'false'}}),
    mk('story-1', {ds: {mode: 'story'}}),
    mk('explore-1', {cls: ['explore']}),
    mk('beta'),
    mk('delta', {ds: {mode: 'explore'}}),
  ];
  const grid = {querySelectorAll: sel => (sel === '.course[data-id]' ? nodes : [])};
  assert.deepEqual(readTrackPool(grid), ['alpha', 'beta']);
  assert.equal(readCurrentTrack(grid), 'alpha');
  assert.deepEqual(readTrackPool(null), []);
  assert.equal(readCurrentTrack({querySelectorAll() { throw new Error('x'); }}), null);
});

/* ------------------------------------------------------------------ */
/* 3. 伪 DOM 行为：真实游戏回调 + 动态注册表                            */
/* ------------------------------------------------------------------ */

function classListOf(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach(x => set.add(x)),
    remove: (...c) => c.forEach(x => set.delete(x)),
    contains: c => set.has(c),
  };
}

/** registry: [{id, open=true, mode='regular'}] — 模拟游戏正式注册表；渲染到游戏自己的 #courseGrid。 */
function makeEnv({search = '', storageData = {}, rng = () => 0, registry = REAL3} = {}) {
  const reg = registry.map(r => typeof r === 'string' ? {id: r} : r);
  const ui = {courseSelectShown: 0, selectShown: 0, raceStarted: 0, navs: [], gridRenders: []};
  const winListeners = {};
  const storageMap = new Map(Object.entries(storageData));
  const storage = {
    getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k),
  };
  const docEl = {dataset: {}, classList: classListOf()};
  const clickCaps = [];
  let courseButtons = [];
  const title = {id: 'title', classList: classListOf()};
  const select = {id: 'select', classList: classListOf(['hidden'])};
  const courseSelect = {id: 'courseSelect', classList: classListOf(['hidden'])};

  function showSelect() { select.classList.remove('hidden'); ui.selectShown += 1; }

  // 与构建产物 Ks() 一致：未知/缺失回落注册表第一条
  function ks(srch) {
    const id = new URLSearchParams(srch).get('course');
    return reg.some(r => r.id === id) ? id : (reg[0] ? reg[0].id : null);
  }
  const loadedTpId = ks(search);

  function showCourses(tpId, cb) {
    ui.courseSelectShown += 1;
    courseSelect.classList.remove('hidden');
    courseButtons = [];
    for (const r of reg) {
      const isOpen = r.open !== false;
      const cls = ['course'];
      const ds = {id: r.id};
      if (r.id === tpId) cls.push('on');
      if (r.mode === 'story' || r.mode === 'explore' || r.mode === 'free') { cls.push(r.mode); ds.mode = r.mode; }
      const b = {
        id: '', disabled: !isOpen, hidden: r.hidden === true, ariaDisabled: r.ariaDisabled === 'true' ? 'true' : null,
        dataset: ds, classList: classListOf(cls),
        getAttribute(n) {
          if (n === 'disabled') return this.disabled ? '' : null;
          if (n === 'hidden') return this.hidden ? '' : null;
          if (n === 'aria-disabled') return this.ariaDisabled;
          if (n === 'data-open') return isOpen ? 'true' : 'false';
          if (n === 'data-mode') return ds.mode || null;
          return null;
        },
        closest: () => null,
        click() { return dispatchClick(b); },
      };
      if (!isOpen) { b.classList.add('locked'); b.dataset.open = 'false'; }
      b.onclick = () => {
        if (!isOpen) return;
        courseSelect.classList.add('hidden');
        cb(r.id);
      };
      courseButtons.push(b);
    }
    ui.gridRenders.push({tpId, ids: courseButtons.map(b => b.dataset.id)});
  }
  const courseGrid = {
    id: 'courseGrid',
    querySelectorAll(sel) { return sel === '.course[data-id]' ? courseButtons.slice() : []; },
    querySelector(sel) {
      const m = /^\.course\[data-id="([a-z0-9_-]+)"\]$/.exec(sel);
      if (!m) return null;
      return courseButtons.find(b => b.dataset.id === m[1]) || null;
    },
  };
  const playBtn = {
    id: 'playBtn',
    classList: classListOf(),
    closest(sel) { return sel === '#playBtn' ? playBtn : null; },
    click() { return dispatchClick(playBtn); },
  };
  // 游戏原有「开始游戏」：隐藏标题 → rm() → showCourses(Gs, tp.id, cb)
  playBtn.onclick = () => {
    title.classList.add('hidden');
    const tpId = loadedTpId;
    showCourses(tpId, e => {
      if (e !== tpId) { win.location.search = '?course=' + encodeURIComponent(e); return; }
      if (e === 'beach') { ui.raceStarted += 1; } else { showSelect(); }
    });
  };

  const byId = {title, select, courseSelect, courseGrid, playBtn};
  const doc = {
    documentElement: docEl,
    getElementById: id => byId[id] || null,
    addEventListener(type, fn, capture) { if (type === 'click' && capture) clickCaps.push(fn); },
    removeEventListener(type, fn, capture) {
      if (type === 'click' && capture) { const i = clickCaps.indexOf(fn); if (i >= 0) clickCaps.splice(i, 1); }
    },
  };

  const intervals = new Map();
  let nextTimer = 1;
  const win = {
    listeners: winListeners,
    setInterval(fn, ms) { const id = nextTimer++; intervals.set(id, fn); return id; },
    clearInterval(id) { intervals.delete(id); },
    flushIntervals() { for (const fn of [...intervals.values()]) fn(); },
    history: {
      state: null,
      replaceState(_s, _t, url) {
        const u = new URL(url, 'http://127.0.0.1/');
        win.location.search = u.search;
      },
    },
    location: {
      pathname: '/index.html',
      _search: search,
      get search() { return this._search; },
      set search(v) { this._search = v; ui.navs.push(v); },
      get href() { return 'http://127.0.0.1/index.html' + this._search; },
    },
  };
  doc.defaultView = win;

  function dispatchClick(el) {
    let stopped = false, prevented = false;
    const ev = {
      target: el,
      preventDefault() { prevented = true; },
      stopImmediatePropagation() { stopped = true; },
      stopPropagation() { stopped = true; },
    };
    for (const fn of [...clickCaps]) { fn(ev); if (stopped) break; }
    if (!stopped && typeof el.onclick === 'function') el.onclick.call(el, ev);
    return {stopped, prevented};
  }

  const install = (opts = {}) => installRandomTrack({document: doc, window: win, storage, rng, ...opts});
  return {ui, doc, win, storage, playBtn, title, courseSelect, select, docEl, install, dispatchClick, storageMap, intervals,
    get courseButtons() { return courseButtons; }};
}

test('T10 当前 3 条注册赛道·抽中当前赛道：不显示选择界面，直接进原选车手；池取自真实网格', () => {
  const env = makeEnv({search: '', storageData: {[LAST_KEY]: 'expreso'}, rng: () => 0}); // 排除 expreso → [viejo,beach] → viejo(当前)
  const state = env.install();
  assert.equal(state.mode, 'random');
  assert.deepEqual(state.pool, [], '安装时不硬编码预置池，点击时再从游戏网格读取');
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.prevented, true);
  assert.equal(r.stopped, true);
  assert.deepEqual(state.pool, ['viejo', 'expreso', 'beach']);
  assert.equal(state.loadedTrack, 'viejo');
  assert.equal(env.ui.navs.length, 0);
  assert.equal(env.ui.courseSelectShown, 1);
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  assert.equal(env.ui.selectShown, 1);
  assert.equal(env.title.classList.contains('hidden'), true);
  assert.equal(state.draws, 1);
  assert.equal(state.chosen, 'viejo');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'viejo');
  assert.equal(env.storageMap.get(LAST_KEY), 'viejo');
});

test('T11 当前 3 条·抽中其他赛道：整页走原 ?course= 机制并清理页面状态；上局抽中者不重复', () => {
  const env = makeEnv({search: '', storageData: {[LAST_KEY]: 'viejo'}, rng: () => 0}); // 排除 viejo → expreso
  const state = env.install();
  env.dispatchClick(env.playBtn);
  assert.deepEqual(env.ui.navs, ['?course=expreso&r5track=1']);
  assert.equal(env.ui.courseSelectShown, 1);
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  assert.equal(env.title.classList.contains('hidden'), false, '整页切换期间恢复标题，避免空白');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'expreso');
  // 跨页切换期间不提前写 LAST_KEY：只有新页面 auto 校验 请求 course===.on 且启动成功后才记录上局
  assert.equal(env.storageMap.get(LAST_KEY), 'viejo');
  assert.equal(state.status, 'NAVIGATING_TO_RANDOM_TRACK');
});

test('T11a 跨页前同步交接目标赛道，切图失败撤销交接，同页不交接', () => {
  const env = makeEnv({rng: () => 0.99});
  const calls = [];
  env.win.__R5_NAV__ = {
    arm(track) { calls.push([track, env.win.location.search]); return true; },
    cancel() { calls.push('cancel'); },
  };
  const state = env.install();
  Object.defineProperty(env.win.location, 'search', {
    get: () => '', set() { calls.push('navigate'); throw Error('navigation blocked'); },
  });
  env.dispatchClick(env.playBtn);
  assert.deepEqual(calls, [['beach', ''], 'navigate', 'cancel']);
  assert.equal(state.status, 'NAVIGATION_FAILED');
  assert.equal(env.storageMap.has(LAST_KEY), false);
  assert.equal(env.title.classList.contains('hidden'), false);
  const local = makeEnv({rng: () => 0});
  local.win.__R5_NAV__ = env.win.__R5_NAV__;
  local.install();
  local.dispatchClick(local.playBtn);
  assert.equal(calls.length, 3);
  assert.equal(local.ui.selectShown, 1);
});

test('T11b 存储不可写时沿用本页已加载赛道，不进入无凭证的新页面', () => {
  const env = makeEnv({rng: () => 0.99});
  env.win.__R5_NAV__ = {arm: () => false};
  const state = env.install();
  env.dispatchClick(env.playBtn);
  assert.equal(state.chosen, 'viejo');
  assert.equal(env.storageMap.get(LAST_KEY), 'viejo');
  assert.deepEqual(env.ui.navs, []);
  assert.equal(env.ui.selectShown, 1);
});

test('T11c 一次性续接仅用于同设备、同目标、有效期内的一次随机换图', async t => {
  const {armNavigationHandoff, takeNavigationHandoff} = await import('../docs/r5/r5-online.mjs');
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const {storage, storageMap} = makeEnv();
  Object.defineProperty(globalThis, 'sessionStorage', {configurable: true, value: storage});
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else delete globalThis.sessionStorage;
  });
  const sid = 'a'.repeat(32);
  const target = buildAutoSearch('', 'aurora', 'normal');
  const arm = () => assert.equal(armNavigationHandoff(sid, 'device-a', 'aurora'), true);
  arm();
  assert.equal(takeNavigationHandoff('device-a', Date.now(), target), sid);
  assert.equal(takeNavigationHandoff('device-a', Date.now(), target), '');
  for (const [device, search, offset = 0] of [
    ['device-b', target], ['device-a', ''], ['device-a', '?course=aurora'],
    ['device-a', target + '&chapter=chapter-01'], ['device-a', buildAutoSearch('', 'beach')],
    ['device-a', target, 61000], ['device-a', target, -6000],
  ]) {
    arm();
    assert.equal(takeNavigationHandoff(device, Date.now() + offset, search), '');
    assert.equal(storageMap.size, 0, '拒绝后也要清空交接凭证');
  }
});

test('T12 自动启动（r5track=1）：读取网格 .on 直接进入实际加载赛道、不二次抽取、清 URL 后恢复随机', () => {
  const env = makeEnv({search: '?course=expreso&r5track=1', storageData: {[LAST_KEY]: 'expreso'}, rng: () => 0});
  const state = env.install();
  assert.equal(state.autoStarted, true);
  assert.equal(state.draws, 0, '自动启动不得二次随机抽取');
  assert.equal(env.ui.selectShown, 1);
  assert.equal(env.ui.courseSelectShown, 1);
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  assert.equal(state.status, 'AUTO_STARTED');
  assert.equal(env.win.location.search, '', '自动启动后应清理 course/r5track，保留普通 URL');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'expreso');
  assert.deepEqual(state.pool, ['viejo', 'expreso', 'beach']);
  assert.equal(env.intervals.size, 0);
  assert.equal(state.mode, 'random');
  assert.equal(state.loadedTrack, 'expreso');
  // 回到标题（游戏内返回首页不重载，tp.id 仍 expreso）：再次点开始，抽中 viejo ≠ 实际加载 expreso → 必须整页切换
  env.title.classList.remove('hidden');
  env.select.classList.add('hidden');
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.stopped, true);
  assert.equal(env.docEl.dataset.r5RandomTrack, 'viejo');
  assert.deepEqual(env.ui.navs.filter(Boolean), ['?course=viejo&r5track=1']);
  assert.equal(env.ui.selectShown, 1);
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  assert.equal(state.status, 'NAVIGATING_TO_RANDOM_TRACK');
  assert.equal(state.draws, 1);
});

test('T13 非默认赛道自动启动后返回标题（无重载、URL 已清空）：抽中实际已加载同赛道仍同页直达', () => {
  const env = makeEnv({search: '?course=expreso&r5track=1', storageData: {[LAST_KEY]: 'expreso'}});
  const state = env.install();
  assert.equal(state.autoStarted, true);
  assert.equal(state.loadedTrack, 'expreso');
  assert.equal(env.win.location.search, '');
  env.title.classList.remove('hidden');
  env.select.classList.add('hidden');
  env.storageMap.set(LAST_KEY, 'viejo'); // 池排除 viejo → [expreso,beach] → rand0 → expreso === loaded
  const beforeSelect = env.ui.selectShown;
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.stopped, true);
  assert.equal(state.chosen, 'expreso');
  assert.equal(env.ui.navs.filter(Boolean).length, 0, '抽中实际加载赛道应同页直达，无需整页跳转');
  assert.equal(env.ui.selectShown, beforeSelect + 1);
  assert.equal(state.status, 'RANDOM_STARTED');
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  assert.equal(state.loadedTrack, 'expreso');
});

test('T14 自动启动等待游戏 UI 就绪（真实入口时序：模块先安装、游戏按钮稍后出现）', () => {
  const env = makeEnv({search: '?course=expreso&r5track=1', storageData: {[LAST_KEY]: 'expreso'}});
  const map = env.doc.getElementById.bind(env.doc);
  env.doc.getElementById = id => (id === 'title' || id === 'playBtn') ? null : map(id);
  const state = env.install();
  assert.equal(state.mode, 'auto');
  assert.equal(state.status, 'AUTOSTART_WAITING');
  assert.equal(state.autoStarted, false);
  assert.ok(env.intervals.size >= 1);
  env.doc.getElementById = map;
  env.win.flushIntervals();
  assert.equal(state.autoStarted, true);
  assert.equal(state.mode, 'random');
  assert.equal(state.status, 'AUTO_STARTED');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'expreso');
  assert.equal(env.win.location.search, '');
  assert.equal(env.intervals.size, 0);
});

test('T15 深链 ?course= / 故事 ?chapter= 完全保持原行为（不拦截、不抽取、不写记录）', () => {
  for (const search of ['?course=expreso', '?chapter=chapter-02', '?course=beach&chapter=chapter-02']) {
    const env = makeEnv({search});
    const state = env.install();
    assert.equal(state.mode, 'explicit');
    assert.equal(state.status, 'EXPLICIT_LINK_DORMANT');
    const r = env.dispatchClick(env.playBtn);
    assert.equal(r.stopped, false, '深链入口点击开始不被拦截: ' + search);
    assert.equal(env.ui.courseSelectShown, 1);
    assert.equal(env.courseSelect.classList.contains('hidden'), false, '深链入口保留原赛道选择: ' + search);
    assert.equal(env.storageMap.has(LAST_KEY), false);
    assert.equal(env.ui.navs.length, 0);
  }
});

test('T16 beach 自动启动沿用原发车分支；池为空/全未开放时安全降级不困住用户', () => {
  const env = makeEnv({search: '?course=beach&r5track=1'});
  const state = env.install();
  env.win.flushIntervals();
  assert.equal(env.ui.raceStarted, 1, 'beach 走原直达发车分支');
  assert.equal(env.ui.selectShown, 0);
  assert.equal(state.status, 'AUTO_STARTED');

  // 降级 1：网格无任何可抽赛道（全部未开放）→ 不抛错、保留原选择界面、不伪造完成
  const env2 = makeEnv({search: '', storageData: {[LAST_KEY]: 'expreso'}, rng: () => 0,
    registry: [{id: 'a1', open: false}, {id: 'b2', open: false}]});
  const st2 = env2.install();
  assert.doesNotThrow(() => env2.dispatchClick(env2.playBtn));
  assert.equal(st2.status, 'FALLBACK_SELECT');
  assert.equal(st2.chosen, null);
  assert.equal(env2.courseSelect.classList.contains('hidden'), false, '降级时保留原选择界面');
  assert.equal(env2.ui.navs.length, 0);
  assert.equal(env2.storageMap.get(LAST_KEY), 'expreso', '降级不写新抽取记录');
  assert.deepEqual(st2.pool, []);
});

test('T17 模拟新增第 4 条「注册且开放」常规赛道：自动进入随机池，可被抽中并真实切换加载；无需改抽图逻辑', () => {
  const reg4 = [...REAL3, {id: 'desert'}];
  // 池出现第 4 条
  const env = makeEnv({search: '', storageData: {[LAST_KEY]: 'viejo'}, rng: () => 0.99, registry: reg4});
  const state = env.install();
  env.dispatchClick(env.playBtn);
  assert.deepEqual(state.pool, ['viejo', 'expreso', 'beach', 'desert'], '第 4 条注册开放即自动入池');
  // 排除 viejo → [expreso,beach,desert]，0.99 → desert
  assert.equal(state.chosen, 'desert');
  assert.deepEqual(env.ui.navs, ['?course=desert&r5track=1']);
  // 下一局真实以 ?course=desert&r5track=1 加载 → 自动启动进入 desert（.on=desert），实际加载=抽中
  const env2 = makeEnv({search: env.ui.navs[0], storageData: {[LAST_KEY]: 'desert'}, rng: () => 0.99, registry: reg4});
  const st2 = env2.install();
  assert.equal(st2.autoStarted, true);
  assert.equal(st2.loadedTrack, 'desert');
  assert.equal(env2.docEl.dataset.r5RandomTrack, 'desert');
  assert.equal(st2.status, 'AUTO_STARTED');
  assert.equal(env2.win.location.search, '');
  // 返回标题不重载，再强制抽中 desert（last=viejo → 池[expreso,beach,desert] → 0.99 → desert）→ 同页直达
  env2.title.classList.remove('hidden');
  env2.select.classList.add('hidden');
  env2.storage.setItem(LAST_KEY, 'viejo');
  const env2b = env2; // rng 仍 0.99
  env2b.dispatchClick(env2b.playBtn);
  assert.equal(env2b.ui.navs.filter(Boolean).length, 0, '抽中实际加载的第 4 条应同页直达');
  assert.equal(st2.chosen, 'desert');
  assert.equal(st2.status, 'RANDOM_STARTED');
  assert.equal(env2b.ui.selectShown, 2, '同页直达进入原选车手');
  // 30 局跨页连续：4 条都出现、永不连续重复、只可能抽到注册开放的 4 条
  let last = null; const seen = new Set(); let seed = 0x0BADF00D;
  const lcg = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 0x100000000; };
  for (let i = 0; i < 60; i++) {
    const startsAt = last ? '?course=' + last + '&r5track=1' : '';
    const e = makeEnv({search: startsAt, storageData: last ? {[LAST_KEY]: last} : {}, rng: lcg, registry: reg4});
    const s = e.install();
    assert.equal(s.autoStarted, !!last);
    e.title.classList.remove('hidden');
    e.select.classList.add('hidden');
    e.dispatchClick(e.playBtn);
    const chosen = s.last;
    assert.ok(['viejo', 'expreso', 'beach', 'desert'].includes(chosen));
    if (last) assert.notEqual(chosen, last, '第 ' + i + ' 局不得与上局重复');
    assert.equal(s.draws, 1);
    seen.add(chosen);
    last = chosen;
  }
  assert.deepEqual([...seen].sort(), ['beach', 'desert', 'expreso', 'viejo'], '60 局内 4 条均出现过');
});

test('T18 模拟新增第 4 条「已注册但未开放」：disabled/locked/data-open=false 均不入池、永不抽中', () => {
  const cases = [
    {id: 'moon', open: false},
    {id: 'moon', open: true, hidden: true},
    {id: 'moon', open: true, ariaDisabled: 'true'},
  ];
  for (const moon of cases) {
    const reg = [...REAL3, moon];
    let seenMoon = false;
    let seed = 0x13572468;
    const lcg = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
    for (let i = 0; i < 40; i++) {
      const env = makeEnv({search: '', storageData: {}, rng: lcg, registry: reg});
      const state = env.install();
      env.dispatchClick(env.playBtn);
      assert.deepEqual(state.pool, ['viejo', 'expreso', 'beach'], '未开放赛道不得入池');
      assert.ok(['viejo', 'expreso', 'beach'].includes(state.chosen));
      if (state.chosen === 'moon') seenMoon = true;
    }
    assert.equal(seenMoon, false, '未开放赛道永不被抽中');
  }
  // 其余两条正常开放 + 一条未开放：仍只在开放集合内不重复抽取
  const env = makeEnv({registry: [{id: 'p1'}, {id: 'p2', open: false}, {id: 'p3'}, {id: 'p4', mode: 'story'}, {id: 'p5', mode: 'explore'}]});
  const st = env.install();
  env.dispatchClick(env.playBtn);
  assert.deepEqual(st.pool, ['p1', 'p3'], '只含注册开放的常规赛道（排除未开放/剧情/探索）');
});

test('T19 幂等安装、存储异常容错与 dispose 卸载', () => {
  const env = makeEnv({search: '', rng: () => 0.99});
  const a = env.install();
  const b = env.install();
  assert.equal(a, b);
  assert.equal(env.docEl.dataset.r5RandomTrackInstalled, '1');
  env.dispatchClick(env.playBtn);
  assert.equal(a.draws, 1, '重复安装不得重复绑定监听（只抽 1 次）');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'beach');
  a.dispose();
  assert.equal(env.docEl.dataset.r5RandomTrackInstalled, undefined);
  env.title.classList.remove('hidden');
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.stopped, false);

  const env2 = makeEnv({search: '', rng: () => 0});
  const badStorage = {getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }};
  const st = env2.install({storage: badStorage});
  assert.doesNotThrow(() => env2.dispatchClick(env2.playBtn));
  assert.equal(st.chosen, 'viejo');
  assert.equal(st.status, 'RANDOM_STARTED');
});

/* ------------------------------------------------------------------ */
/* 4. auto 校验与实际加载一致（7801630107）：缺失/关闭/旧缓存安全回退，不写错上局 */
/* ------------------------------------------------------------------ */

test('T20 requestedTrackFromSearch：合法/非法/缺失解析', () => {
  assert.equal(requestedTrackFromSearch('?course=expreso&r5track=1'), 'expreso');
  assert.equal(requestedTrackFromSearch('?r5track=1'), null);
  assert.equal(requestedTrackFromSearch('?course=Bad%20Id&r5track=1'), null);
  assert.equal(requestedTrackFromSearch(''), null);
});

test('T21 auto 请求赛道缺失（旧缓存/已下线）→ Ks 回落默认：不自动启动、不写错上局、保留原选择界面', () => {
  const env = makeEnv({search: '?course=ghost&r5track=1', storageData: {[LAST_KEY]: 'expreso'}});
  const state = env.install();
  assert.equal(state.mode, 'explicit', '回退后切换为 explicit，不再自动点击');
  assert.equal(state.status, 'AUTOSTART_MISMATCH');
  assert.equal(state.autoStarted, false);
  assert.equal(state.requested, 'ghost');
  assert.equal(state.loadedTrack, 'viejo', 'Ks 对未知 id 回落注册表第一条（诊断值）');
  assert.equal(env.ui.selectShown, 0, '不得自动进入选车手/发车');
  assert.equal(env.ui.raceStarted, 0);
  assert.equal(env.ui.courseSelectShown, 1);
  assert.equal(env.courseSelect.classList.contains('hidden'), false, '保留游戏原赛道选择界面供手动选择');
  assert.equal(env.win.location.search, '', '清理 r5track/course，避免刷新循环');
  assert.equal(env.storageMap.get(LAST_KEY), 'expreso', '不得把未加载的 ghost/viejo 写成上局');
  assert.equal(state.last, 'expreso');
  assert.equal(env.intervals.size, 0);
  // 回退后用户手动点原网格按钮仍按游戏原逻辑工作（不会被模块再拦截）
  const viejoBtn = env.courseButtons.find(b => b.dataset.id === 'viejo');
  assert.ok(viejoBtn);
  viejoBtn.click();
  assert.equal(env.ui.selectShown, 1);
});

test('T22 auto 请求第 4 条已注册但未开放（真实渲染标记 disabled/locked）→ 立即安全回退', () => {
  const reg4 = [...REAL3, {id: 'moon', open: false}];
  const env = makeEnv({search: '?course=moon&r5track=1', storageData: {[LAST_KEY]: 'beach'}, registry: reg4});
  const state = env.install();
  assert.equal(state.status, 'AUTOSTART_MISMATCH');
  assert.equal(state.autoStarted, false);
  assert.equal(env.ui.selectShown, 0);
  assert.equal(env.ui.raceStarted, 0);
  assert.equal(env.courseSelect.classList.contains('hidden'), false);
  assert.equal(env.storageMap.get(LAST_KEY), 'beach', '不写错上局');
  assert.equal(env.win.location.search, '');
  assert.equal(env.intervals.size, 0);
  assert.deepEqual(state.pool, ['viejo', 'expreso', 'beach']);
});

test('T23 auto 校验一致（请求 course === 渲染 .on）→ 正常启动并记录上局；LAST_KEY 仅在成功启动后写入', () => {
  const env = makeEnv({search: '?course=expreso&r5track=1', storageData: {[LAST_KEY]: 'viejo'}});
  const state = env.install();
  assert.equal(state.autoStarted, true);
  assert.equal(state.requested, 'expreso');
  assert.equal(state.loadedTrack, 'expreso');
  assert.equal(state.status, 'AUTO_STARTED');
  assert.equal(env.storageMap.get(LAST_KEY), 'expreso', '启动成功后记录上局');
  assert.equal(env.win.location.search, '');
  assert.equal(env.intervals.size, 0);
});

// Simulate a newly registered course that can build a detached scene, then
// hand the caller a synchronous commit function. No title click is replayed.
function inPageFixture() {
  const env = makeEnv({storageData: {[LAST_KEY]:'expreso'}, rng: () => .99});
  const original = env.playBtn.onclick;
  const calls = [];
  let complete;
  env.win.__R5_NAV__ = {arm() { calls.push('navigate'); }};
  env.playBtn.onclick = () => {
    original();
    const target = env.courseButtons.at(-1);
    target.prepareRace = () => new Promise(resolve => { calls.push('prepare'); complete = resolve; });
    target.onclick = () => { calls.push('start'); };
  };
  const state = env.install();
  env.playBtn.click();
  const activate = () => {
    calls.push('activate');
    for (const btn of env.courseButtons) btn.classList.remove('on');
    env.courseButtons.at(-1).classList.add('on');
    return true;
  };
  return {env, state, calls, activate, async settle(fn) { complete(fn); await Promise.resolve(); }};
}

test('T24 同页换图沿用开始点击，只在加载完成且当前赛道核对成功后发车一次', async () => {
  const {env, state, calls, activate, settle} = inPageFixture();
  assert.equal(state.status, 'PREPARING_TRACK');
  assert.equal(env.storageMap.get(LAST_KEY), 'expreso');
  assert.deepEqual(calls, ['prepare']);
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  await settle(activate);
  assert.deepEqual(calls, ['prepare','activate','start']);
  assert.equal(state.status, 'RANDOM_STARTED');
  assert.equal(state.loadedTrack, 'beach');
  assert.equal(env.storageMap.get(LAST_KEY), 'beach');
  assert.equal(env.ui.navs.length, 0);
  assert.equal(state.draws, 1);
});

test('T25 加载中取消、到期、锁定、关闭赛道、卸载或赛道不匹配均不发车、不写上局', async () => {
  for (const cause of ['cancel', 'expired', 'locked', 'disabled', 'disposed', 'mismatch']) {
    const {env, state, calls, activate, settle} = inPageFixture();
    env.win.__R5_GUARD__ = {isExpired: () => cause === 'expired', isLocked: () => cause === 'locked'};
    if (cause === 'disabled') env.courseButtons.at(-1).disabled = true;
    if (cause === 'disposed') state.dispose();
    await settle(cause === 'cancel' ? null : cause === 'mismatch' ? () => true : activate);
    assert.deepEqual(calls, ['prepare'], cause);
    assert.equal(env.title.classList.contains('hidden'), false, cause);
    assert.equal(env.ui.navs.length, 0, cause);
    assert.equal(env.storageMap.get(LAST_KEY), 'expreso', cause);
    assert.equal(state.status, 'PREPARATION_CANCELLED', cause);
  }
});
