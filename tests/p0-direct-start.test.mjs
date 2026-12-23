// P0 返工（指令 7832840440）：车库已选非默认独立车型时，点击开始 → 随机赛道 → 直接进入比赛，
// 不再出现旧版八色赛车手选择页（同页/跨页均适用）；默认红车保留原颜色/赛车手选择路径。
// 本文件用伪 DOM 复现真实 bundle 初始化时序竞态：
//   bundle 在初始化中段已调用 nm() 显示标题并绑定 #playBtn.onclick（rm），但 Z.vehicle 仍是默认红车；
//   直到初始化末尾 #boot 标记 done 的同一同步段才 zm(Hp()) 应用车库所选车型。
// 随机赛道入口必须等到游戏初始化完成（#boot done）后再点选赛道，否则 rm() 的 jp.includes(Z.vehicle)
// 会把非默认车误判为默认红车而弹出旧版八色赛车手选择页。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = await import('../docs/r5/random-track.mjs');
const { LAST_KEY, installRandomTrack, isGameReady, RANDOM_TRACK_STATIC } = mod;

function classListOf(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach(x => set.add(x)),
    remove: (...c) => c.forEach(x => set.delete(x)),
    contains: c => set.has(c),
  };
}

/**
 * 仿真真实游戏：bundle 初始化中段先显示标题 + 绑定 #playBtn.onclick（rm），
 * 末尾（async 初始化完成后）才 #boot.classList.add('done') 并应用车库所选车型。
 * opts: {search, bootDoneAtInit, vehicle, initialVehicle, registry, rng, storageData}
 */
function makeGameEnv({ search = '', vehicle = 'tiger-kart', registry = ['viejo', 'expreso', 'beach'], rng = () => 0, storageData = {} } = {}) {
  const reg = registry.map(id => typeof id === 'string' ? { id } : id);
  const ui = { selectShown: 0, raceStarted: 0, raceVehicle: null, navs: [], gridRenders: 0 };
  const storageMap = new Map(Object.entries(storageData));
  const storage = {
    getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k),
  };
  const docEl = { dataset: {}, classList: classListOf() };
  const clickCaps = [];
  let courseButtons = [];
  const title = { id: 'title', classList: classListOf() };
  const select = { id: 'select', classList: classListOf(['hidden']) };
  const courseSelect = { id: 'courseSelect', classList: classListOf(['hidden']) };
  const boot = { id: 'boot', classList: classListOf() };
  let bootRemoved = false;

  // 游戏当前实际使用的车型（Z.vehicle）：初始为默认红车；初始化完成时才应用车库所选车型
  let gameVehicle = 'red';
  const INDEPENDENT = new Set(['turtle', 'moto', 'frag_common', 'frag_rare', 'tiger-kart', 'monster-truck', 'bubble-rescue', 'birthday-star-6']);

  function ks(srch) {
    const id = new URLSearchParams(srch).get('course');
    return reg.some(r => r.id === id) ? id : reg[0].id;
  }
  const loadedTpId = ks(search);

  function showSelect() { select.classList.remove('hidden'); ui.selectShown += 1; }
  function startRace() {
    ui.raceStarted += 1;
    ui.raceVehicle = gameVehicle;
    title.classList.add('hidden');
  }

  function showCourses(tpId, cb) {
    ui.gridRenders += 1;
    courseSelect.classList.remove('hidden');
    courseButtons = reg.map(r => {
      const cls = ['course'];
      if (r.id === tpId) cls.push('on');
      const b = {
        dataset: { id: r.id }, disabled: false, hidden: false,
        classList: classListOf(cls),
        getAttribute() { return null; },
        closest: () => null,
        click() { return dispatchClick(b); },
      };
      b.onclick = () => { courseSelect.classList.add('hidden'); cb(r.id); };
      return b;
    });
  }
  const courseGrid = {
    id: 'courseGrid',
    querySelectorAll(sel) { return sel === '.course[data-id]' ? courseButtons.slice() : []; },
  };
  const playBtn = {
    id: 'playBtn',
    closest(sel) { return sel === '#playBtn' ? playBtn : null; },
    click() { return dispatchClick(playBtn); },
  };
  // 对应 bundle rm()：showCourses(Gs, tp.id, e => { if (e!==tp.id) nav; if (jp.includes(Z.vehicle)) 直达; else showSelect(); })
  playBtn.onclick = () => {
    title.classList.add('hidden');
    const tpId = loadedTpId;
    showCourses(tpId, e => {
      if (e !== tpId) { win.location.search = '?course=' + encodeURIComponent(e); return; }
      if (INDEPENDENT.has(gameVehicle)) { startRace(); return; }
      showSelect();
    });
  };

  function byId(id) {
    if (id === 'boot') return bootRemoved ? null : boot;
    if (id === 'title') return title;
    if (id === 'select') return select;
    if (id === 'courseSelect') return courseSelect;
    if (id === 'courseGrid') return courseGrid;
    if (id === 'playBtn') return playBtn;
    return null;
  }
  const doc = {
    documentElement: docEl,
    getElementById: byId,
    addEventListener(type, fn, capture) { if (type === 'click' && capture) clickCaps.push(fn); },
    removeEventListener(type, fn, capture) {
      if (type === 'click' && capture) { const i = clickCaps.indexOf(fn); if (i >= 0) clickCaps.splice(i, 1); }
    },
  };
  const intervals = new Map();
  let nextTimer = 1;
  const win = {
    setInterval(fn) { const id = nextTimer++; intervals.set(id, fn); return id; },
    clearInterval(id) { intervals.delete(id); },
    tick() { for (const fn of [...intervals.values()]) fn(); },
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
    return { stopped, prevented };
  }

  // 模拟 bundle 末尾：启动遮罩完成 + 同一同步段应用车库所选车型
  function finishBundleInit(veh = vehicle) {
    gameVehicle = veh;
    boot.classList.add('done');
  }

  const install = () => installRandomTrack({ document: doc, window: win, storage, rng });
  return {
    ui, doc, win, title, select, boot, playBtn, storageMap, docEl, install, dispatchClick,
    finishBundleInit, get gameVehicle() { return gameVehicle; },
    get courseButtons() { return courseButtons; },
    removeBoot() { bootRemoved = true; },
  };
}

test('D1 isGameReady：无 #boot 夹具视为就绪；#boot 存在且未 done/hidden 时未就绪；done/hidden/移除后就绪', () => {
  assert.equal(isGameReady(null), false);
  assert.equal(isGameReady({ getElementById: () => null }), true, '无 #boot 的测试夹具视为已就绪');
  const boot = { classList: classListOf() };
  const doc = { getElementById: id => (id === 'boot' ? boot : null) };
  assert.equal(isGameReady(doc), false, '真实游戏启动遮罩存在且未完成 → 未就绪');
  boot.classList.add('done');
  assert.equal(isGameReady(doc), true, '#boot.done → 已就绪（zm(Hp()) 已在同一同步段执行）');
  const boot2 = { classList: classListOf(['hidden']) };
  assert.equal(isGameReady({ getElementById: () => boot2 }), true);
});

test('D2 [故障时序复现] 旧 loader 顺序：标题/开始按钮先就绪而车库车型尚未应用时，不提前点选赛道，不弹八色选择页，初始化完成后按真实车型直达发车', () => {
  const env = makeGameEnv({ search: '?course=expreso&r5track=1', vehicle: 'tiger-kart', storageData: { [LAST_KEY]: 'viejo' } });
  // 旧 loader：random-track 先安装，此时 bundle 尚未完成初始化（#boot 未 done，Z.vehicle 仍为 red）
  const state = env.install();
  assert.equal(state.mode, 'auto');
  env.win.tick();
  env.win.tick();
  assert.equal(state.status, 'AUTOSTART_WAITING', '未就绪时必须等待，不得提前调用 rm()/点选赛道');
  assert.equal(state.waitedReady, true);
  assert.equal(state.autoStarted, false);
  assert.equal(env.ui.selectShown, 0, '不得弹出旧版八色赛车手选择页');
  assert.equal(env.ui.raceStarted, 0);
  assert.equal(env.ui.gridRenders, 0, '未就绪时不得提前打开赛道网格');
  // bundle 末尾：先 #boot done，同一同步段应用车库所选 tiger-kart
  env.finishBundleInit('tiger-kart');
  env.win.tick();
  assert.equal(state.status, 'AUTO_STARTED');
  assert.equal(state.autoStarted, true);
  assert.equal(state.chosen, 'expreso');
  assert.equal(state.loadedTrack, 'expreso');
  assert.equal(env.ui.selectShown, 0, '独立车型全程不得出现八色赛车手选择页');
  assert.equal(env.ui.raceStarted, 1);
  assert.equal(env.ui.raceVehicle, 'tiger-kart', '按车库真实车型与其属性发车，非默认红车');
  assert.equal(env.storageMap.get(LAST_KEY), 'expreso');
  assert.equal(env.win.location.search, '', '自动启动后清理 URL');
});

test('D3 同页点击提前发生（标题已显示、#boot 未 done）：延后到初始化完成后随机抽图并直达，不弹八色选择页', () => {
  const env = makeGameEnv({ search: '', vehicle: 'monster-truck', rng: () => 0, storageData: { [LAST_KEY]: 'expreso' } });
  const state = env.install();
  // 模拟 bundle 中段：标题已显示、onclick 已绑定，但 #boot 未 done、Z.vehicle 仍 red
  env.title.classList.remove('hidden');
  const r = env.dispatchClick(env.playBtn);
  assert.equal(r.prevented, true);
  assert.equal(r.stopped, true);
  assert.equal(state.status, 'WAITING_GAME_READY');
  assert.equal(state.waitedReady, true);
  assert.equal(env.ui.selectShown, 0, '不得落入八色选择页');
  assert.equal(env.ui.raceStarted, 0);
  assert.equal(env.ui.gridRenders, 0);
  env.win.tick();
  assert.equal(state.status, 'WAITING_GAME_READY', '仍未就绪：继续等待');
  env.finishBundleInit('monster-truck');
  env.win.tick();
  assert.equal(env.ui.selectShown, 0);
  assert.equal(env.ui.raceStarted, 1);
  assert.equal(env.ui.raceVehicle, 'monster-truck');
  assert.equal(state.chosen, 'viejo');
  assert.equal(state.status, 'RANDOM_STARTED');
});

test('D4 默认红车保留原有颜色/赛车手选择路径（同页与跨页 auto 均照旧）', () => {
  // 同页：红车 → 显示八色赛车手选择页
  const env = makeGameEnv({ search: '', vehicle: 'red', rng: () => 0, storageData: { [LAST_KEY]: 'expreso' } });
  const state = env.install();
  env.finishBundleInit('red');
  env.title.classList.remove('hidden');
  env.dispatchClick(env.playBtn);
  assert.equal(state.chosen, 'viejo');
  assert.equal(env.ui.selectShown, 1, '默认红车保留原八色赛车手/颜色选择页');
  assert.equal(env.ui.raceStarted, 0);
  // 跨页 auto：红车初始化完成后 → 显示原选择页
  const env2 = makeGameEnv({ search: '?course=expreso&r5track=1', vehicle: 'red' });
  const st2 = env2.install();
  env2.win.tick();
  assert.equal(st2.status, 'AUTOSTART_WAITING', '仍等待游戏初始化完成');
  env2.finishBundleInit('red');
  env2.win.tick();
  assert.equal(st2.status, 'AUTO_STARTED');
  assert.equal(env2.ui.selectShown, 1, '默认红车跨页启动后保留原选择页（未被本候选改动）');
  assert.equal(env2.ui.raceStarted, 0);
});

test('D5 独立车型矩阵：turtle / moto / frag_common / frag_rare / tiger-kart / monster-truck / bubble-rescue 初始化完成后均直达且不弹选择页', () => {
  for (const veh of ['turtle', 'moto', 'frag_common', 'frag_rare', 'tiger-kart', 'monster-truck', 'bubble-rescue']) {
    const env = makeGameEnv({ search: '', vehicle: veh, rng: () => 0, storageData: { [LAST_KEY]: 'expreso' } });
    const state = env.install();
    env.finishBundleInit(veh);
    env.title.classList.remove('hidden');
    env.dispatchClick(env.playBtn);
    assert.equal(state.chosen, 'viejo', '排除上局 expreso 后抽中当前已加载赛道 viejo（同页直达）');
    assert.equal(env.ui.selectShown, 0, veh + ' 不得出现八色赛车手选择页');
    assert.equal(env.ui.raceStarted, 1, veh + ' 应直接进入比赛');
    assert.equal(env.ui.raceVehicle, veh, veh + ' 应使用车库所选真实车型');
  }
});

test('D6 静态边界：random-track 不硬编码具体车型/颜色名单，不修改默认车规则；核验新版 bundle 哈希、清单已登记', () => {
  const src = readFileSync(path.join(ROOT, 'docs/r5/random-track.mjs'), 'utf8');
  for (const banned of ['tiger-kart', 'monster-truck', 'bubble-rescue', 'frag_rare', 'keepsCharacterSelect', 'charGrid']) {
    assert.equal(src.includes(banned), false, '入口层不得硬编码/篡改具体车型或赛车手选择规则: ' + banned);
  }
  assert.equal(src.includes('isGameReady'), true);
  assert.equal(RANDOM_TRACK_STATIC.bundleSha256, 'ad634ac5efdfe6ffc60ac6910e1f54e9e1270cd60dbf033c3b63f4c587492ebb');
  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'docs/production-sha256.json'), 'utf8'));
  assert.equal(manifest['assets/index-Cam3Integrated.js'], RANDOM_TRACK_STATIC.bundleSha256, 'bundle 未被修改');
  const lfHash = crypto.createHash('sha256').update(src.replace(/\r\n/g, '\n')).digest('hex');
  assert.equal(manifest['r5/random-track.mjs'], lfHash, '清单登记当前 random-track 哈希');
});
