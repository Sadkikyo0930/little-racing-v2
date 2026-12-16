#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / #30 — 指令 7765005625 家长换地图 C4 生产网关基线来源与最小补丁静态校验
 * 来源：CloudBase queryFunctions(action=getFunctionDownloadUrl, functionName=r5-gateway)
 *   → 下载部署包 r5-gateway.zip，codeSha256 = dc07b4f83b9590d4c52ffdf4952b5c411342f14b7a7041a2da0e29950e3079fd
 *   → 解包 index.js（sha256 = 2e758967bdbe2b478e756c6130c26e4c79de84affb618616c3d67805fd7c6398，46904B，version 1.9.3-weekly-tzfix-prod）
 * 本测试只读本地文件，零网络/零生产连接。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const baseline = fs.readFileSync(path.join(ROOT, 'services/r5-gateway/baseline/r5-gateway-1.9.3-weekly-tzfix-prod.index.js'));
const patched = fs.readFileSync(path.join(ROOT, 'services/r5-gateway/index.js'));
const baselineSrc = baseline.toString('utf8');
const patchedSrc = patched.toString('utf8');

const CHECKS = [];
const chk = (id, ok, detail) => { CHECKS.push({ id, pass: !!ok, detail: detail === undefined ? null : detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 320))); };

chk('B1 生产基线 index.js sha256 与下载解包一致（46904B / 2e758967...）',
  baseline.length === 46904 && sha256(baseline) === '2e758967bdbe2b478e756c6130c26e4c79de84affb618616c3d67805fd7c6398',
  { bytes: baseline.length, sha256: sha256(baseline) });
chk('B2 生产基线 version 字符串为 1.9.3-weekly-tzfix-prod',
  baselineSrc.includes("version: '1.9.3-weekly-tzfix-prod'") && !baselineSrc.includes("version: '1.5.0-session-bound'"),
  null);
chk('B3 生产基线保留周测/时区/MD/认证/碎片/存档等既有能力标识',
  ['weekly_assessment_families', 'fragment_endpoints', 'strict_round_upload', 'scoring_policy', 'parent_override_endpoint', 'retake_same_day_allowed', 'round_conflict_code'].every((k) => baselineSrc.includes(k)),
  null);
chk('B4 补丁仅替换 gameAction 一处：还原补丁块后与生产基线逐字节一致',
  (() => {
    const NL = patchedSrc.includes('\r\n') ? '\r\n' : '\n';
    const newLines = [
      "  /* 结束原因（仅 stop 有意义，默认 exit = 旧行为）：",
      "       navigate —— 换页 / PWA 被系统回收前离开，服务端把家长放行会话窗口限时保留；",
      "       exit     —— 显式退出 / 时间用完，立刻失效。",
      "     白名单外的一律按 exit 处理，不接受客户端自定义语义。 */",
      "  const rawReason = pick(body, 'reason', 'stop_reason');",
      "  const stopReason = (String(rawReason || '').toLowerCase() === 'navigate') ? 'navigate' : 'exit';",
      "  const fn = MD_FAMILIES.has(family) ? 'r5_game_action_md_v2' : 'r5_game_action_v2';",
      "  /* 2026-12-16 指令 7761876330 / 7765005625：",
      "     在真实生产 1.9.3-weekly-tzfix-prod 基线上，仅合入本处 reason 白名单与四参调用：",
      "     普通版与 MD 版都调用 4 参数重载 (family, action, session_id, reason)（无 DEFAULT，3 参数旧版保留）；",
      "     start/tick/stop 一律传 4 参数，避免 3/4 参数重载解析歧义与 MD 停服缺函数。",
      "     其余周测/时区/MD/认证与全部既有路由保持生产基线原样。 */",
      "  const out = await runSql(sqlAs({ sub: device, role: 'authenticated' },",
      "    `${DB}.${fn}(${lit(family)}, ${lit(action)}, ${litOrNull(sessionId)}, ${lit(action === 'stop' ? stopReason : 'exit')})`));",
    ].join(NL) + NL;
    const oldLines = [
      "  const fn = MD_FAMILIES.has(family) ? 'r5_game_action_md_v2' : 'r5_game_action_v2';",
      "  const out = await runSql(sqlAs({ sub: device, role: 'authenticated' },",
      "    `${DB}.${fn}(${lit(family)}, ${lit(action)}, ${litOrNull(sessionId)})`));",
    ].join(NL) + NL;
    const reverted = patchedSrc.replace(newLines, oldLines);
    return reverted === baselineSrc && reverted !== patchedSrc;
  })(),
  { patchedBytes: patched.length, patchedSha256: sha256(patched) });
chk('B5 补丁含 reason 白名单（仅 navigate 保留，其余 exit）与普通/MD 统一四参调用',
  patchedSrc.includes("const stopReason = (String(rawReason || '').toLowerCase() === 'navigate') ? 'navigate' : 'exit';") &&
  patchedSrc.includes("${DB}.${fn}(${lit(family)}, ${lit(action)}, ${litOrNull(sessionId)}, ${lit(action === 'stop' ? stopReason : 'exit')})"),
  null);
chk('B6 补丁未引入 3 参数调用残留（原三参调用已被替换）',
  !patchedSrc.includes("${DB}.${fn}(${lit(family)}, ${lit(action)}, ${litOrNull(sessionId)})`)"),
  null);

const bad = CHECKS.filter((c) => !c.pass);
const summary = {
  issue: 'Sadkikyo0930/ai-growth-office#30',
  instruction_comment_id: '7765005625',
  item: 'parent-override-continuity-c4-production-1.9.3-baseline-provenance',
  generated_at_utc: new Date().toISOString(),
  production_writes: 0,
  source_provenance: {
    method: 'CloudBase MCP queryFunctions(action=getFunctionDownloadUrl, functionName=r5-gateway) read-only download (signed URL not persisted)',
    function_name: 'r5-gateway',
    function_id: 'lam-ie8suyaz',
    env_id: 'normal-goose-d5g4qyzr8bb389a4a',
    downloaded_zip_bytes: 3590128,
    downloaded_zip_sha256_equals_codeSha256: true,
    code_sha256: 'dc07b4f83b9590d4c52ffdf4952b5c411342f14b7a7041a2da0e29950e3079fd',
    index_js_bytes: 46904,
    index_js_sha256: '2e758967bdbe2b478e756c6130c26e4c79de84affb618616c3d67805fd7c6398',
    package_json_sha256: '5b5a66f3837e63b385de52a3203fba3724bb59e1386ed660af2921101e0c0b29',
    version_string_in_source: '1.9.3-weekly-tzfix-prod',
    http_health_version_at_discovery: '1.9.3-weekly-tzfix-prod',
  },
  patched_gateway_sha256: sha256(patched),
  patched_gateway_bytes: patched.length,
  summary: { result_line: `RESULT ${CHECKS.length - bad.length}/${CHECKS.length} ${bad.length ? 'FAILED' : 'ALL_OK'}`, pass: bad.length === 0 },
  checks: CHECKS,
};
const OUT = path.join(ROOT, 'evidence', 'PARENT-OVERRIDE-CONTINUITY-C4-BASELINE-PROVENANCE-20261216.json');
fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
console.log('\n' + summary.summary.result_line + ' -> ' + path.relative(ROOT, OUT));
process.exit(bad.length ? 1 : 0);
