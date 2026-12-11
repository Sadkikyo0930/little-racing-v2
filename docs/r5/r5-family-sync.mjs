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

/**
 * 服务端 save 里属于「关键权威」的字段。缺这些字段说明服务端没给全（或合同变更）：
 * 既不能按「缺失=空」把本地抹掉，也不能对外报 SYNCED。
 * 依据：SUPERVISOR 7550598518「批准在隔离候选最小修复缺失字段保留本地（区分缺失与显式空/删除，
 * 权威金币/车辆/生日车及旧档保护不变；缺关键权威字段应拒绝或安全重读，不伪报SYNCED）」。
 */
export const AUTHORITATIVE_SAVE_FIELDS = Object.freeze(['coins_balance', 'owned', 'current_vehicle']);

/** 字段「在场」判定：缺失（键不存在 / undefined / null）≠ 显式空（{} / [] / ''） */
export function hasSaveField(save, key) {
  const s = asObj(save);
  return Object.prototype.hasOwnProperty.call(s, key) && s[key] !== null && s[key] !== undefined;
}

/** 返回服务端 save 缺失的关键权威字段（空数组=齐全） */
export function missingAuthoritativeFields(save) {
  return AUTHORITATIVE_SAVE_FIELDS.filter(k => !hasSaveField(save, k));
}

/* ---------- 类型 / 非法值校验（CLOSEOUT-20261210 第 2 项） ----------
 * 「键存在」不等于「值可用」：coins_balance 若是 "5000"/-1/NaN，owned 若是数组，
 * claims 若是对象，直接写回本地会把存档写坏，却仍然报 SYNCED。
 * 这里只做**不改语义**的校验，判定不了的字段一律保留本地现值，绝不猜。 */
/* 主管 7581049666：`COIN_MAX=1e9` 没有合同依据，**已删除**，不新增业务上限。
   客户端只判「非负 + JS 安全整数」；具体业务上限由服务端合同决定，客户端不臆造。 */
function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function validCoins(v) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function validVehicleId(v) {
  // 生日车 id 是合法车辆 id（写回时按规则回落 red，见 writeLocalSave），不算非法值。
  return typeof v === 'string' && v.length > 0 && v.length <= 40;
}

/** 逐字段返回非法原因；空数组=全部可用。仅覆盖会被写回本地的字段。 */
export function invalidAuthoritativeFields(save) {
  const s = asObj(save);
  const bad = [];
  if (hasSaveField(s, 'coins_balance') && !validCoins(s.coins_balance)) bad.push('coins_balance');
  if (hasSaveField(s, 'owned') && !isPlainObject(s.owned)) bad.push('owned');
  if (hasSaveField(s, 'current_vehicle') && !validVehicleId(s.current_vehicle)) bad.push('current_vehicle');
  for (const k of ['story', 'study', 'achievements', 'reward_ledger', 'items', 'fragments']) {
    if (hasSaveField(s, k) && !isPlainObject(s[k])) bad.push(k);
  }
  if (hasSaveField(s, 'claims') && !Array.isArray(s.claims)) bad.push('claims');
  if (hasSaveField(s, 'coin_rewards') && !Array.isArray(s.coin_rewards)) bad.push('coin_rewards');
  return bad;
}

/** 单次判定：缺失 + 非法。ok=true 才允许当作「可写入的权威存档」。 */
export function inspectSave(save) {
  const missing = missingAuthoritativeFields(save);
  const invalid = invalidAuthoritativeFields(save);
  return {ok: missing.length === 0 && invalid.length === 0, missing, invalid};
}

/**
 * 把云端存档写回本地；**只写服务端实际返回的字段**，缺失字段保留本地现值。
 * 绝不触碰设备私有键，绝不写生日车，不改 meta / tx / driverSkin（仍由本地维护）。
 * 返回值区分「写了什么 / 保留了哪些缺失字段 / 哪些关键权威字段缺失」。
 */
export function writeLocalSave(storage, save) {
  const s = asObj(save);
  const authoritativeMissing = missingAuthoritativeFields(s);
  if (!Object.keys(s).length) {
    return { written: 0, skipped: true, preserved: [...SYNC_KEYS_PRESERVED_WHEN_EMPTY], missing: [...SYNC_KEYS_PRESERVED_WHEN_EMPTY],
      authoritative_missing: authoritativeMissing, birthday_excluded: true };
  }
  const local = readLocalSave(storage);
  const at = Date.now();
  const put = (k, v) => { storage.setItem(k, JSON.stringify(v)); return 1; };
  const preserved = [];
  let written = 0;

  // 非法值不写入：宁可保留本地余额并如实回报，也不把 NaN/负数写进存档。
  if (hasSaveField(s, 'coins_balance') && validCoins(s.coins_balance)) {
    const prevCoins = asObj(local.coins);
    // appliedRewards 单独判断：服务端不给就保留本地，不能顺带清空（同请求内刚授予的奖励也在里面）
    written += put('lrv2.garage.coins', {
      coins: s.coins_balance, updatedAt: at,
      appliedRewards: hasSaveField(s, 'coin_rewards') && Array.isArray(s.coin_rewards)
        ? s.coin_rewards : asArr(prevCoins.appliedRewards),
    });
    if (!hasSaveField(s, 'coin_rewards')) preserved.push('coin_rewards');
  } else { preserved.push('coins_balance'); }

  if (hasSaveField(s, 'owned') && isPlainObject(s.owned)) {
    const owned = Object.assign({}, s.owned);
    for (const id of BIRTHDAY_IDS) delete owned[id];
    written += put('lrv2.garage.owned', owned);
  } else { preserved.push('owned'); }

  let current = null;
  if (hasSaveField(s, 'current_vehicle') && typeof s.current_vehicle === 'string') {
    current = BIRTHDAY_IDS.includes(s.current_vehicle) ? 'red' : s.current_vehicle;
    written += put('lrv2.garage.current', { vehicle: current, updatedAt: at });
    storage.setItem('lrv2.vehicle', current); written += 1;
  } else { preserved.push('current_vehicle'); }

  const map = [
    ['story', 'lrv2.garage.rewards.story', asObj],
    ['study', 'lrv2.garage.rewards.study', asObj],
    ['claims', 'lrv2.garage.claims', v => asArr(v).slice(-60)],
    ['achievements', 'lrv2.garage.achievements', asObj],
    ['reward_ledger', 'lrv2.garage.reward-ledger', asObj],
    ['items', 'lrv2.garage.items', asObj],
    ['fragments', 'lrv2.garage.fragments', asObj],
  ];
  for (const [field, key, norm] of map) {
    if (hasSaveField(s, field) && (field === 'claims' ? Array.isArray(s[field]) : isPlainObject(s[field]))) {
      written += put(key, norm(s[field]));
    }
    else preserved.push(field);
  }
  for (const [field, key] of [['chapter1_state', 'littleRacingV2.story.chapter1'], ['chapter2_state', 'littleRacingV2.story.chapter2']]) {
    if (hasSaveField(s, field) && CH_STATE.includes(s[field])) {
      written += put(key, { state: s[field], updatedAt: at });
    } else preserved.push(field);
  }
  // lrv2.garage.meta / .tx / .driverSkin 保留本地：tx 仅作展示，meta 版本由本地 persist 维护
  return { written, skipped: false, birthday_excluded: true, preserved, missing: preserved.slice(),
    authoritative_missing: authoritativeMissing, authoritative_invalid: invalidAuthoritativeFields(s) };
}

/** 空 save（无任何字段）时本就一律保留的本地字段清单，仅用于回报可读性 */
const SYNC_KEYS_PRESERVED_WHEN_EMPTY = Object.freeze([
  'coins_balance', 'coin_rewards', 'owned', 'current_vehicle', 'story', 'study', 'claims',
  'achievements', 'reward_ledger', 'items', 'fragments', 'chapter1_state', 'chapter2_state',
]);

/* ---------- 事件与补丁 ---------- */

const TX_KIND = Object.freeze({
  race: 'race_reward', purchase: 'purchase', grant: 'grant',
  import: 'grant', story: 'story_reward', reward: 'story_reward',
});

/**
 * 本地 tx 的三种结局（REVIEW-RG）：
 *  - 'event'             ：生成可上送事件；
 *  - 'birthday_excluded' ：生日车相关，**按设计永不上送**（不是脏数据，不得阻塞队列）；
 *  - 'invalid'           ：id 非法 / 金额非整数，才需要进 quarantined 等家长检查。
 * 二者混为一谈会让「合法排除」冻结整机同步（RF-F2 的真实症状）。
 */
export const TX_SKIP_REASONS = Object.freeze({
  BIRTHDAY_EXCLUDED: 'BIRTHDAY_EXCLUDED',
  INVALID_TX_ID: 'INVALID_TX_ID',
  INVALID_AMOUNT: 'INVALID_AMOUNT',
});

/** 单个 tx 的分类结果：{outcome:'event'|'birthday_excluded'|'invalid', reason, event} */
export function classifyTx(t0) {
  const t = asObj(t0);
  const id = String(t.id || '');
  const delta = Number(t.amount || 0);
  if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(id))
    return {outcome: 'invalid', reason: TX_SKIP_REASONS.INVALID_TX_ID, event: null};
  if (!Number.isInteger(delta))
    return {outcome: 'invalid', reason: TX_SKIP_REASONS.INVALID_AMOUNT, event: null};
  const payload = { txId: id, reason: String(t.reason || '') };
  if (t.vehicle_id) payload.vehicle_id = String(t.vehicle_id);
  const txt = JSON.stringify(payload);
  // 生日车相关事件一律不上送：这是有意排除，不是无效数据。
  if (BIRTHDAY_IDS.some(b => txt.includes(b)))
    return {outcome: 'birthday_excluded', reason: TX_SKIP_REASONS.BIRTHDAY_EXCLUDED, event: null};
  return {outcome: 'event', reason: null,
    event: { event_id: id, kind: TX_KIND[String(t.kind || '')] || 'grant', coin_delta: delta, payload }};
}

/**
 * 与 eventsFromTx 同语义的「带原因」版本：合法排除与真无效分开上报，
 * 供同步控制器决定「跳过」还是「阻塞待检查」。events 与 eventsFromTx 逐字段一致。
 */
export function eventsFromTxDetailed(tx) {
  const events = [], skipped = [];
  for (const t0 of asArr(tx)) {
    const c = classifyTx(t0);
    if (c.outcome === 'event') events.push(c.event);
    else skipped.push({txId: String(asObj(t0).id || ''), reason: c.reason, outcome: c.outcome});
  }
  return {events, skipped};
}

/** 从本地 tx 生成唯一事件；event_id = tx.id（跨设备稳定天然幂等键） */
export function eventsFromTx(tx) {
  return eventsFromTxDetailed(tx).events;
}

/** 构造单调合并补丁；生日车 ID 在客户端就先剔除 */
export function buildPatch(local) {
  const l = asObj(local);
  const owned = Object.assign({}, asObj(l.owned));
  for (const id of BIRTHDAY_IDS) delete owned[id];
  let current = asObj(l.current).vehicle || 'red';
  if (BIRTHDAY_IDS.includes(current)) current = 'red';
  return {
    owned,
    current_vehicle: current,
    chapter1_state: CH_STATE.includes(asObj(l.chapter1).state) ? asObj(l.chapter1).state : 'idle',
    chapter2_state: CH_STATE.includes(asObj(l.chapter2).state) ? asObj(l.chapter2).state : 'idle',
    story: asObj(l.story), study: asObj(l.study), achievements: asObj(l.achievements),
    reward_ledger: asObj(l.rewardLedger), claims: asArr(l.claims),
    coin_rewards: asArr(asObj(l.coins).appliedRewards),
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
    const patch = buildPatch(local);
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
        /* 主管 7581049666：重读的 revision **不得倒退**。服务端若返回比已知更小的值
           （乱序/缓存/异常），沿用已知较大值，避免拿更陈旧的期望值反复冲突。 */
        const rereadRev = Number(refreshed.save.revision);
        revision = Number.isInteger(rereadRev) ? Math.max(revision, rereadRev) : revision;
        continue;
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
    // F6b 修复：服务端返回的 save 缺关键权威字段时，先做一次「安全重读」，仍缺则明确失败，
    // 绝不按缺失值清空本地、也绝不报 SYNCED（SUPERVISOR 7550598518）。
    let save = asObj(out.save);
    let reread = null;
    let missingAuthoritative = missingAuthoritativeFields(save);
    let invalidAuthoritative = invalidAuthoritativeFields(save);
    // 缺失或类型非法都算「这份响应不能当权威存档用」：先做一次安全重读，再决定状态。
    if (missingAuthoritative.length || invalidAuthoritative.length) {
      try {
        const refreshed = await post('/v1/racing/save/get', {});
        const rs = refreshed.status === 'OK' ? asObj(refreshed.save) : null;
        if (rs && !missingAuthoritativeFields(rs).length && !invalidAuthoritativeFields(rs).length) {
          save = rs; reread = 'OK'; missingAuthoritative = []; invalidAuthoritative = [];
        } else { reread = refreshed.status || 'INCOMPLETE'; }
      } catch (e) { reread = 'OFFLINE'; }
    }
    /* CLOSEOUT-20261210：写入 / 出队 / revision 的先后关系（不可用响应整轮不落地）
     *   1) 响应存档「缺关键权威字段」或「类型非法」→ 先安全重读一次 GET；
     *   2) 重读仍不可用 → **本轮既不写本地也不出队**，直接返回明确状态：
     *      队列保留原事件（event_id 幂等，重发不会重复入账），本地存档保持原值；
     *   3) 只有可用存档才写本地 + 只清除服务端已确认（applied/duplicate）的事件；
     *   4) revision 以重读成功时的服务端 revision 为准，否则回落到本次同步返回的 revision。 */
    if (missingAuthoritative.length || invalidAuthoritative.length) {
      return setState(invalidAuthoritative.length ? 'SAVE_INVALID_AUTHORITATIVE' : 'SAVE_INCOMPLETE_AUTHORITATIVE', {
        revision: out.revision,
        coins: hasSaveField(save, 'coins_balance') && typeof save.coins_balance === 'number' ? save.coins_balance : null,
        birthday_owned: out.birthday_owned === true, warnings: asArr(out.warnings),
        rejected_events: asArr(out.rejected_events), missing_authoritative: missingAuthoritative,
        invalid_authoritative: invalidAuthoritative, queued: readQueue(storage).length,
        preserved_fields: [], save_reread: reread || 'NOT_ATTEMPTED',
        local_write: 'SKIPPED_UNUSABLE_SAVE', dequeue: 'SKIPPED_UNUSABLE_SAVE',
      });
    }
    const writeRes = writeLocalSave(storage, save);
    // 只清除服务端明确确认（applied / duplicate）的队列事件；
    // 被拒绝或未确认的必须保留，否则断网期间的道具/碎片事件会被误清空
    // REVIEW-F: normalise server confirmations (id string or {event_id} object) to ids.
    const confirmedIds = (arr) => asArr(arr)
      .map(x => (typeof x === 'string' ? x : (asObj(x).event_id || '')))
      .filter(x => typeof x === 'string' && x.length > 0);
    const confirmed = new Set([...confirmedIds(out.applied_events), ...confirmedIds(out.duplicate_events)]);
    const unconfirmed = readQueue(storage).filter(e => !confirmed.has(e.event_id));
    writeQueue(storage, unconfirmed);
    return setState(asArr(out.rejected_events).length ? 'REVIEW_REQUIRED' : 'SYNCED', {
      /* revision 单调：重读成功时取「重读值」与「本次响应值」的较大者，绝不倒退。 */
      revision: Math.max(Number(out.revision) || 0,
        reread === 'OK' ? (Number(save.revision ?? out.revision) || 0) : 0),
      coins: Number(save.coins_balance || 0),
      birthday_owned: out.birthday_owned === true,
      warnings: asArr(out.warnings), rejected_events: asArr(out.rejected_events),
      preserved_fields: writeRes.preserved, save_reread: reread || 'NOT_ATTEMPTED',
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
    buildPatch: () => buildPatch(readLocalSave(storage)),
    getState: () => asObj(safeParse(storage.getItem(STATE_KEY), {})),
    deviceReady: Boolean(deviceToken),
  };
}

export default createFamilySync;
