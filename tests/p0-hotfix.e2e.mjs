#!/usr/bin/env node
/**
 * tests/p0-hotfix.e2e.mjs — P0 家长密码语义 + 车库选车 真实浏览器隔离端到端（指令 7826862371 / 7826957553）
 *
 * 真实资源：本机 HTTP 托管仓库 docs/ 原文（gate.html / index.html / r5 模块 / 正式 bundle）。
 * 真实网关：services/r5-gateway/index.js exports.main 真实路由 + 生产 1.9.3 SQL 函数链，
 *   传输层替换为 PGlite 隔离 PostgreSQL（零生产连接/零生产写入）；候选 SQL
 *   20261218_p0_parent_entry_session_handoff.sql 原文应用。
 * 密码校验：CloudBase Auth 用本机 mock（R5_AUTH_BASE），网关校验/拒权/签发为真实代码。
 * 页面 fetch：仅将 prod tcloudbase /r5 请求改写为本机 /r5（真实网关），其余外网请求一律阻断。
 * 唯一测试插桩：bundle 副本在既有初始化锚点追加只读诊断 getter __P0DBG__（不改行为，仅读取
 *   Z.vehicle / $.state / $.player.model.group.name / $.karts 用于断言「实际加载的车型资源」）。
 *
 * 验收矩阵（浏览器真实操作）：
 *  A1 未达标入口：不自动进入；未输入/错密码拒绝且不签发票据；
 *  A2 正确家长密码 → 进入真实游戏（guard playing、服务端 parent_override 会话、扣时）；
 *  A3 同局随机赛道跨页跳转（模拟缓存旧页）→ 不弹家长密码、handoff 轮换 sid、不重置/不额外扣时；
 *  A4 外部退出/关闭（pagehide 非内部导航）→ 立即关闭放行窗口；余额仍>0 再进 gate 必须重新输密码；
 *     重新输入正确密码后可再进且已用时长延续（不重置），即使缺少 pagehide 也能开始；
 *  A5 真实学习达标 → gate 直接放行自动进入（study 会话），无需家长密码；
 *  A6 时长用尽 → gate 显示时间用完，不放行；
 *  B1 真实车库 UI 选中并装备至少两辆不同已解锁非默认车（tiger-kart / monster-truck / frag_rare），
 *     返回菜单 → 随机赛道跨页启动 → 发车 → 断言实际加载车型模型 $.player.model.group.name 与渲染，
 *     并核对服务端会话为同局 handoff 续接；附截图；
 *  B2 默认红车（原行为）：随机跨页启动后进入原车手选择界面，不强制直达；
 *  B3 旧缓存/未知赛道 auto 请求：AUTOSTART_MISMATCH 安全回退，不自动发车、不写上局记录。
 *  B4 移动版车型请求无响应：可点按或自动用内置车发车，迟到响应不能重开比赛或改动车库。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DOCS = path.join(ROOT, 'docs');
const PREFIX = '/little-racing-v2/';
const PG_DIST = process.env.PGLITE_DIST || 'E:/塔防/work/v6-verify-0916/node_modules/@electric-sql/pglite/dist/index.js';
const CHROME = [process.env.RACING_CHROME, 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe'].filter(Boolean).find(p => fs.existsSync(p));
const PW = [process.env.RACING_PW_MODULE, 'C:/Users/Administrator/WorkBuddy/2026-11-13-09-09-50/ae86/e2e/node_modules/playwright', 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright', path.join(ROOT, 'node_modules/playwright')].filter(Boolean).find(p => fs.existsSync(path.join(p, 'package.json')) || fs.existsSync(path.join(p, 'noop.js')));
if (!CHROME || !PW) { console.error('SKIP: Playwright/Chromium 不可用'); process.exit(2); }
const pw = createRequire(path.join(PW, 'noop.js'))('playwright');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.txt': 'text/plain', '.webm': 'video/webm', '.mp4': 'video/mp4' };

/* ---------- 隔离数据库：与 tests/p0-parent-entry-gateway-pg.mjs 同源的真实 SQL ---------- */
const MIG1 = read('services/r5-gateway/migrations/20261113101500_parent_override_single_use.sql');
const MIG2 = read('services/r5-gateway/migrations/20261113110500_session_binding.sql');
const MIG3 = read('services/r5-gateway/migrations/20261113111500_session_binding_guard.sql');
const P0SQL = read('services/r5-gateway/candidates/20261218_p0_parent_entry_session_handoff.sql');
function extractFn(src, name) {
  const start = src.indexOf('CREATE OR REPLACE FUNCTION public.' + name + '(');
  if (start < 0) throw new Error('missing fn ' + name);
  const asIdx = src.indexOf('\nAS $', start);
  const tagStart = asIdx + 4;
  const tagEnd = src.indexOf('$', tagStart + 1);
  const tag = src.slice(tagStart, tagEnd + 1);
  const closeEnd = src.indexOf(tag + ';', tagEnd + 1);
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
CREATE OR REPLACE FUNCTION public.r5_status(p_family_id text) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{}'::jsonb $$;
`;
const BASE_FNS = [
  extractFn(MIG1, 'r5_override_internal_only'), extractFn(MIG1, 'r5_parent_override_issue'),
  extractFn(MIG1, 'r5_override_consume'), extractFn(MIG1, 'r5_override_touch'), extractFn(MIG1, 'r5_override_close'),
  extractFn(MIG1, 'r5_parent_game_override_audit'), extractFn(MIG2, 'r5_session_live'), extractFn(MIG2, 'r5_session_open'),
  extractFn(MIG2, 'r5_session_beat'), extractFn(MIG2, 'r5_session_close'), extractFn(MIG2, 'r5_override_bind_session'),
  extractFn(MIG2, 'r5_override_active'), extractFn(MIG2, 'r5_gate_status_core'), extractFn(MIG2, 'r5_gate_status'),
  extractFn(MIG1, 'r5_child_entry'), extractFn(MIG3, 'r5_game_action_v2'), extractFn(MIG3, 'r5_game_action_md_v2'),
].join('\n\n');

/* ---------- mock CloudBase Auth ---------- */
// 真实现行 docs/r5/config.mjs 未修改（正式家庭 ID 为其公开常量）；隔离仅体现在 PGlite 独立库 + 本机 mock Auth，绝不连接生产。
const FAM = 'little-growth-family-001';
const DEV = 'iso-device-p0-1';
const ACCOUNT = 'growth_mom';
const PASSWORD = 'iso-only-correct-pw';
const PARENT_UID = 'parent-uid-1';
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url');
let authCalls = 0;
const authServer = http.createServer((req, res) => {
  authCalls += 1;
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
    const ok = req.url === '/auth/v1/signin' && body.username === ACCOUNT && body.password === PASSWORD;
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
process.env.R5_ALLOWED_FAMILIES = FAM;
process.env.R5_MD_FAMILIES = '';
process.env.R5_ENV_ID = 'isolated-test-env';
process.env.R5_DB_SCHEMA = 'public';
process.env.R5_AUTH_BASE = AUTH_BASE;
const gateway = requireCjs(path.join(ROOT, 'services/r5-gateway/index.js'));
const { PGlite } = await import(pathToFileURL(PG_DIST).href);
const db = new PGlite();
await db.exec(SCHEMA);
await db.exec(BASE_FNS);
await db.exec(`CREATE OR REPLACE FUNCTION public.r5_weekly_gate_status(p_family_id text, p_entry boolean, p_ignore_override boolean)
  RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT public.r5_gate_status_core(p_family_id, p_entry, p_ignore_override) $$;`);
await db.exec(P0SQL);
gateway.__internals.setSqlDriver(async function (sql) {
  const res = await db.query(sql);
  const row = res.rows && res.rows[0] ? res.rows[0] : null;
  let cell = row ? (row.r !== undefined ? row.r : row[Object.keys(row)[0]]) : null;
  if (typeof cell === 'string') { try { return JSON.parse(cell); } catch { return cell; } }
  if (cell === undefined) cell = null;
  if (cell == null) throw new Error('R5_EMPTY_RESULT');
  return cell;
});

async function one(sql, params) { const r = await db.query(sql, params || []); return r.rows[0] || null; }
async function resetDb({ planPublished = true, studyPassed = false, usedMs = 0 } = {}) {
  await db.exec(`TRUNCATE public.r5_game_override, public.r5_usage_session, public.r5_daily_usage,
    public.r5_device, public.r5_parent_settings, public.r5_daily_plan, public.growth_learning_records,
    public.r5_parent_waiver, public.growth_family_members, public.r5_parent_audit RESTART IDENTITY;`);
  await db.query(`INSERT INTO public.growth_family_members(family_id, user_id, member_role) VALUES ($1, $2, 'owner')`, [FAM, PARENT_UID]);
  await db.query(`INSERT INTO public.r5_device(device_uid, family_id, revoked_at) VALUES ($1, $2, NULL)`, [DEV, FAM]);
  await db.query(`INSERT INTO public.r5_parent_settings(family_id, enabled, daily_seconds, bonus_seconds) VALUES ($1, true, 1800, 0)`, [FAM]);
  if (planPublished) {
    await db.query(`INSERT INTO public.r5_daily_plan(family_id, study_date, day_index, subjects, published)
      VALUES ($1, timezone('Asia/Shanghai', clock_timestamp())::date, 1, '["math","chinese"]'::jsonb, true)`, [FAM]);
  }
  if (studyPassed) {
    for (const subj of ['math', 'chinese']) {
      await db.query(`INSERT INTO public.growth_learning_records(family_id, record_type, subject, learning_day, record_data)
        VALUES ($1, 'course-complete', $2, 1, jsonb_build_object('completed_at',
          (timezone('Asia/Shanghai', clock_timestamp())::date::text || 'T10:00:00+08:00')))`, [FAM, subj]);
      for (let i = 0; i < 5; i++) {
        await db.query(`INSERT INTO public.growth_learning_records(family_id, record_type, subject, learning_day, record_data)
          VALUES ($1, 'answer', $2, 1, jsonb_build_object('answer', jsonb_build_object('date',
            timezone('Asia/Shanghai', clock_timestamp())::date::text, 'correct', 'true')))`, [FAM, subj]);
      }
    }
  }
  if (usedMs > 0) {
    await db.query(`INSERT INTO public.r5_daily_usage(family_id, play_date, used_ms, active, last_beat)
      VALUES ($1, timezone('Asia/Shanghai', clock_timestamp())::date, $2, false, clock_timestamp())
      ON CONFLICT (family_id, play_date) DO UPDATE SET used_ms = EXCLUDED.used_ms, active = false`, [FAM, usedMs]);
  }
}
async function issueTicket() {
  await db.query(`DELETE FROM public.r5_usage_session WHERE family_id = $1 AND actor_key = md5($2)`, [FAM, DEV]);
  await db.query(`UPDATE public.r5_daily_usage SET active = false WHERE family_id = $1`, [FAM]);
  await db.query(`INSERT INTO public.r5_game_override(family_id, device_uid, parent_uid, account_name, scope, play_date,
      granted_at, expires_at, consumed_at, session_until, session_id)
    VALUES ($1, $2, $3, $4, 'skip_learning_only', timezone('Asia/Shanghai', clock_timestamp())::date,
      clock_timestamp(), clock_timestamp() + interval '120 seconds', NULL, NULL, NULL)
    ON CONFLICT (family_id, device_uid, play_date) DO UPDATE
      SET parent_uid = EXCLUDED.parent_uid, consumed_at = NULL, session_until = NULL, session_id = NULL,
          granted_at = clock_timestamp(), expires_at = EXCLUDED.expires_at`, [FAM, DEV, PARENT_UID, ACCOUNT]);
}
async function dbState() {
  const ov = await one(`SELECT o.consumed_at IS NOT NULL AS consumed, o.session_until IS NULL AS closed, o.session_id AS bound,
      CASE WHEN o.session_until IS NULL THEN NULL ELSE round(extract(epoch FROM (o.session_until - clock_timestamp()))::numeric, 1) END AS rem
    FROM public.r5_game_override o WHERE o.family_id = $1 AND o.device_uid = $2
      AND o.play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [FAM, DEV]);
  const ses = await one(`SELECT session_id, origin, round(extract(epoch FROM (clock_timestamp() - last_beat))::numeric, 1) AS age
    FROM public.r5_usage_session WHERE family_id = $1 AND actor_key = md5($2)
      AND play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [FAM, DEV]);
  const usg = await one(`SELECT used_ms, active FROM public.r5_daily_usage WHERE family_id = $1
    AND play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [FAM]);
  return { ov, ses, usg };
}

/* ---------- 本机 HTTP：静态 docs + 真实网关路由（/r5/v1/*） + 非鉴权路由最小夹具 ---------- */
const CLOUD_SAVE = Object.freeze({ family_id: FAM, coins_balance: 0, revision: 1, owned: {}, current_vehicle: 'red', coin_rewards: [], claims: [], story: {}, study: {}, achievements: {}, reward_ledger: {}, chapter1_state: 'idle', chapter2_state: 'idle', items: {}, fragments: {} });
function fixtureNonAuth(p) {
  if (p.endsWith('/v1/birthday/claim')) return { api: 'r5_birthday', status: 'OK', claim: null };
  if (p.endsWith('/v1/racing/save/get')) return { api: 'r5_racing_save', status: 'OK', save: CLOUD_SAVE };
  if (p.endsWith('/v1/racing/save/sync')) return { api: 'r5_racing_save', status: 'APPLIED', save: CLOUD_SAVE, revision: 1, applied_events: [], duplicate_events: [], rejected_events: [], warnings: [] };
  return null;
}
const BUNDLE_REL = 'assets/index-Cam3Integrated.js';
const OLD_MAIN_SHA = 'bb0e1265bb721fd8f1dcc1c9db1492e8f6989f28';
let OLD_DOCS = null;
try {
  OLD_DOCS = {};
  for (const rel of ['index.html', 'r5/race-guard.mjs', 'r5/r5-online.mjs', 'r5/guard-core.mjs', 'r5/random-track.mjs']) {
    OLD_DOCS[rel] = execFileSync('git', ['-C', ROOT, 'show', OLD_MAIN_SHA + ':docs/' + rel], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  }
} catch (e) { OLD_DOCS = null; console.log('[old-main] unavailable:', String(e.message || e).slice(0, 120)); }
const bundleSrc = fs.readFileSync(path.join(DOCS, BUNDLE_REL), 'utf8');
const anchor = 'zm(Hp(),{persist:jo()!==BIRTHDAY_ID})';
if (bundleSrc.split(anchor).length - 1 !== 1) throw new Error('bundle anchor missing');
const dbgExpr = anchor + ',globalThis.__P0DBG__={get veh(){return Z.vehicle},get selHidden(){return Z.el.select.classList.contains("hidden")},get state(){return $.state},get player(){try{return {name:$.player&&$.player.name,model:$.player&&$.player.model&&$.player.model.group&&$.player.model.group.name,karts:($.karts||[]).length,inRace:!!document.documentElement.classList.contains("in-race"),visible:!!($.player&&$.player.model&&$.player.model.visible)}}catch(e){return {err:String(e)}}},get track(){try{return tp.id}catch(e){return null}}}';
const bundlePatched = bundleSrc.replace(anchor, dbgExpr);
const bundleSha = crypto.createHash('sha256').update(bundleSrc).digest('hex');

function readBody(req) { return new Promise(r => { let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => r(raw)); }); }
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname.startsWith('/__old_gate__/')) {
      await readBody(req);
      const p = u.pathname.slice('/__old_gate__'.length);
      let json = { error: 'PATH_NOT_ALLOWLISTED', api: 'r5_status', status: 'DENIED' };
      if (p.endsWith('/v1/birthday/claim')) json = { api: 'r5_birthday', status: 'OK', claim: null };
      else if (p.endsWith('/v1/child/entry') || p.endsWith('/v1/game/action')) json = { api: 'r5_status', status: 'OK', allowed: true, active: true, remaining_seconds: 1800, heartbeat_seconds: 30, session_id: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', family_id: FAM };
      else { const fx = fixtureNonAuth(p); if (fx) json = fx; }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
      res.end(JSON.stringify(json)); return;
    }
    if (u.pathname.startsWith('/little-racing-v2-old/')) {
      let rel = u.pathname.slice('/little-racing-v2-old/'.length) || 'index.html';
      if (rel === BUNDLE_REL) {
        const body = Buffer.from(bundlePatched, 'utf8');
        res.writeHead(200, { 'content-type': MIME['.js'], 'content-length': body.length, 'cache-control': 'no-store' }); res.end(body); return;
      }
      if (OLD_DOCS && Object.prototype.hasOwnProperty.call(OLD_DOCS, rel)) {
        const body = Buffer.from(OLD_DOCS[rel], 'utf8');
        res.writeHead(200, { 'content-type': MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream', 'content-length': body.length, 'cache-control': 'no-store' }); res.end(body); return;
      }
      const fullOld = path.resolve(path.join(DOCS, rel));
      if (!fullOld.startsWith(path.resolve(DOCS) + path.sep) || !fs.existsSync(fullOld) || !fs.statSync(fullOld).isFile()) { res.writeHead(404).end('NF'); return; }
      const bodyOld = fs.readFileSync(fullOld);
      res.writeHead(200, { 'content-type': MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream', 'content-length': bodyOld.length, 'cache-control': 'no-store' }); res.end(bodyOld); return;
    }
    if (u.pathname.startsWith('/r5/')) {
      const raw = await readBody(req);
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = String(v);
      const fix = fixtureNonAuth(u.pathname);
      if (fix) { res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' }); res.end(JSON.stringify(fix)); return; }
      const event = { httpMethod: req.method, rawPath: u.pathname, headers, body: raw || null };
      const out = await gateway.main(event, {});
      if (process.env.P0_DEBUG) console.log('[srv]', req.method, u.pathname, '->', out.statusCode, String(out.body).slice(0, 180));
      res.writeHead(out.statusCode, Object.assign({ 'cache-control': 'no-store' }, out.headers || {}));
      res.end(out.body);
      return;
    }
    if (!u.pathname.startsWith(PREFIX)) { res.writeHead(404).end('NF'); return; }
    let rel = u.pathname.slice(PREFIX.length) || 'index.html';
    if (rel.endsWith('/')) rel += 'index.html';
    if (rel === BUNDLE_REL) {
      const body = Buffer.from(bundlePatched, 'utf8');
      res.writeHead(200, { 'content-type': MIME['.js'], 'content-length': body.length, 'cache-control': 'no-store' }); res.end(body); return;
    }
    const full = path.resolve(path.join(DOCS, rel));
    if (!full.startsWith(path.resolve(DOCS) + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404).end('NF'); return; }
    const body = fs.readFileSync(full);
    res.writeHead(200, { 'content-type': MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream', 'content-length': body.length, 'cache-control': 'no-store' });
    res.end(body);
  } catch (e) { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('ERR ' + String((e && e.message) || e)); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const BASE = ORIGIN + PREFIX;

const CHECKS = [];
function chk(id, cond, detail) {
  const ok = cond === true;
  CHECKS.push({ id, pass: ok, detail: detail === undefined ? null : detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 300)));
  return ok;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SHOT_DIR = path.join(ROOT, 'evidence', 'p0-screenshots-20261218');
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shots = [];
async function shot(page, name) { const f = path.join(SHOT_DIR, name + '.png'); await page.screenshot({ path: f }); shots.push(path.relative(ROOT, f)); return f; }

const browser = await pw.chromium.launch({ args: ['--no-sandbox'], executablePath: CHROME, headless: true });
async function newContext(seedStorage) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 }, hasTouch: true });
  ctx.on('page', p => {
    p.on('console', m => { const t = m.text(); if (/r5|error|Error|denied|放行/i.test(t)) console.log('[console]', t.slice(0, 240)); });
    p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
  });
  await ctx.route('**/*', async route => {
    const url = route.request().url();
    let u; try { u = new URL(url); } catch { return route.abort(); }
    if (u.origin === ORIGIN || u.protocol === 'about:') return route.continue();
    return route.abort('blockedbyclient');
  });
  await ctx.addInitScript((seed) => {
    const orig = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      let u; try { u = new URL(url, location.href); } catch { return Promise.reject(new TypeError('BAD_URL')); }
      if (/(^|\.)tcloudbase\.com$/i.test(u.hostname)) {
        window.__ISO_REROUTED__ = (window.__ISO_REROUTED__ || 0) + 1;
        return orig(location.origin + u.pathname + u.search, init);
      }
      if (u.origin === location.origin) return orig(u.href, init);
      window.__ISO_BLOCKED__ = (window.__ISO_BLOCKED__ || []).concat(u.hostname);
      return Promise.reject(new TypeError('ISOLATION_EXTERNAL_BLOCKED'));
    };
    if (seed && seed.ls) {
      if (!localStorage.getItem('__p0_seeded')) {
        for (const [k, v] of Object.entries(seed.ls)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        localStorage.setItem('__p0_seeded', '1');
      }
      if (seed.onlyFirstNav && !sessionStorage.getItem('__p0_grant_seeded')) {
        sessionStorage.setItem('__p0_grant_seeded', '1');
      }
    }
  }, seedStorage || null);
  return ctx;
}
async function openParentDialogAndSubmit(page, password) {
  await page.click('#parent-entry-open');
  await page.waitForSelector('#parent-entry-dialog:not([hidden])');
  const opts = await page.$$eval('#parent-entry-account option', els => els.map(e => e.value));
  const val = opts.find(v => v.includes('mom')) || opts[0];
  await page.selectOption('#parent-entry-account', val);
  await page.fill('#parent-entry-password', password);
  await page.click('#parent-entry-submit');
}
async function waitGateSettled(page) {
  await page.waitForFunction(() => {
    for (const id of ['st-lock', 'st-pass', 'st-timeup', 'st-sync', 'st-error', 'st-nodevice']) {
      const el = document.getElementById(id);
      if (el && el.classList.contains('on')) return true;
    }
    return false;
  }, null, { timeout: 30000 });
  return page.evaluate(() => {
    for (const id of ['st-lock', 'st-pass', 'st-timeup', 'st-sync', 'st-error', 'st-nodevice']) {
      const el = document.getElementById(id);
      if (el && el.classList.contains('on')) return id;
    }
    return null;
  });
}
async function waitGamePlaying(page) {
  await page.waitForFunction(() => window.__R5_GUARD__ && window.__R5_GUARD__.state.phase === 'playing' && window.__P0DBG__, null, { timeout: 90000 });
  await sleep(400);
}
async function tapStartForMap(page, lifecycle, roll) {
  // 按钮有持续的缩放动画。等它露出并能命中后，用屏幕坐标派发真实触摸。
  await page.waitForFunction(() => {
    const button = document.querySelector('#playBtn');
    if (!button || !window.__R5_RANDOM_TRACK__ || document.querySelector('#boot')) return false;
    const r = button.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#playBtn') === button;
  });
  await page.evaluate(({ lifecycle, roll }) => {
    window.__P0_PAGEHIDE__ = lifecycle;
    sessionStorage.removeItem('r5.randomTrack.last');
    Math.random = () => roll;
  }, { lifecycle, roll });
  const r = await page.locator('#playBtn').boundingBox();
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
    page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2),
  ]);
  await waitGamePlaying(page);
  await page.waitForFunction(() => window.__R5_RANDOM_TRACK__?.status === 'AUTO_STARTED');
}
const results = { A: {}, B: {} };

/* =====================================================================
 * A. 家长密码语义（真实 gate.html + 真实游戏页 + 真实网关/SQL）
 * ===================================================================== */
{
  await resetDb({ planPublished: true });
  const ctx = await newContext(null);
  // 无头 Chromium 默认禁用往返缓存。先于页面脚本安装，分别模拟手机缓存旧页和丢失离页回调。
  await ctx.addInitScript(() => {
    window.addEventListener('pagehide', event => {
      const mode = window.__P0_PAGEHIDE__;
      if (!mode) return;
      sessionStorage.setItem('p0.pagehide', mode);
      if (mode === 'cached') Object.defineProperty(event, 'persisted', { value: true });
      if (mode === 'missing') event.stopImmediatePropagation();
    }, true);
  });
  const page = await ctx.newPage();
  await page.goto(BASE + 'gate.html?d=' + DEV, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const gateState1 = await waitGateSettled(page);
  chk('A1a 未达标且无票据：gate 显示学习未完成（st-lock），不自动进入游戏', gateState1 === 'st-lock' && !page.url().includes('index.html'), { state: gateState1, url: page.url() });
  await shot(page, 'A1-gate-lock');
  // 错密码
  await openParentDialogAndSubmit(page, 'wrong-pw-123');
  await page.waitForFunction(() => { const e = document.getElementById('parent-entry-status'); return e && e.textContent && !/正在向云端/.test(e.textContent); }, null, { timeout: 15000 });
  const wrongMsg = await page.$eval('#parent-entry-status', e => e.textContent);
  const stWrong = await dbState();
  chk('A1b 错误家长密码：gate 提示失败、仍停在 gate、服务端未签发任何票据', /不正确|有误|失败|账号或密码/.test(wrongMsg) && page.url().includes('gate.html') && !stWrong.ov, { msg: wrongMsg, url: page.url(), ov: stWrong.ov });
  await shot(page, 'A1b-gate-wrong-password');
  // 未输入密码直接提交（前端 required 拦截：password 为空不会发请求）
  const authBefore = authCalls;
  await page.fill('#parent-entry-password', '');
  await page.click('#parent-entry-submit');
  await sleep(400);
  chk('A1c 未输入密码：浏览器必填校验拦截，不发起家长验证请求、不产生票据', authCalls === authBefore && page.url().includes('gate.html') && !(await dbState()).ov, { authCallsDelta: authCalls - authBefore });
  // 正确密码 → 进入游戏
  await page.fill('#parent-entry-password', PASSWORD);
  await page.click('#parent-entry-submit');
  await page.waitForURL(/index\.html/, { timeout: 30000 });
  await waitGamePlaying(page);
  const stA2 = await dbState();
  const guardA2 = await page.evaluate(() => ({ phase: __R5_GUARD__.state.phase, veh: __P0DBG__.veh, track: __P0DBG__.track, search: location.search }));
  chk('A2a 正确家长密码：进入真实游戏页且服务端确认放行（guard playing）', guardA2.phase === 'playing' && !!guardA2.veh, guardA2);
  chk('A2b 服务端隔离账本：parent_override 会话建立、票据已消费、override 绑定当前 sid', stA2.ses && stA2.ses.origin === 'parent_override' && stA2.ov.consumed === true && stA2.ov.closed === false && stA2.ov.bound === stA2.ses.session_id && stA2.usg.active === true, { ov: stA2.ov, ses: stA2.ses, usg: stA2.usg });
  await shot(page, 'A2-game-playing-after-parent-password');
  const sidA = stA2.ses.session_id;
  // 从一次真实心跳开始测量，避免把首屏渲染和截图耗时也算作切图耗时。
  let stTimer = await dbState();
  const until = Date.now() + 15000;
  while (stTimer.usg.used_ms === stA2.usg.used_ms && Date.now() < until) {
    await sleep(100);
    stTimer = await dbState();
  }
  chk('A2c 游戏内计时由服务端扣时（used_ms 增长且余额仍>0）', stTimer.usg.used_ms > 0 && stTimer.usg.used_ms < 1800000, { used: stTimer.usg.used_ms });
  const usedBeforeNav = stTimer.usg.used_ms;

  // A3 同局随机赛道跨页跳转：不弹家长密码；handoff 续接
  await tapStartForMap(page, 'cached', 0.99);
  await sleep(1200);
  const urlAfterNav = page.url();
  const rtA3 = await page.evaluate(() => ({
    pagehide: sessionStorage.getItem('p0.pagehide'),
    phase: __R5_GUARD__.state.phase,
    rt: window.__R5_RANDOM_TRACK__ ? { status: __R5_RANDOM_TRACK__.status, chosen: __R5_RANDOM_TRACK__.chosen, loaded: __R5_RANDOM_TRACK__.loadedTrack, autoStarted: __R5_RANDOM_TRACK__.autoStarted } : null,
    search: location.search,
    handoffLeft: (() => { try { return sessionStorage.getItem('r5.nav.handoff'); } catch { return 'ERR'; } })(),
    dbg: { veh: __P0DBG__.veh, track: __P0DBG__.track, state: __P0DBG__.state, selHidden: __P0DBG__.selHidden },
  }));
  const stA3 = await dbState();
  chk('A3 缓存旧页时新赛道仍有且仅有一局在计时', rtA3.pagehide === 'cached' && stA3.usg.active === true && rtA3.phase === 'playing');
  chk('A3a 随机赛道跨页换图：不弹家长密码，新页守卫直接放行（playing）且 URL 已清理', rtA3.phase === 'playing' && urlAfterNav.includes('index.html') && !rtA3.search.includes('r5track') && !rtA3.search.includes('course='), { url: urlAfterNav, rt: rtA3.rt, search: rtA3.search });
  chk('A3b 跨页续接由服务端一次性 handoff 完成：sid 轮换且 override 重绑新 sid，旧 sid 失效、sessionStorage 无残留', stA3.ses && stA3.ses.origin === 'parent_override' && stA3.ses.session_id !== sidA && stA3.ov.bound === stA3.ses.session_id && stA3.ov.closed === false && rtA3.handoffLeft === null, { sidA: sidA.slice(0, 8), sidB: stA3.ses && stA3.ses.session_id.slice(0, 8), ov: stA3.ov, handoffLeft: rtA3.handoffLeft });
  chk('A3c 跨页不重置/不额外扣时：used_ms 保持真实已玩时长（不归零、不出现 150s/1800s 级别跳变）', stA3.usg.used_ms >= usedBeforeNav && stA3.usg.used_ms - usedBeforeNav < 8000, { before: usedBeforeNav, after: stA3.usg.used_ms });
  chk('A3d 跨页后实际加载赛道与随机抽中赛道一致（.course.on 校验通过）', rtA3.rt && rtA3.rt.status === 'AUTO_STARTED' && rtA3.rt.chosen === rtA3.rt.loaded && rtA3.dbg.track === rtA3.rt.chosen, { rt: rtA3.rt, track: rtA3.dbg.track });
  await shot(page, 'A3-random-crosspage-continued');
  const sidB = stA3.ses.session_id;
  // A4 外部退出/关闭：导航离开游戏页（非内部导航）→ pagehide → exit 关闭
  await page.goto('about:blank', { timeout: 15000 }).catch(() => {});
  await sleep(900);
  const stExit = await dbState();
  chk('A4a 外部退出/关闭（非内部导航 pagehide）：服务端立即关闭会话与放行窗口', stExit.ov.closed === true && stExit.ov.bound === null && !stExit.ses && stExit.usg.active === false, { ov: stExit.ov, ses: stExit.ses });
  chk('A4b 退出后余额仍 > 0（仍剩大量时间）', stExit.usg.used_ms > 0 && stExit.usg.used_ms < 1800000, { used: stExit.usg.used_ms });
  await page.close();
  // 重新从入口进入（模拟关闭重开/PWA 再进）：同一浏览器上下文的新标签 = 无旧 sessionStorage 内存 sid
  const page2 = await ctx.newPage();
  await page2.goto(BASE + 'gate.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  const gateState2 = await waitGateSettled(page2);
  await sleep(2500); // passScreen 会自动 2 秒后进入；等待确认没有自动进入
  chk('A4c [回归核心] 退出后余额>0 再次打开入口：必须显示学习锁屏/重新输入家长密码，绝不自动进入游戏', gateState2 === 'st-lock' && !page2.url().includes('index.html'), { state: gateState2, url: page2.url() });
  await shot(page2, 'A4-reentry-requires-password');
  await openParentDialogAndSubmit(page2, PASSWORD);
  await page2.waitForURL(/index\.html/, { timeout: 30000 });
  await waitGamePlaying(page2);
  const stRe = await dbState();
  chk('A4d 重新输入正确家长密码后再次进入：建立新的 parent_override 会话，已用时长延续不重置', stRe.ses && stRe.ses.origin === 'parent_override' && stRe.ses.session_id !== sidB && stRe.usg.used_ms >= stExit.usg.used_ms && stRe.usg.used_ms < stExit.usg.used_ms + 12000, { sidNew: stRe.ses && stRe.ses.session_id.slice(0, 8), usedExit: stExit.usg.used_ms, usedRe: stRe.usg.used_ms });
  await tapStartForMap(page2, 'missing', 0.55);
  const resumed = await dbState();
  const clean = await page2.evaluate(() => sessionStorage.getItem('p0.pagehide') === 'missing'
    && sessionStorage.getItem('r5.nav.handoff') === null && __P0DBG__.track === __R5_RANDOM_TRACK__.chosen);
  chk('A4e 缺少旧页 pagehide 时，点击开始仍接续家长授权、轮换 sid 并加载抽中赛道',
    clean && resumed.usg.active === true && resumed.ses?.origin === 'parent_override'
      && resumed.ses.session_id !== stRe.ses.session_id && resumed.ov.bound === resumed.ses.session_id);
  await ctx.close();
  results.A.passwordFlow = { gateState1, wrongMsg, sidA, sidB, usedBeforeNav, usedExit: stExit.usg.used_ms, usedRe: stRe.usg.used_ms };

  /* A5 真实学习达标：无需家长密码直接放行 */
  await resetDb({ planPublished: true, studyPassed: true });
  const ctx2 = await newContext(null);
  const p3 = await ctx2.newPage();
  await p3.goto(BASE + 'gate.html?d=' + DEV, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const gatePass = await waitGateSettled(p3);
  await shot(p3, 'A5-study-passed-gate');
  await p3.waitForURL(/index\.html/, { timeout: 30000 });
  await waitGamePlaying(p3);
  const stStudy = await dbState();
  chk('A5 真实学习达标：gate 直接通过（st-pass）自动进入游戏，会话 origin=study，无需家长票据', gatePass === 'st-pass' && stStudy.ses && stStudy.ses.origin === 'study', { gate: gatePass, ses: stStudy.ses });
  await ctx2.close();

  /* A6 时长用尽：入口显示时间用完，不放行 */
  await resetDb({ planPublished: true, usedMs: 1800000 });
  const ctx3 = await newContext(null);
  const p4 = await ctx3.newPage();
  await p4.goto(BASE + 'gate.html?d=' + DEV, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const gateTime = await waitGateSettled(p4);
  await sleep(800);
  chk('A6 时长用尽（1800s）：gate 显示时间用完，不进入游戏', gateTime === 'st-timeup' && !p4.url().includes('index.html'), { state: gateTime, url: p4.url() });
  await shot(p4, 'A6-time-up');
  await ctx3.close();
}

/* =====================================================================
 * B. 车库选车（真实完整前端 UI 操作 + 随机赛道跨页启动 + 实际车型模型断言）
 * ===================================================================== */
const OWNED = { turtle: { at: 1700000000000, source: 'story-chapter1' }, moto: { at: 1700000000000, source: 'purchase' }, 'tiger-kart': { at: 1700000000000, source: 'purchase' }, 'monster-truck': { at: 1700000000000, source: 'purchase' }, frag_common: { at: 1700000000000, source: 'purchase' }, frag_rare: { at: 1700000000000, source: 'purchase' } };
function garageSeed(current = 'red') {
  return {
    ls: {
      'r5_device': DEV,
      'lrv2.garage.meta': { version: 4, createdAt: 1700000000000, migratedAt: 1700000000000 },
      'lrv2.garage.coins': { coins: 99999, updatedAt: 1700000000000, appliedRewards: [] },
      'lrv2.garage.owned': OWNED,
      'lrv2.garage.current': { vehicle: current, updatedAt: 1700000000000 },
      'lrv2.garage.tx': [], 'lrv2.garage.rewards.story': {}, 'lrv2.garage.rewards.study': {},
      'lrv2.garage.claims': [], 'lrv2.garage.achievements': {}, 'lrv2.garage.reward-ledger': {},
    },
  };
}
const seedCtxWithGrant = async (current) => {
  const ctx = await newContext(garageSeed(current));
  // 每次导航都给防深链凭证（只用于让游戏页启动；真实授权仍由服务端 child/entry + start 判定）
  await ctx.addInitScript((dev) => {
    try { localStorage.setItem('r5_device', dev); } catch {}
    try { sessionStorage.setItem('r5.grant', JSON.stringify({ device: dev, at: Date.now(), exp: Date.now() + 3600000 })); } catch {}
  }, DEV);
  return ctx;
};
async function openGameWithTicket(ctx) {
  await issueTicket();
  const page = await ctx.newPage();
  await page.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => document.getElementById('playBtn') && typeof document.getElementById('playBtn').onclick === 'function' && window.__P0DBG__ && window.__R5_GUARD__ && window.__R5_GUARD__.state.phase === 'playing', null, { timeout: 120000 });
  await sleep(500);
  return page;
}
async function garageEquip(page, id) {
  await page.click('#garageBtn');
  await page.waitForFunction(() => window.__P0DBG__.state === 'garage' && document.querySelectorAll('#garageCards [data-id]').length > 0, null, { timeout: 30000 });
  await sleep(500);
  await page.click(`#garageCards [data-id="${id}"]`);
  await sleep(350);
  const actionText = await page.$eval('#gpAction', e => e.textContent.trim());
  await page.click('#gpAction');
  await sleep(500);
  const fromLs = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('lrv2.garage.current') || '{}').vehicle || null; } catch { return null; } });
  await page.click('#garageBack');
  await page.waitForFunction(() => window.__P0DBG__.state === 'menu' && !document.getElementById('title').classList.contains('hidden'), null, { timeout: 30000 });
  await sleep(350);
  const veh = await page.evaluate(() => __P0DBG__.veh);
  return { actionText, fromLs, veh };
}
/* B0 故障版本（正式 main bb0e1265 旧 loader 顺序）对照：同一套车库/随机跨页操作应复现选车丢失 */
if (OLD_DOCS) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  await ctx.route('**/*', async route => {
    const url = route.request().url();
    let u; try { u = new URL(url); } catch { return route.abort(); }
    if (u.origin === ORIGIN || u.protocol === 'about:') return route.continue();
    return route.abort('blockedbyclient');
  });
  await ctx.addInitScript(({ dev, seed }) => {
    const orig = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      let u; try { u = new URL(url, location.href); } catch { return Promise.reject(new TypeError('BAD_URL')); }
      if (/(^|\.)tcloudbase\.com$/i.test(u.hostname)) return orig(location.origin + '/__old_gate__' + u.pathname, init);
      if (u.origin === location.origin) return orig(u.href, init);
      return Promise.reject(new TypeError('ISOLATION_EXTERNAL_BLOCKED'));
    };
    try {
      if (!localStorage.getItem('__p0_old_seeded')) {
        for (const [k, v] of Object.entries(seed.ls)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        localStorage.setItem('__p0_old_seeded', '1');
      }
      localStorage.setItem('r5_device', dev);
      sessionStorage.setItem('r5.grant', JSON.stringify({ device: dev, at: Date.now(), exp: Date.now() + 3600000 }));
    } catch {}
  }, { dev: DEV, seed: garageSeed('tiger-kart') });
  const page = await ctx.newPage();
  await page.goto(ORIGIN + '/little-racing-v2-old/index.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => document.getElementById('playBtn') && typeof document.getElementById('playBtn').onclick === 'function' && window.__P0DBG__ && window.__R5_GUARD__ && window.__R5_GUARD__.state.phase === 'playing', null, { timeout: 120000 });
  await sleep(400);
  await page.evaluate(() => { try { sessionStorage.removeItem('r5.randomTrack.last'); } catch {} Math.random = () => 0.99; });
  const navOld = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null);
  await page.evaluate(() => document.getElementById('playBtn').click());
  await navOld;
  await sleep(3000);
  let oldCharInfo = null;
  const oldInfo = await page.evaluate(() => ({
    search: location.search,
    rt: window.__R5_RANDOM_TRACK__ ? { status: __R5_RANDOM_TRACK__.status, chosen: __R5_RANDOM_TRACK__.chosen, loaded: __R5_RANDOM_TRACK__.loadedTrack } : null,
    veh: __P0DBG__.veh,
    selHidden: __P0DBG__.selHidden,
    player: __P0DBG__.player,
    inRace: document.documentElement.classList.contains('in-race'),
    chars: document.querySelectorAll('#charGrid .char').length,
  }));
  if (oldInfo.selHidden === false && oldInfo.chars > 0) {
    await page.evaluate(() => document.querySelector('#charGrid .char').click());
    await sleep(2500);
    oldCharInfo = await page.evaluate(() => ({ veh: __P0DBG__.veh, player: __P0DBG__.player }));
  }
  const oldBuggy = !(oldInfo.inRace === true && oldInfo.player && oldInfo.player.model === 'tiger-kart');
  chk('B0 [故障版本复现] 正式 main bb0e1265（旧 loader 顺序）同操作：随机跨页后未按车库所选 tiger-kart 直达发车（落入选车手/回退），证明新增断言可捕捉原缺陷', oldBuggy, { oldInfo, oldCharInfo });
  await shot(page, 'B0-old-main-repro');
  results.B.old_main = { oldInfo, oldCharInfo, oldBuggy };
  await ctx.close();
}
const EXPECT_MODEL = { 'tiger-kart': 'tiger-kart', 'monster-truck': 'monster-truck', 'frag_rare': 'fragCarRare' };
for (const vid of ['tiger-kart', 'monster-truck', 'frag_rare']) {
  await resetDb({ planPublished: true });
  const ctx = await seedCtxWithGrant('red');
  const page = await openGameWithTicket(ctx);
  const eq = await garageEquip(page, vid);
  chk(`B1-${vid} 真实车库 UI 选择并装备 ${vid}：车库持久化与游戏当前车一致（非默认红车）`, eq.fromLs === vid && eq.veh === vid && vid !== 'red', eq);
  // 随机赛道跨页启动：0.99 抽中池尾（与默认 viejo 不同 → 整页切图）
  await page.evaluate(() => { try { sessionStorage.removeItem('r5.randomTrack.last'); } catch {} Math.random = () => 0.99; });
  const nav = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null);
  await page.evaluate(() => document.getElementById('playBtn').click());
  await nav;
  // 等自动启动与发车完成
  await page.waitForFunction((m) => {
    const rt = window.__R5_RANDOM_TRACK__;
    const dbg = window.__P0DBG__;
    return rt && rt.status === 'AUTO_STARTED' && dbg && dbg.player && dbg.player.model === m;
  }, EXPECT_MODEL[vid], { timeout: 90000 }).catch(() => null);
  await sleep(1200);
  const st = await dbState();
  const info = await page.evaluate(() => ({
    rt: window.__R5_RANDOM_TRACK__ ? { status: __R5_RANDOM_TRACK__.status, chosen: __R5_RANDOM_TRACK__.chosen, loaded: __R5_RANDOM_TRACK__.loadedTrack, autoStarted: __R5_RANDOM_TRACK__.autoStarted } : null,
    search: location.search,
    dbg: { veh: __P0DBG__.veh, state: __P0DBG__.state, track: __P0DBG__.track, selHidden: __P0DBG__.selHidden, player: __P0DBG__.player },
    guard: { phase: __R5_GUARD__.state.phase, locked: __R5_GUARD__.isLocked(), expired: __R5_GUARD__.isExpired() },
    url: location.pathname,
  }));
  const modelOk = info.dbg.player && info.dbg.player.model === EXPECT_MODEL[vid] && info.dbg.player.karts > 0 && info.dbg.player.inRace === true;
  chk(`B1-${vid} 随机赛道跨页启动后实际发车并加载所选车型模型（${vid}）：非默认回退`, !!info.rt && info.rt.status === 'AUTO_STARTED' && info.rt.chosen === info.rt.loaded && modelOk && info.guard.phase === 'playing', { rt: info.rt, track: info.dbg.track, player: info.dbg.player, guard: info.guard, search: info.search });
  chk(`B1-${vid} 跨页发车走同局服务端 handoff 续接（sid 轮换、origin=parent_override、票据已消费、窗口有效）`, st.ses && st.ses.origin === 'parent_override' && st.ov.consumed === true && st.ov.closed === false && st.ov.bound === st.ses.session_id, { ov: st.ov, ses: st.ses });
  await shot(page, `B1-${vid}-race-model`);
  results.B[vid] = { equip: eq, info, db: st };
  await ctx.close();
}
/* B2 默认红车原行为：随机跨页启动后进入原车手选择界面（不强制直达），选车手后加载默认红车模型 */
{
  await resetDb({ planPublished: true });
  const ctx = await seedCtxWithGrant('red');
  const page = await openGameWithTicket(ctx);
  await page.evaluate(() => { try { sessionStorage.removeItem('r5.randomTrack.last'); } catch {} Math.random = () => 0.99; });
  const nav = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null);
  await page.evaluate(() => document.getElementById('playBtn').click());
  await nav;
  await page.waitForFunction(() => window.__R5_RANDOM_TRACK__ && window.__R5_RANDOM_TRACK__.status === 'AUTO_STARTED' && window.__P0DBG__ && window.__R5_GUARD__.state.phase === 'playing', null, { timeout: 90000 }).catch(() => null);
  await sleep(800);
  const before = await page.evaluate(() => ({ rt: window.__R5_RANDOM_TRACK__ && { status: __R5_RANDOM_TRACK__.status, chosen: __R5_RANDOM_TRACK__.chosen, loaded: __R5_RANDOM_TRACK__.loadedTrack }, selHidden: __P0DBG__.selHidden, veh: __P0DBG__.veh, chars: document.querySelectorAll('#charGrid .char').length }));
  let after = null;
  if (!before.selHidden) {
    await page.click('#charGrid .char');
    await sleep(2500);
    after = await page.evaluate(() => ({ dbg: { veh: __P0DBG__.veh, state: __P0DBG__.state, player: __P0DBG__.player } }));
  }
  chk('B2 默认红车（保留原行为）：随机跨页启动后显示原车手选择界面而非强制直达；选车手后正常进入默认红车', before.rt && before.rt.status === 'AUTO_STARTED' && before.selHidden === false && before.veh === 'red' && before.chars > 0 && (!after || after.dbg.player.karts > 0), { before, after });
  await shot(page, 'B2-red-default-driver-select');
  await ctx.close();
}
/* B3 旧缓存/未知赛道 auto 请求：安全回退，不自动发车、不写上局 */
{
  await resetDb({ planPublished: true });
  const ctx = await seedCtxWithGrant('red');
  await issueTicket();
  const page = await ctx.newPage();
  await page.goto(BASE + 'index.html?course=legacy-removed-track&r5track=1', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__R5_RANDOM_TRACK__ && ['AUTOSTART_MISMATCH', 'AUTOSTART_TIMEOUT'].includes(window.__R5_RANDOM_TRACK__.status), null, { timeout: 45000 }).catch(() => null);
  await sleep(600);
  const b3 = await page.evaluate(() => ({
    rt: window.__R5_RANDOM_TRACK__ ? { status: __R5_RANDOM_TRACK__.status, mode: __R5_RANDOM_TRACK__.mode, autoStarted: __R5_RANDOM_TRACK__.autoStarted } : null,
    last: (() => { try { return sessionStorage.getItem('r5.randomTrack.last'); } catch { return null; } })(),
    selectHidden: document.getElementById('select') ? document.getElementById('select').classList.contains('hidden') : null,
    inRace: document.documentElement.classList.contains('in-race'),
    search: location.search,
  }));
  chk('B3 旧缓存/未知赛道 auto 请求：AUTOSTART_MISMATCH 安全回退，不自动发车、不写上局记录、不停在遮挡层', b3.rt && b3.rt.status === 'AUTOSTART_MISMATCH' && b3.rt.autoStarted === false && b3.last === null && b3.inRace === false, b3);
  await ctx.close();
}

// Simulate the empty starting grid seen on an iPhone. The server session is
// real in the isolated DB, but the selected kart request never completes
// until after a local kart has already started.
for (const [vehicle, manual] of [['tiger-kart', false], ['monster-truck', true]]) {
  await resetDb({ planPublished: true });
  const ctx = await seedCtxWithGrant(vehicle);
  let releaseModel, requestedAt;
  const hold = new Promise(resolve => { releaseModel = resolve; });
  await ctx.route('**/karts/' + vehicle + '-mobile.glb', async route => {
    requestedAt = Date.now();
    await hold;
    await route.fallback();
  });
  try {
    const page = await openGameWithTicket(ctx);
    await tapStartForMap(page, '', 0.99);
    const shortcut = page.locator('#raceLaunch button');
    await shortcut.waitFor({ timeout: 10000 });
    if (manual) await shortcut.tap();
    await page.waitForFunction(() => __P0DBG__.player?.inRace && __P0DBG__.player.karts > 0
      && document.querySelector('#btnGas')?.getClientRects().length, null, { timeout: 9000 });
    const elapsed = Date.now() - requestedAt;
    const session = await dbState();
    const late = page.waitForResponse(r => r.url().endsWith('/' + vehicle + '-mobile.glb'));
    releaseModel();
    await (await late).finished();
    await sleep(1200);
    const after = await page.evaluate(() => ({
      player: __P0DBG__.player, track: __P0DBG__.track, vehicle: __P0DBG__.veh,
      selected: JSON.parse(localStorage.getItem('lrv2.garage.current')).vehicle,
      phase: __R5_GUARD__.state.phase, loading: !!document.querySelector('#raceLaunch'),
    }));
    const final = await dbState();
    chk('B4-' + vehicle + ' 车型下载卡住后能发车，保留原装备和本局会话',
      elapsed > 0 && (manual ? elapsed < 5000 : elapsed < 9000)
        && after.track === 'aurora' && after.player.inRace && after.player.karts === 8
        && after.player.model !== vehicle && after.selected === vehicle && after.vehicle === vehicle
        && !after.loading && after.phase === 'playing' && final.usg.active
        && final.ses.session_id === session.ses.session_id, { elapsed, after });
  } finally {
    releaseModel();
    await ctx.close();
  }
}

/* ---------- 汇总 ---------- */
const bad = CHECKS.filter(c => !c.pass);
const out = {
  issue: 'Sadkikyo0930/ai-growth-office#30',
  instruction_comment_ids: ['7826862371', '7826957553'],
  item: 'p0-parent-entry-garage-vehicle-e2e',
  generated_at_utc: new Date().toISOString(),
  engine: 'Chromium (Playwright) + local static docs/ + real gateway exports.main + PGlite isolated PostgreSQL + mock CloudBase Auth (R5_AUTH_BASE)',
  production_writes: 0, merged: false, deployed: false,
  source_hashes: {
    bundle_original_sha256: bundleSha,
    bundle_instrumented_sha256: crypto.createHash('sha256').update(bundlePatched).digest('hex'),
    instrumented_delta: 'append read-only getter __P0DBG__ at existing init anchor only; no behavior change',
    candidate_sql_sha256: crypto.createHash('sha256').update(P0SQL).digest('hex'),
  },
  fixtures_declared: [
    'PGlite isolated DB; CloudBase Auth replaced by local mock via R5_AUTH_BASE; gateway parent/session, child/entry, game/action are real routes + real SQL functions',
    'Non-auth bundle endpoints (birthday/claim, racing/save/get, racing/save/sync) return minimal benign fixtures',
    'Bundle served with read-only __P0DBG__ diagnostic getter appended at existing init anchor (see source_hashes)',
    'Safari/iOS PWA real-device lifecycle not executed here (headless Chromium only); pagehide/exit/handoff semantics verified in Chromium + gateway isolation tests',
  ],
  screenshots: shots,
  results,
  summary: { result_line: `RESULT ${CHECKS.length - bad.length}/${CHECKS.length} ${bad.length ? 'FAILED' : 'ALL_OK'}`, pass: bad.length === 0 },
  checks: CHECKS,
};
const OUT = path.join(ROOT, 'evidence', 'P0-HOTFIX-E2E-20261218.json');
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log('\n' + out.summary.result_line + '  -> ' + path.relative(ROOT, OUT));
await browser.close();
server.close();
authServer.close();
await db.close();
process.exit(bad.length ? 1 : 0);
