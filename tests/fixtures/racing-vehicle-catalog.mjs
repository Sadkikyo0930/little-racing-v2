/**
 * AGO-WB-REAL-002 / REVIEW-H 赛车真实车型目录（候选，未合并 main）
 *
 * 响应 SUPERVISOR REVIEW-H 7480391627：
 *   「purchase 仍允许零/正 delta，价格未由服务端真实车型目录校验，硬编码车型名单须对照实际车库」。
 *
 * 本目录逐项抄自业务仓库 main 的生产包 docs/assets/index-Cam3Integrated.js 第 5315 行
 * （本地只读核查树 rfull/Sadkikyo0930-little-racing-v2-df40328），不是臆造名单：
 *   - moto          金币购买 price=1500   unlock.type=coins
 *   - tiger-kart    金币购买 price=2000   unlock.type=coins（rigged-karts.mjs 真实可驾驶）
 *   - monster-truck 金币购买 price=4000   unlock.type=coins（rigged-karts.mjs 真实可驾驶）
 *   - red           默认赠送 unlock.type=default
 *   - turtle        剧情解锁 unlock.type=story chapter1
 *   - frag_common   12 片普通碎片拼出 unlock.type=fragment pieces=12
 *   - frag_rare     稀有碎片拼出 unlock.type=fragment
 *   - scholar       学习解锁 unlock.type=study available:false
 *   - birthday-star-6 生日车：真实 r5-family-sync.mjs 的 BIRTHDAY_IDS 在客户端即剔除，不上送。
 *
 * 旧候选 isolated-shared-gateway.mjs 的 KNOWN_VEHICLES=['red','blue','green','yellow',
 * 'tiger-kart','panda-kart','fox-kart'] 含 blue/green/yellow/panda-kart/fox-kart 等车库里
 * 并不存在的车型，且缺 moto / monster-truck，属于臆造名单，本轮以真实目录替换。
 *
 * 只用于隔离 fixture 服务端校验，不写生产存档/金币/权威 ledger，不合并 main。
 */
export const VEHICLE_CATALOG = Object.freeze({
  'moto': Object.freeze({ price: 1500, unlock: 'coins' }),
  'tiger-kart': Object.freeze({ price: 2000, unlock: 'coins' }),
  'monster-truck': Object.freeze({ price: 4000, unlock: 'coins' }),
  'red': Object.freeze({ price: 0, unlock: 'default' }),
  'turtle': Object.freeze({ price: 0, unlock: 'story' }),
  'frag_common': Object.freeze({ price: 0, unlock: 'fragment' }),
  'frag_rare': Object.freeze({ price: 0, unlock: 'fragment' }),
  'scholar': Object.freeze({ price: 0, unlock: 'study' }),
});
export const BIRTHDAY_IDS = Object.freeze(['birthday-star-6']);
export const COINS_VEHICLES = Object.freeze(
  Object.entries(VEHICLE_CATALOG).filter(([, v]) => v.unlock === 'coins').map(([id, v]) => ({ id, price: v.price }))
);

/** 真实购买事件里车辆身份的承载位置（按真实源码优先顺序）：
 *  - 生产 wo() 把车辆写进 syncEventId = `purchase:<vehicleId>` 与 reason = `购买车辆 <vehicleId>`，
 *    并不写顶层 vehicle_id；eventsFromTx 仅当 tx.vehicle_id 存在才写 payload.vehicle_id。
 *  - 兼容历史候选/测试里的顶层 vehicle 与 payload.vehicle_id。
 */
export function extractVehicleId(ev) {
  if (!ev || typeof ev !== 'object') return null;
  const direct = ev.vehicle || (ev.payload && ev.payload.vehicle_id) || ev.vehicle_id;
  if (direct) return String(direct);
  const sid = ev.syncEventId || (ev.payload && ev.payload.syncEventId) || (ev.payload && ev.payload.txId);
  if (typeof sid === 'string' && sid.startsWith('purchase:')) return sid.slice('purchase:'.length) || null;
  const reason = ev.reason || (ev.payload && ev.payload.reason);
  if (typeof reason === 'string') {
    const m = reason.match(/^购买车辆\s+(.+)$/);
    if (m) return m[1].trim();
  }
  return null;
}

/** 购买事件应扣金额：必须严格等于真实目录标价的正数，差一分都不接受。 */
export function expectedPurchaseDelta(vehicleId) {
  const spec = VEHICLE_CATALOG[String(vehicleId)];
  if (!spec || spec.unlock !== 'coins') return null;
  return -spec.price; // 真实 Ao()：n.coins -= r，wo('purchase', -r, ...)
}
