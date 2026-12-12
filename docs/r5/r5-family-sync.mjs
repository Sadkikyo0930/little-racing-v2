/**
 * 《小小赛车 V2》R5 · 家庭级赛车存档同步 —— 客户端最小接入包（P4，交 ChatGPT Work）
 *
 * 边界（硬约束）：
 *  - 本文件不写 GitHub main，不改动游戏现有存档读写封装；通过独立模块接入。
 *  - family_id 一律由服务端从设备绑定表取得；本模块**不发送** family_id / authenticated。
 *  - 六星闪耀生日车永远不写入 localStorage / owned / current；
 *    birthday_owned 只从 GET 响应派生，仅作为返回值交给现有 getBirthdayClaim() UI 逻辑。
 *  - 音量 / 画质 / r5_device / r5.grant 等设备私有键绝不上传、绝不被云端覆盖。
 *  - 断网时本地 14 键照常写；事件进本地队列；恢复后按 event_id 重放。
 *  - 同步失败必须返回明确状态，绝不假报成功。
 *
 * 依赖：无第三方库；浏览器原生 fetch + localStorage（可注入，便于测试）。
 * 审计基准：GitHub main fddf06450205955ebae46cf0c59e50d23a9c7a6a。
 */

export const DEFAULT_BASE = 'https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5';
export const SAVE_VERSION = 4;

/** 车库存档 10 键 + 剧情 2 键 + 旧键 2 键（与备份工具 v2.0 的 RESET_KEYS 一致） */
export const SYNC_KEYS = Object.freeze([
  'lrv2.garage.meta', 'lrv2.garage.coins', 'lrv2.garage.tx', 'lrv2.garage.owned',
  'lrv2.garage.current', 'lrv2.garage.rewards.story', 'lrv2.garage.rewards.study',
  'lrv2.garage.claims', 'lrv2.garage.achievements', 'lrv2.garage.reward-ledger',
  'littleRacingV2.story.chapter1', 'littleRacingV2.story.chapter2',
  'lrv2.vehicle', 'lrv2.driverSkin',
  'lrv2.garage.items', 'lrv2.garage.fragments',
]);

/** 设备私有：绝不上传、绝不被云端覆盖 */
export const DEVICE_PRIVATE_KEYS = Object.freeze([
  'littleRacingV2.music', 'littleRacingV2.voice', 'oldSanJuanKart.audio',
  'lrv2.fsHintSeen', 'r5_device', 'r5_device_pending',
]);

export const BIRTHDAY_IDS = Object.freeze(['birthday-star-6', 'six-star-supercar-2026']);
export const QUEUE_KEY = 'lrv2.sync.queue';
export const DEAD_KEY = 'lrv2.sync.rejected';
export const STATE_KEY = 'lrv2.sync.state';
export const CH_STATE = Object.freeze(['idle', 'playing', 'done']);

/* ---------- 工具（canonical 必须与服务端逐字一致） ---------- */

export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
export async function sha256Hex(s) {
  const t = typeof s === 'string' ? s : canonical(s);
  if (globalThis.crypto && globalThis.crypto.subtle) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // 非浏览器环境（Node 测试）由注入的 hashImpl 提供
  throw new Error('SHA256_UNAVAILABLE');
}
const asObj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
const asArr = v => Array.isArray(v) ? v : [];
const clone = v => JSON.parse(JSON.stringify(v));
const nowIso = () => new Date().toISOString();

function safeParse(s, fallback) {
  if (typeof s !== 'string' || !s) return fallback;
  try { return JSON.parse(s); } catch (_) { return fallback; }
}

/* ---------- 本地存档读取 ---------- */

export function readLocalSave(storage) {
  const g = k => storage.getItem(k);
  const j = (k, d) => safeParse(g(k), d);
  const coinsObj = asObj(j('lrv2.garage.coins', {}));
  return {
    coins: coinsObj,
    tx: asArr(j('lrv2.garage.tx', [])),
    owned: asObj(j('lrv2.garage.owned', {})),
    current: asObj(j('lrv2.garage.current', { vehicle: 'red' })),
    story: asObj(j('lrv2.garage.rewards.story', {})),
    study: asObj(j('lrv2.garage.rewards.study', {})),
    claims: asArr(j('lrv2.garage.claims', [])),
    achievements: asObj(j('lrv2.garage.achievements', {})),
    rewardLedger: asObj(j('lrv2.garage.reward-ledger', {})),
    chapter1: asObj(j('littleRacingV2.story.chapter1', { state: 'idle' })),
    chapter2: asObj(j('littleRacingV2.story.chapter2', { state: 'idle' })),
    meta: asObj(j('lrv2.garage.meta', { version: SAVE_VERSION })),
    items: asObj(j('lrv2.garage.items', {})), fragments: asObj(j('lrv2.garage.fragments', {})),
    raw: Object.fromEntries(SYNC_KEYS.map(k => [k, g(k)])),
  };
}

/** 字段权威与合并策略（P0-1 跨设备同步）见 docs/r5/SYNC-FIELD-AUTHORITY.md
 *  coins        服务端 ledger 权威；仅在服务端给出非负整数余额时覆盖，缺字段/非法值一律保留本地（绝不写 0）
 *  owned        并集：车辆权益单调，已购车辆不得因服务端缺字段而消失（生日车仍剔除）
 *  current      服务端合法车牌优先；缺字段保留本地（避免把新换的车打回红色）
 *  story/study/achievements/reward_ledger
 *               单调 map 键并集（P0-1 跨设备合并）：服务端缺则该键保留本地；同键数值取较大者、
 *               布尔取或、对象递归、数组并集。理由：另一台设备新完成的学习/剧情记录不得因
 *               本机未同步而消失（见 docs/r5/SYNC-CROSS-DEVICE-MERGE.md）
 *  claims        数组并集（按 id 去重，保留 slice(-60) 上限），不做整块替换
 *  items/fragments  服务端「有」才覆盖：缺字段或空对象且本地非空 → 保留本地（缺 ≠ 空 ≠ 删）
 *  chapter1/2   只前进不后退 idle<playing<done：另一台旧设备同步不得把 done 打回 idle
 *  meta/tx/driverSkin 永不写（本地 persist 维护）
 */
const CH_RANK = Object.freeze({ idle: 0, playing: 1, done: 2 });
const hasKeys = v => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0;
const hasItems = v => Array.isArray(v) && v.length > 0;
const asAt = at => ({ updatedAt: at });

/* ---------- 单调 map / 数组并集（不依赖服务端合并语义） ---------- */

const isPlainObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const finiteNum = v => (typeof v === 'number' && Number.isFinite(v)) ? v : null;

/** 同键逐叶合并，返回 {value, conflicts}。
 *  数值叶 → 取较大者（学习时长/计数类不因另一台设备落后而回退，也不重复累加）；
 *  布尔叶 → 或（记录一旦完成不因另一台设备缺该键而消失）；
 *  对象叶 → 递归；数组叶 → 并集去重；
 *  无法判定（同键一边数字一边对象、或两边都是不同字符串）→ 保留本地并计一次冲突，交人工复核。 */
export function mergeLeaf(local, server) {
  if (server === undefined && local === undefined) return { value: local, conflicts: 0 };
  if (local === undefined) return { value: server, conflicts: 0 };
  if (server === undefined) return { value: local, conflicts: 0 };
  if (isPlainObj(local) && isPlainObj(server)) return mergeMonotonicMap(server, local);
  if (Array.isArray(local) && Array.isArray(server)) return { value: unionList(server, local), conflicts: 0 };
  const ln = finiteNum(local), sn = finiteNum(server);
  if (ln !== null && sn !== null) return { value: Math.max(ln, sn), conflicts: 0 };
  if (typeof local === 'boolean' || typeof server === 'boolean') {
    return { value: Boolean(local) || Boolean(server), conflicts: 0 };
  }
  if (canonical(local) === canonical(server)) return { value: local, conflicts: 0 };
  return { value: local, conflicts: 1 };
}

/** 单调 map 键并集。serverValue 只决定同键冲突时的对比基线，本地键集不会被裁掉。 */
export function mergeMonotonicMap(serverValue, localValue) {
  const s = asObj(serverValue), l = asObj(localValue);
  const out = {};
  let conflicts = 0;
  for (const k of Object.keys(s)) out[k] = clone(s[k]);
  for (const k of Object.keys(l)) {
    if (!(k in out)) { out[k] = clone(l[k]); continue; }
    const r = mergeLeaf(l[k], out[k]);
    out[k] = r.value; conflicts += r.conflicts;
  }
  const hasS = Object.keys(s).length > 0, hasL = Object.keys(l).length > 0;
  return { value: out, conflicts, from: hasS ? (hasL ? 'merge' : 'server') : 'local' };
}

/** 数组并集：本地顺序在前，按 id（无 id 用规范化全文）去重。 */
export function unionList(serverValue, localValue) {
  const key = x => (isPlainObj(x) && x.id !== undefined) ? 'id:' + String(x.id) : 'v:' + canonical(x);
  const seen = new Set(), out = [];
  for (const x of asArr(localValue)) { const k = key(x); if (!seen.has(k)) { seen.add(k); out.push(clone(x)); } }
  for (const x of asArr(serverValue)) { const k = key(x); if (!seen.has(k)) { seen.add(k); out.push(clone(x)); } }
  return out;
}

/** 空/缺失 → 保留本地；否则服务端覆盖。返回 {value, from} 便于回归断言来源。 */
export function pickField(serverValue, localValue, kind) {
  if (kind === 'array') {
    return hasItems(serverValue) ? { value: serverValue, from: 'server' } : { value: localValue, from: 'local' };
  }
  return hasKeys(serverValue) ? { value: serverValue, from: 'server' } : { value: localValue, from: 'local' };
}

/** 剧情闸门：状态只前进不后退；本地更靠后时保留本地 */
export function advanceChapter(serverState, localState) {
  const s = CH_STATE.includes(serverState) ? serverState : 'idle';
  const l = CH_STATE.includes(localState) ? localState : 'idle';
  return CH_RANK[s] >= CH_RANK[l] ? s : l;
}

/** 把云端权威存档写回本地 14 键；绝不触碰设备私有键，绝不写生日车。
 *  与旧实现（main@3b57b7ec）的唯一差别：缺字段/空字段不再当作「清空」，改为保留本地；
 *  字段来源随返回值给出，便于测试断言「谁赢了」。 */
export function writeLocalSave(storage, save) {
  const s = asObj(save);
  if (!Object.keys(s).length) return { written: 0, skipped: true };
  const local = readLocalSave(storage);
  const at = Date.now();
  const put = (k, v) => storage.setItem(k, JSON.stringify(v));
  const sources = {};

  // owned：并集（权益单调），生日车一律剔除
  const owned = Object.assign({}, asObj(local.owned), asObj(s.owned));
  for (const id of BIRTHDAY_IDS) delete owned[id];
  sources.owned = Object.keys(asObj(s.owned)).length ? 'union' : 'local';

  // 金币：服务端 ledger 权威，但「缺字段」不等于 0 元
  const rawCoins = s.coins_balance;
  const coinsPresent = rawCoins !== undefined && rawCoins !== null && rawCoins !== '';
  const serverCoins = coinsPresent ? Number(rawCoins) : NaN;
  const coinsOk = coinsPresent && Number.isSafeInteger(serverCoins) && serverCoins >= 0;
  const coins = coinsOk ? serverCoins : Number(asObj(local.coins).coins || 0);
  sources.coins = coinsOk ? 'server' : 'local';
  const appliedRewards = hasItems(s.coin_rewards) ? asArr(s.coin_rewards) : asArr(asObj(local.coins).appliedRewards);

  let current = typeof s.current_vehicle === 'string' && s.current_vehicle ? s.current_vehicle : (asObj(local.current).vehicle || 'red');
  if (BIRTHDAY_IDS.includes(current)) current = 'red';
  sources.current = typeof s.current_vehicle === 'string' && s.current_vehicle ? 'server' : 'local';

  // P0-1：这四个 map 是「单调累积」语义（另一台设备新完成的学习/剧情/成就不得被本机抹掉），
  // 因此拉取侧也做键并集，而不只是「服务端有就整块覆盖」。
  const story = mergeMonotonicMap(s.story, local.story); sources.story = story.from;
  const study = mergeMonotonicMap(s.study, local.study); sources.study = study.from;
  const achievements = mergeMonotonicMap(s.achievements, local.achievements); sources.achievements = achievements.from;
  const ledger = mergeMonotonicMap(s.reward_ledger, local.rewardLedger); sources.reward_ledger = ledger.from;
  const serverClaims = asArr(s.claims);
  const claims = serverClaims.length
    ? { value: unionList(serverClaims, asArr(local.claims)), from: 'union' }
    : { value: asArr(local.claims), from: 'local' };
  sources.claims = claims.from;
  const conflicts = story.conflicts + study.conflicts + achievements.conflicts + ledger.conflicts;
  const chapter1 = advanceChapter(s.chapter1_state, asObj(local.chapter1).state);
  const chapter2 = advanceChapter(s.chapter2_state, asObj(local.chapter2).state);
  sources.chapter1 = chapter1 === s.chapter1_state ? 'server' : 'local';
  sources.chapter2 = chapter2 === s.chapter2_state ? 'server' : 'local';

  put('lrv2.garage.coins', { coins, ...asAt(at), appliedRewards });
  put('lrv2.garage.owned', owned);
  put('lrv2.garage.current', { vehicle: current, ...asAt(at) });
  put('lrv2.garage.rewards.story', story.value);
  put('lrv2.garage.rewards.study', study.value);
  put('lrv2.garage.claims', asArr(claims.value).slice(-60));
  put('lrv2.garage.achievements', achievements.value);
  put('lrv2.garage.reward-ledger', ledger.value);
  put('littleRacingV2.story.chapter1', { state: chapter1, ...asAt(at) });
  put('littleRacingV2.story.chapter2', { state: chapter2, ...asAt(at) });
  storage.setItem('lrv2.vehicle', current);
  let written = 11;
  for (const field of ['items', 'fragments']) {
    const localKey = field === 'items' ? local.items : local.fragments;
    const picked = pickField(s[field], asObj(localKey));
    sources[field] = picked.from;
    if (hasKeys(picked.value)) { put('lrv2.garage.' + field, picked.value); written++; }
  }
  // lrv2.garage.meta / .tx / .driverSkin 保留本地：tx 仅作展示，meta 版本由本地 persist 维护
  return { written, skipped: false, birthday_excluded: true, sources, conflicts };
}

/* ---------- 事件与补丁 ---------- */

const TX_KIND = Object.freeze({
  race: 'race_reward', purchase: 'purchase', grant: 'grant',
  import: 'grant', story: 'story_reward', reward: 'story_reward',
});

/** 从本地 tx 生成唯一事件；event_id = tx.id（跨设备稳定天然幂等键） */
export function eventsFromTx(tx) {
  const out = [];
  for (const t0 of asArr(tx)) {
    const t = asObj(t0);
    const id = String(t.id || '');
    const delta = Number(t.amount || 0);
    if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(id) || !Number.isInteger(delta)) continue;
    const payload = { txId: id, reason: String(t.reason || '') };
    if (t.vehicle_id) payload.vehicle_id = String(t.vehicle_id);
    const txt = JSON.stringify(payload);
    if (BIRTHDAY_IDS.some(b => txt.includes(b))) continue; // 生日车相关事件一律不上送
    out.push({ event_id: id, kind: TX_KIND[String(t.kind || '')] || 'grant', coin_delta: delta, payload });
  }
  return out;
}

const chRank = s => (CH_RANK[CH_STATE.includes(s) ? s : 'idle']);

/** 构造单调合并补丁；生日车 ID 在客户端就先剔除。
 *  P0-1：patch 必须与「本次刚拉到的服务端状态」取并集后再上传。
 *  服务端对 patch 各字段的合并语义尚未验证（生产只读通道不在会话内，见文档 §5），
 *  若按最小实现「整块替换」，落后设备的一次同步就会把另一台设备新写的学习/剧情/认领记录覆盖掉。
 *  客户端先并集 → 服务端无论 replace 还是 union 语义都不会丢记录（tests/sync-cross-device-merge 有 A/B）。 */
export function buildPatch(local, serverSave) {
  const l = asObj(local), s = asObj(serverSave);
  const owned = Object.assign({}, asObj(s.owned), asObj(l.owned));
  for (const id of BIRTHDAY_IDS) delete owned[id];
  let current = asObj(l.current).vehicle || 'red';
  if (BIRTHDAY_IDS.includes(current)) current = 'red';
  const localCh1 = asObj(l.chapter1).state, localCh2 = asObj(l.chapter2).state;
  const ch1 = chRank(s.chapter1_state) > chRank(localCh1) ? s.chapter1_state : localCh1;
  const ch2 = chRank(s.chapter2_state) > chRank(localCh2) ? s.chapter2_state : localCh2;
  return {
    owned,
    current_vehicle: current,
    chapter1_state: CH_STATE.includes(ch1) ? ch1 : 'idle',
    chapter2_state: CH_STATE.includes(ch2) ? ch2 : 'idle',
    story: mergeMonotonicMap(s.story, l.story).value,
    study: mergeMonotonicMap(s.study, l.study).value,
    achievements: mergeMonotonicMap(s.achievements, l.achievements).value,
    reward_ledger: mergeMonotonicMap(s.reward_ledger, l.rewardLedger).value,
    claims: unionList(asArr(s.claims), asArr(l.claims)).slice(-60),
    coin_rewards: unionList(asArr(s.coin_rewards), asArr(asObj(l.coins).appliedRewards)),
  };
}

function readQueue(storage) {
  const q = asObj(safeParse(storage.getItem(QUEUE_KEY), {}));
  return asArr(q.events);
}
function writeQueue(storage, events) {
  storage.setItem(QUEUE_KEY, JSON.stringify({ updatedAt: Date.now(), events }));
}

/* ---------- 主模块 ---------- */

export function createFamilySync(opts = {}) {
  const base = String(opts.baseUrl || DEFAULT_BASE).replace(/\/$/, '');
  const storage = opts.storage || globalThis.localStorage;
  const fetchImpl = opts.fetchImpl || globalThis.fetch.bind(globalThis);
  const hashImpl = opts.hashImpl || sha256Hex;
  const deviceToken = String(opts.deviceToken || storage.getItem('r5_device') || '');
  const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : () => {};
  const MAX_EVENTS = 100;

  function setState(status, extra) {
    const st = Object.assign({ status, at: nowIso(), synced: status === 'SYNCED' }, extra || {});
    try { storage.setItem(STATE_KEY, JSON.stringify(st)); } catch (_) { /* 存储不可用不影响返回 */ }
    onStatus(st);
    return st;
  }

  async function post(route, body) {
    const r = await fetchImpl(base + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-r5-device': deviceToken },
      body: JSON.stringify(body || {}),
    });
    const text = await r.text();
    let j; try { j = JSON.parse(text); } catch (_) { j = { raw: text }; }
    if (!r.ok) { const e = new Error(j.error || ('HTTP_' + r.status)); e.status = r.status; e.body = j; throw e; }
    return j;
  }

  function quarantineRejected(rejected) {
    const dead = asArr(rejected).filter(x => x.reason !== 'DUPLICATE_EVENT_ID_IN_REQUEST');
    if (!dead.length) return;
    const queued = readQueue(storage), old = asArr(safeParse(storage.getItem(DEAD_KEY), []));
    for (const rejection of dead) {
      const event = queued.find(e => e.event_id === rejection.event_id);
      old.push({event: event || null, ...rejection, at: nowIso()});
    }
    storage.setItem(DEAD_KEY, JSON.stringify(old));
    const ids = new Set(dead.map(x => x.event_id));
    writeQueue(storage, queued.filter(e => !ids.has(e.event_id)));
  }

  /** 断网/离线时把事件安全入队；恢复后由 sync() 重放 */
  function queueEvent(e) {
    const q = readQueue(storage);
    q.push(e);
    writeQueue(storage, q);
    return setState('QUEUED_OFFLINE', { queued: q.length });
  }

  function grantItem(itemId, qty = 1, kind = 'item_grant') {
    return queueEvent({ event_id: 'item_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9),
      kind, coin_delta: 0, payload: { item_id: String(itemId), quantity_delta: Number(qty) } });
  }

  /** 核心同步：GET → POST sync（含冲突重试）→ 写回本地；任何失败都不假报成功 */
  async function sync() {
    if (!deviceToken) return setState('ERROR', { error: 'R5_DEVICE_REQUIRED' });
    let view;
    try {
      view = await post('/v1/racing/save/get', {});
    } catch (e) {
      return setState('OFFLINE', { error: String(e.message || e), http: e.status || 0 });
    }
    if (view.status !== 'OK') {
      return setState(view.status || 'ERROR', { error: view.status, birthday_owned: view.birthday_owned === true });
    }

    const local = readLocalSave(storage);
    // 关键：patch 以本次 GET 到的服务端状态为基线取并集（不是「我本地那份」）
    const patch = buildPatch(local, view.save);
    const queued = readQueue(storage);
    const events = queued.concat(eventsFromTx(local.tx)).slice(0, MAX_EVENTS);
    let revision = view.save ? Number(view.save.revision) : 0;
    let out;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        out = await post('/v1/racing/save/sync', { expected_revision: revision, events, patch });
      } catch (e) {
        return setState('OFFLINE', { error: String(e.message || e), http: e.status || 0, queued: queued.length });
      }
      if (out.status === 'APPLIED') break;
      if (out.status === 'REVISION_CONFLICT' && Number.isInteger(out.revision)) {
        const refreshed = await post('/v1/racing/save/get', {});
        if (refreshed.status !== 'OK' || !refreshed.save) return setState(refreshed.status || 'ERROR');
        revision = Number(refreshed.save.revision); continue;
      }
      // Permanent rejects are archived with payload, never silently discarded.
      quarantineRejected(out.rejected_events);
      // DENIED / ERROR / SYNC_DISABLED_PROD / MIGRATION_* 一律明确失败
      return setState(out.status || 'ERROR', { error: out.error || out.status, zero_write: out.zero_write !== false, rejected_events: asArr(out.rejected_events),
        coins: out.coins_balance ?? out.save?.coins_balance ?? null,
        existing_event_conflicts: out.existing_event_conflicts || 0, save: out.save || null });
    }
    if (!out || out.status !== 'APPLIED' || !out.save) {
      return setState(out?.status === 'REVISION_CONFLICT' ? 'REVISION_CONFLICT' : 'ERROR', { error: 'R5_SYNC_NO_CONFIRMED_RESULT', queued: readQueue(storage).length });
    }

    quarantineRejected(out.rejected_events);
    writeLocalSave(storage, out.save);
    // 只清除服务端明确确认（applied / duplicate）的队列事件；
    // 被拒绝或未确认的必须保留，否则断网期间的道具/碎片事件会被误清空
    const confirmed = new Set([...asArr(out.applied_events), ...asArr(out.duplicate_events)]);
    const unconfirmed = readQueue(storage).filter(e => !confirmed.has(e.event_id));
    writeQueue(storage, unconfirmed);
    return setState(asArr(out.rejected_events).length ? 'REVIEW_REQUIRED' : 'SYNCED', {
      revision: out.revision, coins: Number(out.save.coins_balance || 0),
      birthday_owned: out.birthday_owned === true,
      warnings: asArr(out.warnings), rejected_events: asArr(out.rejected_events),
    });
  }

  /** 首次迁移：导出每设备原始备份（与备份工具 v2.0 同形），不做任何自动合并 */
  async function exportRawBackup(deviceLabel = 'device') {
    const keys = [];
    const exportKeys = new Set(SYNC_KEYS);
    for (let i=0; i < (storage.length || 0); i++) { const k = storage.key(i); if (k?.startsWith('lrv2.garage.backup.')) exportKeys.add(k); }
    for (const k of [...exportKeys].sort()) {
      const value = storage.getItem(k);
      if (typeof value !== 'string') continue;
      keys.push({ key: k, value, bytes: new TextEncoder().encode(value).length,
        chars: value.length, sha256: await hashImpl(value) });
    }
    return {
      tool: 'lrv2-backup-restore', version: '2.0', hashAlgo: 'SHA-256', scope: 'racing-save-only',
      exportedAt: nowIso(), origin: globalThis.location ? globalThis.location.origin : 'unknown',
      device: deviceLabel, count: keys.length,
      manifestSha256: await hashImpl(keys.map(k => k.key + ':' + k.sha256).sort().join('\n')), keys,
    };
  }

  async function uploadBackup(payload) {
    const digest = await hashImpl(canonical(payload));
    return post('/v1/racing/backup/put', { payload, sha256: digest, source: 'A-raw-backup-v2.0' });
  }
  const getMigrationReport = () => post('/v1/racing/migration/report', {});
  /** 必须由家长显式确认后才调用；服务端仍会做冲突复核 */
  const confirmMigration = confirmation => post('/v1/racing/migration/confirm', {
    expected_revision: confirmation.expected_revision, confirmation,
  });

  return {
    sync, queueEvent, grantItem, useItem: (id, q) => grantItem(id, -(Math.abs(Number(q) || 1)), 'item_use'),
    changeFragment: (id, delta) => queueEvent({
      event_id: 'frag_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9),
      kind: 'fragment_change', coin_delta: 0,
      payload: { item_id: String(id), quantity_delta: Number(delta) },
    }),
    exportRawBackup, uploadBackup, getMigrationReport, confirmMigration,
    readLocalSave: () => readLocalSave(storage),
    writeLocalSave: s => writeLocalSave(storage, s),
    buildPatch: save => buildPatch(readLocalSave(storage), save),
    getState: () => asObj(safeParse(storage.getItem(STATE_KEY), {})),
    deviceReady: Boolean(deviceToken),
  };
}

export default createFamilySync;
