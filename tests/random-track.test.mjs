// 随机赛道入口（docs/r5/random-track.mjs）— 纯逻辑 + 静态契约 + 伪 DOM 行为测试。
// 隔离纯 Node，零外网、零生产写入、零浏览器依赖；真实浏览器链路见 tests/random-track.e2e.mjs。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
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
  PLAYABLE_TRACKS, DEFAULT_TRACK, LAST_KEY, AUTO_PARAM, AUTO_VALUE,
  RANDOM_TRACK_API, resolveMode, currentTrackFromSearch, buildAutoSearch,
  pickRandomTrack, installRandomTrack,
} = mod;

const BUNDLE_REL = 'assets/index-Cam3Integrated.js';
const BUNDLE_SHA = '7e62c67331b1d4802256d6f1524a348b4cc67bf45f78232ef392b7c5b1ed41ec';

/* ------------------------------------------------------------------ */
/* 1. 赛道池与 main 构建产物注册表一致性                                */
/* ------------------------------------------------------------------ */

test('T1 可抽赛道池 = 已完成可玩 3 条（viejo/expreso/beach），不含冰雪候选', () => {
  assert.deepEqual(Array.from(PLAYABLE_TRACKS), ['viejo', 'expreso', 'beach']);
  assert.equal(DEFAULT_TRACK, 'viejo');
  assert.equal(RANDOM_TRACK_API, 'r5-random-track-v1');
  assert.equal(new Set(PLAYABLE_TRACKS).size, PLAYABLE_TRACKS.length);
  for (const id of PLAYABLE_TRACKS) assert.match(id, /^[a-z0-9_-]+$/);
  for (const banned of ['ice', 'ice-canyon', 'ice-canyon-lab', 'iceCanyon', 'snow', 'glacier']) {
    assert.equal(PLAYABLE_TRACKS.includes(banned), false, '不得抽取未完工/冰雪赛道: ' + banned);
  }
});

test('T2 main 构建产物未改动：bundle 哈希基线不变，且注册表仍为 3 条（无随机逻辑/无冰雪）', () => {
  const bundle = text(BUNDLE_REL);
  assert.equal(sha256(read(BUNDLE_REL)), BUNDLE_SHA, 'bundle 不得被本候选修改');
  assert.equal(sha256(read(BUNDLE_REL)), mod.RANDOM_TRACK_STATIC.bundleSha256);
  assert.ok(bundle.includes('Gs=[...Us,Ws]'));
  const start = bundle.indexOf('Us=[');
  const end = bundle.indexOf('Gs=[...Us,Ws];');
  assert.ok(start > 0 && end > start);
  const registry = bundle.slice(start, end + 'Gs=[...Us,Ws];'.length);
  // 顶层赛道定义顺序与 id 必须仍是 3 条
  assert.match(registry, /^Us=\[\{id:`viejo`/);
  assert.ok(registry.includes('},{id:`expreso`'));
  assert.ok(registry.includes('Ws={id:`beach`'));
  assert.equal(registry.includes('id:`ice'), false, '注册表不含冰雪候选');
  assert.equal(registry.includes('random-track'), false, 'bundle 不含本模块');
  assert.equal(bundle.includes('showCourses(Gs,tp.id,'), true, '原有赛道选择回调仍保留（深链/故事可用）');
});

test('T3 仅 index.html 接入本模块；入口顺序 守卫→预览→随机赛道→游戏包；原入口标记不变', () => {
  const html = text('index.html');
  assert.match(html, /race-guard\.mjs".*await ready.*family-preview\.mjs.*await prepareFamilyPreview\(\).*random-track\.mjs.*await import\("\.\/assets\/index-/s);
  assert.ok(html.includes('const {installRandomTrack} = await import("./r5/random-track.mjs"); installRandomTrack();'));
  assert.equal(html.includes('data-r5-entry="./assets/index-Cam3Integrated.js"'), true);
  // data-r5-original 保持原始未注入脚本（apply-patch --revert 仍可精确还原）
  const m = html.match(/data-r5-original="([A-Za-z0-9+/=]+)"/);
  assert.ok(m);
  assert.equal(Buffer.from(m[1], 'base64').toString('utf8'),
    '<script type="module" crossorigin src="./assets/index-C6YUYqdI.js"></script>');
  // 除 index.html 外，docs 下任何 html 都不加载 random-track（自由探索/通行证/备份/家长页不受影响）
  for (const f of readdirSync(DOCS).filter(n => n.endsWith('.html'))) {
    if (f === 'index.html') continue;
    const h = text(f);
    assert.equal(h.includes('random-track.mjs'), false, f + ' 不应加载随机赛道模块');
    assert.equal(h.includes('installRandomTrack'), false, f + ' 不应安装随机赛道模块');
  }
});

test('T4 自由探索与原有入口文件保持原样（内容哈希不变，未触碰 explore）', () => {
  const manifest = JSON.parse(text('production-sha256.json'));
  // main 基线中既有探索/守卫文件的清单哈希保持不变
  const baseline = {
    'r5/race-guard.mjs': '1cb5dd5501bcdea476bbd41a34cf6baaa625721097ffaf7bfdba7a4909af5fe9',
    'r5/r5-online.mjs': 'd8f9ae2db55b44e33a768f2cf2de03d01c6c08546d408f0ec9a148071a18e17a',
    'r5/config.mjs': null,
    'r5/grant.mjs': null,
  };
  for (const [k, v] of Object.entries(baseline)) {
    assert.ok(k in manifest, '清单缺少 ' + k);
    assert.match(manifest[k], /^[0-9a-f]{64}$/);
    if (v) assert.equal(manifest[k], v, k + ' 清单哈希不得被本候选改动');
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
  // 仅使用 sessionStorage（经 safeGet/safeSet 包裹）记录上局赛道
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
  assert.equal(resolveMode('?course=unknown&r5track=1'), 'explicit');
  assert.equal(resolveMode('?course=ice-canyon&r5track=1'), 'explicit');
  assert.equal(resolveMode('?r5track=1'), 'random');
  assert.equal(resolveMode('?course=beach&chapter=chapter1&r5track=1'), 'explicit');
});

test('T7 当前赛道解析与自动启动 URL 构造（保留无关参数、丢弃 chapter、编码安全）', () => {
  assert.equal(currentTrackFromSearch(''), 'viejo');
  assert.equal(currentTrackFromSearch('?course=expreso'), 'expreso');
  assert.equal(currentTrackFromSearch('?course=beach'), 'beach');
  assert.equal(currentTrackFromSearch('?course=unknown'), 'viejo');
  assert.equal(currentTrackFromSearch('?course=ice-canyon'), 'viejo');
  assert.equal(buildAutoSearch('', 'beach'), '?course=beach&r5track=1');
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
  // 去重 + 上局不在池中时全池可抽
  assert.equal(pickRandomTrack(['a', 'a', 'b', 'c'], 'b', () => 0), 'a');
  assert.equal(pickRandomTrack(['a', 'b', 'c'], 'zzz', () => 0), 'a');
  // 3000 次真实 Math.random 轨迹：永不连抽同一赛道，3 条均出现且频率合理
  let seed = 0x12345678;
  const lcg = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  let last = null;
  const counts = Object.fromEntries(PLAYABLE_TRACKS.map(id => [id, 0]));
  for (let i = 0; i < 3000; i++) {
    const picked = pickRandomTrack(PLAYABLE_TRACKS, last, lcg);
    assert.ok(PLAYABLE_TRACKS.includes(picked));
    if (last) assert.notEqual(picked, last, '连续两局不得重复同一条赛道');
    counts[picked] += 1;
    last = picked;
  }
  for (const id of PLAYABLE_TRACKS) {
    assert.ok(counts[id] > 750 && counts[id] < 1250, id + ' 频率应接近均匀: ' + counts[id]);
  }
});

/* ------------------------------------------------------------------ */
/* 3. 伪 DOM 行为：点击拦截、同赛道直达、跨赛道跳转、自动启动、深链不动  */
/* ------------------------------------------------------------------ */

function classListOf(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach(x => set.add(x)),
    remove: (...c) => c.forEach(x => set.delete(x)),
    contains: c => set.has(c),
  };
}

function makeEnv({search = '', storageData = {}, rng = () => 0} = {}) {
  const ui = {courseSelectShown: 0, selectShown: 0, raceStarted: 0, navs: []};
  const winListeners = {};
  const storageMap = new Map(Object.entries(storageData));
  const storage = {
    getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k),
  };
  const docEl = {dataset: {}, classList: classListOf()};
  const clickCaps = [];
  const courseButtons = new Map();
  const title = {id: 'title', classList: classListOf()};
  const select = {id: 'select', classList: classListOf(['hidden'])};
  const courseSelect = {id: 'courseSelect', classList: classListOf(['hidden'])};

  function showSelect() {
    select.classList.remove('hidden');
    ui.selectShown += 1;
  }
  function showCourses(currentId, cb) {
    ui.courseSelectShown += 1;
    courseSelect.classList.remove('hidden');
    courseButtons.clear();
    for (const id of ['viejo', 'expreso', 'beach']) {
      const b = {
        id: '',
        dataset: {id},
        classList: classListOf(id === currentId ? ['course', 'on'] : ['course']),
        closest: () => null,
        click() { dispatchClick(b); },
      };
      b.onclick = () => {
        courseSelect.classList.add('hidden');
        cb(id);
      };
      courseButtons.set(id, b);
    }
  }
  const courseGrid = {
    id: 'courseGrid',
    querySelector(sel) {
      const m = /^\.course\[data-id="([a-z0-9_-]+)"\]$/.exec(sel);
      if (!m) return null;
      return courseButtons.get(m[1]) || null;
    },
  };
  const playBtn = {
    id: 'playBtn',
    classList: classListOf(),
    closest(sel) { return sel === '#playBtn' ? playBtn : null; },
    click() { return dispatchClick(playBtn); },
  };
  // 游戏包在主模块求值时只计算一次 tp = Ks(初始 course)，之后 URL 清理/不重载都不会改变它
  const loadedTpId = currentTrackFromSearch(search);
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
    addEventListener(type, fn, capture) {
      if (type === 'click' && capture) clickCaps.push(fn);
    },
    removeEventListener(type, fn, capture) {
      if (type === 'click' && capture) {
        const i = clickCaps.indexOf(fn); if (i >= 0) clickCaps.splice(i, 1);
      }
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

test('T9 常规入口·抽中当前赛道：不走选择赛道界面，直接进入选车手/发车', () => {
  const env = makeEnv({search: '', storageData: {[LAST_KEY]: 'expreso'}, rng: () => 0}); // 排除 expreso → [viejo,beach] → 0 → viejo(当前)
  const state = env.install();
  assert.equal(state.mode, 'random');
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.prevented, true);
  assert.equal(r.stopped, true);
  assert.equal(env.ui.navs.length, 0, '抽中当前赛道不应整页跳转');
  assert.equal(env.ui.courseSelectShown, 1, '仅短暂复用原 showCourses 渲染');
  assert.equal(env.courseSelect.classList.contains('hidden'), true, '选择赛道界面最终必须保持隐藏');
  assert.equal(env.ui.selectShown, 1, '直接进入原选车手界面');
  assert.equal(env.title.classList.contains('hidden'), true);
  assert.equal(state.draws, 1);
  assert.equal(state.chosen, 'viejo');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'viejo');
  assert.equal(env.storageMap.get(LAST_KEY), 'viejo');
});

test('T10 常规入口·抽中其他赛道：整页走原 ?course= 机制并清理 URL；上局抽中者不重复', () => {
  const env = makeEnv({search: '', storageData: {[LAST_KEY]: 'viejo'}, rng: () => 0}); // 排除 viejo → [expreso,beach] → expreso
  const state = env.install();
  env.dispatchClick(env.playBtn);
  assert.deepEqual(env.ui.navs, ['?course=expreso&r5track=1']);
  assert.equal(env.ui.courseSelectShown, 0, '不得显示选择赛道界面');
  assert.equal(env.ui.selectShown, 0);
  assert.equal(env.docEl.dataset.r5RandomTrack, 'expreso');
  assert.equal(env.storageMap.get(LAST_KEY), 'expreso');
  assert.equal(state.status, 'NAVIGATING_TO_RANDOM_TRACK');
});

test('T11 自动启动（r5track=1）：不二次抽取、直接进入抽中赛道、清理 URL 后下次开始恢复随机', () => {
  const env = makeEnv({search: '?course=expreso&r5track=1', storageData: {[LAST_KEY]: 'expreso'}, rng: () => 0});
  const state = env.install();
  // 伪 DOM 的标题按钮在安装时已就绪，自动启动会在 install 内同步完成（真实浏览器由轮询等待 bundle 就绪）
  assert.equal(state.autoStarted, true);
  assert.equal(state.draws, 0, '自动启动不得二次随机抽取');
  assert.equal(env.ui.selectShown, 1);
  assert.equal(env.ui.courseSelectShown, 1);
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  assert.equal(state.status, 'AUTO_STARTED');
  assert.equal(env.win.location.search, '', '自动启动后应清理 course/r5track，保留普通 URL');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'expreso');
  assert.equal(env.intervals.size, 0, '自动启动后应停止轮询');
  assert.equal(state.mode, 'random', '自动启动完成后恢复常规随机模式');
  assert.equal(state.loadedTrack, 'expreso', 'load 时固化的实际加载赛道不因 URL 清理而变成 viejo');
  // 回到标题（模拟一局结束后游戏内 #homeBtn → $p() → nm()，不整页重载，tp.id 仍为 expreso）：
  // 再次点开始 → 抽中 viejo ≠ 实际加载的 expreso → 必须整页走 ?course=viejo&r5track=1 自动启动，
  // 不能误判成同页直达（旧实现按清理后的空 search 推定为 viejo，会误走同页直达并在游戏内回调里无 r5track 跳回选择界面）。
  env.title.classList.remove('hidden');
  env.select.classList.add('hidden');
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.stopped, true);
  assert.equal(env.docEl.dataset.r5RandomTrack, 'viejo', '排除上局 expreso 后 rand=0 命中 viejo');
  assert.deepEqual(env.ui.navs.filter(Boolean), ['?course=viejo&r5track=1'], '抽中非当前加载赛道必须带 r5track=1 整页切换');
  assert.equal(env.ui.selectShown, 1, '不得误入同页直达');
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  assert.equal(state.status, 'NAVIGATING_TO_RANDOM_TRACK');
  assert.equal(state.draws, 1);
});

test('T11c 非默认赛道自动启动后游戏内返回标题（无重载）：抽中实际已加载同赛道时仍走同页直达', () => {
  const env = makeEnv({search: '?course=expreso&r5track=1', storageData: {[LAST_KEY]: 'expreso'}});
  const state = env.install();
  assert.equal(state.autoStarted, true);
  assert.equal(state.loadedTrack, 'expreso');
  assert.equal(env.win.location.search, '', 'finishAuto 已清理 URL');
  env.title.classList.remove('hidden');
  env.select.classList.add('hidden');
  // 人为让上局记忆=viejo：池 [expreso,beach] → rand 0 → expreso === loadedTrack
  env.storageMap.set(LAST_KEY, 'viejo');
  const beforeSelect = env.ui.selectShown;
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.stopped, true);
  assert.equal(state.chosen, 'expreso');
  assert.equal(env.ui.navs.filter(Boolean).length, 0, '抽中实际加载赛道应同页直达，无需整页跳转');
  assert.equal(env.ui.selectShown, beforeSelect + 1, '直接进入选车手界面');
  assert.equal(state.status, 'RANDOM_STARTED');
  assert.equal(env.courseSelect.classList.contains('hidden'), true);
  assert.equal(state.loadedTrack, 'expreso', '同页直达后加载赛道不变');
});

test('T11b 自动启动等待 bundle 就绪（真实入口时序：模块先安装，游戏 UI 稍后出现）', () => {
  const env = makeEnv({search: '?course=expreso&r5track=1', storageData: {[LAST_KEY]: 'expreso'}});
  const origTitle = env.doc.getElementById('title');
  const origBtn = env.doc.getElementById('playBtn');
  const map = env.doc.getElementById.bind(env.doc);
  env.doc.getElementById = id => (id === 'title' || id === 'playBtn') ? null : map(id);
  const state = env.install();
  assert.equal(state.mode, 'auto');
  assert.equal(state.status, 'AUTOSTART_WAITING');
  assert.equal(state.autoStarted, false);
  assert.ok(env.intervals.size >= 1, '应轮询等待游戏标题按钮');
  env.doc.getElementById = map;
  env.win.flushIntervals();
  assert.equal(state.autoStarted, true);
  assert.equal(state.mode, 'random');
  assert.equal(state.status, 'AUTO_STARTED');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'expreso');
  assert.equal(env.win.location.search, '');
  assert.equal(env.intervals.size, 0);
  assert.ok(origTitle && origBtn);
});

test('T12 深链 ?course= / 故事 ?chapter= 完全保持原行为（不拦截、不抽取、不写记录）', () => {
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

test('T13 抽中当前 beach 时沿用原发车分支（直接开赛）；UI 缺失时安全降级不困住用户', () => {
  // 当前 beach 需通过 explicit 进入后手动设置 location 为 auto/random 场景：用随机模式初始 search=course 不适用，
  // 改为存储 last 排除 viejo/expreso 使 rand=0 命中 beach，但 current 只能是 viejo（无 course）。因此直接测 beach 自动启动路径：
  const env = makeEnv({search: '?course=beach&r5track=1'});
  const state = env.install();
  env.win.flushIntervals();
  assert.equal(env.ui.raceStarted, 1, 'beach 走原 jp.includes 直达发车分支');
  assert.equal(env.ui.selectShown, 0);
  assert.equal(state.status, 'AUTO_STARTED');

  // 降级：赛道网格为空（模拟 UI 变更）→ 不抛错、不隐藏选择界面、不伪造完成
  const env2 = makeEnv({search: '', storageData: {[LAST_KEY]: 'expreso'}, rng: () => 0});
  const st2 = env2.install();
  const grid = env2.doc.getElementById('courseGrid');
  const origQS = grid.querySelector;
  grid.querySelector = () => null;
  assert.doesNotThrow(() => env2.dispatchClick(env2.playBtn));
  assert.equal(st2.status, 'FALLBACK_SELECT');
  assert.equal(env2.courseSelect.classList.contains('hidden'), false, '降级时保留原选择界面供用户继续');
  grid.querySelector = origQS;
});

test('T14 幂等安装、存储异常容错与 dispose 卸载', () => {
  const env = makeEnv({search: '', rng: () => 0.99});
  const a = env.install();
  const b = env.install();
  assert.equal(a, b, '重复安装返回同一回执');
  assert.equal(env.docEl.dataset.r5RandomTrackInstalled, '1');
  env.dispatchClick(env.playBtn);
  assert.equal(a.draws, 1, '重复安装不得重复绑定监听（只抽 1 次）');
  assert.equal(env.docEl.dataset.r5RandomTrack, 'beach');
  a.dispose();
  assert.equal(env.docEl.dataset.r5RandomTrackInstalled, undefined);
  // 卸载后不再拦截
  env.title.classList.remove('hidden');
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.stopped, false);

  // storage.getItem/setItem 抛异常仍能工作（仅失去不重复记忆）
  const env2 = makeEnv({search: '', rng: () => 0});
  const badStorage = {getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }};
  const st = env2.install({storage: badStorage});
  assert.doesNotThrow(() => env2.dispatchClick(env2.playBtn));
  assert.equal(st.chosen, 'viejo');
  assert.equal(st.status, 'RANDOM_STARTED');
});

test('T15 连续 30 局（跨整页导航会话）永不连续抽中同一条赛道，且只抽 3 条已完成赛道', () => {
  let last = null;
  const seen = new Set();
  let seed = 0x0BADF00D;
  const lcg = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 0x100000000; };
  for (let i = 0; i < 30; i++) {
    // 模拟上一局抽中 last 后整页重载：URL 变为 ?course=last&r5track=1 → 自动进入该赛道 → 回到标题 → 再次点开始
    const startsAt = last ? '?course=' + last + '&r5track=1' : '';
    const env = makeEnv({search: startsAt, storageData: last ? {[LAST_KEY]: last} : {}, rng: lcg});
    const state = env.install();
    assert.equal(state.autoStarted, !!last, '第 ' + i + ' 局自动启动状态');
    env.title.classList.remove('hidden');
    env.select.classList.add('hidden');
    const before = state.draws;
    env.dispatchClick(env.playBtn);
    const chosen = state.last;
    assert.ok(PLAYABLE_TRACKS.includes(chosen), '只抽白名单赛道');
    if (last) assert.notEqual(chosen, last, '第 ' + i + ' 局不得与上局重复');
    assert.equal(state.draws, before + 1);
    seen.add(chosen);
    last = chosen;
  }
  assert.deepEqual([...seen].sort(), [...PLAYABLE_TRACKS].sort(), '30 局内 3 条赛道均出现过');
});
