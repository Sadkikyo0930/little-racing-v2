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
 *
 * 2026-12-12 CROSS-DEVICE-INTEGRATE：本文件在 a4c074ea（main + 34 提交累积安全候选，
 * 含 REVIEW-RG 生日车合法排除 / HUD 重绘 / F6b 缺字段保留 / CLOSEOUT 类型校验）之上，
 * 只增量加入「跨设备单调并集」（见下方 mergeMonotonicMap 段），既有校验与保留语义一律不动。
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
/** 章节只前进不后退的顺序（idle<playing<done） */
export const CH_RANK = Object.freeze({ idle: 0, playing: 1, done: 2 });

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

/* ---------- 跨设备单调合并（P0-1，SUPERVISOR-1419 第 3/4 项） ----------
 * 为什么必须并集：
 *  - 拉取侧若「服务端有就整块覆盖」，本机尚未上传的新增（另一台设备刚写完的学习/剧情/认领）
 *    会被抹掉；上传侧若「我本地整块覆盖」，又抹掉另一台设备的增量。
 *  - 因此两侧都做键并集；同键冲突按类型单调处理：数值取大、布尔取或、数组并集、对象递归。
 *  - **口径限制（SUPERVISOR-1620 第 6 项）**：数值取大对「每日学习时长」只是**下界**——
 *    两台设备各学 20/30 分钟时，取 30 而不是 50；真实语义应是「两台设备时长相加或按服务端
 *    会话去重」，本轮**做不到**也不假装做到。因此本模块**不声称精确合并**，也**不触碰**
 *    1800 秒（30 分钟）每日上限规则：该规则仍由原学习闸门/服务端判定，客户端合并只保证
 *    「不因另一台设备落后而回退」，绝不抬高或改变闸门阈值。
 *    布尔取或（一旦完成不得因对方缺该键而消失）、数组按 id 并集、对象递归。
 *  - 无法判定（同键一边数字一边对象、或两个不同字符串）→ 保留本地并计 conflicts，交人工复核，
 *    绝不猜、不静默取一边。
 */
const isPlainObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const finiteNum = v => (typeof v === 'number' && Number.isFinite(v)) ? v : null;

/** 同键逐叶合并，返回 {value, conflicts} */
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

/** 单调 map 键并集：serverValue 只作同键比较基线，本地键集不会被裁掉 */
export function mergeMonotonicMap(serverValue, localValue) {
  const s = asObj(serverValue), l = asObj(localValue);
  const out = {};
  let conflicts = 0;
  for (const k of Object.keys(s)) out[k] = JSON.parse(JSON.stringify(s[k]));
  for (const k of Object.keys(l)) {
    if (!(k in out)) { out[k] = JSON.parse(JSON.stringify(l[k])); continue; }
    const r = mergeLeaf(l[k], out[k]);
    out[k] = r.value; conflicts += r.conflicts;
  }
  const hasS = Object.keys(s).length > 0, hasL = Object.keys(l).length > 0;
  return { value: out, conflicts, from: hasS ? (hasL ? 'merge' : 'server') : 'local' };
}

/** 数组并集：本地顺序在前，按 id（无 id 用规范化全文）去重 */
export function unionList(serverValue, localValue) {
  const key = x => (isPlainObj(x) && x.id !== undefined) ? 'id:' + String(x.id) : 'v:' + canonical(x);
  const seen = new Set(), out = [];
  for (const x of asArr(localValue)) { const k = key(x); if (!seen.has(k)) { seen.add(k); out.push(JSON.parse(JSON.stringify(x))); } }
  for (const x of asArr(serverValue)) { const k = key(x); if (!seen.has(k)) { seen.add(k); out.push(JSON.parse(JSON.stringify(x))); } }
  return out;
}

/* ---------- owned 权益来源核验（SUPERVISOR-1620 `7648108167` 第 4 项） ----------
 * 上一版用「本地 tx / reward-ledger / claims」当权益凭据 —— 那只证明**本机**出现过该记录，
 * 既不证明家庭归属，也不是服务端授权凭证；本地存储可被任意写入，据此授云权益等于把注入变成权益。
 * 本轮改为**只认服务端**：
 *   可同步 owned = 服务端本次返回的 owned ∪（本地 owned ∩ 服务端曾确认过的 id）。
 * 「曾确认」集合 `lrv2.sync.owned.confirmed` 只在**服务端响应成功落盘**时由响应内容生成，
 * 不接受任何本地购买记录作证据；真实购车权益由服务端按 purchase 事件判定后下发，客户端不授权益。
 * 生日车恒剔除；被拒 id 与原因回传（owned_dropped），不静默吞掉。
 */
export const OWNED_CONFIRMED_KEY = 'lrv2.sync.owned.confirmed';

/** 读取「服务端曾确认过的车辆权益」集合 */
export function readConfirmedOwned(storage) {
  return asArr(safeParse(storage.getItem(OWNED_CONFIRMED_KEY), []));
}

/** 只在服务端响应成功落盘后调用：用响应里的 owned 覆盖确认集合（不做本地并集） */
export function writeConfirmedOwned(storage, serverOwned) {
  const ids = Object.keys(asObj(serverOwned)).filter(id => !BIRTHDAY_IDS.includes(id));
  storage.setItem(OWNED_CONFIRMED_KEY, JSON.stringify(ids));
  return ids.length;
}

/**
 * 计算可安全同步的 owned：
 *   服务端 owned（权威）∪（本地 owned ∩ 服务端曾确认）；生日车一律剔除。
 * 返回 {owned, dropped:[{id, reason}], confirmed}
 */
export function resolveOwned(serverOwned, local, confirmed = []) {
  const out = {};
  for (const [id, v] of Object.entries(asObj(serverOwned))) {
    if (BIRTHDAY_IDS.includes(id)) continue;
    out[id] = v;
  }
  const authorized = new Set(asArr(confirmed).map(x => String(x)));
  const dropped = [];
  for (const [id, v] of Object.entries(asObj(asObj(local).owned))) {
    if (BIRTHDAY_IDS.includes(id)) continue;
    if (id in out) continue;
    if (!authorized.has(String(id))) {
      dropped.push({ id, reason: 'NO_SERVER_AUTHORIZATION' });
      continue;
    }
    out[id] = v;
  }
  return { owned: out, dropped, confirmed: [...authorized] };
}

/**
 * 把云端存档写回本地；**只写服务端实际返回的字段**，缺失字段保留本地现值。
 * 绝不触碰设备私有键，绝不写生日车，不改 meta / tx / driverSkin（仍由本地维护）。
 * 返回值区分「写了什么 / 保留了哪些缺失字段 / 哪些关键权威字段缺失」。
 */
export function writeLocalSave(storage, save, opts = {}) {
  const s = asObj(save);
  /* SUPERVISOR-1316 第 5 项：story/study 的「缺失 vs 显式空」尚未裁决，
   * 先禁止破坏性覆盖——云端显式空而本机该字段有键时不写、不算「服务端已清空」，
   * 并如实回报 held（held_local_conflict）。items/fragments 仍维持显式空=清空的既有口径。
   * 口径裁决后可由 allowDestructiveEmptyStory:true 一键恢复旧行为（见 T3b 回归）。 */
  const allowDestructiveEmptyStory = opts.allowDestructiveEmptyStory === true;
  const held = [];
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

  let ownedDropped = [];
  if (hasSaveField(s, 'owned') && isPlainObject(s.owned)) {
    // 服务端 owned 权威；本地只补「服务端曾确认过」的权益（客户端不授权益）
    const resolved = resolveOwned(s.owned, local, readConfirmedOwned(storage));
    ownedDropped = resolved.dropped;
    written += put('lrv2.garage.owned', resolved.owned);
    writeConfirmedOwned(storage, s.owned);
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
  // 累积型字段：双方都有数据时取单调并集；服务端**显式空**仍按 F6b/T3 口径当作权威清空
  //（空 {} 不是「缺失」，不能被本地旧键填回去——否则删档/清空永远无法生效）。
  // items/fragments 同样保留 F6b 语义：缺失保留本地、显式空即权威清空（不复活已耗尽碎片）。
  const MONOTONIC = { story: 'story', study: 'study', achievements: 'achievements', reward_ledger: 'rewardLedger' };
  let conflicts = 0;
  const sources = {};
  for (const [field, key, norm] of map) {
    if (hasSaveField(s, field) && (field === 'claims' ? Array.isArray(s[field]) : isPlainObject(s[field]))) {
      if (field === 'claims') {
        const serverClaims = asArr(s.claims);
        const merged = serverClaims.length ? unionList(serverClaims, asArr(local.claims)) : [];
        sources.claims = merged.length ? 'union' : 'server';
        written += put(key, merged.slice(-60));
      } else if (MONOTONIC[field]) {
        const serverMap = asObj(s[field]);
        const localHasKeys = Object.keys(asObj(local[MONOTONIC[field]])).length > 0;
        if (!Object.keys(serverMap).length && localHasKeys && !allowDestructiveEmptyStory && (field === 'story' || field === 'study')) {
          // 未裁决前不清本机独有剧情/学习记录，也不把「没清」伪装成 server 来源
          sources[field] = 'held_local_conflict';
          held.push(field); conflicts += 1;
        } else if (!Object.keys(serverMap).length) {
          sources[field] = 'server';           // 显式空 = 权威清空
          written += put(key, {});
        } else {
          const r = mergeMonotonicMap(serverMap, local[MONOTONIC[field]]);
          conflicts += r.conflicts;
          sources[field] = r.from;
          written += put(key, r.value);
        }
      } else {
        // items / fragments：显式空 = 权威清空（已耗尽碎片不得因「空当缺失」被复活）
        sources[field] = 'server';
        written += put(key, norm(s[field]));
      }
    }
    else { preserved.push(field); sources[field] = 'local'; }
  }
  for (const [field, key, localState] of [
    ['chapter1_state', 'littleRacingV2.story.chapter1', asObj(local.chapter1).state],
    ['chapter2_state', 'littleRacingV2.story.chapter2', asObj(local.chapter2).state],
  ]) {
    if (hasSaveField(s, field) && CH_STATE.includes(s[field])) {
      // 只前进不后退：旧设备/落后设备同步不得把本机 done 打回 playing/idle
      const next = CH_RANK[s[field]] >= (CH_RANK[CH_STATE.includes(localState) ? localState : 'idle'])
        ? s[field] : localState;
      sources[field] = next === s[field] ? 'server' : 'local';
      written += put(key, { state: next, updatedAt: at });
    } else preserved.push(field);
  }
  // lrv2.garage.meta / .tx / .driverSkin 保留本地：tx 仅作展示，meta 版本由本地 persist 维护
  return { written, skipped: false, birthday_excluded: true, preserved, missing: preserved.slice(),
    authoritative_missing: authoritativeMissing, authoritative_invalid: invalidAuthoritativeFields(s),
    owned_dropped: ownedDropped, conflicts, sources, held, destructive_empty_held: held };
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

/** 上传补丁用的合并（主管 7648108167 第 ③ 点）：
 *   服务端该字段**缺失** → 用本地（没有可矛盾的权威值）；
 *   服务端该字段**显式空** → 用空（权威清空，绝不上传本地旧键把它复活——与拉取侧口径一致）；
 *   服务端该字段**有值** → 与服务端取单调并集（不覆盖对方新增）。
 *  旧实现 `mapOrEmpty(server空 → 取本地)` 与拉取侧「显式空=权威清空」自相矛盾，本轮删除。 */
function patchMap(serverSave, field, localValue, opts = {}) {
  if (!hasSaveField(serverSave, field)) return asObj(localValue);
  const sv = asObj(serverSave[field]);
  const lv = asObj(localValue);
  if (!Object.keys(sv).length && Object.keys(lv).length &&
      (field === 'story' || field === 'study') && opts.allowDestructiveEmptyStory !== true) {
    // SUPERVISOR-1316 第 5 项：服务端显式空 + 本机有键 = 破坏性冲突 → 本轮不上送任何一侧
    return undefined;
  }
  if (!Object.keys(sv).length) return {};
  return mergeMonotonicMap(sv, lv).value;
}

/** 构造单调合并补丁；生日车 ID 在客户端就先剔除。
 *  serverSave 是本次刚 GET 到的服务端状态：patch 必须与它取并集后再上传，
 *  否则落后设备的一次同步就会把另一台设备新写的学习/剧情/认领记录覆盖掉。
 *  owned 不再「本地全量上传」，只上传「目录内 + 有来源证据」的权益（见 resolveOwned）。 */
/** 带审计的补丁构造：patch 里被「禁止破坏性覆盖」挡下的字段单独回报（不进 wire 报文） */
export function buildPatchDetailed(local, serverSave, confirmed = [], opts = {}) {
  const l = asObj(local), s = asObj(serverSave);
  const resolved = resolveOwned(s.owned, l, confirmed);
  let current = asObj(l.current).vehicle || 'red';
  if (BIRTHDAY_IDS.includes(current)) current = 'red';
  const chRank = v => CH_RANK[CH_STATE.includes(v) ? v : 'idle'];
  const lch1 = asObj(l.chapter1).state, lch2 = asObj(l.chapter2).state;
  const s1 = CH_STATE.includes(s.chapter1_state) ? s.chapter1_state : 'idle';
  const s2 = CH_STATE.includes(s.chapter2_state) ? s.chapter2_state : 'idle';
  const built = {
    owned: resolved.owned,
    owned_dropped: resolved.dropped,
    current_vehicle: current,
    chapter1_state: chRank(s1) > chRank(lch1) ? s1 : (CH_STATE.includes(lch1) ? lch1 : 'idle'),
    chapter2_state: chRank(s2) > chRank(lch2) ? s2 : (CH_STATE.includes(lch2) ? lch2 : 'idle'),
    story: patchMap(s, 'story', l.story, opts),
    study: patchMap(s, 'study', l.study, opts),
    achievements: patchMap(s, 'achievements', l.achievements),
    reward_ledger: patchMap(s, 'reward_ledger', l.rewardLedger),
    claims: hasSaveField(s, 'claims')
      ? (asArr(s.claims).length ? unionList(asArr(s.claims), asArr(l.claims)).slice(-60) : [])
      : asArr(l.claims).slice(-60),
    coin_rewards: unionList(asArr(s.coin_rewards), asArr(asObj(l.coins).appliedRewards)),
  };
  const patch = built;
  const held = [];
  for (const f of ['story', 'study']) if (patch[f] === undefined) { delete patch[f]; held.push(f); }
  return {patch, held};
}

export function buildPatch(local, serverSave, confirmed = [], opts = {}) {
  return buildPatchDetailed(local, serverSave, confirmed, opts).patch;
}

/** 家长确认前的「本地 vs 云端」只读差异（不写任何 SYNC_KEYS、不发写请求） */
export function diffLocalVsCloud(local, cloudSave) {
  const l = asObj(local), c = asObj(cloudSave);
  const keys = v => Object.keys(asObj(v)).sort();
  const mapDiff = (field, localMap) => {
    const lk = keys(localMap), ck = keys(c[field]), sm = asObj(c[field]), lm = asObj(localMap);
    return {
      local_keys: lk.length, cloud_keys: ck.length,
      only_local: lk.filter(k => !ck.includes(k)),
      only_cloud: ck.filter(k => !lk.includes(k)),
      same_key_different: lk.filter(k => ck.includes(k) && canonical(lm[k]) !== canonical(sm[k])),
    };
  };
  const lo = keys(l.owned), co = keys(c.owned);
  return {
    coins: {local: Number(asObj(l.coins).coins || 0), cloud: Number(c.coins_balance ?? 0)},
    current_vehicle: {local: asObj(l.current).vehicle || null, cloud: c.current_vehicle ?? null},
    owned: {only_local: lo.filter(k => !co.includes(k)), only_cloud: co.filter(k => !lo.includes(k))},
    story: mapDiff('story', l.story), study: mapDiff('study', l.study),
    claims: {local: asArr(l.claims).length, cloud: asArr(c.claims).length},
    chapter1: {local: asObj(l.chapter1).state || 'idle', cloud: c.chapter1_state ?? null},
    chapter2: {local: asObj(l.chapter2).state || 'idle', cloud: c.chapter2_state ?? null},
  };
}

function readQueue(storage) {
  const q = asObj(safeParse(storage.getItem(QUEUE_KEY), {}));
  return asArr(q.events);
}
function writeQueue(storage, events) {
  storage.setItem(QUEUE_KEY, JSON.stringify({ updatedAt: Date.now(), events }));
}

/* ---------- 存档整体替换（恢复旧档 / 重置）后的同步基线失效 ----------
 * 为什么必须做：同步日志里的 `joined=true` 断言「本机存档 == 云端基线」，`seen` 是
 * **当前这份存档**已上送事件的幂等集合。恢复旧档 / 重置会把整份存档换掉，这两条断言
 * 立刻失效，但旧实现只写 SYNC_KEYS、不碰日志，下一轮 sync() 就以旧基线继续：
 *   ① 恢复前的 pending 事件继续上传 —— 已经被用户回滚掉的金币又被记到云端；
 *   ② 云端存档随后覆盖恢复结果，且 state 仍报 SYNCED，用户看不到任何提示。
 * 本轮隔离实测（tests/_tmp_journal_probe.mjs，零真实网络）：恢复后本机 coins=500，
 * 一次 sync() 后变 5000（云端旧值）且 status=SYNCED，同时把 tx-new-2(+4400) 推上去。
 * 处置：整体替换存档后把日志置为「未接入」+ 置 review 标记，下一次接入必须由家长
 * 显式 confirmReplace 才继续；quarantined / excluded 审计记录原样保留，不静默丢弃。
 * 边界：只改「接入前的基线校验」，不触碰金币/权益/合并口径，也不改 1800 秒与 80% 闸门。
 */
export const SYNC_JOURNAL_KEY = 'lrv2.sync.journal.v1';
export const RESTORE_REVIEW_KEY = 'lrv2.sync.restore-review.v1';

/** 把同步日志置为「未接入」，并登记待家长复核原因；返回新日志（供调用方回报） */
/* ---------- 恢复门禁与代际（SUPERVISOR-1316-7666569595 第 2 项最小修复） ----------
 * 上一版残留三个可静默覆盖的口子，本轮逐个封住：
 *   ① `restoreRawBackup` 先写存档、后写日志/标记 —— 若日志或标记写入失败（配额/存储异常/页面被杀），
 *      存档已换、基线未失效，下一次同步照旧以旧基线继续；且门禁不是「恢复前」持久化的。
 *   ② 恢复只作用于存储，**挡不住在途请求**：一次 sync() 的 GET/POST 已发出，期间家长点了
 *      「以云端替换」，响应回来仍会 `writeLocalSave(response.save)` 把刚恢复的存档覆盖掉。
 *   ③ 换基线时 `pending` 被直接清空 —— 待处理金币事件的审计痕迹（含未上送金额）静默消失。
 * 处置：恢复前先写 `lrv2.sync.restore-gate.v1`（phase=applying，读回校验），失败即**不开始恢复**；
 * 换基线时递增 `lrv2.sync.generation.v1` 并把旧 pending 搬进 `pending_audit`（不重放、不丢弃）；
 * 控制器在每个「写本地」前比对代际与门禁，不一致即 STALE_GENERATION 且不写、不出队。
 */
export const SYNC_GENERATION_KEY = 'lrv2.sync.generation.v1';
export const RESTORE_GATE_KEY = 'lrv2.sync.restore-gate.v1';

export function readSyncGeneration(storage) {
  const n = Number(storage.getItem(SYNC_GENERATION_KEY) || 0);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

/** 递增代际；必须能读回新值，否则抛错（调用方按「门禁未建立」fail-closed） */
export function bumpSyncGeneration(storage) {
  const next = readSyncGeneration(storage) + 1;
  storage.setItem(SYNC_GENERATION_KEY, String(next));
  if (readSyncGeneration(storage) !== next) throw new Error('GENERATION_NOT_PERSISTED');
  return next;
}

export function readRestoreGate(storage) {
  try {
    const g = JSON.parse(storage.getItem(RESTORE_GATE_KEY) || 'null');
    return (g && typeof g === 'object') ? g : null;
  } catch (_) { return null; }
}

/** 恢复**前**持久化门禁：写不进就返回 ok:false，调用方必须放弃恢复（零写入） */
export function beginRestoreGate(storage, meta = {}) {
  const gate = Object.assign({}, meta, {
    id: 'restore-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    at: nowIso(), phase: 'applying',
  });
  try { storage.setItem(RESTORE_GATE_KEY, JSON.stringify(gate)); }
  catch (err) { return {ok: false, reason: 'RESTORE_GATE_WRITE_FAILED', error: String(err && err.name || err), gate}; }
  const back = readRestoreGate(storage);
  if (!back || back.id !== gate.id || back.phase !== 'applying')
    return {ok: false, reason: 'RESTORE_GATE_NOT_PERSISTED', gate};
  return {ok: true, gate};
}

export function finishRestoreGate(storage, id, phase, extra = {}) {
  const prev = readRestoreGate(storage);
  const gate = Object.assign({}, prev || {}, {id, phase, finished_at: nowIso()}, extra);
  try { storage.setItem(RESTORE_GATE_KEY, JSON.stringify(gate)); return {ok: true, gate}; }
  catch (err) { return {ok: false, error: String(err && err.name || err)}; }
}

export function invalidateSyncJournal(storage, reason = 'LOCAL_SAVE_REPLACED') {
  let prev = null;
  try { prev = JSON.parse(storage.getItem(SYNC_JOURNAL_KEY) || 'null'); } catch (_) { prev = null; }
  const at = nowIso();
  // 待处理事件不重放、不丢弃：原样搬进审计数组，交家长决定是否重新提交。
  const carried = asArr(prev && prev.pending).map(e => ({event: e, reason: 'BASELINE_REPLACED_NOT_REPLAYED', at}));
  const journal = {
    joined: false, seen: [], pending: [],
    current: (prev && typeof prev.current === 'string') ? prev.current : 'red',
    currentDirty: false,
    // 审计记录保留：这些是「哪条 tx 被判脏」的历史，换存档不改变事实
    quarantined: asArr(prev && prev.quarantined),
    excluded: asArr(prev && prev.excluded),
    pending_audit: [...asArr(prev && prev.pending_audit), ...carried].slice(-200),
    invalidated: { reason, at },
  };
  const generation = bumpSyncGeneration(storage);
  storage.setItem(SYNC_JOURNAL_KEY, JSON.stringify(journal));
  storage.setItem(RESTORE_REVIEW_KEY, JSON.stringify({ reason, at, generation }));
  // 读回校验：日志/标记任一没落盘，都按「门禁未建立」失败处理，绝不让同步继续
  const jback = safeParse(storage.getItem(SYNC_JOURNAL_KEY), null);
  const rback = safeParse(storage.getItem(RESTORE_REVIEW_KEY), null);
  if (!jback || jback.joined !== false || !rback || readSyncGeneration(storage) !== generation)
    throw new Error('RESTORE_GATE_NOT_PERSISTED');
  return journal;
}

/* ---------- 门禁死锁的只读诊断与受限解除（2026-12-13 GATE-RECOVERY） ----------
 * 真实可达场景：restoreRawBackup 已把备份里的键全部写入、逐键校验通过，随后
 * invalidateSyncJournal 抛错（配额/存储异常）→ 门禁留在 applying。此后 join/run 一律
 * 返回 RESTORE_INCOMPLETE，**没有任何代码路径能把 applying 改掉**，而 backup-restore.html
 * 当时给的建议是「手动清空站点数据后重试」—— 用一个整档丢失去解一个档其实已经写对的锁。
 *
 * 本轮只加两件事，都不改存档内容、不碰金币/合并/闸门口径：
 *   ① assessRestoreGate：只读分类（阻塞否 / APPLIED_UNCOMMITTED / INTERRUPTED）+ 证据。
 *   ② resolveRestoreGate：仅在「有证据证明替换已实质完成」时才允许解除；解除前先落本机快照，
 *      解除后 RESTORE_REVIEW_KEY 保留 → 同步仍需家长确认，不会直接放行。
 * 证据不足（可能半写）时**拒绝解除**，只给「重新恢复同一份备份文件」的指引：
 * 重恢复幂等且带恢复前/后双校验，而猜一次半写状态不可逆。
 */
export const RESTORE_GATE_RESOLVE_LOG_KEY = 'lrv2.sync.restore-gate.resolve.v1';

/** 只读：门禁是否仍阻塞、属哪一类、凭什么这么判 */
export function assessRestoreGate(storage) {
  const gate = readRestoreGate(storage);
  if (!gate || gate.phase !== 'applying') {
    return {blocking: false, gate, classification: null, resolution: null, evidence: null};
  }
  const journal = safeParse(storage.getItem(SYNC_JOURNAL_KEY), null);
  const review = safeParse(storage.getItem(RESTORE_REVIEW_KEY), null);
  const generation = readSyncGeneration(storage);
  const inv = journal && journal.invalidated;
  const invAt = (inv && typeof inv.at === 'string') ? inv.at : null;
  const gateAt = (typeof gate.at === 'string') ? gate.at : null;
  // 日志失效时刻必须**不早于**本次门禁开始时刻，否则那是上一次恢复留下的旧痕迹
  const newer = Boolean(invAt && gateAt && invAt >= gateAt);
  const applied = Boolean(newer && journal.joined === false && review &&
    Number(review.generation) === generation && generation > 0);
  return {
    blocking: true,
    classification: applied ? 'APPLIED_UNCOMMITTED' : 'INTERRUPTED',
    resolution: applied ? 'RESOLVE_APPLIED' : 'REAPPLY_SAME_BACKUP',
    evidence: {
      gate_id: gate.id, gate_at: gateAt, journal_invalidated_at: invAt,
      journal_joined: journal ? journal.joined : null,
      review_generation: review ? review.generation : null,
      generation, newer_than_gate: newer, applies_at: gate.applies_at || null,
    },
    gate,
  };
}

/**
 * 受限解除（仅在 APPLIED_UNCOMMITTED 下可用）：
 *   confirm=true（家长明确确认）+ decision='COMMIT_APPLIED' → 先写本机快照，再把门禁
 *   从 applying 改成 completed-after-crash（**不写任何存档键**），并记一条审计。
 *   返回 review_still_required=true 时，调用方必须继续走家长确认，绝不能直接 sync。
 */
export function resolveRestoreGate(storage, opts = {}) {
  if (opts.confirm !== true) {
    return {ok: false, reason: 'PARENT_CONFIRMATION_REQUIRED', assessment: assessRestoreGate(storage)};
  }
  if (opts.decision !== 'COMMIT_APPLIED') {
    return {ok: false, reason: 'DECISION_NOT_SUPPORTED', decision: opts.decision == null ? null : String(opts.decision)};
  }
  const a = assessRestoreGate(storage);
  if (!a.blocking) return {ok: false, reason: 'NO_APPLYING_GATE'};
  if (a.classification !== 'APPLIED_UNCOMMITTED') {
    return {ok: false, reason: 'REAPPLY_SAME_BACKUP_REQUIRED', classification: a.classification, evidence: a.evidence};
  }
  const snapKey = 'lrv2.garage.backup.gate-resolve.' + Date.now();
  const snapshot = {
    at: Date.now(), tag: 'before-gate-resolve', gate: a.gate, evidence: a.evidence,
    keys: Object.fromEntries(SYNC_KEYS.map(k => [k, storage.getItem(k)])),
  };
  try { storage.setItem(snapKey, JSON.stringify(snapshot)); }
  catch (err) { return {ok: false, reason: 'SNAPSHOT_WRITE_FAILED', error: String((err && err.name) || err)}; }
  if (storage.getItem(snapKey) == null) {
    return {ok: false, reason: 'SNAPSHOT_WRITE_FAILED', error: 'SNAPSHOT_NOT_READABLE'};
  }
  const fin = finishRestoreGate(storage, a.gate.id, 'completed-after-crash',
    {reason: 'RESOLVE_APPLIED', resolved_at: nowIso(), snapshot: snapKey, classification: a.classification});
  if (!fin.ok) return {ok: false, reason: 'GATE_RESOLVE_WRITE_FAILED', error: fin.error || null, snapshot: snapKey};
  const back = readRestoreGate(storage);
  if (!back || back.id !== a.gate.id || back.phase !== 'completed-after-crash') {
    return {ok: false, reason: 'GATE_RESOLVE_NOT_PERSISTED', snapshot: snapKey, gate: back};
  }
  const log = asArr(safeParse(storage.getItem(RESTORE_GATE_RESOLVE_LOG_KEY), []));
  log.push({at: nowIso(), decision: 'COMMIT_APPLIED', gate_id: a.gate.id, snapshot: snapKey,
    generation: readSyncGeneration(storage)});
  try { storage.setItem(RESTORE_GATE_RESOLVE_LOG_KEY, JSON.stringify(log.slice(-50))); }
  catch (_) { /* 审计写不进不影响门禁状态 */ }
  return {ok: true, phase: 'completed-after-crash', gate_id: a.gate.id, snapshot: snapKey,
    review_still_required: storage.getItem(RESTORE_REVIEW_KEY) != null, audit_entries: log.length};
}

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
    const queued = readQueue(storage);
    const events = queued.concat(eventsFromTx(local.tx)).slice(0, MAX_EVENTS);
    let serverSave = view.save;
    let revision = serverSave ? Number(serverSave.revision) : 0;
    let out;
    let conflictRetries = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      // 每轮都按「最新的服务端状态」重建补丁：冲突重试时若沿用旧基线，并集仍会覆盖对方新增
      const patch = buildPatch(local, serverSave, readConfirmedOwned(storage));
      try {
        out = await post('/v1/racing/save/sync', { expected_revision: revision, events, patch });
      } catch (e) {
        return setState('OFFLINE', { error: String(e.message || e), http: e.status || 0, queued: queued.length });
      }
      if (out.status === 'APPLIED') break;
      if (out.status === 'REVISION_CONFLICT' && Number.isInteger(out.revision)) {
        conflictRetries++;
        const refreshed = await post('/v1/racing/save/get', {});
        if (refreshed.status !== 'OK' || !refreshed.save) return setState(refreshed.status || 'ERROR');
        /* 主管 7581049666：重读的 revision **不得倒退**。服务端若返回比已知更小的值
           （乱序/缓存/异常），沿用已知较大值，避免拿更陈旧的期望值反复冲突。 */
        const rereadRev = Number(refreshed.save.revision);
        revision = Number.isInteger(rereadRev) ? Math.max(revision, rereadRev) : revision;
        serverSave = refreshed.save;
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
      conflict_retries: conflictRetries,
      owned_dropped: writeRes.owned_dropped || [],
      merge_conflicts: writeRes.conflicts || 0,
      field_sources: writeRes.sources || {},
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

  /** 从 exportRawBackup 的产物恢复本地旧档（SUPERVISOR-1419 第 5 项「旧档备份恢复」）。
   *  严格校验：manifestSha256 与逐键 sha256 全部相符才写；任何不符 → 零写入并返回差异，
   *  绝不「尽力恢复」成一堆半新半旧的键。只写 SYNC_KEYS 与 backup 前缀键，设备私有键不碰。 */
  async function restoreRawBackup(payload) {
    const p = asObj(payload);
    const keys = asArr(p.keys);
    if (!keys.length) return { ok: false, reason: 'EMPTY_BACKUP', written: 0 };
    const allowed = k => SYNC_KEYS.includes(k) || String(k).startsWith('lrv2.garage.backup.');
    const bad = [];
    for (const entry of keys) {
      const e = asObj(entry);
      if (!allowed(e.key)) { bad.push({ key: e.key, reason: 'KEY_NOT_IN_SCOPE' }); continue; }
      if (typeof e.value !== 'string') { bad.push({ key: e.key, reason: 'VALUE_NOT_STRING' }); continue; }
      let digest = null;
      try { digest = await hashImpl(e.value); } catch (_) { digest = null; }
      if (digest !== e.sha256) bad.push({ key: e.key, reason: 'KEY_SHA256_MISMATCH' });
    }
    const manifest = await hashImpl(keys.map(k => asObj(k).key + ':' + asObj(k).sha256).sort().join('\n'));
    if (manifest !== p.manifestSha256) bad.push({ key: '*', reason: 'MANIFEST_SHA256_MISMATCH' });
    if (bad.length) return { ok: false, reason: 'BACKUP_INTEGRITY_FAILED', written: 0, bad };
    /* SUPERVISOR-1316 第 1 项：门禁必须在**任何存档写入之前**持久化并读回校验。
     * 写不进（配额/存储异常）→ 直接失败返回，一个键都不写；否则「存档已换、基线未失效」
     * 会让下一轮同步以旧基线继续，把恢复结果静默覆盖。 */
    const begun = beginRestoreGate(storage, {source: 'restoreRawBackup', keys: keys.length, device: p.device || null});
    if (!begun.ok) return {ok: false, reason: begun.reason, written: 0, data_written: false,
      gate: begun.gate, gate_phase: 'not_started', error: begun.error || null};
    /* SUPERVISOR-1620 第 5 项：逐键 setItem 遇配额（QuotaExceededError）会**半写**。
     * 因此写前快照每个键的原值，任一键写失败 → 把已写的键逐键回滚到快照，再如实报告。
     * 回滚本身也可能因配额失败，所以回滚结果单独回报（rolled_back / rollback_failed），不吞掉。 */
    const previous = new Map();
    for (const e0 of keys) { const k = asObj(e0).key; previous.set(k, storage.getItem(k)); }
    let written = 0;
    const done = [];
    try {
      for (const e0 of keys) {
        const e = asObj(e0);
        storage.setItem(e.key, e.value);
        done.push(e.key);
        written++;
      }
    } catch (err) {
      const failedKey = done.length < keys.length ? asObj(keys[done.length]).key : null;
      const rollbackFailed = [];
      for (const k of done.reverse()) {
        try {
          const prev = previous.get(k);
          if (prev === null || prev === undefined) storage.removeItem(k);
          else storage.setItem(k, prev);
        } catch (_) { rollbackFailed.push(k); }
      }
      finishRestoreGate(storage, begun.gate.id, 'aborted', {reason: 'WRITE_FAILED_QUOTA_OR_STORAGE'});
      return { ok: false, reason: 'WRITE_FAILED_QUOTA_OR_STORAGE', written: 0, attempted: written,
        failed_key: failedKey, error: String(err && err.name || err), rolled_back: rollbackFailed.length === 0,
        rollback_failed: rollbackFailed, gate_id: begun.gate.id, gate_phase: 'aborted' };
    }
    // 存档已被整体替换：同步基线与幂等集合不再有效，必须失效（见 invalidateSyncJournal）。
    let journal = null;
    try { journal = invalidateSyncJournal(storage, 'LOCAL_BACKUP_RESTORED'); }
    catch (err) {
      // 数据已写但门禁没落盘：门禁留在 applying，控制器一律视为「恢复未完成」，不静默继续同步。
      return { ok: false, reason: 'SYNC_GATE_NOT_PERSISTED', written, data_written: true,
        review_required: true, gate_id: begun.gate.id, gate_phase: 'applying',
        error: String(err && err.message || err) };
    }
    finishRestoreGate(storage, begun.gate.id, 'completed', {reason: 'LOCAL_BACKUP_RESTORED'});
    return { ok: true, written, device: p.device || null, exportedAt: p.exportedAt || null,
      journal_invalidated: true, journal_reason: journal.invalidated.reason,
      review_required: true, gate_id: begun.gate.id, gate_phase: 'completed' };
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
    exportRawBackup, uploadBackup, restoreRawBackup, getMigrationReport, confirmMigration,
    readLocalSave: () => readLocalSave(storage),
    writeLocalSave: s => writeLocalSave(storage, s),
    buildPatch: serverSave => buildPatch(readLocalSave(storage), serverSave, readConfirmedOwned(storage)),
    getState: () => asObj(safeParse(storage.getItem(STATE_KEY), {})),
    deviceReady: Boolean(deviceToken),
  };
}

export default createFamilySync;
