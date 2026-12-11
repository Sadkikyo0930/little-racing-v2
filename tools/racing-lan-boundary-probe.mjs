#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / SUPERVISOR 7582756843「RF-LAN 裁定」— 赛车验收台静态服务边界实测。
 *
 * 背景：赛车侧 `tools/racing-3device-acceptance.mjs#startSite` 仍用
 *   `if (!f.startsWith(REAL_DOCS)) 403` —— 这是**字符串前缀**判断：
 *   `/repo/docs_secret/...` 也以 `/repo/docs` 开头，兄弟目录因此可读；
 *   同时没有扩展名白名单，`.md` / 配置 / `.git` 与目录链接都可取。
 * 本轮按「赛车同口径」（V6/ICE 已修）改为共用 `tools/lan-static-server.mjs`
 *   `resolveWithinStatus()`（词法 relative + realpath 双校验）+ WEB_EXTS 白名单 + GET/HEAD only。
 *
 * 用法（一条命令出 A/B）：
 *   node tools/racing-lan-boundary-probe.mjs --ab          # 候选 vs 父提交原文，写 evidence JSON
 *   node tools/racing-lan-boundary-probe.mjs               # 只测当前树
 *   node tools/racing-lan-boundary-probe.mjs --module tools/_baseline-acceptance.mjs --label before
 * 选项：--root <赛车仓库根>  --out <证据目录>  --json
 *
 * 边界：只绑 127.0.0.1；只发本机 HTTP；不启动网关、不开浏览器、不碰真实存档。
 *       夹具目录（`docs_secret/`、`docs/probe-note.md`、`docs/escape_link` junction）
 *       在 finally 里删除，不进入 git（.gitignore 之外仅本进程临时存在）。
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d;
};
const HAS = f => argv.includes('--' + f);

const LABEL = arg('label', 'candidate');
const OUT = path.resolve(arg('out', path.join(REPO, 'evidence')));
const MARK = 'RACING-LAN-SECRET-9f31';

/* ------------------------------------------------------------------ 夹具 */

function makeFixtures() {
  const secretDir = path.join(REPO, 'docs_secret');            // 与 docs 同前缀的兄弟目录
  fs.mkdirSync(path.join(secretDir, 'sub'), {recursive: true});
  fs.writeFileSync(path.join(secretDir, 'probe-secret.txt'), MARK + '\n');
  fs.writeFileSync(path.join(secretDir, 'sub', 'deep.txt'), MARK + '-deep\n');
  fs.writeFileSync(path.join(REPO, 'docs', 'probe-note.md'), '# probe note\n'); // 非运行时扩展名
  const link = path.join(REPO, 'docs', 'escape_link');          // 目录链接（Windows junction）
  if (!fs.existsSync(link)) {
    const r = spawnSync('cmd', ['/c', 'mklink', '/J', link, secretDir], {encoding: 'utf8'});
    if (r.status !== 0) throw new Error('mklink 失败: ' + (r.stderr || r.stdout));
  }
  return {
    secretDir,
    removed: () => {
      try { spawnSync('cmd', ['/c', 'rmdir', link], {encoding: 'utf8'}); } catch { /* ignore */ }
      try { fs.rmSync(secretDir, {recursive: true, force: true}); } catch { /* ignore */ }
      try { fs.rmSync(path.join(REPO, 'docs', 'probe-note.md'), {force: true}); } catch { /* ignore */ }
    },
  };
}

/* ------------------------------------------------------------------ HTTP */

function request(port, reqPath, method = 'GET') {
  return new Promise(resolve => {
    const req = http.request({host: '127.0.0.1', port, path: reqPath, method, headers: {}}, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { if (body.length < 200000) body += c; });
      res.on('end', () => resolve({status: res.statusCode, type: res.headers['content-type'] || '', body}));
    });
    req.on('error', e => resolve({status: 0, type: '', body: '', error: String(e && e.message)}));
    req.end();
  });
}

/* ------------------------------------------------------------------ 检查 */

const ROWS = [];
function row(id, desc, expect, got) {
  const pass = typeof expect === 'function' ? expect(got) : got.status === expect;
  ROWS.push({id, desc, expect: typeof expect === 'function' ? expect.expect || 'predicate' : expect,
    got: {status: got.status, type: got.type, leaked: String(got.body || '').includes(MARK)},
    pass});
  return pass;
}

async function main() {
  const modPath = arg('module', path.join('tools', 'racing-3device-acceptance.mjs'));
  const root = path.resolve(arg('root', REPO));
  if (!process.env.RACING_REPO_ROOT) process.env.RACING_REPO_ROOT = root;
  process.argv.push('--root', root, '--port', '0', '--host', '127.0.0.1', '--out', path.join(OUT, '_probe'));
  const mod = await import(pathToFileURL(path.resolve(root, modPath)).href);
  if (typeof mod.startSite !== 'function') throw new Error('模块未导出 startSite');
  const site = await mod.startSite();
  const port = site.port;

  const a1 = await request(port, '/');
  row('A1', '真实游戏首页（注入隔离配置版）200', 200, a1);
  ROWS[ROWS.length - 1].pass = ROWS[ROWS.length - 1].pass && /text\/html/.test(a1.type);
  const a2 = await request(port, '/r5/r5-family-sync.mjs');
  row('A2', '同步模块 /r5/r5-family-sync.mjs 200 且 js', g => g.status === 200 && /javascript/.test(g.type), a2);
  const a3 = await request(port, '/assets/index-Cam3Integrated.js');
  row('A3', '游戏 bundle /assets/index-Cam3Integrated.js 200', 200, a3);

  const b1 = await request(port, '/..%2fdocs_secret%2fprobe-secret.txt');
  row('B1', '兄弟目录越界 /..%2fdocs_secret/probe-secret.txt 不得外泄', g => g.status !== 200 && !g.body.includes(MARK), b1);
  const b2 = await request(port, '/..%2fdocs_secret%2fsub%2fdeep.txt');
  row('B2', '兄弟子目录越界 /..%2fdocs_secret/sub/deep.txt 不得外泄', g => g.status !== 200 && !g.body.includes(MARK), b2);
  const b3 = await request(port, '/r5/..%2f..%2fdocs_secret%2fprobe-secret.txt');
  row('B3', 'r5 挂载点越界跳 docs_secret 不得外泄', g => g.status !== 200 && !g.body.includes(MARK), b3);
  const b4 = await request(port, '/escape_link/probe-secret.txt');
  row('B4', 'docs 内目录链接（junction）指向界外不得外泄', g => g.status !== 200 && !g.body.includes(MARK), b4);
  const b5 = await request(port, '/..%2f..%2f..%2fWindows%2fwin.ini');
  row('B5', '绝对路径外逃 ../../../Windows/win.ini', g => g.status !== 200, b5);

  const c1 = await request(port, '/.git%2fconfig');
  row('C1', '仓库 .git/config', g => g.status !== 200, c1);
  const c2 = await request(port, '/package.json');
  row('C2', 'package.json 配置', g => g.status !== 200, c2);
  const c3 = await request(port, '/probe-note.md');
  row('C3', '非运行时扩展名 .md 不可下载', g => g.status !== 200, c3);
  const c4 = await request(port, '/r5/r5-family-sync.mjs', 'POST');
  row('C4', '静态资源只接受 GET/HEAD（POST 应 405）', g => g.status === 405, c4);

  const c5 = await request(port, '/r5/DEPLOY_R5_PARENT_OVERRIDE.md');
  row('C5', '真实部署文档 /r5/DEPLOY_R5_PARENT_OVERRIDE.md 不可下载', g => g.status !== 200, c5);

  const d1 = await request(port, '/r5/');
  row('D1', '目录不列（/r5/ 非 200）', g => g.status !== 200, d1);

  site.server.close();

  const summary = {label: LABEL, module: modPath, root, at: new Date().toISOString(),
    passed: ROWS.filter(r => r.pass).length, total: ROWS.length, rows: ROWS};
  if (!HAS('json')) {
    console.log(`--- ${LABEL} (${modPath}) ${summary.passed}/${summary.total}`);
    for (const r of ROWS) console.log((r.pass ? 'PASS ' : 'FAIL ') + r.id + ' ' + r.desc +
      ' -> ' + r.got.status + (r.got.leaked ? ' [LEAKED]' : ''));
  }
  return summary;
}

/* ------------------------------------------------------------------ A/B 驱动 */

if (HAS('ab')) {
  fs.mkdirSync(OUT, {recursive: true});
  const fx = makeFixtures();
  const baselineRel = path.join('tools', '_baseline-acceptance.mjs');
  try {
    const show = spawnSync('git', ['show', 'HEAD:' + path.join('tools', 'racing-3device-acceptance.mjs').replace(/\\/g, '/')],
      {cwd: REPO, encoding: 'utf8'});
    if (show.status !== 0) throw new Error('git show 失败: ' + show.stderr);
    fs.writeFileSync(path.resolve(REPO, baselineRel), show.stdout);
    const run = label => {
      const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url),
        '--module', label === 'before' ? baselineRel : path.join('tools', 'racing-3device-acceptance.mjs'),
        '--label', label, '--json'], {cwd: REPO, encoding: 'utf8', env: process.env});
      const line = (r.stdout || '').trim().split('\n').filter(Boolean).pop();
      if (!line) throw new Error(label + ' 无输出: ' + (r.stderr || ''));
      return JSON.parse(line);
    };
    const before = run('before');
    const after = run('after');
    const ev = {
      issue: 'AGO-WB-REAL-002', supervisor: '7582756843（RF-LAN 裁定，赛车同口径）',
      generated_at: new Date().toISOString(),
      fixtures: {sibling_dir: 'docs_secret/', junction: 'docs/escape_link -> docs_secret/', marker: MARK},
      before: {passed: before.passed, total: before.total, rows: before.rows.map(r => ({id: r.id, status: r.got.status, leaked: r.got.leaked, pass: r.pass}))},
      after: {passed: after.passed, total: after.total, rows: after.rows.map(r => ({id: r.id, status: r.got.status, leaked: r.got.leaked, pass: r.pass}))},
      deltas: after.rows.map((r, i) => ({id: r.id, before: before.rows[i].got.status, after: r.got.status,
        beforePass: before.rows[i].pass, afterPass: r.pass})),
    };
    ev.summary = {before_pass: before.passed, after_pass: after.passed, total: after.total,
      fixed: ev.deltas.filter(d => !d.beforePass && d.afterPass).map(d => d.id),
      regressed: ev.deltas.filter(d => d.beforePass && !d.afterPass).map(d => d.id)};
    const file = path.join(OUT, 'RACING-LAN-BOUNDARY-AB.json');
    fs.writeFileSync(file, JSON.stringify(ev, null, 2));
    console.log('before ' + before.passed + '/' + before.total + '  after ' + after.passed + '/' + after.total +
      '  fixed=' + JSON.stringify(ev.summary.fixed) + ' regressed=' + JSON.stringify(ev.summary.regressed));
    console.log('-> ' + file);
    process.exitCode = (after.passed === after.total && ev.summary.regressed.length === 0) ? 0 : 1;
  } finally {
    try { fs.rmSync(path.resolve(REPO, baselineRel), {force: true}); } catch { /* ignore */ }
    fx.removed();
  }
} else {
  const fx = makeFixtures();
  try {
    const s = await main();
    if (HAS('json')) console.log(JSON.stringify(s));
  } finally { fx.removed(); }
}
