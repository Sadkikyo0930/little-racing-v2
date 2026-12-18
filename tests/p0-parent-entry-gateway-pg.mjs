#!/usr/bin/env node
/**
 * tests/p0-parent-entry-gateway-pg.mjs — P0-A 家长密码语义回归（指令 7826862371 A 项 / 7826957553）
 *
 * 真实基线：生产 1.9.3 网关 exports.main 路由 + 生产函数链
 *   /r5/v1/parent/session（CloudBase Auth 密码校验用本机 mock 鉴权服务替代，R5_AUTH_BASE 注入）
 *   → r5_parent_override_issue（真实 SQL）
 *   /r5/v1/child/entry → r5_child_entry → r5_gate_status → r5_gate_status_core（真实 SQL）
 *   /r5/v1/game/action → r5_game_action_v2 / md_v2（4 参，仓库候选 SQL 原文）
 * 传输层：PGlite 隔离 PostgreSQL（零生产连接/零生产写入）。
 *
 * 同一套 P0 验收矩阵分别跑在两个数据库上：
 *   OLD = 迁移 + C4 候选 20261214_override_session_continuity.sql（故障版本）
 *   NEW = 迁移 + P0 候选 20261218_p0_parent_entry_session_handoff.sql（修复候选）
 * 要求：NEW 全部通过；OLD 在「退出/重新进入仍免密」「仅凭设备窗口续接」等指定断言上失败。
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PG_DIST = process.env.PGLITE_DIST || 'E:/塔防/work/v6-verify-0916/node_modules/@electric-sql/pglite/dist/index.js';
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const MIG1 = read('services/r5-gateway/migrations/20261113101500_parent_override_single_use.sql');
const MIG2 = read('services/r5-gateway/migrations/20261113110500_session_binding.sql');
const MIG3 = read('services/r5-gateway/migrations/20261113111500_session_binding_guard.sql');
const C4 = read('services/r5-gateway/candidates/20261214_override_session_continuity.sql');
const P0 = read('services/r5-gateway/candidates/20261218_p0_parent_entry_session_handoff.sql');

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
CREATE TABLE public.r5_parent_settings (family_id text PRIMARY KEY, enabled boolean NOT NULL DEFAULT true,
  daily_seconds integer NOT NULL DEFAULT 1800, bonus_seconds integer NOT NULL DEFAULT 0);
CREATE TABLE public.r5_daily_plan (family_id text NOT NULL, study_date date NOT NULL, day_index integer NOT NULL,
  subjects jsonb NOT NULL, published boolean NOT NULL DEFAULT false, PRIMARY KEY (family_id, study_date));
CREATE TABLE public.growth_learning_records (id bigserial PRIMARY KEY, family_id text NOT NULL,
  record_type text NOT NULL, subject text, learning_day integer, record_data jsonb NOT NULL);
CREATE TABLE public.r5_parent_waiver (family_id text NOT NULL, study_date date NOT NULL, subject text NOT NULL,
  PRIMARY KEY (family_id, study_date, subject));
CREATE TABLE public.growth_family_members (family_id text NOT NULL, user_id text NOT NULL,
  member_role text NOT NULL, PRIMARY KEY (family_id, user_id));
CREATE TABLE public.r5_parent_audit (id bigserial PRIMARY KEY, family_id text, action text, play_date date,
  actor text, detail jsonb, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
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
`;

const BASE_FNS = [
  extractFn(MIG1, 'r5_override_internal_only'),
  extractFn(MIG1, 'r5_parent_override_issue'),
  extractFn(MIG1, 'r5_override_consume'),
  extractFn(MIG1, 'r5_override_touch'),
  extractFn(MIG1, 'r5_override_close'),
  extractFn(MIG1, 'r5_parent_game_override_audit'),
  extractFn(MIG2, 'r5_session_live'),
  extractFn(MIG2, 'r5_session_open'),
  extractFn(MIG2, 'r5_session_beat'),
  extractFn(MIG2, 'r5_session_close'),
  extractFn(MIG2, 'r5_override_bind_session'),
  extractFn(MIG2, 'r5_override_active'),
  extractFn(MIG2, 'r5_gate_status_core'),
  extractFn(MIG2, 'r5_gate_status'),
  extractFn(MIG1, 'r5_child_entry'),
  extractFn(MIG3, 'r5_game_action_v2'),
  extractFn(MIG3, 'r5_game_action_md_v2'),
].join('\n\n');

/* ---------- 本机 mock CloudBase Auth（仅替代外部密码库，网关校验/签发/拒权代码为真实生产代码） ---------- */
const ACCOUNT = 'growth_mom';
const PASSWORD = 'iso-only-correct-pw';
const PARENT_UID = 'parent-uid-1';
let failAuth = false;
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const authServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
    const ok = !failAuth && req.url === '/auth/v1/signin' && body.username === ACCOUNT && body.password === PASSWORD;
    if (ok) {
      const token = b64u({ alg: 'HS256', typ: 'JWT' }) + '.' + b64u({ sub: PARENT_UID, exp: Math.floor(Date.now() / 1000) + 3600 }) + '.sig';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ access_token: token }));
    } else {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'INVALID_USERNAME_OR_PASSWORD' }));
    }
  });
});
await new Promise(r => authServer.listen(0, '127.0.0.1', r));
const AUTH_BASE = `http://127.0.0.1:${authServer.address().port}`;

const requireCjs = createRequire(import.meta.url);
process.env.R5_ALLOWED_FAMILIES = 'fam-1,md-fam-1';
process.env.R5_MD_FAMILIES = 'md-fam-1';
process.env.R5_ENV_ID = 'isolated-test-env';
process.env.R5_DB_SCHEMA = 'public';
process.env.R5_AUTH_BASE = AUTH_BASE;
const gateway = requireCjs(path.join(ROOT, 'services/r5-gateway/index.js'));

const { PGlite } = await import(pathToFileURL(PG_DIST).href);
let activeDb = null;
gateway.__internals.setSqlDriver(async function (sql) {
  const res = await activeDb.query(sql);
  const row = res.rows && res.rows[0] ? res.rows[0] : null;
  let cell = row ? (row.r !== undefined ? row.r : row[Object.keys(row)[0]]) : null;
  if (typeof cell === 'string') { try { return JSON.parse(cell); } catch { return cell; } }
  if (cell === undefined) cell = null;
  if (cell == null) throw new Error('R5_EMPTY_RESULT');
  return cell;
});

const T0 = Date.parse('2026-12-16T04:00:00Z'); // 上海 2026-12-16 周三 12:00
const DEV = 'dev0000000000000001';
const DEV2 = 'dev0000000000000002';

async function makeDb(candidateSql) {
  const db = new PGlite();
  await db.exec(`CREATE OR REPLACE FUNCTION pg_catalog.clock_timestamp() RETURNS timestamptz LANGUAGE sql VOLATILE
    AS $$ SELECT current_setting('test.clock_ts')::timestamptz $$;`);
  await db.exec(SCHEMA);
  await db.exec(BASE_FNS);
  await db.exec(`CREATE OR REPLACE FUNCTION public.r5_weekly_gate_status(
      p_family_id text, p_entry boolean, p_ignore_override boolean)
    RETURNS jsonb LANGUAGE sql STABLE
    AS $$ SELECT public.r5_gate_status_core(p_family_id, p_entry, p_ignore_override) $$;`);
  await db.exec(candidateSql);
  return db;
}

function mkRunner(name, label) {
  const CHECKS = [];
  let NOW = T0;
  let db = null;
  const chk = (id, cond, detail) => {
    const ok = cond === true;
    CHECKS.push({ id: name + ':' + id, code: name + ':' + String(id).split(' ')[0], pass: ok, detail: detail === undefined ? null : detail });
    console.log((ok ? 'PASS ' : 'FAIL ') + name + ':' + id + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 260)));
    return ok;
  };
  async function setClock(ms) { await db.query("SELECT set_config('test.clock_ts', $1, false)", [new Date(ms).toISOString()]); }
  async function advance(sec) { NOW += sec * 1000; await setClock(NOW); }
  async function reset(devices = [[DEV, 'fam-1']]) {
    NOW = T0; await setClock(NOW);
    await db.exec(`TRUNCATE public.r5_game_override, public.r5_usage_session, public.r5_daily_usage,
      public.r5_device, public.r5_parent_settings, public.r5_daily_plan, public.growth_learning_records,
      public.r5_parent_waiver, public.growth_family_members, public.r5_parent_audit RESTART IDENTITY;`);
    await db.query(`INSERT INTO public.growth_family_members(family_id, user_id, member_role) VALUES ('fam-1', $1, 'owner')`, [PARENT_UID]);
    for (const [d, f] of devices) {
      await db.query('INSERT INTO public.r5_device(device_uid, family_id, revoked_at) VALUES ($1, $2, NULL)', [d, f]);
      await db.query(`INSERT INTO public.r5_parent_settings(family_id, enabled, daily_seconds, bonus_seconds)
        VALUES ($1, true, 1800, 0) ON CONFLICT (family_id) DO NOTHING`, [f]);
    }
  }
  async function one(sql, params) { const r = await db.query(sql, params || []); return r.rows[0] || null; }
  async function raw(event) {
    const res = await gateway.main(event, {});
    let json = null;
    try { json = JSON.parse(res.body); } catch { /* ignore */ }
    return { status: res.statusCode, body: json || {} };
  }
  async function gw(fam, device, action, opts = {}) {
    const body = { family_id: fam, action };
    if (opts.sid !== undefined && opts.sid !== null) body.session_id = opts.sid;
    if (opts.reason !== undefined) body.reason = opts.reason;
    return raw({ httpMethod: 'POST', rawPath: '/r5/v1/game/action',
      headers: { 'content-type': 'application/json', 'x-r5-device': device }, body: JSON.stringify(body) });
  }
  async function entry(fam, device) {
    return raw({ httpMethod: 'POST', rawPath: '/r5/v1/child/entry',
      headers: { 'content-type': 'application/json', 'x-r5-device': device }, body: JSON.stringify({ family_id: fam }) });
  }
  async function parentLogin(fam, device, account, password, ip = '10.9.9.1') {
    return raw({ httpMethod: 'POST', rawPath: '/r5/v1/parent/session',
      headers: { 'content-type': 'application/json', 'x-r5-device': device, 'x-forwarded-for': ip },
      body: JSON.stringify({ family_id: fam, device, account, password }) });
  }
  async function sess(fam, device) {
    return one(`SELECT session_id, origin, last_beat, origin AS o,
        (last_beat > clock_timestamp() - interval '45 seconds') AS fresh
      FROM public.r5_usage_session WHERE family_id=$1 AND actor_key=md5($2)
        AND play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [fam, device]);
  }
  async function ov(fam, device) {
    return one(`SELECT o.session_id AS bound, o.consumed_at IS NOT NULL AS consumed,
        o.session_until IS NULL AS closed,
        CASE WHEN o.session_until IS NULL THEN NULL ELSE extract(epoch FROM (o.session_until - clock_timestamp())) END AS rem,
        public.r5_override_active($1::text, $2::text, true) AS entry,
        public.r5_override_active($1::text, $2::text, false) AS runtime
      FROM public.r5_game_override o WHERE o.family_id=$1 AND o.device_uid=$2
        AND o.play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [fam, device]);
  }
  async function usage(fam) {
    return one(`SELECT used_ms, active FROM public.r5_daily_usage WHERE family_id=$1
      AND play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [fam]);
  }
  async function studyPass(fam) {
    const today = (await one(`SELECT timezone('Asia/Shanghai', clock_timestamp())::date::text AS d`)).d;
    await db.query(`INSERT INTO public.r5_daily_plan(family_id, study_date, day_index, subjects, published)
      VALUES ($1, $2::date, 1, '["math","chinese"]'::jsonb, true)`, [fam, today]);
    for (const subj of ['math', 'chinese']) {
      await db.query(`INSERT INTO public.growth_learning_records(family_id, record_type, subject, learning_day, record_data)
        VALUES ($1, 'course-complete', $2, 1, jsonb_build_object('completed_at', $3::text))`, [fam, subj, today + 'T10:00:00+08:00']);
      for (let i = 0; i < 5; i++) {
        await db.query(`INSERT INTO public.growth_learning_records(family_id, record_type, subject, learning_day, record_data)
          VALUES ($1, 'answer', $2, 1, jsonb_build_object('answer', jsonb_build_object('date', $3::text, 'correct', 'true')))`, [fam, subj, today]);
      }
    }
  }
  async function studyPartial(fam) {
    const today = (await one(`SELECT timezone('Asia/Shanghai', clock_timestamp())::date::text AS d`)).d;
    await db.query(`INSERT INTO public.r5_daily_plan(family_id, study_date, day_index, subjects, published)
      VALUES ($1, $2::date, 1, '["math","chinese"]'::jsonb, true)`, [fam, today]);
    for (const subj of ['math', 'chinese']) {
      await db.query(`INSERT INTO public.growth_learning_records(family_id, record_type, subject, learning_day, record_data)
        VALUES ($1, 'course-complete', $2, 1, jsonb_build_object('completed_at', $3::text))`, [fam, subj, today + 'T10:00:00+08:00']);
    }
    // 仅 1/5 正确（20% < 80%）：未达标
    await db.query(`INSERT INTO public.growth_learning_records(family_id, record_type, subject, learning_day, record_data)
      VALUES ($1, 'answer', 'math', 1, jsonb_build_object('answer', jsonb_build_object('date', $2::text, 'correct', 'true')))`, [fam, today]);
  }
  async function ticketTtl(fam, device, ttl = 120) {
    await db.query(`INSERT INTO public.r5_game_override
      (family_id, device_uid, parent_uid, account_name, scope, play_date, granted_at, expires_at, consumed_at, session_until)
      VALUES ($1, $2, $3, $4, 'skip_learning_only', timezone('Asia/Shanghai', clock_timestamp())::date,
        clock_timestamp(), clock_timestamp() + make_interval(secs => $5), NULL, NULL)`, [fam, device, PARENT_UID, ACCOUNT, ttl]);
  }

  async function run(database) {
    db = database; activeDb = database; NOW = T0; await setClock(NOW);
    await reset();
    const fam = 'fam-1';

    /* ---------- 1. 未输入 / 错密码：真实网关 parent/session 拒绝，不签发任何票据 ---------- */
    {
      const noPw = await parentLogin(fam, DEV, ACCOUNT, '', '10.9.9.1');
      const badPw = await parentLogin(fam, DEV, ACCOUNT, 'wrong-pw-123', '10.9.9.2');
      const cnt = await one(`SELECT count(*)::int AS n FROM public.r5_game_override`);
      const e0 = await entry(fam, DEV);
      const s0 = await gw(fam, DEV, 'start');
      chk('1a 未输入密码 parent/session 401 拒绝且不签发票据', noPw.status === 401 && noPw.body.error === 'R5_PARENT_CREDENTIALS_REQUIRED' && cnt.n === 0, { st: noPw.status, err: noPw.body.error });
      chk('1b 错密码 parent/session 401 R5_PARENT_AUTH_FAILED，不签发票据', badPw.status === 401 && badPw.body.error === 'R5_PARENT_AUTH_FAILED' && cnt.n === 0, { st: badPw.status, err: badPw.body.error });
      chk('1c 未验证通过时 child/entry 拒绝、start 拒绝', e0.status === 200 && e0.body.allowed === false && s0.status === 200 && s0.body.allowed === false, { es: e0.status, entry: e0.body.allowed, ss: s0.status, start: s0.body.allowed, er: e0.body.reason, se: s0.body.error || null });
    }

    /* ---------- 2. 正确密码 → 进入 → 计时 → 退出 → 余额>0 再次进入必须重新输入密码（回归核心） ---------- */
    {
      await reset();
      const login = await parentLogin(fam, DEV, ACCOUNT, PASSWORD, '10.9.9.3');
      const ov0 = await ov(fam, DEV);
      chk('2a 正确密码 parent/session 200 签发未消费一次性票据', login.status === 200 && login.body.authorized === true && login.body.api === 'r5_parent_session' && Number(login.body.remaining_seconds) === 1800 && ov0.consumed === false && ov0.entry === true, { st: login.status, rem: login.body.remaining_seconds, ov: ov0 });
      const e1 = await entry(fam, DEV);
      chk('2b 未消费票据 child/entry 放行（本次进入授权）', e1.status === 200 && e1.body.allowed === true && e1.body.parent_override === true && e1.body.reason === 'STUDY_PASSED_WITH_WAIVER', { allowed: e1.body.allowed, reason: e1.body.reason, po: e1.body.parent_override });
      const s1 = await gw(fam, DEV, 'start');
      const sidA = s1.body.session_id;
      chk('2c start 消费票据建立 parent_override 会话', s1.status === 200 && s1.body.allowed === true && s1.body.session_origin === 'parent_override' && /^[a-f0-9]{32}$/.test(sidA || '') && s1.body.override_consumed === true, { allowed: s1.body.allowed, origin: s1.body.session_origin, sid: sidA && sidA.slice(0, 8) });
      await advance(10);
      const t1 = await gw(fam, DEV, 'tick', { sid: sidA });
      const u1 = await usage(fam);
      chk('2d 游戏内 tick 正常扣时 10s', t1.body.allowed === true && t1.body.active === true && Number(t1.body.charged_ms) === 10000 && u1 && u1.used_ms === 10000, { charged: t1.body.charged_ms, used: u1 && u1.used_ms });
      await advance(5);
      const exit = await gw(fam, DEV, 'stop', { sid: sidA, reason: 'exit' });
      const ovExit = await ov(fam, DEV);
      const uExit = await usage(fam);
      chk('2e 退出 stop(exit)：会话关闭、放行窗口关闭、余额仍 > 0', exit.body.allowed === false && exit.body.stop_reason === 'exit' && ovExit.closed === true && (await sess(fam, DEV)) === null && uExit && uExit.used_ms === 15000 && (1800000 - uExit.used_ms) > 0, { sr: exit.body.stop_reason, used: uExit && uExit.used_ms, ov: ovExit });
      const eAfterExit = await entry(fam, DEV);
      const sAfterExit = await gw(fam, DEV, 'start');
      const sAfterExitOldSid = await gw(fam, DEV, 'start', { sid: sidA });
      chk('2f [回归核心] 退出后余额>0 再次进入：child/entry 必须拒绝（必须重新输入家长密码）', eAfterExit.status === 200 && eAfterExit.body.allowed === false && eAfterExit.body.override_single_use === true && eAfterExit.body.reason !== 'STUDY_PASSED_WITH_WAIVER', { allowed: eAfterExit.body.allowed, reason: eAfterExit.body.reason, po: eAfterExit.body.parent_override });
      chk('2g [回归核心] 退出后无票据 start 与持旧 sid 重放 start 均被拒绝', sAfterExit.body.allowed === false && sAfterExitOldSid.body.allowed === false, { noSid: sAfterExit.body.allowed, oldSid: sAfterExitOldSid.body.allowed, why: sAfterExit.body.reason });
      // 重新进入必须重新走家长密码：再登录一次才发放新票据并进入
      const login2 = await parentLogin(fam, DEV, ACCOUNT, PASSWORD, '10.9.9.4');
      const e2 = await entry(fam, DEV);
      const s2 = await gw(fam, DEV, 'start');
      chk('2h 重新输入正确密码后再次放行并建立新会话（不从 0 重置已用时长）', login2.status === 200 && e2.body.allowed === true && s2.body.allowed === true && s2.body.session_origin === 'parent_override' && s2.body.session_id !== sidA && ((await usage(fam)) || {}).used_ms === 15000, { e2: e2.body.allowed, s2: s2.body.allowed, used: ((await usage(fam)) || {}).used_ms });
    }

    /* ---------- 3. 同局内部跨页导航（随机赛道换图）：不重复密码、不重置/额外扣时、sid 轮换 ---------- */
    {
      await reset();
      await parentLogin(fam, DEV, ACCOUNT, PASSWORD, '10.9.9.5');
      await entry(fam, DEV);
      const s1 = await gw(fam, DEV, 'start');
      const sidA = s1.body.session_id;
      await advance(7);
      const t1 = await gw(fam, DEV, 'tick', { sid: sidA });
      const usedBeforeNav = ((await usage(fam)) || {}).used_ms;
      await advance(3);
      const nav = await gw(fam, DEV, 'stop', { sid: sidA, reason: 'navigate' });
      const usedAfterNav = ((await usage(fam)) || {}).used_ms;
      chk('3a stop(navigate)：关闭旧会话并保留封顶暂停窗口（100s<rem<=121s）', nav.body.allowed === false && nav.body.stop_reason === 'navigate' && (await sess(fam, DEV)) === null && Number((await ov(fam, DEV)).rem) > 100 && Number((await ov(fam, DEV)).rem) <= 121, { sr: nav.body.stop_reason, rem: (await ov(fam, DEV)).rem });
      const eDuringNav = await entry(fam, DEV);
      chk('3b [回归核心] navigate 暂停窗口期内 child/entry 也不得免密自动进入', eDuringNav.body.allowed === false, { allowed: eDuringNav.body.allowed, reason: eDuringNav.body.reason });
      await advance(2);
      const s2 = await gw(fam, DEV, 'start', { sid: sidA });
      const sidB = s2.body.session_id;
      const usedAfterResume = ((await usage(fam)) || {}).used_ms;
      const sesB = await sess(fam, DEV);
      const ovB = await ov(fam, DEV);
      chk('3c 携带旧页内存 sid 的一次性 handoff start 成功续接：轮换新 sid B、绑定 B、origin=parent_override', s2.status === 200 && s2.body.allowed === true && s2.body.session_resumed === true && s2.body.session_origin === 'parent_override' && !!sidB && sidB !== sidA && sesB && sesB.session_id === sidB && ovB.bound === sidB && ovB.runtime === true, { allowed: s2.body.allowed, resumed: s2.body.session_resumed, sidB: sidB && sidB.slice(0, 8), ov: ovB });
      chk('3d 跨页续接不重置也不额外扣时（导航暂停间隙不计费，续接后 used_ms 保持真实已玩时长）', usedAfterNav === usedBeforeNav + 3000 && usedAfterResume === usedAfterNav && t1.body.allowed === true, { before: usedBeforeNav, afterNav: usedAfterNav, afterResume: usedAfterResume });
      const tB = await gw(fam, DEV, 'tick', { sid: sidB });
      chk('3e 续接后新 sid B 的 tick 正常放行', tB.body.allowed === true && tB.body.session_id === sidB && tB.body.active === true, { allowed: tB.body.allowed });
      const oldTick = await gw(fam, DEV, 'tick', { sid: sidA });
      const oldStop = await gw(fam, DEV, 'stop', { sid: sidA, reason: 'exit' });
      const stAfterOld = { ses: await sess(fam, DEV), ov: await ov(fam, DEV) };
      chk('3f 轮换后旧 sid A 的 tick/stop 被拒不关闭新会话 B、不关闭放行窗口', oldTick.body.allowed === false && oldStop.body.allowed === false && stAfterOld.ses && stAfterOld.ses.session_id === sidB && stAfterOld.ov.bound === sidB && stAfterOld.ov.closed === false && stAfterOld.ov.runtime === true, { tick: oldTick.body.allowed, stop: oldStop.body.allowed, ov: stAfterOld.ov });
      const replay = await gw(fam, DEV, 'start', { sid: sidA });
      const forged = await gw(fam, DEV, 'start', { sid: 'f'.repeat(32) });
      chk('3g 旧 sid A 重放 start / 伪造 sid start 均被拒绝', replay.body.allowed === false && forged.body.allowed === false, { replay: replay.body.allowed, forged: forged.body.allowed });
      const tickB2 = await gw(fam, DEV, 'tick', { sid: sidB });
      chk('3h 旧 sid 重放之后当前 sid B 的 tick 仍正常放行', tickB2.body.allowed === true && tickB2.body.session_id === sidB, { allowed: tickB2.body.allowed });
    }

    /* ---------- 4. 并发竞态：新页 start 先到、旧页 keepalive stop(navigate) 后到（handoff 仍成功且旧 stop 不误关） ---------- */
    {
      await reset();
      await parentLogin(fam, DEV, ACCOUNT, PASSWORD, '10.9.9.6');
      await entry(fam, DEV);
      const s1 = await gw(fam, DEV, 'start');
      const sidA = s1.body.session_id;
      await advance(4);
      // 旧页 pagehide 已发出 stop(navigate) 但尚未到达服务端：此时 usage_session 行仍是 A、override 绑定 A
      const ovBefore = await ov(fam, DEV);
      const s2 = await gw(fam, DEV, 'start', { sid: sidA });
      const sidB = s2.body.session_id;
      const lateStop = await gw(fam, DEV, 'stop', { sid: sidA, reason: 'navigate' });
      const st = { ses: await sess(fam, DEV), ov: await ov(fam, DEV) };
      chk('4a 新页 handoff start 早于旧页 stop 到达：仍成功轮换为新 sid B', ovBefore.bound === sidA && s2.body.allowed === true && s2.body.session_resumed === true && !!sidB && sidB !== sidA && st.ses && st.ses.session_id === sidB, { allowed: s2.body.allowed, sidB: sidB && sidB.slice(0, 8), before: ovBefore, after: st.ov });
      chk('4b 迟到的旧 sid A stop(navigate) 被拒不误关新会话 B / 不削弱窗口', lateStop.body.allowed === false && st.ov.bound === sidB && st.ov.closed === false && st.ov.runtime === true && st.ses.session_id === sidB, { stop: lateStop.body.allowed, ov: st.ov });
      await advance(1);
      const tickB = await gw(fam, DEV, 'tick', { sid: sidB });
      chk('4c 竞态后新 sid B 的 tick 正常放行', tickB.body.allowed === true && tickB.body.session_id === sidB, { allowed: tickB.body.allowed });
    }

    /* ---------- 5. 票据/暂停窗口过期、旧会话、跨设备、撤销 ---------- */
    {
      await reset();
      await ticketTtl(fam, DEV, 30);
      await advance(31);
      const eExp = await entry(fam, DEV);
      const sExp = await gw(fam, DEV, 'start');
      chk('5a 未消费票据过期后 child/entry 与 start 均拒绝', eExp.body.allowed === false && sExp.body.allowed === false, { entry: eExp.body.allowed, start: sExp.body.allowed, er: eExp.body.reason });

      await reset();
      await ticketTtl(fam, DEV, 120);
      const s1 = await gw(fam, DEV, 'start');
      const sidA = s1.body.session_id;
      await advance(2);
      await gw(fam, DEV, 'stop', { sid: sidA, reason: 'navigate' });
      await advance(121);
      const sLate = await gw(fam, DEV, 'start', { sid: sidA });
      const eLate = await entry(fam, DEV);
      const ovLate = await ov(fam, DEV);
      chk('5b 导航暂停窗口 120s 过期后携带旧 sid 的 start 与 child/entry 均拒绝', sLate.body.allowed === false && eLate.body.allowed === false && ovLate.closed === true, { start: sLate.body.allowed, entry: eLate.body.allowed, ov: ovLate });

      await reset([[DEV, fam], [DEV2, fam]]);
      await ticketTtl(fam, DEV, 120);
      const a = await gw(fam, DEV, 'start');
      const sidA2 = a.body.session_id;
      await advance(2);
      await gw(fam, DEV, 'stop', { sid: sidA2, reason: 'navigate' });
      await advance(1);
      const other = await gw(fam, DEV2, 'start', { sid: sidA2 });
      const otherTick = await gw(fam, DEV2, 'tick', { sid: sidA2 });
      chk('5c 跨设备（另一台已绑定设备）持当前 sid 续接/tick 均被拒绝', other.body.allowed === false && otherTick.body.allowed === false, { start: other.body.allowed, tick: otherTick.body.allowed });
      await db.query('UPDATE public.r5_device SET revoked_at = clock_timestamp() WHERE device_uid = $1', [DEV]);
      const revoked = await gw(fam, DEV, 'start', { sid: sidA2 });
      chk('5d 设备撤销后持 sid 续接被拒绝（设备未撤销是边界条件）', revoked.status === 200 && (revoked.body.allowed === false || revoked.body.error === 'R5_MEMBER_DENIED'), { allowed: revoked.body.allowed, err: revoked.body.error || null });
    }

    /* ---------- 6. 时长用尽：硬闸门关闭且窗口关闭，重新进入必须拒绝 ---------- */
    {
      await reset();
      await ticketTtl(fam, DEV, 120);
      const s1 = await gw(fam, DEV, 'start');
      const sidA = s1.body.session_id;
      await advance(2);
      await db.query(`UPDATE public.r5_daily_usage SET used_ms = 1799900, active = true, last_beat = clock_timestamp()
        WHERE family_id=$1 AND play_date=timezone('Asia/Shanghai', clock_timestamp())::date`, [fam]);
      await advance(1);
      const tick = await gw(fam, DEV, 'tick', { sid: sidA });
      const e = await entry(fam, DEV);
      const s2 = await gw(fam, DEV, 'start');
      chk('6a 时间用尽 tick 返回 TIME_LIMIT_REACHED 并关闭窗口/会话', tick.body.allowed === false && tick.body.reason === 'TIME_LIMIT_REACHED' && (await ov(fam, DEV)).closed === true && (await sess(fam, DEV)) === null, { allowed: tick.body.allowed, reason: tick.body.reason, ov: await ov(fam, DEV) });
      chk('6b 时间用尽后重新进入 child/entry 与 start 均拒绝', e.body.allowed === false && s2.body.allowed === false && e.body.remaining_seconds === 0, { entry: e.body.allowed, rem: e.body.remaining_seconds, reason: e.body.reason });
      const login = await parentLogin(fam, DEV, ACCOUNT, PASSWORD, '10.9.9.7');
      chk('6c 时间用尽后正确家长密码也不发放可用授权（403 TIME_LIMIT_REACHED）', login.status === 403 && login.body.error === 'TIME_LIMIT_REACHED', { st: login.status, err: login.body.error });
    }

    /* ---------- 7. 正常学习达标：真实 SQL 判定放行（无票据）；未达标拒绝；不伪造学习通过 ---------- */
    {
      await reset();
      await studyPass(fam);
      const e = await entry(fam, DEV);
      const s = await gw(fam, DEV, 'start');
      const sidS = s.body.session_id;
      await advance(3);
      const t = await gw(fam, DEV, 'tick', { sid: sidS });
      chk('7a 真实学习达标：child/entry allowed reason=STUDY_PASSED，无需家长票据', e.status === 200 && e.body.allowed === true && e.body.reason === 'STUDY_PASSED' && e.body.parent_override === false && e.body.study_passed === true, { allowed: e.body.allowed, reason: e.body.reason, sp: e.body.study_passed });
      chk('7b 真实学习达标：start 建 study 会话、tick 正常', s.body.allowed === true && s.body.session_origin === 'study' && t.body.allowed === true && t.body.session_id === sidS, { origin: s.body.session_origin, tick: t.body.allowed });
      await gw(fam, DEV, 'stop', { sid: sidS, reason: 'exit' });
      const e2 = await entry(fam, DEV);
      chk('7c 学习达标事实不因停止游戏而失效：stop(exit) 后再次进入仍按学习规则放行（不属于家长密码授权）', e2.body.allowed === true && e2.body.reason === 'STUDY_PASSED' && e2.body.parent_override === false, { allowed: e2.body.allowed, reason: e2.body.reason });

      await reset();
      await studyPartial(fam);
      const eBad = await entry(fam, DEV);
      const sBad = await gw(fam, DEV, 'start');
      chk('7d 学习未达标（20%<80%）：child/entry 与 start 均拒绝，不放行', eBad.body.allowed === false && sBad.body.allowed === false && eBad.body.study_passed === false, { entry: eBad.body.allowed, start: sBad.body.allowed, reason: eBad.body.reason });
      const login = await parentLogin(fam, DEV, ACCOUNT, PASSWORD, '10.9.9.8');
      const sBad2 = await gw(fam, DEV, 'start');
      chk('7e 学习未达标但家长密码正确：仅家长票据路径放行（parent_override），不伪造 STUDY_PASSED', login.status === 200 && sBad2.body.allowed === true && sBad2.body.session_origin === 'parent_override' && sBad2.body.reason === 'STUDY_PASSED_WITH_WAIVER', { origin: sBad2.body.session_origin, reason: sBad2.body.reason });
    }

    /* ---------- 8. 仅凭设备窗口、无 sid 的 start（旧 C4 入口续接口径）必须拒绝 ---------- */
    {
      await reset();
      await ticketTtl(fam, DEV, 120);
      const s1 = await gw(fam, DEV, 'start');
      const sidA = s1.body.session_id;
      await advance(2);
      await gw(fam, DEV, 'stop', { sid: sidA, reason: 'navigate' });
      await advance(1);
      const noSid = await gw(fam, DEV, 'start');
      chk('8a [回归核心] navigate 暂停窗口内「无 sid 仅凭设备窗口」的 start 必须被拒绝', noSid.status === 200 && noSid.body.allowed === false, { allowed: noSid.body.allowed, origin: noSid.body.session_origin || null, reason: noSid.body.reason });
      const e = await entry(fam, DEV);
      chk('8b 该拒绝之后 child/entry 仍然拒绝（未达标/无新票据不得免密进入）', e.body.allowed === false, { allowed: e.body.allowed, reason: e.body.reason });
    }

    return CHECKS;
  }
  return { name, label, run, getDb: () => db, CHECKS };
}

const results = {};
for (const variant of [
  { key: 'OLD', label: 'C4 故障版本', sql: C4 },
  { key: 'NEW', label: 'P0 修复候选', sql: P0 },
]) {
  const db = await makeDb(variant.sql);
  const runner = mkRunner(variant.key, variant.label);
  const checks = await runner.run(db);
  results[variant.key] = { name: variant.name, label: variant.label, checks };
  await db.close();
}

const OLD_EXPECT_FAIL = ['OLD:3b', 'OLD:3g', 'OLD:4a', 'OLD:4b', 'OLD:4c', 'OLD:8a'];
const oldFailed = results.OLD.checks.filter(c => !c.pass).map(c => c.code);
const oldBugsReproduced = OLD_EXPECT_FAIL.every(id => oldFailed.includes(id));
const newFailed = results.NEW.checks.filter(c => !c.pass);
const allPass = newFailed.length === 0 && oldBugsReproduced;

const out = {
  issue: 'Sadkikyo0930/ai-growth-office#30',
  instruction_comment_ids: ['7826862371', '7826957553'],
  item: 'p0-parent-entry-session-handoff-isolated-gateway',
  generated_at_utc: new Date().toISOString(),
  engine: 'PGlite isolated PostgreSQL + real gateway exports.main routes + mock CloudBase Auth (R5_AUTH_BASE local only)',
  production_writes: 0, merged: false, deployed: false,
  gateway_sha256: crypto.createHash('sha256').update(read('services/r5-gateway/index.js')).digest('hex'),
  candidate_sql_sha256: crypto.createHash('sha256').update(P0).digest('hex'),
  fixtures_declared: [
    'PGlite clock_timestamp overridden inside isolated DB only (controlled clock)',
    'CloudBase Auth password endpoint replaced by local mock via R5_AUTH_BASE; gateway parentSession/verifyAccountPassword/issue chain is real code',
    'P0 candidate SQL applied verbatim on NEW db; C4 candidate SQL applied verbatim on OLD db (regression proof)',
    'r5_assert_member/r5_status are minimal stubs; r5_gate_status_core/r5_child_entry/r5_override_*/r5_session_*/r5_game_action_v2(4-arg)/r5_game_action_md_v2(4-arg) verbatim from repo migrations/candidate',
  ],
  results: {
    OLD: { expected_fail_ids: OLD_EXPECT_FAIL, failed_ids: oldFailed, bugs_reproduced: oldBugsReproduced, checks: results.OLD.checks },
    NEW: { failed_ids: newFailed.map(c => c.code), checks: results.NEW.checks },
  },
  summary: {
    result_line: `RESULT OLD ${results.OLD.checks.filter(c => c.pass).length}/${results.OLD.checks.length} (expected bugs ${oldBugsReproduced ? 'REPRODUCED' : 'NOT_REPRODUCED'}) | NEW ${results.NEW.checks.filter(c => c.pass).length}/${results.NEW.checks.length} ${allPass ? 'ALL_OK' : 'FAILED'}`,
    pass: allPass,
  },
};
const OUT = path.join(ROOT, 'evidence', 'P0-PARENT-ENTRY-SESSION-HANDOFF-GATEWAY-PG-20261218.json');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log('\n' + out.summary.result_line + '  -> ' + path.relative(ROOT, OUT));
authServer.close();
process.exit(allPass ? 0 : 1);
