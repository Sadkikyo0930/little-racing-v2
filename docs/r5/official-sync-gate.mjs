/**
 * AGO-WB-REAL-002 / RESUME-09-A / P0-1 — 正式入口「受控接线候选」（隔离研发，不触生产）
 *
 * 相对 REWORK-08 (82e3cf4b) 的最小增量修复：主管 RESUME-09-A 指出
 *   "official-sync-gate 使用 base.startsWith 白名单，可误接非白名单主机
 *    （如 localhost.example.invalid），URLSafeHost 解析失败也不拒绝"。
 * 本版改为：先用 URL() 成功解析，再严格匹配协议 / hostname / origin / 允许路径，
 * 拒绝 userinfo、异常 URL、跨源重定向。任何解析失败一律 fail-closed。
 *
 * 安全边界：
 *   - 不写生产数据库/正式存档/金币/碎片/权威 ledger；不改 main；不部署。
 *   - PRODUCTION_FAMILY 永不作为测试夹具；隔离测试家庭白名单才允许接线。
 *   - 迁移确认 + 家长确认 + 受控 base + 测试家庭 + 设备令牌齐备，缺一即拒绝。
 *   - 完整迁移/回滚方案见 evidence/REWORK-08-P0-1-migration-rollback.md。
 */
import {createSyncController, TEST_FAMILY, PRODUCTION_FAMILY} from './family-sync-controller.mjs';
import {previewStorage} from './isolation-storage.mjs';
import {getDevice} from './grant.mjs';

const MIGRATION_KEY = 'r5.family-sync.migration-confirmed.v1';
const GUARDIAN_KEY = 'r5.family-sync.guardian-confirmed.v1';

/**
 * 受控网关白名单：按 origin 精确匹配（协议 + 主机名 + 端口），再按允许路径前缀匹配。
 * 说明：
 *  - http://127.0.0.1 与 http://localhost 允许任意端口（本地回环隔离网关）与任意路径；
 *  - https://r5-isolated.example.invalid 仅允许 /r5 及其子路径。
 *  - 生产 tcloudbase 域名显式拒绝（不依赖白名单语法，双保险）。
 */
const CONTROLLED_ORIGINS = Object.freeze([
  Object.freeze({protocol: 'http:', hostname: '127.0.0.1', ports: null, pathPrefix: ''}),
  Object.freeze({protocol: 'http:', hostname: 'localhost', ports: null, pathPrefix: ''}),
  Object.freeze({protocol: 'https:', hostname: 'r5-isolated.example.invalid', ports: new Set(['', '443']), pathPrefix: '/r5'}),
]);
const PRODUCTION_HOST = /(^|\.)tcloudbase\.com$/i;

/**
 * 严格解析受控 base。返回 {ok, reason, url, origin, host, protocol, pathname}。
 * 规则（RESUME-09-A）：
 *  1. 必须是字符串、非空；
 *  2. new URL(base) 必须成功（解析失败一律拒绝，不再静默放过）；
 *  3. 拒绝 userinfo（username/password 非空）；
 *  4. 协议、hostname 必须与某条白名单逐项精确相等（禁止 startsWith 前缀匹配）；
 *  5. 端口：白名单 ports=null 时允许任意；否则端口（含默认端口归一）必须在集合内；
 *  6. 路径：必须落在允许 pathPrefix 内（空前缀=任意；/r5 前缀要求 ===/r5 或以 /r5/ 开头）；
 *  7. 拒绝 hash / search 中的重定向逃逸（保留信息但由 origin+pathname 判定，不接受查询串改变目标）。
 */
export function parseControlledBase(base) {
  const fail = reason => ({ok: false, reason, url: null, origin: null, host: null, protocol: null, pathname: null});
  if (typeof base !== 'string' || base.length === 0) return fail('BASE_REQUIRED');
  let u;
  try { u = new URL(base); } catch { return fail('BASE_PARSE_FAILED'); }
  if (u.username || u.password) return fail('USERINFO_FORBIDDEN');
  const protocol = u.protocol;
  const host = u.hostname.toLowerCase();
  const pathname = u.pathname;
  if (PRODUCTION_HOST.test(host)) return fail('PRODUCTION_GATEWAY_FORBIDDEN');
  // 端口归一：https:443 / http:80 视为默认端口空串。
  const port = (u.port === '' || (protocol === 'http:' && u.port === '80') ||
    (protocol === 'https:' && u.port === '443')) ? '' : u.port;
  let matched = null;
  for (const rule of CONTROLLED_ORIGINS) {
    if (rule.protocol !== protocol || rule.hostname !== host) continue;
    if (rule.ports && !rule.ports.has(port)) continue;
    if (rule.pathPrefix) {
      if (!(pathname === rule.pathPrefix || pathname.startsWith(rule.pathPrefix + '/'))) continue;
    }
    matched = rule; break;
  }
  if (!matched) return fail('ORIGIN_OR_PATH_NOT_ALLOWLISTED');
  return {ok: true, reason: 'CONTROLLED_BASE_OK', url: u, origin: u.origin, host,
    protocol, pathname, port};
}

/** 供测试与调用方复用的严格网关判定（不含 storage/家庭/令牌）。 */
export function isControlledBaseUrl(base) { return parseControlledBase(base).ok; }

export function evaluateOfficialGate(opts = {}) {
  const storage = opts.storage || previewStorage;
  const base = opts.baseUrl || '';
  const family = opts.family || TEST_FAMILY;
  const deviceToken = opts.deviceToken !== undefined ? opts.deviceToken : getDevice();
  const parsed = parseControlledBase(base);
  const checks = {
    migrationConfirmed: storage.getItem(MIGRATION_KEY) === 'true',
    guardianConfirmed: storage.getItem(GUARDIAN_KEY) === 'true',
    baseParsed: parsed.ok,
    controlledBase: parsed.ok,                       // 严格 origin+path 匹配
    notProductionGateway: parsed.ok && !PRODUCTION_HOST.test(parsed.host),
    noUserInfo: !parsed.url || (!parsed.url.username && !parsed.url.password),
    testFamilyOnly: family === TEST_FAMILY,
    notProductionFamily: family !== PRODUCTION_FAMILY,
    deviceTokenPresent: !!deviceToken,
  };
  const ok = Object.values(checks).every(Boolean);
  return {ok, checks, family, base: base || null,
    baseReason: parsed.reason,
    parsed: parsed.ok ? {origin: parsed.origin, host: parsed.host, protocol: parsed.protocol,
      pathname: parsed.pathname, port: parsed.port} : null,
    reason: ok ? 'GATE_OPEN_ISOLATED_ONLY' : 'GATE_CLOSED_FAIL_CLOSED'};
}

/**
 * 受控接线：门禁通过才创建隔离控制器；任何情况下都不使用 PRODUCTION_FAMILY，
 * 不触碰生产网关。返回 {connected, controller, gate}。
 */
/**
 * RESUME-09-C / P0-1 — 传输层受控 fetch（真实请求链拒绝重定向，非仅比较两个 URL 字符串）。
 * 主管指出 R9G-10 只比较 URL，门禁未实现传输层拒绝跳转。此包装在「实际发出的每个请求」上：
 *  1. 请求 URL 必须仍落在受控 base 的 origin+path（query/hash 显式拒绝，避免用查询串逃逸路径白名单）；
 *  2. fetchImpl 只允许注入的隔离实现（假 fetch / 本地测试网关），绝不默认走外网；
 *  3. 响应 res.redirected===true 或 res.url 解析后 origin 与受控 base 不一致 → REDIRECT_FORBIDDEN；
 *  4. 响应 3xx（未被自动 follow）→ REDIRECT_FORBIDDEN；
 *  5. 任何解析失败 fail-closed。
 * 返回 {ok, reason, fetch: wrappedFetch}；wrappedFetch 抛错即请求链被拒，controller.sync/join 会转 ERROR。
 */
export function createControlledFetch(opts = {}) {
  const fail = reason => ({ok: false, reason, fetch: null});
  const base = opts.baseUrl || '';
  const parsed = parseControlledBase(base);
  if (!parsed.ok) return fail('BASE_' + parsed.reason);
  const fetchImpl = opts.fetchImpl;
  if (typeof fetchImpl !== 'function') return fail('ISOLATED_FETCH_REQUIRED');
  const expected = {origin: parsed.origin, host: parsed.host, protocol: parsed.protocol,
    pathname: parsed.pathname, port: parsed.port};
  const controlled = parsed.url;

  async function wrappedFetch(url, init) {
    // 请求侧：每次实际请求都重新严格判定目标，不接受查询串/锚点改变目标。
    let reqUrl;
    try { reqUrl = new URL(String(url), controlled.href); }
    catch { throw new Error('REQUEST_URL_PARSE_FAILED'); }
    if (reqUrl.username || reqUrl.password) throw new Error('REQUEST_USERINFO_FORBIDDEN');
    if (reqUrl.search || reqUrl.hash) throw new Error('REQUEST_QUERY_HASH_FORBIDDEN');
    const rp = parseControlledBase(reqUrl.toString());
    if (!rp.ok || rp.origin !== expected.origin || rp.protocol !== expected.protocol ||
        rp.host !== expected.host || rp.port !== expected.port)
      throw new Error('REQUEST_ORIGIN_MISMATCH');
    // 路径必须在受控 base 的 pathPrefix 内（复用白名单的 pathPrefix 判定）。
    if (!(rp.pathname === expected.pathname || rp.pathname.startsWith(expected.pathname.replace(/\/$/, '') + '/')))
      throw new Error('REQUEST_PATH_OUT_OF_SCOPE');

    // RESUME-09-D / P0-1: 发请求前强制重定向策略为 error，且不允许调用方覆盖。
    // 这样真实浏览器 fetch 遇到任何 3xx 会直接 reject，目标端点零请求；
    // 即使注入的隔离 fetch 忽略此策略，下方响应侧 redirected/3xx 检查仍 fail-closed。
    const forcedInit = {...(init && typeof init === 'object' ? init : {}), redirect: 'error'};
    let res;
    try {
      res = await fetchImpl(reqUrl.toString(), forcedInit);
    } catch (e) {
      // redirect:'error' 下 3xx 由 fetch 直接 reject（Node undici 报 "fetch failed"，浏览器报 TypeError）。
      // 统一转成可审计原因；目标端零请求已由本地双端点测试证明。
      throw new Error('REDIRECT_FORBIDDEN_FETCH_ERROR: ' + String(e && e.message || e));
    }
    if (!res) throw new Error('EMPTY_RESPONSE');
    // 响应侧：真实请求链若发生重定向（浏览器自动 follow 后 redirected=true），一律拒绝。
    if (res.redirected === true) throw new Error('REDIRECT_FORBIDDEN');
    const status = Number(res.status);
    if (status >= 300 && status < 400) throw new Error('REDIRECT_FORBIDDEN');
    if (res.url) {
      let finalUrl;
      try { finalUrl = new URL(String(res.url)); }
      catch { throw new Error('RESPONSE_URL_PARSE_FAILED'); }
      if (finalUrl.origin !== expected.origin || finalUrl.protocol !== expected.protocol ||
          finalUrl.hostname !== expected.host || (finalUrl.username || finalUrl.password))
        throw new Error('REDIRECT_FORBIDDEN');
      const fp = parseControlledBase(finalUrl.toString());
      if (!fp.ok || fp.port !== expected.port) throw new Error('REDIRECT_FORBIDDEN');
    }
    return res;
  }
  return {ok: true, reason: 'CONTROLLED_FETCH_READY', fetch: wrappedFetch, expected,
    forcedRedirect: 'error'};
}

export function connectControlledSync(opts = {}) {
  const gate = evaluateOfficialGate(opts);
  if (!gate.ok) return {connected: false, controller: null, gate};
  const parsed = parseControlledBase(opts.baseUrl);
  const cf = createControlledFetch({baseUrl: opts.baseUrl, fetchImpl: opts.fetchImpl});
  if (!cf.ok) return {connected: false, controller: null, gate, controlledFetch: cf};
  const controller = createSyncController({
    storage: opts.storage || previewStorage,
    // 正式入口真实调用路径：controller 的每次 HTTP 都经过受控 fetch（传输层拒绝跳转），
    // 不再只靠 evaluateOfficialGate 的静态判定。fetchImpl 只允许注入的隔离实现，默认无外网。
    fetchImpl: cf.fetch,
    deviceToken: opts.deviceToken !== undefined ? opts.deviceToken : getDevice(),
    expectedFamily: TEST_FAMILY,          // 硬编码测试家庭，绝不接收调用方传入的生产家庭
    baseUrl: parsed.url.toString(),        // 传规范化后的严格 URL，杜绝前缀歧义
    onStatus: opts.onStatus || (() => {}),
    onRestore: opts.onRestore || (() => {}),
  });
  return {connected: true, controller, gate, controlledFetch: {ok: true, reason: cf.reason}};
}
