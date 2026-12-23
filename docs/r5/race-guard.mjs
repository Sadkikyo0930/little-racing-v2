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
import { createGuard } from './guard-core.mjs?pair=1';
import { prepareFamilyPreview } from './family-preview.mjs?pair=1';

// Export a promise consumed by the only game-module loader in index.html.
// No game JS may execute until the server confirms eligibility AND start succeeds.
let requestBirthdayClaim;
export const ready = (async () => {
  const device = getDevice();
  const grant = readGrant(device);
  if (!device || !grant.ok) {
    clearNavigationHandoff();
    try { document.documentElement.style.visibility = 'hidden'; } catch { /* ignore */ }
    const reason = !device ? 'NO_DEVICE' : grant.reason;
    location.replace(entryUrl() + '?r5=' + encodeURIComponent(reason));
    return false;
  }

  // 先取走一次性凭证。刷新、历史回退一律重新验证，不能拿到上次未完成的跳转。
  const handoff = takeNavigationHandoff(device);
  const navType = window.performance?.getEntriesByType?.('navigation')?.[0]?.type;
  const resumeSessionId = navType === 'reload' || navType === 'back_forward' ? '' : handoff;
  let internalNavArmed = false;
  let startRequested = false, leftBeforeStart = false;
  let trackHandoffTimer = null;
  let transferred = false;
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
    beforeStart: async () => {
      if (leftBeforeStart || !await prepareFamilyPreview() || leftBeforeStart || device !== getDevice()) return false;
      startRequested = true;
      return true;
    },
    onGrantRefresh: () => refreshGrant(R5_CONFIG.grantTtlSeconds),
    onServerDenied: () => clearGrant(),
  });
  document.addEventListener('click', (ev) => {
    if (guard.intercept(ev.target)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);
  // 手机可能缓存旧页，甚至不发 pagehide。必须在切换赛道前交接，不能等卸载才写。
  function cancelTrackHandoff() {
    if (trackHandoffTimer === null) return;
    clearTimeout(trackHandoffTimer);
    trackHandoffTimer = null;
    clearNavigationHandoff();
  }
  try {
    window.__R5_NAV__ = {
      arm(track) {
        if (!session.active || guard.isLocked() || guard.isExpired() || !gate.currentSessionId()) return;
        cancelTrackHandoff();
        if (!track) { internalNavArmed = true; return; }
        if (!gate.armNavigationHandoff(track)) return false;
        // 用户在加载途中取消、旧页没离开时，也要销毁凭证。
        trackHandoffTimer = setTimeout(cancelTrackHandoff, gate.navigationHandoffTtlMs || R5_CONFIG.timeoutMs);
        return true;
      },
      cancel: cancelTrackHandoff,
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
    if (!startRequested) { leftBeforeStart = true; return; }
    if (transferred) return;
    if (trackHandoffTimer !== null && session.active && !guard.isExpired() && !guard.isLocked()) {
      // 新页 start 会接管同一个计时会话。旧页仅停本地心跳，避免迟到的 stop 与 start 竞争。
      clearTimeout(trackHandoffTimer);
      trackHandoffTimer = null;
      transferred = true;
      session.destroy();
      return;
    }
    cancelTrackHandoff();
    if (internalNavArmed && gate.currentSessionId()) {
      internalNavArmed = false;
      transferred = gate.armNavigationHandoff();
      session.end('pagehide'); // → stop(navigate)：服务端只保留一次性续接状态
    } else if (event.persisted) {
      clearNavigationHandoff();
      session.pauseForPageCache();
    } else {
      internalNavArmed = false;
      clearNavigationHandoff();
      session.end('exit'); // 外部退出/关闭：服务端立即关闭放行窗口
    }
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    // 已移交的旧页面从缓存恢复时不能继续开车，也不能用旧 sid 再次启动或关闭新会话。
    if (leftBeforeStart || transferred || trackHandoffTimer !== null) {
      transferred = true;
      clearTimeout(trackHandoffTimer);
      session.destroy();
      document.documentElement.style.visibility = 'hidden';
      location.replace(entryUrl());
      return;
    }
    session._onVisibility();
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
