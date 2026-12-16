#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / #30 — 家长放行会话续接 C3 隔离 PG + 网关实际路由调用测试
 * 指令 7763224522（SUPERVISOR-WEEKLY-PARENT-C2-REVIEW-20261216）：
 *   C2 关键未通过项：MD stop 分支无条件 r5_session_close(...,NULL)、MD tick 错 sid 也无条件关闭
 *   新会话/override；普通版无 live 时旧 exit 仍可能关闭暂停窗口。
 *   必须按实际 session_id 及设备/日期绑定处理重复/迟到 stop/tick，拒绝旧/空标识且不影响
 *   当前有效会话或续接窗口；并补 MD 与普通「真实隔离 PG 回归」，不得以静态/直接函数测试
 *   代替网关实际路由调用测试。
 *
 * 本测试调用链：导出网关 exports.main（真实路由解析 + 参数/返回值处理 + sqlAs 构造）
 *   → 仅把云端 ExecutePGSql 传输层替换为 PGlite 隔离 PostgreSQL（零生产连接、零生产写入）
 *   → 数据库函数取自仓库迁移与候选 SQL 原文。
 * 夹具声明：
 *   · pg_catalog.clock_timestamp() 仅隔离库内覆盖为可控时钟；
 *   · r5_assert_member / r5_status / r5_gate_status_core 为最小桩（非本次被测逻辑）；
 *   · 被测函数 r5_override_* / r5_session_* / r5_game_action_v2(4参) / r5_game_action_md_v2(4参)
 *     逐字取自仓库 migration 与候选 SQL。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PG_DIST = process.env.PGLITE_DIST || 'E:/塔防/work/v6-verify-0916/node_modules/@electric-sql/pglite/dist/index.js';
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const MIG1 = read('services/r5-gateway/migrations/20261113101500_parent_override_single_use.sql');
const MIG2 = read('services/r5-gateway/migrations/20261113110500_session_binding.sql');
const MIG3 = read('services/r5-gateway/migrations/20261113111500_session_binding_guard.sql');
const CAND = read('services/r5-gateway/candidates/20261214_override_session_continuity.sql');

function extractFn(src, name) {
  const start = src.indexOf('CREATE OR REPLACE FUNCTION public.' + name + '(');
  if (start < 0) throw new Error('missing fn ' + name);
  const asIdx = src.indexOf('\nAS $', start);
  if (asIdx < 0) throw new Error('missing AS for ' + name);
  const tagStart = asIdx + 4;
  const tagEnd = src.indexOf('$', tagStart + 1);
  const tag = src.slice(tagStart, tagEnd + 1);
  const closeEnd = src.indexOf(tag + ';', tagEnd + 1);
  if (closeEnd < 0) throw new Error('missing end for ' + name);
  return src.slice(start, closeEnd + tag.length + 1);
}

const SCHEMA = `
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.r5_device (device_uid text PRIMARY KEY, family_id text NOT NULL, label text, bound_by text,
  bound_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, last_seen timestamptz);
CREATE TABLE public.r5_game_override (family_id text NOT NULL, device_uid text NOT NULL, parent_uid text,
  account_name text, scope text NOT NULL DEFAULT 'skip_learning_only', play_date date NOT NULL,
  granted_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, consumed_at timestamptz,
  session_until timestamptz, session_id text, session_started_at timestamptz,
  PRIMARY KEY (family_id, device_uid, play_date));
CREATE TABLE public.r5_usage_session (family_id text NOT NULL, play_date date NOT NULL, actor_key text NOT NULL,
  last_beat timestamptz, started_at timestamptz, session_id text, origin text, device_uid text,
  PRIMARY KEY (family_id, play_date, actor_key));
CREATE TABLE public.r5_daily_usage (family_id text NOT NULL, play_date date NOT NULL,
  used_ms bigint NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT false, last_beat timestamptz,
  PRIMARY KEY (family_id, play_date));
CREATE OR REPLACE FUNCTION public.r5_assert_member(p_family_id text, p_force boolean DEFAULT false)
RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE c jsonb; u text;
BEGIN
  c := COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  u := c->>'sub';
  IF u IS NULL OR length(u) < 1 THEN RAISE EXCEPTION 'R5_AUTH_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.r5_device d WHERE d.device_uid = u AND d.family_id = p_family_id AND d.revoked_at IS NULL) THEN
    RAISE EXCEPTION 'R5_MEMBER_DENIED';
  END IF;
  RETURN u;
END $$;
CREATE OR REPLACE FUNCTION public.r5_status(p_family_id text) RETURNS jsonb LANGUAGE sql STABLE
AS $$ SELECT '{}'::jsonb $$;
CREATE OR REPLACE FUNCTION public.r5_gate_status_core(p_family_id text, p_entry boolean, p_ignore_override boolean)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('daily_seconds',1800,'bonus_seconds',0,'allowed',false,
    'reason','STUDY_INCOMPLETE','parent_override',false,'remaining_seconds',1800,
    'used_seconds',0,'modules','[]'::jsonb)
$$;
CREATE OR REPLACE FUNCTION public.r5_weekly_gate_status(p_family_id text, p_entry boolean, p_ignore_override boolean)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT public.r5_gate_status_core(p_family_id, p_entry, p_ignore_override)
$$;
`;

const BASE_FNS = [
  extractFn(MIG1, 'r5_override_internal_only'),
  extractFn(MIG1, 'r5_override_consume'),
  extractFn(MIG1, 'r5_override_touch'),
  extractFn(MIG1, 'r5_override_close'),
  extractFn(MIG2, 'r5_session_live'),
  extractFn(MIG2, 'r5_session_open'),
  extractFn(MIG2, 'r5_session_beat'),
  extractFn(MIG2, 'r5_session_close'),
  extractFn(MIG2, 'r5_override_bind_session'),
  extractFn(MIG2, 'r5_override_active'),
  extractFn(MIG3, 'r5_game_action_v2'),
  extractFn(MIG3, 'r5_game_action_md_v2'),
].join('\n\n');

const { PGlite } = await import(pathToFileURL(PG_DIST).href);
const db = new PGlite();

// 可控时钟（仅隔离库内覆盖）
await db.exec(`CREATE OR REPLACE FUNCTION pg_catalog.clock_timestamp() RETURNS timestamptz LANGUAGE sql VOLATILE
  AS $$ SELECT current_setting('test.clock_ts')::timestamptz $$;`);
await db.exec(SCHEMA);
await db.exec(BASE_FNS);
await db.exec(CAND);

/* ---------- 以 PGlite 替换网关的 ExecutePGSql 传输层，调用真实 exports.main 路由 ---------- */
const requireCjs = createRequire(import.meta.url);
const Module = requireCjs('module');
const origLoad = Module._load;
function FakeClient() {}
FakeClient.prototype.ExecutePGSql = async function ({ Sql }) {
  const res = await db.query(Sql);
  const row = res.rows && res.rows[0] ? res.rows[0] : null;
  let cell = row ? (row.r !== undefined ? row.r : row[Object.keys(row)[0]]) : null;
  if (cell === undefined) cell = null;
  const out = typeof cell === 'string' ? JSON.stringify(cell) : JSON.stringify(cell);
  return { Response: { Rows: [[out]] } };
};
Module._load = function (request, parent, isMain) {
  if (request === 'tencentcloud-sdk-nodejs-tcb') return { tcb: { v20180608: { Client: FakeClient } } };
  if (request === 'tencentcloud-sdk-nodejs-common') return { BasicCredential: function () {} };
  return origLoad.call(this, request, parent, isMain);
};
process.env.R5_ALLOWED_FAMILIES = 'fam-1,md-fam-1';
process.env.R5_MD_FAMILIES = 'md-fam-1';
process.env.R5_ENV_ID = 'isolated-test-env';
process.env['TENCENTCLOUD_SECRETID'] = 'isolated-test-secret-id';
process.env['TENCENTCLOUD_SECRETKEY'] = 'isolated-test-secret-key';
process.env.TENCENTCLOUD_SESSIONTOKEN = '';
const gateway = requireCjs(path.join(ROOT, 'services/r5-gateway/index.js'));

const T0 = Date.parse('2026-12-16T04:00:00Z'); // 上海 2026-12-16 12:00
async function setClock(ms) {
  await db.query("SELECT set_config('test.clock_ts', $1, false)", [new Date(ms).toISOString()]);
}
let NOW = T0;
async function advance(sec) { NOW += sec * 1000; await setClock(NOW); }
async function reset(devices = [['dev0000000000000001', 'fam-1']]) {
  NOW = T0; await setClock(NOW);
  await db.exec('TRUNCATE public.r5_game_override, public.r5_usage_session, public.r5_daily_usage, public.r5_device;');
  for (const [d, f] of devices) {
    await db.query('INSERT INTO public.r5_device(device_uid, family_id, revoked_at) VALUES ($1, $2, NULL)', [d, f]);
  }
}
async function ticket(fam, device, ttl = 120) {
  await db.query(`INSERT INTO public.r5_game_override
    (family_id, device_uid, parent_uid, account_name, scope, play_date, granted_at, expires_at, consumed_at, session_until)
    VALUES ($1, $2, 'parent-1', 'growth_mom', 'skip_learning_only',
      timezone('Asia/Shanghai', clock_timestamp())::date,
      clock_timestamp(), clock_timestamp() + make_interval(secs => $3), NULL, NULL)`, [fam, device, ttl]);
}
async function one(sql, params) { const r = await db.query(sql, params || []); return r.rows[0] || null; }

/** 经网关真实 HTTP 事件入口调用 /r5/v1/game/action */
async function gw(fam, device, action, opts = {}) {
  const body = { family_id: fam, action };
  if (opts.sid !== undefined && opts.sid !== null) body.session_id = opts.sid;
  if (opts.reason !== undefined) body.reason = opts.reason;
  const event = {
    httpMethod: 'POST',
    rawPath: '/r5/v1/game/action',
    headers: { 'content-type': 'application/json', 'x-r5-device': device },
    body: JSON.stringify(body),
  };
  const res = await gateway.main(event, {});
  let json = null;
  try { json = JSON.parse(res.body); } catch (e) {}
  return { status: res.statusCode, body: json || {} };
}
async function sess(fam, device) {
  return one(`SELECT session_id, origin,
      (last_beat > clock_timestamp() - interval '45 seconds') AS fresh
    FROM public.r5_usage_session
    WHERE family_id=$1 AND actor_key=md5($2)
      AND play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [fam, device]);
}
async function ov(fam, device) {
  return one(`SELECT o.session_id AS bound, o.consumed_at IS NOT NULL AS consumed,
      o.session_until IS NULL AS closed,
      CASE WHEN o.session_until IS NULL THEN NULL ELSE extract(epoch FROM (o.session_until - clock_timestamp())) END AS rem,
      public.r5_override_active($1::text, $2::text, true) AS entry,
      public.r5_override_active($1::text, $2::text, false) AS runtime
    FROM public.r5_game_override o
    WHERE o.family_id=$1 AND o.device_uid=$2
      AND o.play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [fam, device]);
}

const CHECKS = [];
function chk(label, cond, detail) {
  const ok = cond === true;
  CHECKS.push({ id: label, pass: ok, detail: detail === undefined ? null : detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 320)));
  return ok;
}

const ENGINES = [
  { name: 'N', label: '普通', fam: 'fam-1', dev1: 'dev0000000000000001', dev2: 'dev0000000000000002', engine: 'bound-1' },
  { name: 'M', label: 'MD', fam: 'md-fam-1', dev1: 'md0000000000000001', dev2: 'md0000000000000002', engine: 'bound-md-1' },
];

for (const E of ENGINES) {
  const P = 'G-' + E.name;

  /* ---------- G-N1/G-M1 换图新 sid 之后旧 stop / 空标识 / 错配 stop：不得关闭新会话或续接窗口 ---------- */
  {
    await reset([[E.dev1, E.fam]]); await ticket(E.fam, E.dev1);
    const r1 = await gw(E.fam, E.dev1, 'start');
    const sidA = r1.body.session_id;
    const okStart = r1.status === 200 && r1.body.allowed === true && r1.body.engine === E.engine && r1.body.session_origin === 'parent_override' && /^[a-f0-9]{32}$/.test(sidA || '');
    chk(`${P}1a 网关 start 消费票据建立会话（engine=${E.engine}）`, okStart, { st: r1.status, allowed: r1.body.allowed, engine: r1.body.engine, origin: r1.body.session_origin, sid: sidA && sidA.slice(0, 8) });
    await advance(2);
    const nav = await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'navigate' });
    const ovNav = await ov(E.fam, E.dev1);
    chk(`${P}1b 网关 stop(navigate) 匹配存活会话：关闭会话并封顶保留窗口`, nav.status === 200 && nav.body.allowed === false && nav.body.stop_reason === 'navigate' && (await sess(E.fam, E.dev1)) === null && ovNav.closed === false && ovNav.entry === true && ovNav.runtime === false && Number(ovNav.rem) > 100 && Number(ovNav.rem) <= 121, { allowed: nav.body.allowed, sr: nav.body.stop_reason, ov: ovNav, sess: await sess(E.fam, E.dev1) });
    await advance(1);
    const r2 = await gw(E.fam, E.dev1, 'start');
    const sidB = r2.body.session_id;
    const ovB = await ov(E.fam, E.dev1);
    const sesB = await sess(E.fam, E.dev1);
    chk(`${P}1c 换图续接成功：新 sid B 且 override 绑定 B、窗口存活`, r2.status === 200 && r2.body.allowed === true && r2.body.session_resumed === true && r2.body.session_origin === 'parent_override' && !!sidB && sidB !== sidA && sesB && sesB.session_id === sidB && sesB.fresh === true && ovB.bound === sidB && ovB.closed === false && ovB.entry === true && ovB.runtime === true, { allowed: r2.body.allowed, resumed: r2.body.session_resumed, sidB: sidB && sidB.slice(0, 8), ov: ovB, ses: sesB });
    await advance(1);
    // 旧 sid A 的迟到 exit / navigate stop 与空 session_id stop
    const oldExit = await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'exit' });
    const stAfterOldExit = { ses: await sess(E.fam, E.dev1), ov: await ov(E.fam, E.dev1) };
    chk(`${P}1d 新 sid B 存活时旧 sid A 的 stop(exit) 被拒且不关闭 B / 不关闭续接窗口`, oldExit.status === 200 && oldExit.body.allowed === false && stAfterOldExit.ses && stAfterOldExit.ses.session_id === sidB && stAfterOldExit.ses.fresh === true && stAfterOldExit.ov.bound === sidB && stAfterOldExit.ov.closed === false && stAfterOldExit.ov.entry === true && stAfterOldExit.ov.runtime === true, { allowed: oldExit.body.allowed, overview: { ses: stAfterOldExit.ses, ov: stAfterOldExit.ov } });
    const oldNav = await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'navigate' });
    const stAfterOldNav = { ses: await sess(E.fam, E.dev1), ov: await ov(E.fam, E.dev1) };
    chk(`${P}1e 新 sid B 存活时旧 sid A 的 stop(navigate) 被拒且 B/窗口均不变`, oldNav.status === 200 && oldNav.body.allowed === false && stAfterOldNav.ses && stAfterOldNav.ses.session_id === sidB && stAfterOldNav.ses.fresh === true && stAfterOldNav.ov.bound === sidB && stAfterOldNav.ov.runtime === true, { allowed: oldNav.body.allowed, ov: stAfterOldNav.ov });
    const nullStop = await gw(E.fam, E.dev1, 'stop', { reason: 'exit' });
    const stAfterNullStop = { ses: await sess(E.fam, E.dev1), ov: await ov(E.fam, E.dev1) };
    chk(`${P}1f 新 sid B 存活时空 session_id 的 stop 被拒且 B/窗口均不变`, nullStop.status === 200 && nullStop.body.allowed === false && stAfterNullStop.ses && stAfterNullStop.ses.session_id === sidB && stAfterNullStop.ses.fresh === true && stAfterNullStop.ov.bound === sidB && stAfterNullStop.ov.runtime === true && stAfterNullStop.ov.entry === true, { allowed: nullStop.body.allowed, ov: stAfterNullStop.ov });
    const tickB = await gw(E.fam, E.dev1, 'tick', { sid: sidB });
    chk(`${P}1g 迟到旧 stop 之后当前 sid B 的 tick 仍正常放行`, tickB.status === 200 && tickB.body.allowed === true && tickB.body.session_id === sidB && tickB.body.active === true, { allowed: tickB.body.allowed, active: tickB.body.active, sid: tickB.body.session_id && tickB.body.session_id.slice(0, 8) });
  }

  /* ---------- G-N2/G-M2 换图新 sid 之后旧 tick / 空 tick：不得关闭新会话或 override ---------- */
  {
    await reset([[E.dev1, E.fam]]); await ticket(E.fam, E.dev1);
    const r1 = await gw(E.fam, E.dev1, 'start');
    const sidA = r1.body.session_id;
    await advance(2);
    await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'navigate' });
    await advance(1);
    const r2 = await gw(E.fam, E.dev1, 'start');
    const sidB = r2.body.session_id;
    await advance(1);
    const oldTick = await gw(E.fam, E.dev1, 'tick', { sid: sidA });
    const st1 = { ses: await sess(E.fam, E.dev1), ov: await ov(E.fam, E.dev1) };
    chk(`${P}2a 新 sid B 存活时旧 sid A 的 tick 被拒且不关闭 B / 不关闭 override`, oldTick.status === 200 && oldTick.body.allowed === false && st1.ses && st1.ses.session_id === sidB && st1.ses.fresh === true && st1.ov.bound === sidB && st1.ov.closed === false && st1.ov.entry === true && st1.ov.runtime === true, { allowed: oldTick.body.allowed, reason: oldTick.body.reason, ov: st1.ov, ses: st1.ses });
    const nullTick = await gw(E.fam, E.dev1, 'tick');
    const st2 = { ses: await sess(E.fam, E.dev1), ov: await ov(E.fam, E.dev1) };
    chk(`${P}2b 新 sid B 存活时空 session_id 的 tick 被拒且 B/override 不变`, nullTick.status === 200 && nullTick.body.allowed === false && st2.ses && st2.ses.session_id === sidB && st2.ses.fresh === true && st2.ov.bound === sidB && st2.ov.closed === false && st2.ov.runtime === true && st2.ov.entry === true, { allowed: nullTick.body.allowed, ov: st2.ov });
    const tickB = await gw(E.fam, E.dev1, 'tick', { sid: sidB });
    chk(`${P}2c 迟到旧/空 tick 之后当前 sid B 的 tick 仍正常放行`, tickB.status === 200 && tickB.body.allowed === true && tickB.body.session_id === sidB && tickB.body.active === true, { allowed: tickB.body.allowed, active: tickB.body.active });
  }

  /* ---------- G-N3/G-M3 重复 stop：幂等无副作用，不关闭暂停窗口，exit 后重复 stop 不复活 ---------- */
  {
    await reset([[E.dev1, E.fam]]); await ticket(E.fam, E.dev1);
    const r1 = await gw(E.fam, E.dev1, 'start');
    const sidA = r1.body.session_id;
    await advance(2);
    await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'navigate' });
    const ovAfterNav = await ov(E.fam, E.dev1);
    await advance(1);
    const dupNav = await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'navigate' });
    const ovDupNav = await ov(E.fam, E.dev1);
    chk(`${P}3a 重复 stop(navigate)（同 sid，会话已关）幂等：暂停窗口保持存活且未延长`, dupNav.status === 200 && dupNav.body.allowed === false && ovDupNav.closed === false && ovDupNav.entry === true && ovDupNav.runtime === false && Number(ovDupNav.rem) > 0 && Number(ovDupNav.rem) <= Number(ovAfterNav.rem) + 0.5, { afterNav: ovAfterNav, dup: ovDupNav });
    const dupExit = await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'exit' });
    const ovDupExit = await ov(E.fam, E.dev1);
    chk(`${P}3b 重复 stop(exit)（同 sid，会话已关）不得关闭已暂停的续接窗口`, dupExit.status === 200 && dupExit.body.allowed === false && ovDupExit.closed === false && ovDupExit.entry === true, { allowed: dupExit.body.allowed, ov: ovDupExit });
    const r2 = await gw(E.fam, E.dev1, 'start');
    const sidB = r2.body.session_id;
    chk(`${P}3c 重复 stop 之后仍可通过续接窗口重新进入（resumed）`, r2.status === 200 && r2.body.allowed === true && r2.body.session_resumed === true && !!sidB && sidB !== sidA, { allowed: r2.body.allowed, resumed: r2.body.session_resumed });
    await advance(1);
    const exitB = await gw(E.fam, E.dev1, 'stop', { sid: sidB, reason: 'exit' });
    const ovExit = await ov(E.fam, E.dev1);
    chk(`${P}3d 当前存活 sid B 的 stop(exit) 匹配：立即关闭窗口`, exitB.status === 200 && exitB.body.allowed === false && exitB.body.stop_reason === 'exit' && ovExit.closed === true && ovExit.entry === false && ovExit.runtime === false && (await sess(E.fam, E.dev1)) === null, { sr: exitB.body.stop_reason, ov: ovExit });
    const dupExit2 = await gw(E.fam, E.dev1, 'stop', { sid: sidB, reason: 'exit' });
    const dupNav2 = await gw(E.fam, E.dev1, 'stop', { sid: sidB, reason: 'navigate' });
    const ovAfterDup2 = await ov(E.fam, E.dev1);
    chk(`${P}3e exit 关闭后重复 stop(exit/navigate) 不复活窗口`, dupExit2.body.allowed === false && dupNav2.body.allowed === false && ovAfterDup2.closed === true && ovAfterDup2.entry === false && ovAfterDup2.runtime === false, { ov: ovAfterDup2 });
    const r3 = await gw(E.fam, E.dev1, 'start');
    chk(`${P}3f exit 后无票据 start 被拒（非 parent_override）`, r3.status === 200 && r3.body.allowed === false && r3.body.session_origin !== 'parent_override', { allowed: r3.body.allowed, origin: r3.body.session_origin, reason: r3.body.reason });
  }

  /* ---------- G-N4/G-M4 跨日：昨日会话的迟到 stop/tick 不得影响今日票据/会话/窗口 ---------- */
  {
    await reset([[E.dev1, E.fam]]); await ticket(E.fam, E.dev1);
    const r1 = await gw(E.fam, E.dev1, 'start');
    const sidA = r1.body.session_id;
    await advance(24 * 3600); // 进入次日（上海时间同日时刻）
    await ticket(E.fam, E.dev1); // 今日新票据（未消费）
    const oldStopDay2 = await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'exit' });
    const oldTickDay2 = await gw(E.fam, E.dev1, 'tick', { sid: sidA });
    const ovDay2 = await ov(E.fam, E.dev1);
    const day2Today = await one(`SELECT timezone('Asia/Shanghai', clock_timestamp())::date::text AS d`);
    chk(`${P}4a 跨日后昨日 sid 的迟到 stop/tick 被拒，今日未消费票据完好（entry 仍放行）`, oldStopDay2.status === 200 && oldStopDay2.body.allowed === false && oldTickDay2.status === 200 && oldTickDay2.body.allowed === false && ovDay2.consumed === false && ovDay2.closed === true && ovDay2.entry === true && day2Today.d === '2026-12-17', { stopAllowed: oldStopDay2.body.allowed, tickAllowed: oldTickDay2.body.allowed, ov: ovDay2, day: day2Today.d });
    const r2 = await gw(E.fam, E.dev1, 'start');
    const sidC = r2.body.session_id;
    chk(`${P}4b 跨日后今日票据仍可正常 start 消费并建立会话`, r2.status === 200 && r2.body.allowed === true && r2.body.override_consumed === true && r2.body.session_origin === 'parent_override' && !!sidC && sidC !== sidA, { allowed: r2.body.allowed, consumed: r2.body.override_consumed, sid: sidC && sidC.slice(0, 8) });
    await advance(1);
    const oldStop2 = await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'exit' });
    const oldTick2 = await gw(E.fam, E.dev1, 'tick', { sid: sidA });
    const st = { ses: await sess(E.fam, E.dev1), ov: await ov(E.fam, E.dev1) };
    chk(`${P}4c 跨日后今日新会话 C 存活时昨日 sid 的迟到 stop/tick 不影响今日会话与窗口`, oldStop2.body.allowed === false && oldTick2.body.allowed === false && st.ses && st.ses.session_id === sidC && st.ses.fresh === true && st.ov.bound === sidC && st.ov.closed === false && st.ov.runtime === true && st.ov.entry === true, { stopAllowed: oldStop2.body.allowed, tickAllowed: oldTick2.body.allowed, ov: st.ov, ses: st.ses });
    const tickC = await gw(E.fam, E.dev1, 'tick', { sid: sidC });
    chk(`${P}4d 跨日后今日 sid C 的 tick 仍正常放行`, tickC.status === 200 && tickC.body.allowed === true && tickC.body.session_id === sidC, { allowed: tickC.body.allowed });
  }

  /* ---------- G-N5/G-M5 跨设备：另一设备的迟到 stop/tick 不得影响当前设备会话/窗口 ---------- */
  {
    await reset([[E.dev1, E.fam], [E.dev2, E.fam]]); await ticket(E.fam, E.dev1);
    const r1 = await gw(E.fam, E.dev1, 'start');
    const sidA = r1.body.session_id;
    await advance(1);
    const dev2Stop = await gw(E.fam, E.dev2, 'stop', { sid: sidA, reason: 'exit' });
    const dev2NullStop = await gw(E.fam, E.dev2, 'stop', { reason: 'navigate' });
    const dev2Tick = await gw(E.fam, E.dev2, 'tick', { sid: sidA });
    const st = { ses: await sess(E.fam, E.dev1), ov: await ov(E.fam, E.dev1) };
    chk(`${P}5a 另一设备持当前 sid 的 stop/tick 被拒，当前设备会话与 override 窗口不受影响`, dev2Stop.status === 200 && dev2Stop.body.allowed === false && dev2NullStop.body.allowed === false && dev2Tick.status === 200 && dev2Tick.body.allowed === false && st.ses && st.ses.session_id === sidA && st.ses.fresh === true && st.ov.bound === sidA && st.ov.closed === false && st.ov.runtime === true && st.ov.entry === true, { stop: dev2Stop.body.allowed, nullStop: dev2NullStop.body.allowed, tick: dev2Tick.body.allowed, ov: st.ov, ses: st.ses });
    const tick1 = await gw(E.fam, E.dev1, 'tick', { sid: sidA });
    chk(`${P}5b 另一设备迟到请求之后当前设备 sid 的 tick 仍正常放行`, tick1.status === 200 && tick1.body.allowed === true && tick1.body.session_id === sidA && tick1.body.active === true, { allowed: tick1.body.allowed, active: tick1.body.active });
  }

  /* ---------- G-N6/G-M6 额度用尽：硬闸门仍关闭（含迟到错 sid tick） ---------- */
  {
    await reset([[E.dev1, E.fam]]); await ticket(E.fam, E.dev1);
    const r1 = await gw(E.fam, E.dev1, 'start');
    const sidA = r1.body.session_id;
    await advance(2);
    await db.query(`UPDATE public.r5_daily_usage SET used_ms = 1799900, active = true, last_beat = clock_timestamp()
      WHERE family_id=$1 AND play_date=timezone('Asia/Shanghai', clock_timestamp())::date`, [E.fam]);
    await advance(1);
    const wrongSid = 'f'.repeat(32);
    const staleTick = await gw(E.fam, E.dev1, 'tick', { sid: wrongSid });
    const ovEnd = await ov(E.fam, E.dev1);
    chk(`${P}6a 额度用尽且带错 sid 的迟到 tick：仍由硬闸门关闭窗口并返回 TIME_LIMIT_REACHED`, staleTick.status === 200 && staleTick.body.allowed === false && staleTick.body.reason === 'TIME_LIMIT_REACHED' && ovEnd.closed === true && ovEnd.entry === false && ovEnd.runtime === false && (await sess(E.fam, E.dev1)) === null, { allowed: staleTick.body.allowed, reason: staleTick.body.reason, ov: ovEnd });
    const r2 = await gw(E.fam, E.dev1, 'start');
    chk(`${P}6b 额度用尽后无票据 start 被拒`, r2.status === 200 && r2.body.allowed === false, { allowed: r2.body.allowed, reason: r2.body.reason });

    await reset([[E.dev1, E.fam]]); await ticket(E.fam, E.dev1);
    const q1 = await gw(E.fam, E.dev1, 'start');
    const sidQ = q1.body.session_id;
    await advance(1);
    await db.query(`UPDATE public.r5_daily_usage SET used_ms = 1799900, active = true, last_beat = clock_timestamp()
      WHERE family_id=$1 AND play_date=timezone('Asia/Shanghai', clock_timestamp())::date`, [E.fam]);
    await advance(1);
    const tickQ = await gw(E.fam, E.dev1, 'tick', { sid: sidQ });
    const ovQ = await ov(E.fam, E.dev1);
    chk(`${P}6c 额度用尽时当前 sid 的 tick 返回 TIME_LIMIT_REACHED 并强制关闭窗口`, tickQ.status === 200 && tickQ.body.allowed === false && tickQ.body.reason === 'TIME_LIMIT_REACHED' && ovQ.closed === true && ovQ.entry === false, { allowed: tickQ.body.allowed, reason: tickQ.body.reason, ov: ovQ });
  }

  /* ---------- G-N7/G-M7 网关 reason 白名单：非 navigate 一律按 exit 处理 ---------- */
  {
    await reset([[E.dev1, E.fam]]); await ticket(E.fam, E.dev1);
    const r1 = await gw(E.fam, E.dev1, 'start');
    const sidA = r1.body.session_id;
    await advance(1);
    const weird = await gw(E.fam, E.dev1, 'stop', { sid: sidA, reason: 'weird-custom' });
    const ovW = await ov(E.fam, E.dev1);
    chk(`${P}7 网关 stop 非 navigate 原因按 exit 关闭窗口（白名单生效）`, weird.status === 200 && weird.body.stop_reason === 'exit' && ovW.closed === true && ovW.entry === false, { sr: weird.body.stop_reason, ov: ovW });
  }
}

const bad = CHECKS.filter(x => !x.pass);
const summary = {
  issue: 'Sadkikyo0930/ai-growth-office#30',
  instruction_comment_id: '7763224522',
  item: 'parent-override-continuity-c3-isolated-pg-gateway-route',
  generated_at_utc: new Date().toISOString(),
  engine: 'PGlite (isolated PostgreSQL WASM, zero production connection) + real gateway exports.main route',
  production_writes: 0,
  merged: false,
  deployed: false,
  summary: {
    result_line: `RESULT ${CHECKS.length - bad.length}/${CHECKS.length} ${bad.length ? 'FAILED' : 'ALL_OK'}`,
    pass: bad.length === 0,
  },
  fixtures_declared: [
    'pg_catalog.clock_timestamp() overridden only inside isolated DB for second-level/day-boundary timing',
    'r5_assert_member / r5_status / r5_gate_status_core are minimal stubs (not under test)',
    'gateway transport ExecutePGSql replaced with PGlite; gateway exports.main routing/validation/result handling is real repo code',
    'override/session/action functions are verbatim from repo migrations 20261113101500 / 20261113110500 / 20261113111500 and candidate SQL',
  ],
  checks: CHECKS,
};
const OUT = path.join(ROOT, 'evidence', 'PARENT-OVERRIDE-CONTINUITY-C3-GATEWAY-PG-20261216.json');
fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
console.log('\n' + summary.summary.result_line + '  -> ' + path.relative(ROOT, OUT));
await db.close();
process.exit(bad.length ? 1 : 0);
