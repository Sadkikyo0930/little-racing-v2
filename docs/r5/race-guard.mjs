/**
 * r5/race-guard.mjs — 注入到正式赛车构建产物 docs/index.html 的守卫入口
 *
 * 必须在游戏主模块之前执行（见 tools/apply-patch.mjs）。
 *  1. 首屏**同步**判断：没有有效防深链凭证 → 立刻退回 gate.html，游戏模块不启动；
 *  2. 有凭证也**不能**说明有资格：createGuard.boot() 会重新问服务端（r5_status），
 *     再启动云端计时会话（start + 10s 心跳）。服务端拒绝就清掉凭证并退回。
 *  3. 任何异常一律 fail-closed，给孩子友好提示，绝不静默放行。
 */
import { createR5Gate, R5Session, messageFor, takeNavigationHandoff, clearNavigationHandoff } from './r5-online.mjs';
import { R5_CONFIG, learnUrl } from './config.mjs';
import { entryUrl } from './paths.mjs';
import { getDevice, readGrant, refreshGrant, clearGrant } from './grant.mjs';
import { createGuard } from './guard-core.mjs';

// Export a promise consumed by the only game-module loader in index.html.
// No game JS may execute until the server confirms eligibility AND start succeeds.
let requestBirthdayClaim;
export const ready = (async () => {
  const device = getDevice();
  const grant = readGrant(device);
  if (!device || !grant.ok) {
    try { document.documentElement.style.visibility = 'hidden'; } catch { /* ignore */ }
    const reason = !device ? 'NO_DEVICE' : grant.reason;
    location.replace(entryUrl() + '?r5=' + encodeURIComponent(reason));
    return false;
  }

  // 同一次合法游戏会话内部的跨页导航（随机赛道换图整页重载 / 同会话换图）：
  // 仅当本页确认是内部导航时，把服务端随机 sid 作为一次性 handoff 交给新页并 stop(navigate)；
  // 其他一切卸载（关闭标签/PWA/Safari、返回入口、外部跳转、刷新）按 exit 立即关闭放行窗口。
  const resumeSessionId = takeNavigationHandoff(device);
  let internalNavArmed = false;
  let clickHrefBefore = '';
  const gate = createR5Gate({
    base: R5_CONFIG.base,
    familyId: R5_CONFIG.familyId,
    device,
    timeoutMs: R5_CONFIG.timeoutMs,
    resumeSessionId,
  });
  gate.messageFor = messageFor;

  const session = new R5Session(gate, {
    heartbeatSeconds: R5_CONFIG.heartbeatSeconds,
    onPaused: () => console.info('[r5] 切到后台，云端计时已暂停'),
  });
  const guard = createGuard({
    doc: document,
    gate,
    session,
    learnUrl: learnUrl(),
    entryUrl: entryUrl(),
    skipPreflight: !!resumeSessionId,
    onGrantRefresh: () => refreshGrant(R5_CONFIG.grantTtlSeconds),
    onServerDenied: () => clearGrant(),
  });
  document.addEventListener('click', (ev) => {
    if (guard.intercept(ev.target)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);
  // 入口层（随机赛道）显式告知「马上要对本游戏页做内部跨页跳转」
  try {
    window.__R5_NAV__ = {
      arm() { if (gate.currentSessionId()) internalNavArmed = true; },
    };
  } catch { /* ignore */ }
  // 游戏内按钮触发的同会话换图/剧情跨页（bundle 内直接改 location.search）：
  // 捕获阶段记录 href，冒泡阶段发现 URL 已被改为另一页面时标记为内部导航。
  document.addEventListener('click', () => { try { clickHrefBefore = location.href; } catch { /* ignore */ } }, true);
  document.addEventListener('click', () => {
    try {
      if (clickHrefBefore && location.href !== clickHrefBefore && gate.currentSessionId()) {
        internalNavArmed = true;
      }
    } catch { /* ignore */ }
  }, false);
  window.addEventListener('pagehide', event => {
    if (event.persisted) {
      session.pauseForPageCache();
      return;
    }
    if (internalNavArmed && gate.currentSessionId()) {
      internalNavArmed = false;
      try { gate.armNavigationHandoff(); } catch { /* ignore */ }
      session.end('pagehide'); // → stop(navigate)：服务端只保留一次性续接状态
    } else {
      internalNavArmed = false;
      clearNavigationHandoff();
      session.end('exit'); // 外部退出/关闭：服务端立即关闭放行窗口
    }
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) session._onVisibility();
  });
  window.__R5_GUARD__ = guard;
  try {
    const result = await guard.boot();
    if (!result.ok) console.info('[r5] 未放行:', result.reason || result.error);
    if (result.ok) {
      requestBirthdayClaim = async () => {
        if (device !== getDevice() || guard.isLocked() || guard.isExpired()) return null;
        const { readBirthdayClaim } = await import('./birthday-claim.mjs');
        const response = await gate.claimBirthday();
        if (device !== getDevice() || guard.isLocked() || guard.isExpired()) return null;
        return readBirthdayClaim(response, gate.familyId);
      };
    }
    return !!result.ok;
  } catch (e) {
    console.error('[r5] 守卫异常:', e);
    clearGrant();
    guard.lockDown('net', 'R5_GATEWAY_ERROR');
    return false;
  }
})();

// This request runs alongside game startup and never controls R5 eligibility.
let birthdayClaim;
export function getBirthdayClaim() {
  return birthdayClaim ??= ready.then(() => requestBirthdayClaim?.()).catch(() => null);
}
