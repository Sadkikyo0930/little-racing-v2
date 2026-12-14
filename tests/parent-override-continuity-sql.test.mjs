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
ok('C2 无破坏性语句（DROP/DELETE/TRUNCATE/ALTER DROP）',
  !destructive.some(re => re.test(sql)), destructive.filter(re => re.test(sql)).map(String).join(','));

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

const failed = out.filter(r => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + (r.detail ? '  | ' + r.detail : ''));
console.log('\nSQL-STATIC ' + (out.length - failed.length) + '/' + out.length + ' PASS');
process.exit(failed.length ? 1 : 0);
