#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / #30 — 家长放行会话续接 C2 隔离 PG 实跑（PGlite 真 PostgreSQL 引擎）
 * 指令 7761876330 / 7758291176 第 2 项：复核并收尾 ffca1a1d 候选：
 *   1) MD/普通 v2 四参数重载歧义与 MD 停服缺函数；
 *   2) r5_override_pause 不得复活已关闭/过期窗口，且不得延长原窗口；
 *   3) override_active 非 entry 分支保持生产会话绑定口径；
 *   4) 回滚脚本可执行并恢复生产定义。
 *
 * 零生产连接、零生产写入。夹具声明：
 *   · 隔离库内覆盖 pg_catalog.clock_timestamp() 为可控时钟（模拟秒级窗口流逝）；
 *   · r5_assert_member / r5_status / r5_gate_status_core 为最小桩（非本次被测逻辑）；
 *   · 被测函数：r5_override_* / r5_session_* / r5_game_action_v2 / r5_game_action_md_v2
 *     均直接取自仓库迁移文件与候选 SQL 原文（不经改写）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PG_DIST = process.env.PGLITE_DIST || 'E:/塔防/work/v6-verify-0916/node_modules/@electric-sql/pglite/dist/index.js';
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const MIG1 = read('services/r5-gateway/migrations/20261113101500_parent_override_single_use.sql');
const MIG2 = read('services/r5-gateway/migrations/20261113110500_session_binding.sql');
const MIG3 = read('services/r5-gateway/migrations/20261113111500_session_binding_guard.sql');
const CAND = read('services/r5-gateway/candidates/20261214_override_session_continuity.sql');
const RB = read('services/r5-gateway/candidates/20261216_parent_override_continuity_rollback.sql');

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
RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('test.device') $$;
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

const { PGlite } = await import('file:///' + PG_DIST.split(path.sep).join('/').replace(/^([A-Za-z]):/, '$1:'));
const db = new PGlite();

// 可控时钟（仅隔离库内覆盖）
await db.exec(`CREATE OR REPLACE FUNCTION pg_catalog.clock_timestamp() RETURNS timestamptz LANGUAGE sql VOLATILE
  AS $$ SELECT current_setting('test.clock_ts')::timestamptz $$;`);
await db.exec(SCHEMA);
await db.exec(BASE_FNS);

const T0 = Date.parse('2026-12-16T04:00:00Z'); // 上海 2026-12-16 12:00
async function setClock(ms) {
  await db.query("SELECT set_config('test.clock_ts', $1, false)", [new Date(ms).toISOString()]);
}
let NOW = T0;
async function advance(sec) { NOW += sec * 1000; await setClock(NOW); }
async function reset(device = 'dev0000000000000001', family = 'fam-1') {
  NOW = T0; await setClock(NOW);
  await db.exec('TRUNCATE public.r5_game_override, public.r5_usage_session, public.r5_daily_usage, public.r5_device;');
  await db.query("SELECT set_config('test.device', $1, false)", [device]);
  await db.query("INSERT INTO public.r5_device(device_uid, family_id, revoked_at) VALUES ($1, $2, NULL)", [device, family]);
  await db.query("INSERT INTO public.r5_daily_usage(family_id, play_date, used_ms, active, last_beat) VALUES ($1, timezone('Asia/Shanghai', clock_timestamp())::date, 0, false, NULL)", [family]);
}
async function ticket(device = 'dev0000000000000001', family = 'fam-1', ttl = 120) {
  await db.query(`INSERT INTO public.r5_game_override
    (family_id, device_uid, parent_uid, account_name, scope, play_date, granted_at, expires_at, consumed_at, session_until)
    VALUES ($1, $2, 'parent-1', 'growth_mom', 'skip_learning_only',
      timezone('Asia/Shanghai', clock_timestamp())::date,
      clock_timestamp(), clock_timestamp() + make_interval(secs => $3), NULL, NULL)`, [family, device, ttl]);
}
async function action(fn, family, actionName, sid, reason) {
  const r = await db.query(
    `SELECT public.${fn}($1::text, $2::text, $3::text, $4::text) AS out`,
    [family, actionName, sid, reason]);
  return r.rows[0].out;
}
async function one(sql, params) { const r = await db.query(sql, params || []); return r.rows[0]; }
async function remainSec(family = 'fam-1', device = 'dev0000000000000001') {
  const r = await one(`SELECT extract(epoch FROM (o.session_until - clock_timestamp())) AS sec, o.session_until IS NULL AS isnull
    FROM public.r5_game_override o WHERE o.family_id=$1 AND o.device_uid=$2
      AND o.play_date = timezone('Asia/Shanghai', clock_timestamp())::date`, [family, device]);
  return r.isnull ? null : Number(r.sec);
}
async function errOf(sql, params) { try { await db.query(sql, params || []); return null; } catch (e) { return String(e && e.message || e); } }

const CHECKS = [];
function chk(label, cond, detail) {
  const ok = cond === true;
  CHECKS.push({ id: label, pass: ok, detail: detail === undefined ? null : detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 300)));
  return ok;
}

/* ---------- P0 应用前：基线缺 4 参数重载 / pause，网关新调用会报函数不存在 ---------- */
await reset(); await ticket();
const preV2 = await errOf(`SELECT public.r5_game_action_v2('fam-1'::text,'stop'::text,NULL::text,'navigate'::text)`);
const preMd = await errOf(`SELECT public.r5_game_action_md_v2('fam-1'::text,'stop'::text,NULL::text,'navigate'::text)`);
const prePause = await errOf(`SELECT public.r5_override_pause('fam-1'::text,'dev0000000000000001'::text,120)`);
chk('P0a 基线（应用候选前）网关 4 参数 stop 调用普通版报函数不存在', !!preV2 && /does not exist|42883/i.test(preV2), preV2);
chk('P0b 基线 MD 版 4 参数调用报函数不存在（若不补 MD 重载，MD 家庭 stop 全断）', !!preMd && /does not exist|42883/i.test(preMd), preMd);
chk('P0c 基线无 r5_override_pause', !!prePause && /does not exist|42883/i.test(prePause), prePause);

/* ---------- 应用候选 SQL ---------- */
await db.exec(CAND);
const postFn = await one(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN ('r5_game_action_v2','r5_game_action_md_v2') AND p.pronargs=4`);
const postFn3 = await one(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN ('r5_game_action_v2','r5_game_action_md_v2') AND p.pronargs=3`);
chk('P1a 应用候选后普通版与 MD 版各有一个 4 参数重载', postFn.n === 2, postFn);
chk('P1b 3 参数旧版函数仍保留（未被删除/替换）', postFn3.n === 2, postFn3);

/* ---------- T1 普通版：start 消费 → stop(navigate) 封顶保留 → 无票据续接 ---------- */
await reset(); await ticket();
const s1 = await action('r5_game_action_v2', 'fam-1', 'start', null, 'exit');
chk('T1a 4 参数 start 消费票据并建立 parent_override 会话', s1.override_consumed === true && s1.session_origin === 'parent_override' && s1.allowed === true && typeof s1.session_id === 'string' && s1.session_id.length === 32, { consumed: s1.override_consumed, origin: s1.session_origin, allowed: s1.allowed });
const rem0 = await remainSec();
chk('T1b consume 窗口 ≈150s', Math.abs(rem0 - 150) <= 1.5, rem0);
await advance(5);
const stNav = await action('r5_game_action_v2', 'fam-1', 'stop', s1.session_id, 'navigate');
const remNav = await remainSec();
chk('T1c stop(navigate) 关闭会话并回传 stop_reason=navigate', stNav.stop_reason === 'navigate' && stNav.allowed === false, { sr: stNav.stop_reason, allowed: stNav.allowed });
chk('T1d navigate 后窗口封顶为 <=120s（原剩余145s -> 120s，不延长原到期）', remNav !== null && Math.abs(remNav - 120) <= 1.5 && remNav < 145, remNav);
const entryAfterNav = await one(`SELECT public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,true) AS e, public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,false) AS r`);
chk('T1e navigate 后 entry 判定放行（已消费+窗口在），非 entry 运行判定仍为 false（会话已关）', entryAfterNav.e === true && entryAfterNav.r === false, entryAfterNav);
await advance(1);
const s2 = await action('r5_game_action_v2', 'fam-1', 'start', null, 'exit');
const row2 = await one(`SELECT o.session_id AS bound, s.session_id AS live, extract(epoch FROM (o.session_until - clock_timestamp())) AS rem, u.used_ms
  FROM public.r5_game_override o
  LEFT JOIN public.r5_usage_session s ON s.family_id=o.family_id AND s.play_date=o.play_date AND s.actor_key=md5(o.device_uid)
  JOIN public.r5_daily_usage u ON u.family_id=o.family_id AND u.play_date=o.play_date
  WHERE o.family_id='fam-1' AND o.device_uid='dev0000000000000001'
    AND o.play_date = timezone('Asia/Shanghai', clock_timestamp())::date`);
chk('T1f 无新票据窗口内 start 续接（resumed=true，新 session_id）', s2.override_consumed === false && s2.session_resumed === true && s2.session_origin === 'parent_override' && s2.allowed === true && s2.session_id !== s1.session_id, { resumed: s2.session_resumed, origin: s2.session_origin, sid: s2.session_id, old: s1.session_id });
chk('T1g 续接后 override 绑定新会话且窗口未被延长（剩余≈119s）', row2.bound === s2.session_id && Number(row2.rem) >= 118 && Number(row2.rem) <= 120, { bound: row2.bound, rem: Number(row2.rem) });
chk('T1h 续接不重置已扣时长（used_ms 保留之前计费 >=5000）', Number(row2.used_ms) >= 5000, Number(row2.used_ms));

/* ---------- T2 stop(exit) 立刻失效，且无票据不可再进 ---------- */
await advance(2);
const stExit = await action('r5_game_action_v2', 'fam-1', 'stop', s2.session_id, 'exit');
const afterExit = await one(`SELECT o.session_until IS NULL AS closed, public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,true) AS e FROM public.r5_game_override o
  WHERE o.family_id='fam-1' AND o.device_uid='dev0000000000000001' AND o.play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
chk('T2a stop(exit) 关闭窗口（session_until IS NULL）且 entry 不再放行', stExit.stop_reason === 'exit' && afterExit.closed === true && afterExit.e === false, { sr: stExit.stop_reason, closed: afterExit.closed, e: afterExit.e });
await advance(1);
const s3 = await action('r5_game_action_v2', 'fam-1', 'start', null, 'exit');
chk('T2b exit 后无票据 start 被拒（非 parent_override；reason 取学习闸门原因/SESSION_REQUIRED）', s3.allowed === false && s3.session_origin !== 'parent_override' && ['STUDY_INCOMPLETE','SESSION_REQUIRED'].includes(s3.reason), { allowed: s3.allowed, origin: s3.session_origin, reason: s3.reason });

/* ---------- T3 pause 边界：不再复活已关闭/过期窗口；只封顶不延长 ---------- */
const pClosed = await one(`SELECT public.r5_override_pause('fam-1'::text,'dev0000000000000001'::text,120) AS ok, o.session_until IS NULL AS still_closed
  FROM public.r5_game_override o WHERE o.family_id='fam-1' AND o.device_uid='dev0000000000000001' AND o.play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
chk('T3a 已关闭窗口（session_until NULL）调用 pause 返回 false 且不重开', pClosed.ok === false && pClosed.still_closed === true, pClosed);

// 过期窗口：已消费但 session_until 已过期
await db.query(`UPDATE public.r5_game_override SET session_until = clock_timestamp() - interval '1 second'
  WHERE family_id='fam-1' AND device_uid='dev0000000000000001' AND play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
const pExpired = await one(`SELECT public.r5_override_pause('fam-1'::text,'dev0000000000000001'::text,120) AS ok,
  extract(epoch FROM (o.session_until - clock_timestamp())) AS sec,
  public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,true) AS e
  FROM public.r5_game_override o WHERE o.family_id='fam-1' AND o.device_uid='dev0000000000000001' AND o.play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
chk('T3b 已过期窗口调用 pause 返回 false、保持过期、entry 不放行', pExpired.ok === false && Number(pExpired.sec) < 0 && pExpired.e === false, { ok: pExpired.ok, sec: Number(pExpired.sec), e: pExpired.e });

// 存活但剩余仅 10s：pause(120) 不得延长到 120s
await reset(); await ticket();
const s4 = await action('r5_game_action_v2', 'fam-1', 'start', null, 'exit');
await db.query(`UPDATE public.r5_game_override SET session_until = clock_timestamp() + interval '10 seconds'
  WHERE family_id='fam-1' AND device_uid='dev0000000000000001' AND play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
const pNear = await one(`SELECT public.r5_override_pause('fam-1'::text,'dev0000000000000001'::text,120) AS ok`);
const remNear = await remainSec();
chk('T3c 存活窗口剩余 10s 时 pause(120) 只封顶不延长（保持≈10s）', pNear.ok === true && remNear !== null && Math.abs(remNear - 10) <= 1.5, { ok: pNear.ok, rem: remNear });

// 存活且剩余 145s：pause(120) 封顶为 120s（减小而非增大）
await reset(); await ticket();
await action('r5_game_action_v2', 'fam-1', 'start', null, 'exit');
await advance(5);
const pCap = await one(`SELECT public.r5_override_pause('fam-1'::text,'dev0000000000000001'::text,120) AS ok`);
const remCap = await remainSec();
chk('T3d 存活窗口剩余 145s 时 pause(120) 封顶为 ≈120s 且不超过原剩余', pCap.ok === true && remCap !== null && Math.abs(remCap - 120) <= 1.5 && remCap < 145, { ok: pCap.ok, rem: remCap });

/* ---------- T4 MD 家庭 4 参数版全流程 ---------- */
await reset('md0000000000000001');
await ticket('md0000000000000001');
const m1 = await action('r5_game_action_md_v2', 'fam-1', 'start', null, 'exit');
chk('T4a MD 4 参数 start 消费票据并开会话（bound-md-1）', m1.override_consumed === true && m1.session_origin === 'parent_override' && m1.allowed === true && m1.engine === 'bound-md-1' && typeof m1.session_id === 'string' && m1.session_id.length === 32, { consumed: m1.override_consumed, origin: m1.session_origin, engine: m1.engine });
await advance(3);
const mStopNav = await action('r5_game_action_md_v2', 'fam-1', 'stop', m1.session_id, 'navigate');
const mRemNav = await remainSec('fam-1', 'md0000000000000001');
const mEntry = await one(`SELECT public.r5_override_active('fam-1'::text,'md0000000000000001'::text,true) AS e`);
chk('T4b MD stop(navigate) 封顶保留窗口 ≈120s 且 entry 放行', mStopNav.stop_reason === 'navigate' && mRemNav !== null && Math.abs(mRemNav - 120) <= 1.5 && mEntry.e === true, { sr: mStopNav.stop_reason, rem: mRemNav, e: mEntry.e });
await advance(1);
const m2 = await action('r5_game_action_md_v2', 'fam-1', 'start', null, 'exit');
chk('T4c MD 无票据窗口内 start 续接（resumed=true，新会话，不重置时长）', m2.override_consumed === false && m2.session_resumed === true && m2.session_origin === 'parent_override' && m2.allowed === true && m2.session_id !== m1.session_id, { resumed: m2.session_resumed, origin: m2.session_origin });
await advance(1);
const mStopExit = await action('r5_game_action_md_v2', 'fam-1', 'stop', m2.session_id, 'exit');
const mClosed = await one(`SELECT o.session_until IS NULL AS closed FROM public.r5_game_override o WHERE o.family_id='fam-1' AND o.device_uid='md0000000000000001' AND o.play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
chk('T4d MD stop(exit) 立刻关闭窗口', mStopExit.stop_reason === 'exit' && mClosed.closed === true, { sr: mStopExit.stop_reason, closed: mClosed.closed });
await advance(1);
const m3 = await action('r5_game_action_md_v2', 'fam-1', 'start', null, 'exit');
chk('T4e MD exit 后无票据 start 被拒', m3.allowed === false && m3.session_origin !== 'parent_override', { allowed: m3.allowed, origin: m3.session_origin, reason: m3.reason });

/* ---------- T5 非 entry 运行判定保持生产会话绑定口径 ---------- */
await reset(); await ticket();
const s5 = await action('r5_game_action_v2', 'fam-1', 'start', null, 'exit');
const act1 = await one(`SELECT public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,true) AS e, public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,false) AS r`);
await db.exec(`DELETE FROM public.r5_usage_session WHERE family_id='fam-1' AND actor_key=md5('dev0000000000000001')`);
const act2 = await one(`SELECT public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,true) AS e, public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,false) AS r`);
chk('T5a 会话存活时 entry/runtime 均为 true', act1.e === true && act1.r === true, act1);
chk('T5b 删除/失效会话后 runtime 立即 false（窗口仍在时 entry 仍 true）', act2.e === true && act2.r === false, act2);

/* ---------- T6 3 参数旧版保持原行为（stop 无条件关闭，不受 navigate 影响） ---------- */
await reset(); await ticket();
const oldStart = await one(`SELECT public.r5_game_action_v2('fam-1'::text,'start'::text,NULL::text) AS out`);
const oldSid = oldStart.out.session_id;
await advance(2);
const oldStop = await one(`SELECT public.r5_game_action_v2('fam-1'::text,'stop'::text,$1::text) AS out`, [oldSid]);
const oldClosed = await one(`SELECT o.session_until IS NULL AS closed, public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,true) AS e
  FROM public.r5_game_override o WHERE o.family_id='fam-1' AND o.device_uid='dev0000000000000001' AND o.play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
chk('T6 3 参数旧版 start 正常消费、stop 仍立刻关闭窗口', oldStart.out.allowed === true && oldClosed.closed === true && oldClosed.e === false && oldStop.out.allowed === false, { startAllowed: oldStart.out.allowed, closed: oldClosed.closed, stopAllowed: oldStop.out.allowed });

/* ---------- T7 时间用完仍强制关闭并返回 TIME_LIMIT_REACHED ---------- */
await reset(); await ticket();
const s7 = await action('r5_game_action_v2', 'fam-1', 'start', null, 'exit');
await db.query(`UPDATE public.r5_daily_usage SET used_ms = 1799900, active = true, last_beat = clock_timestamp()
  WHERE family_id='fam-1' AND play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
await advance(1);
const tk = await action('r5_game_action_v2', 'fam-1', 'tick', s7.session_id, 'exit');
const afterTk = await one(`SELECT o.session_until IS NULL AS closed FROM public.r5_game_override o WHERE o.family_id='fam-1' AND o.device_uid='dev0000000000000001' AND o.play_date=timezone('Asia/Shanghai', clock_timestamp())::date`);
chk('T7 额度用尽 tick 后 TIME_LIMIT_REACHED 且强制关闭窗口', tk.allowed === false && tk.reason === 'TIME_LIMIT_REACHED' && afterTk.closed === true, { allowed: tk.allowed, reason: tk.reason, closed: afterTk.closed });

/* ---------- T8 回滚脚本可执行并恢复生产定义 ---------- */
await db.exec(RB);
const afterRb = await one(`SELECT to_regprocedure('public.r5_game_action_v2(text,text,text,text)') IS NULL AS v2_gone,
  to_regprocedure('public.r5_game_action_md_v2(text,text,text,text)') IS NULL AS md_gone,
  to_regprocedure('public.r5_override_pause(text,text,integer)') IS NULL AS pause_gone,
  to_regprocedure('public.r5_game_action_v2(text,text,text)') IS NOT NULL AS v2_3arg,
  to_regprocedure('public.r5_game_action_md_v2(text,text,text)') IS NOT NULL AS md_3arg`);
await reset(); await db.query(`INSERT INTO public.r5_game_override
  (family_id, device_uid, parent_uid, account_name, scope, play_date, granted_at, expires_at, consumed_at, session_until)
  VALUES ('fam-1','dev0000000000000001','parent-1','growth_mom','skip_learning_only',
    timezone('Asia/Shanghai', clock_timestamp())::date, clock_timestamp(), clock_timestamp()+interval '120 seconds',
    clock_timestamp(), clock_timestamp()+interval '100 seconds')`);
const rbActive = await one(`SELECT public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,true) AS e, public.r5_override_active('fam-1'::text,'dev0000000000000001'::text,false) AS r`);
chk('T8 回滚成功：4 参数/pause 已 DROP，3 参数保留，entry 恢复只认未消费票据', afterRb.v2_gone === true && afterRb.md_gone === true && afterRb.pause_gone === true && afterRb.v2_3arg === true && afterRb.md_3arg === true && rbActive.e === false && rbActive.r === false, { ...afterRb, ...rbActive });

const bad = CHECKS.filter(x => !x.pass);
const summary = {
  issue: 'Sadkikyo0930/ai-growth-office#30',
  instruction_comment_id: '7761876330',
  item: 'parent-override-continuity-c2-isolated-pg',
  generated_at_utc: new Date().toISOString(),
  parent_candidate: 'ffca1a1d8856b5cf3e2b26eef15d1540fbd03688',
  branch: 'work/ago-real002-20261214-parent-override',
  engine: 'PGlite (isolated PostgreSQL WASM, zero production connection)',
  production_writes: 0,
  merged: false,
  deployed: false,
  summary: {
    result_line: `RESULT ${CHECKS.length - bad.length}/${CHECKS.length} ${bad.length ? 'FAILED' : 'ALL_OK'}`,
    pass: bad.length === 0
  },
  fixtures_declared: [
    'pg_catalog.clock_timestamp() overridden only inside isolated DB for second-level window timing',
    'r5_assert_member / r5_status / r5_gate_status_core are minimal stubs (not under test)',
    'override/session/action functions are verbatim from repo migrations 20261113101500 / 20261113110500 / 20261113111500 and candidate SQL'
  ],
  checks: CHECKS
};
const OUT = path.join(ROOT, 'evidence', 'PARENT-OVERRIDE-CONTINUITY-C2-20261216.json');
fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
console.log('\n' + summary.summary.result_line + '  -> ' + path.relative(ROOT, OUT));
await db.close();
process.exit(bad.length ? 1 : 0);
