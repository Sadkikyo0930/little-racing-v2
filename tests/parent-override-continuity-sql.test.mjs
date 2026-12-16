/**
 * AGO-WB-REAL-002 / #30 — 家长放行会话续接候选 SQL 的静态门禁（不连数据库）。
 *
 * 只做「可以交给操作人之前必须先过」的静态检查：
 *   1. 文件必须是候选（services/r5-gateway/candidates/），不得混进 migrations/ 自动应用目录；
 *   2. 不得含破坏性语句（DROP / DELETE / TRUNCATE / ALTER ... DROP）；
 *   3. entry 判定必须承认「已消费但窗口仍在」；
 *   4. stop 必须区分 navigate 与 exit；start 必须有续接分支；
 *   5. pause 函数不得对 anon/authenticated 开放。
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAND = path.join(ROOT, 'services/r5-gateway/candidates/20261214_override_session_continuity.sql');
const sql = readFileSync(CAND, 'utf8');
const out = [];
const ok = (name, cond, detail = '') => out.push({ name, ok: !!cond, detail });

ok('C1 候选文件存在且不在自动应用目录',
  existsSync(CAND) && !existsSync(path.join(ROOT, 'services/r5-gateway/migrations/20261214_override_session_continuity.sql')));

const destructive = [/\bDROP\s+(TABLE|FUNCTION|TRIGGER|INDEX|SCHEMA)\b/i, /\bDELETE\s+FROM\b/i,
  /\bTRUNCATE\b/i, /\bALTER\s+TABLE[\s\S]{0,80}?DROP\b/i];
// md_v2 4 参数版逐字沿用生产 md_v2 的过期会话清理（仅 r5_usage_session 45s 前旧行），非数据迁移/存量业务数据修改。
const sqlNoMdCleanup = sql.replace(/DELETE FROM public\.r5_usage_session\s+WHERE family_id = p_family_id AND play_date = today_date\s+AND last_beat <= now_ts - interval '45 seconds';/, '');
ok('C2 无破坏性语句（DROP/DELETE/TRUNCATE/ALTER DROP；不含 md 沿用生产过期会话清理）',
  !destructive.some(re => re.test(sqlNoMdCleanup)), destructive.filter(re => re.test(sqlNoMdCleanup)).map(String).join(','));

ok('C3 entry 判定承认「已消费 + 窗口仍在」',
  /consumed_at IS NOT NULL AND o\.session_until IS NOT NULL[\s\S]{0,80}?session_until > clock_timestamp\(\)/.test(sql));

ok('C4 stop 区分 navigate / exit',
  /lower\(COALESCE\(p_reason, 'exit'\)\) = 'navigate'/.test(sql) &&
  /r5_override_close\(p_family_id, uid\)/.test(sql));

ok('C5 start 有窗口续接分支（不要求新家长密码）',
  /ELSIF public\.r5_override_active\(p_family_id, uid, true\) THEN[\s\S]{0,320}?resumed := true/.test(sql));

ok('C6 pause 默认 120s 且上限 300s',
  /p_grace_seconds integer DEFAULT 120/.test(sql) && /least\(300,/.test(sql));

ok('C7 pause 仅对 service_role 开放',
  /GRANT EXECUTE ON FUNCTION public\.r5_override_pause\(text, text, integer\) TO service_role/.test(sql) &&
  /REVOKE ALL ON FUNCTION public\.r5_override_pause\(text, text, integer\) FROM PUBLIC, anon, authenticated/.test(sql));

ok('C8 每日额度仍是硬前提（窗口不放宽时间闸门）',
  /u\.used_ms >= max_ms THEN[\s\S]{0,200}?r5_override_close/.test(sql));

ok('C9 设备撤销仍被校验',
  /d\.revoked_at IS NULL/.test(sql));

ok('C10 3 参数旧版未被删除（不带 reason 的调用方行为不变）',
  !/DROP\s+FUNCTION[^;]{0,80}r5_game_action_v2/i.test(sql));

/* ---- 2026-12-16 指令 7761876330 复审收尾：四参数重载/MD/pause 边界 ---- */
const GW = readFileSync(path.join(ROOT, 'services/r5-gateway/index.js'), 'utf8');
const RB = readFileSync(path.join(ROOT, 'services/r5-gateway/candidates/20261216_parent_override_continuity_rollback.sql'), 'utf8');

ok('C11 普通版与 MD 版都定义 4 参数重载，且 p_reason 无 DEFAULT（避免 3/4 参数重载歧义）',
  /CREATE OR REPLACE FUNCTION public\.r5_game_action_v2\(\s*p_family_id text, p_action text, p_session_id text, p_reason text\)/.test(sql) &&
  /CREATE OR REPLACE FUNCTION public\.r5_game_action_md_v2\(p_family_id text, p_action text, p_session_id text, p_reason text\)/.test(sql) &&
  !/p_reason text\s+DEFAULT/i.test(sql));

ok('C12 网关对普通/MD 统一传 4 参数，不再存在 3/4 分支式调用',
  /(?:public|\$\{DB\})\.\$\{fn\}\(\$\{lit\(family\)\}, \$\{lit\(action\)\}, \$\{litOrNull\(sessionId\)\}, \$\{lit\(action === 'stop' \? stopReason : 'exit'\)\}\)/.test(GW) &&
  !/action === 'stop'\s*\?\s*`public\.\$\{fn\}\([^`]*\)`\s*:\s*`public\.\$\{fn\}\([^`]*\)`/.test(GW));

ok('C13 pause 只作用于仍存活窗口且只封顶不延长（不复活 closed/expired）',
  /AND o\.session_until IS NOT NULL\s+AND o\.session_until > clock_timestamp\(\)/.test(sql) &&
  /least\(o\.session_until, clock_timestamp\(\) \+ make_interval\(secs => grace\)\)/.test(sql) &&
  !/SET session_until = CASE WHEN grace > 0\s+THEN clock_timestamp\(\) \+ make_interval\(secs => grace\)/.test(sql));

ok('C14 override_active 非 entry 分支保持生产会话绑定口径（join usage_session + session_id + 45s 心跳）',
  /JOIN public\.r5_usage_session s/.test(sql) &&
  /s\.actor_key = md5\(o\.device_uid\)/.test(sql) &&
  /s\.session_id = o\.session_id/.test(sql) &&
  /s\.last_beat > clock_timestamp\(\) - interval '45 seconds'/.test(sql));

ok('C15 MD 4 参数版具备续接分支、navigate/exit 分流与 stop_reason',
  /CREATE OR REPLACE FUNCTION public\.r5_game_action_md_v2[\s\S]*?ELSIF public\.r5_override_active\(p_family_id, uid, true\) THEN[\s\S]*?resumed := true/.test(sql) &&
  /CREATE OR REPLACE FUNCTION public\.r5_game_action_md_v2[\s\S]*?lower\(COALESCE\(p_reason, 'exit'\)\) = 'navigate'/.test(sql) &&
  /CREATE OR REPLACE FUNCTION public\.r5_game_action_md_v2[\s\S]*?'stop_reason', CASE WHEN p_action = 'stop'/.test(sql) &&
  /GRANT EXECUTE ON FUNCTION public\.r5_game_action_md_v2\(text, text, text, text\) TO authenticated, service_role/.test(sql));

ok('C16 回滚脚本可执行：DROP 两个 4 参数重载与 pause，并逐字恢复生产 active',
  /DROP FUNCTION IF EXISTS public\.r5_game_action_v2\(text, text, text, text\);/.test(RB) &&
  /DROP FUNCTION IF EXISTS public\.r5_game_action_md_v2\(text, text, text, text\);/.test(RB) &&
  /DROP FUNCTION IF EXISTS public\.r5_override_pause\(text, text, integer\);/.test(RB) &&
  /IF p_entry THEN[\s\S]*?o\.consumed_at IS NULL AND o\.expires_at > clock_timestamp\(\)/.test(RB));

/* ---- 2026-12-16 指令 7763224522（C3 重建）复审未通过项静态门禁 ---- */
const v2Body = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.r5_game_action_v2(\n  p_family_id text, p_action text, p_session_id text, p_reason text)'), sql.indexOf('CREATE OR REPLACE FUNCTION public.r5_game_action_md_v2('));
const mdBody = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.r5_game_action_md_v2(p_family_id text, p_action text, p_session_id text, p_reason text)'));

ok('C17 普通/MD 4 参数 stop 与 tick 均绑定当前存活同一 session_id，旧/空标识只拒绝不关闭',
  (v2Body.match(/IF p_session_id IS NOT NULL AND sid IS NOT NULL AND p_session_id = sid AND live THEN/g) || []).length === 1 &&
  (mdBody.match(/IF p_session_id IS NOT NULL AND sid IS NOT NULL AND p_session_id = sid AND live THEN/g) || []).length === 1 &&
  /session_ok := false; why := 'SESSION_REQUIRED';\n    END IF;\n  END IF;/.test(v2Body) &&
  /session_ok := false; why := COALESCE\(study_s->>'reason', 'SESSION_REQUIRED'\);\n    END IF;\n  END IF;/.test(mdBody) &&
  !/ELSE\s+PERFORM public\.r5_session_close\(p_family_id, uid, NULL\);\s+PERFORM public\.r5_override_close\(p_family_id, uid\);\s+IF lower/.test(mdBody));

ok('C18 4 参数函数不再无条件 bulk close 新会话（stop 分支只允许匹配会话触发 close）',
  !/ELSE\n    PERFORM public\.r5_session_close\(p_family_id, uid, NULL\);/.test(v2Body) &&
  !/ELSE\n    PERFORM public\.r5_session_close\(p_family_id, uid, NULL\);/.test(mdBody) &&
  (v2Body.match(/PERFORM public\.r5_session_close\(p_family_id, uid, NULL\);/g) || []).length === 3 &&
  (mdBody.match(/PERFORM public\.r5_session_close\(p_family_id, uid, NULL\);/g) || []).length === 3);

ok('C19 4 参数版本基于生产实际定义（r5_weekly_gate_status / bound-weekly-1 / WEEKLY_ASSESSMENT_PASSED）',
  /r5_weekly_gate_status\(p_family_id, false, true\)/.test(v2Body) &&
  /r5_weekly_gate_status\(p_family_id, false, true\)/.test(mdBody) &&
  !/r5_gate_status_core/.test(v2Body) && !/r5_gate_status_core/.test(mdBody) &&
  /'engine','bound-weekly-1'/.test(v2Body) && /'engine', 'bound-md-1'/.test(mdBody) &&
  /WEEKLY_ASSESSMENT_PASSED/.test(v2Body));

const failed = out.filter(r => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + (r.detail ? '  | ' + r.detail : ''));
console.log('\nSQL-STATIC ' + (out.length - failed.length) + '/' + out.length + ' PASS');
process.exit(failed.length ? 1 : 0);
