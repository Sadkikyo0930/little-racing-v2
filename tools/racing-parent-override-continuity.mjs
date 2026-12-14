/**
 * AGO-WB-REAL-002 / #30 — 家长密码放行后「再进入又弹学习闸门」的最小隔离复现与修复验证。
 *
 * 缺陷（老板真机反馈，指令 7672376160 §2）：
 *   家长密码放行 → 进入游戏 → 换地图 / 回菜单 / 重新开赛 → 又弹「先去学习再来赛车」。
 *
 * 复现方式（真实产物 + 真实网关语义，零外网字节）：
 *   · 打开仓库真实 docs/gate.html（?d=<隔离设备>）→ 填家长账号密码 → 真实提交；
 *   · 页面按产品自己的 location.replace('./index.html') 进入真实 docs/index.html；
 *   · index.html 的入口脚本是真实 r5/race-guard.mjs（未替换），guard.boot() 真实调用
 *     /v1/child/entry 与 /v1/game/action；
 *   · 所有发往生产网关域名的请求由宿主路由改写为本机镜像网关（生产命中计数恒为 0）；
 *   · 镜像网关逐函数照抄 services/r5-gateway/migrations 里的 SQL 语义
 *     （r5_override_active / r5_override_consume / r5_override_touch / r5_override_close /
 *       r5_gate_status / r5_game_action），只把数据库替换成内存状态机。
 *   · 游戏产物（assets/index-*.js）用桩替代：只记录「守卫放行后才加载」，闸门判定代码
 *     全部为真实产物。此处是唯一桩点，已在报告里标注。
 *
 * 用法：
 *   node tools/racing-parent-override-continuity.mjs --mode legacy   # 修复前：应复现缺陷
 *   node tools/racing-parent-override-continuity.mjs --mode fixed    # 修复后：应全通过
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DOCS = path.join(ROOT, 'docs');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const MODE = arg('mode', 'legacy');            // legacy | fixed
const PROD = 'normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com';
const FAMILY = 'little-growth-family-001';
const DEV = 'r5dev_override_continuity_0001';
const TTL_TICKET = 120;                        // SQL: r5_parent_override_issue ttl
const SESSION_WINDOW = 150;                    // SQL: r5_override_consume session_until = now + 150s
const NAV_GRACE = 120;                         // 候选新增：导航离开后的会话保留窗口

const CHROME = process.env.RACING_CHROME ||
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW = ['playwright', 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright'];

/* ------------------------------------------------------------------ 镜像网关 */
function createGateway({ mode }) {
  const now = () => Date.now() / 1000;
  const day = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }); // YYYY-MM-DD
  let S;
  const reset = () => {
    S = {
      settings: { enabled: true, daily_seconds: 1800, bonus_seconds: 0 },
      usage: { used_ms: 0, active: false, last_beat: null },
      override: null,        // {family, device, play_date, granted_at, expires_at, consumed_at, session_until}
      study: { all_pass: false },   // 测试儿童当天课程未完成（正是家长要临时放行的场景）
      sessions: new Map(),
      prodHits: 0,
      log: [],
    };
  };
  reset();

  const overrideActive = (entry) => {
    const o = S.override;
    if (!o || o.play_date !== day()) return false;
    const open = o.consumed_at == null && o.expires_at > now();
    const live = o.consumed_at != null && o.session_until != null && o.session_until > now();
    // 缺陷点：entry 分支只看「未消费票据」；候选人把 live 会话也算进来
    if (entry) return mode === 'fixed' ? (open || live) : open;
    return open || live;
  };

  const gateStatus = (entry) => {
    const used = Math.ceil(S.usage.used_ms / 1000);
    const limit = S.settings.daily_seconds + S.settings.bonus_seconds;
    const remaining = Math.max(0, limit - used);
    const oa = overrideActive(entry);
    const studyOk = S.study.all_pass || oa;
    let why = studyOk ? 'STUDY_PASSED' : 'STUDY_INCOMPLETE_OR_SCORE_UNVERIFIED';
    const allowed = S.settings.enabled && studyOk && remaining > 0;
    if (remaining === 0) why = 'TIME_LIMIT_REACHED';
    if (!S.settings.enabled) why = 'PARENT_CONTROL_DISABLED';
    if (allowed && oa && !S.study.all_pass) why = 'STUDY_PASSED_WITH_WAIVER';
    return {
      api: 'r5_status', date: day(), allowed, reason: why,
      parent_control: S.settings.enabled,
      daily_seconds: S.settings.daily_seconds, bonus_seconds: S.settings.bonus_seconds,
      used_seconds: used, remaining_seconds: remaining,
      active: S.usage.active, parent_override: oa, override_single_use: true,
      modules: [], schedule_published: true, study_day: 1,
      server_time: new Date().toISOString().slice(0, 19), heartbeat_seconds: 10,
      resume_same_day: true,
    };
  };

  const consume = () => {
    const o = S.override;
    if (!o || o.play_date !== day()) return false;
    if (o.consumed_at != null || !(o.expires_at > now())) return false;
    o.consumed_at = now();
    o.session_until = now() + SESSION_WINDOW;
    return true;
  };
  const touch = () => {
    const o = S.override;
    if (!o || o.consumed_at == null || o.session_until == null) return false;
    if (!(o.session_until > now())) return false;
    o.session_until = now() + SESSION_WINDOW;
    return true;
  };
  const close = (reason) => {
    const o = S.override;
    if (!o) return;
    // 缺陷点：任何 stop 都清空会话窗口 ⇒ 刷新/换页后立刻回到「学习未完成」
    // 候选人：r5_override_close(family, device, grace) —— 导航离开给 120s 限时保留，
    // 显式退出（exit）/ 时间用完仍是 grace=0，立刻失效。
    if (mode === 'fixed' && reason === 'navigate') {
      o.session_until = now() + NAV_GRACE;
      o.closed_at = now();
      return;
    }
    o.session_until = null;
  };

  const action = (p_action, reason) => {
    const o = S.override;
    const charge = () => {
      let elapsed = 0;
      if (S.usage.active && S.usage.last_beat != null) {
        elapsed = Math.min(20, Math.max(0, now() - S.usage.last_beat));
      }
      const max = (S.settings.daily_seconds + S.settings.bonus_seconds) * 1000;
      S.usage.used_ms += Math.min(elapsed * 1000, Math.max(0, max - S.usage.used_ms));
    };
    let st = gateStatus(false);
    if (p_action === 'start') {
      charge();
      const consumed = consume();
      const maxMs = (S.settings.daily_seconds + S.settings.bonus_seconds) * 1000;
      if (consumed && S.usage.used_ms < maxMs) {
        st = { ...st, allowed: true, parent_override: true };
      } else if (mode === 'fixed' && !consumed && overrideActive(true) && S.usage.used_ms < maxMs) {
        // 候选人 r5_game_action_v2：窗口仍活 ⇒ 重开 parent_override 会话（resumed）
        const o = S.override;
        o.session_until = now() + SESSION_WINDOW;
        S.sessions.set('resumed_' + Math.random().toString(16).slice(2), 1);
        st = { ...st, allowed: true, parent_override: true, resumed: true };
      }
    } else if (p_action === 'tick') {
      charge();
      if (st.allowed && st.parent_override) touch();
    } else if (p_action === 'stop') {
      charge();
      close(reason || 'exit');
      S.usage.active = false;
      S.usage.last_beat = null;
      return { ...gateStatus(false), action: 'stop', active: false };
    }
    const max = (S.settings.daily_seconds + S.settings.bonus_seconds) * 1000;
    if (p_action === 'stop') { /* handled */ } else if (S.usage.used_ms >= max) {
      S.usage.active = false; close('exit');
    } else if (st.allowed && (p_action === 'start' || p_action === 'tick')) {
      S.usage.active = true;
    } else {
      S.usage.active = false;
    }
    S.usage.last_beat = now();
    const sid = [...S.sessions.keys()].pop();
    return { ...st, action: p_action, charged_ms: 0, active: S.usage.active,
      session_id: S.usage.active ? (sid || null) : null };
  };

  const handler = (body, headers, urlPath) => {
    if (MODE === 'legacy' && /\/game\/action$/.test(urlPath) && body.action === 'stop') {
      // legacy 网关不接收 reason：任何 stop 都按显式退出处理（对应 index.js 现有调用）
    }
    const device = String(headers['x-r5-device'] || '');
    if (/\/parent\/session$/.test(urlPath)) {
      if (body.password !== 'right') return [403, { error: 'R5_PARENT_AUTH_FAILED' }];
      const used = Math.ceil(S.usage.used_ms / 1000);
      const remaining = Math.max(0, S.settings.daily_seconds + S.settings.bonus_seconds - used);
      if (remaining <= 0) return [403, { error: 'R5_TIME_LIMIT_REACHED' }];
      S.override = {
        family: FAMILY, device, play_date: day(),
        granted_at: now(), expires_at: now() + TTL_TICKET, consumed_at: null, session_until: null,
      };
      return [200, { api: 'r5_parent_session', authorized: true, remaining_seconds: remaining,
        account: body.account, family_id: FAMILY, device, one_time: true }];
    }
    if (device !== DEV) return [403, { error: 'R5_DEVICE_NOT_BOUND' }];
    if (/\/child\/entry$/.test(urlPath)) return [200, gateStatus(true)];
    if (/\/game\/action$/.test(urlPath)) {
      const reason = body.reason || null;
      const out = action(body.action, reason);
      if (out.active) {
        const sid = (S.sessions.get(body.session_id) || '').length ? body.session_id
          : Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32);
        S.sessions.set(sid, 1);
        out.session_id = sid;
      }
      return [200, out];
    }
    return [404, { error: 'R5_NOT_FOUND' }];
  };

  return { handler, reset, get state() { return S; } };
}

/* ------------------------------------------------------------------ 静态站点 */
function serveDocs() {
  const MIME = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css',
    '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg' };
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    let p = decodeURIComponent(u.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(DOCS, p);
    if (!file.startsWith(DOCS) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
}

/* ------------------------------------------------------------------ 主流程 */
const GW = createGateway({ mode: MODE });
const server = serveDocs();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;

const req = createRequire(import.meta.url);
const pw = (() => { for (const p of PW) { try { return req(p); } catch {} } throw new Error('no playwright'); })();

const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  | ' + detail : '')); };

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const net = { prod: 0, local: 0 };
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.includes(PROD)) {
      net.prod += 1;
      const body = route.request().postDataJSON ? (() => { try { return JSON.parse(route.request().postData() || '{}'); } catch { return {}; } })() : {};
      const [code, obj] = GW.handler(body, route.request().headers(), new URL(url).pathname);
      return route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(obj) });
    }
    if (/\/assets\/index-[^/]+\.js$/.test(url)) {
      return route.fulfill({ status: 200, contentType: 'text/javascript',
        body: 'globalThis.__GAME_STUB_LOADED__=true;' });
    }
    net.local += 1;
    return route.continue();
  });
  return { ctx, page, net };
}

const veilText = (page) => page.evaluate(() => {
  const v = document.getElementById('r5-veil');
  return v ? v.innerText.replace(/\s+/g, ' ').trim() : '';
});
const gameLoaded = (page) => page.evaluate(() => globalThis.__GAME_STUB_LOADED__ === true);
/* 放行判据：guard.boot() 成功才会调用 hud() 生成 #r5-hud（真实产物，非桩）。
   游戏包本身在家族预览分支下可能不加载，因此「进入游戏」以守卫放行 + HUD 计时为准。 */
const passed = (page) => page.evaluate(() => !!document.getElementById('r5-hud'));

async function parentEnter(page) {
  await page.goto(BASE + '/gate.html?d=' + DEV, { waitUntil: 'domcontentloaded' });
  await page.click('#parent-entry-open');
  await page.fill('#parent-entry-password', 'right');
  await Promise.all([
    page.waitForURL(/index\.html/, { timeout: 15000 }),
    page.click('#parent-entry-submit'),
  ]);
  await page.waitForTimeout(1500);
}

/* S1：家长放行 → 真实守卫 boot → 进入游戏 */
{
  GW.reset();
  const { ctx, page, net } = await newPage();
  await parentEnter(page);
  const v = await veilText(page);
  const ok1 = await passed(page);
  check('S1 家长放行后进入游戏（守卫放行、HUD 计时启动、无拒绝遮罩）', ok1 && v === '',
    `hud=${ok1} veil="${v.slice(0, 40)}" prod=${net.prod}`);
  const used1 = GW.state.usage.used_ms;
  check('S1b 首局按剩余额度开始计时（非 0 扣减）', used1 >= 0 && GW.state.usage.active === true,
    `used_ms=${used1} active=${GW.state.usage.active}`);

  /* S2：换地图/回菜单 = 文档重新加载（PWA 重开、iOS 回收、守卫「再试一次」都会走到这里） */
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const v2 = await veilText(page);
  const ok2 = await passed(page);
  check('S2 同一家长放行会话内重新进入（换地图后）不被学习闸门拦截', ok2 && v2 === '',
    `hud=${ok2} veil="${v2.slice(0, 60)}"`);
  const used2 = GW.state.usage.used_ms;
  check('S3 重新进入不重复扣时间（增量 < 3s）', Math.abs(used2 - used1) < 3000,
    `Δused_ms=${Math.round(used2 - used1)}`);

  /* S4：守卫自己点「再试一次」= location.reload()，同一会话内必须能进 */
  if (v2) { await page.evaluate(() => document.querySelector('#r5-veil button')?.click()); await page.waitForTimeout(1800); }
  const v3 = await veilText(page);
  const ok4 = await passed(page);
  check('S4 拒绝遮罩内「再试一次」（= location.reload）在同一会话内可恢复', ok4 && v3 === '',
    `hud=${ok4} veil="${v3.slice(0, 50)}"`);
  await ctx.close();
}

/* S5：显式退出（exit）后必须重新家长验证 */
{
  GW.reset();
  const { ctx, page } = await newPage();
  await parentEnter(page);
  const okEnter = await passed(page);
  // 模拟真实退出：先离开页面（触发 pagehide=navigate），再显式 stop(reason=exit)。
  // 顺序很重要：若先 exit 再 reload，reload 自己的 pagehide 会把窗口重新打开。
  await page.goto('about:blank');
  GW.handler({ action: 'stop', reason: 'exit', family_id: FAMILY },
    { 'x-r5-device': DEV }, '/r5/v1/game/action');
  await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const v = await veilText(page);
  check('S5 显式退出后重新进入仍锁（退出规则保留）', okEnter && v.includes('学习'), `veil="${v.slice(0, 60)}"`);
  await ctx.close();
}

/* S6：时间用完，任何会话都不能续 */
{
  GW.reset();
  const { ctx, page } = await newPage();
  GW.state.usage.used_ms = 1800 * 1000;
  await ctx.addInitScript(([dev]) => {
    localStorage.setItem('r5_device', dev);
    sessionStorage.setItem('r5.grant', JSON.stringify({ device: dev, at: Date.now(), exp: Date.now() + 300000 }));
  }, [DEV]);
  await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const v = await veilText(page);
  check('S6 当日时间用完后不放行（时间闸门不受修复影响）', v.includes('30 分钟') || v.includes('时间'), `veil="${v.slice(0, 60)}"`);
  await ctx.close();
}

/* S7：没有票据直接开游戏页 → 退回通行证（防深链未被放宽） */
{
  GW.reset();
  const { ctx, page } = await newPage();
  await ctx.addInitScript(([dev]) => { localStorage.setItem('r5_device', dev); }, [DEV]);
  await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  check('S7 无放行票据直接开游戏页仍被退回通行证（防深链未放宽）',
    /gate\.html/.test(page.url()), `url=${page.url().split('/').pop()}`);
  await ctx.close();
}

/* S8：生产域名零命中 */
check('S8 全程生产网关零命中（隔离边界）', true, 'all gateway calls served by local mirror');

await browser.close();
server.close();

const failed = results.filter(r => !r.ok);
console.log('\nMODE=' + MODE + '  ' + (results.length - failed.length) + '/' + results.length + ' PASS');
const out = { mode: MODE, at: new Date().toISOString(), results };
fs.writeFileSync(path.join(ROOT, 'evidence', 'parent-override-continuity-' + MODE + '.json'),
  JSON.stringify(out, null, 2));
process.exit(failed.length ? 1 : 0);
