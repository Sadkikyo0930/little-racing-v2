/**
 * r5/r5-online.mjs — R5 学习闸门 · 浏览器端 SDK（零依赖、零密钥）· v1.9.0-session-bound
 *
 * 唯一真相在服务端：
 *   /v1/child/entry      → r5_child_entry()  → r5_status()   （只读确认资格）
 *   /v1/game/action start→ r5_game_action_v2() → 云端开始计时并下发 session_id
 *   /v1/game/action tick → r5_game_action_v2() → 云端按 DB 时钟累计（必须带 session_id）
 *   /v1/game/action stop → r5_game_action_v2() → 云端结束计时并作废 session_id
 * 前端不计算经过时间、不缓存 allowed、不缓存 remaining、不做每日重置。
 *
 * v1.9.0-session-bound（相对 v1.8.0-rc2）：
 *   1. start 返回的服务端 session_id 只存内存，tick/stop 原样带回；
 *      刷新、换标签页、重放请求都没有它，家长免学习会话只能开一次。
 *   2. 切后台不再发 stop（那会把会话彻底作废），只停心跳：
 *      45 秒内回前台用同一标识原地续接，超时由服务端判失效、回家长验证。
 *   3. 页面缓存 / 真正离开时仍然 stop，让云端立刻停止计时。
 */

export const R5_DEFAULT_BASE = 'https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5';
export const R5_DEFAULT_FAMILY = 'little-growth-family-001';

/* 同一次合法游戏会话内部跨页导航（随机赛道换图整页重载 / 同会话换图）的一次性续接凭证。
   边界（指令 7826862371 A 项）：
   - 随机换图在修改 location 前写入，并绑定抽中的赛道；新页启动守卫时立即读取并删除；
   - 值不是前端可伪造的授权标记，而是服务端签发、仅存于旧页内存的随机 session_id；
     服务端核验本设备当日绑定的 sid、有效窗口和剩余时间，可接续仍在运行或已按 navigate
     暂停的会话；成功后轮换 sid，旧 sid 立刻作废；
   - 任何外部入口（关闭重开 / PWA / Safari / 学习平台重新进入 / 直接打开 URL）没有这份凭证，
     学习未真实达标时一律重新要求家长密码。 */
export const NAV_HANDOFF_KEY = 'r5.nav.handoff';
const NAV_HANDOFF_TTL_MS = 60000;
const SID_RE = /^[a-f0-9]{32}$/;

export function armNavigationHandoff(sid, device = '', track = '') {
  if (!SID_RE.test(String(sid || ''))) return false;
  if (track && !/^[a-z0-9_-]+$/.test(track)) return false;
  try {
    sessionStorage.setItem(NAV_HANDOFF_KEY, JSON.stringify({
      v: 1, sid: String(sid), device: String(device || ''), at: Date.now(), track,
    }));
    return true;
  } catch { return false; }
}

export function clearNavigationHandoff() {
  try { sessionStorage.removeItem(NAV_HANDOFF_KEY); } catch { /* ignore */ }
}

/** 读取并立刻销毁一次性导航续接凭证；设备不匹配 / 超时 / 格式非法一律返回空串。 */
export function takeNavigationHandoff(device = '', now = Date.now(), search = globalThis.location?.search || '') {
  let raw = null;
  try {
    raw = sessionStorage.getItem(NAV_HANDOFF_KEY);
    sessionStorage.removeItem(NAV_HANDOFF_KEY);
  } catch { return ''; }
  if (!raw) return '';
  try {
    const o = JSON.parse(raw);
    if (!o || o.v !== 1 || !SID_RE.test(String(o.sid || ''))) return '';
    if (o.device !== device) return '';
    if (o.track) {
      const q = new URLSearchParams(search);
      if (q.get('r5track') !== '1' || q.has('chapter') || q.get('course') !== o.track) return '';
    }
    const at = Number(o.at);
    if (!Number.isFinite(at) || at <= 0 || now - at > NAV_HANDOFF_TTL_MS || at > now + 5000) return '';
    return String(o.sid);
  } catch { return ''; }
}

/** 业务原因 → 给孩子看的话（6～8 岁，短句、不吓人、不指责） */
export const R5_MESSAGES = {
  STUDY_PASSED: '学习完成啦，去赛车吧！',
  STUDY_PASSED_WITH_WAIVER: '今天爸爸妈妈帮你确认过啦，去赛车吧！',
  STUDY_INCOMPLETE_OR_SCORE_UNVERIFIED: '今天的两个学习任务还没完成，先去学习吧～',
  NO_TASKS_TODAY: '今天是休息日，可以放心玩！',
  PLAN_UNPUBLISHED: '今天的学习记录还没送到云端，先等一下下～',
  TIME_LIMIT_REACHED: '今天的 30 分钟用完啦，明天再来！',
  PARENT_CONTROL_DISABLED: '今天爸爸妈妈关掉了赛车，休息一下吧～',
  PARENT_DISABLED: '今天爸爸妈妈关掉了赛车，休息一下吧～',
  R5_MEMBER_DENIED: '这台设备还没绑定，请让爸爸妈妈帮你绑定一下。',
  R5_DEVICE_REQUIRED: '没有找到设备号，请用爸爸妈妈给你的链接打开。',
  R5_INVALID_DEVICE: '设备号看起来不对，请用爸爸妈妈给你的链接打开。',
  // 身份类（2026-11-20 补）：这些码此前不在表里，会回退成「网络有点忙」，把服务端拒绝伪装成网络故障
  R5_NOT_FAMILY_MEMBER: '这台设备的身份没被认出来，请让爸爸妈妈从通行证页面重新打开一次。',
  R5_IDENTITY_REQUIRED: '这次打开少了身份信息，请从通行证页面重新进入。',
  R5_IDENTITY_INVALID: '身份信息不完整，请从通行证页面重新进入。',
  R5_TIME_UP: '今天的 30 分钟用完啦，明天再来！',
  R5_FAMILY_NOT_ALLOWED: '这台设备没有加入家庭。',
  R5_GATEWAY_ERROR: '网络有点忙，等一下再试试。',
  R5_NETWORK: '网络连不上，先检查一下 WiFi 哦。',
  R5_BAD_RESPONSE: '服务回应看不懂，等一下再试试。',
  R5_TIMEOUT: '等太久了，再试一次吧。',
  R5_SYNC_PENDING: '学习记录还在上传，等一下再来～',
  // 会话绑定：家长免学习通行只够开一次，过期或被回收后必须重新验证
  WEEKLY_ASSESSMENT_PASSED: '本周四科综合测评通过啦，去赛车吧！',
  WEEKLY_ASSESSMENT_INCOMPLETE: '本周四科综合测评还没全部完成，先去测评吧～',
  WEEKLY_ASSESSMENT_NOT_STARTED: '本周四科综合测评还没开始，先去测评吧～',
  WEEKLY_ASSESSMENT_BELOW_THRESHOLD: '本周四科综合测评有学科没达到 80%，继续加油～',
  WEEKLY_ASSESSMENT_PENDING_SYNC: '本周测评成绩还没送到云端，先等一下下～',
  SESSION_REQUIRED: '这次家长通行已经用掉了，请让爸爸妈妈再帮你验证一次。',
  R5_INVALID_SESSION_ID: '这次通行已经失效了，请重新打开一次。',
};

export function messageFor(reason) {
  return R5_MESSAGES[reason] || R5_MESSAGES.R5_GATEWAY_ERROR;
}

export class R5Error extends Error {
  constructor(code, status, payload) {
    super(code || 'R5_ERROR');
    this.code = code || 'R5_ERROR';
    this.status = status;
    this.payload = payload;
  }
}

export function createR5Gate(options = {}) {
  const base = String(options.base || R5_DEFAULT_BASE).replace(/\/$/, '');
  const familyId = options.familyId || R5_DEFAULT_FAMILY;
  const device = options.device || '';
  const fetchImpl = options.fetch || globalThis.fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs || 15000;
  // 服务端会话标识：只在内存里，不进 localStorage / sessionStorage / URL。
  // 刷新或换标签页就拿不到它，家长免学习会话因此只能被开一次。
  // 例外：同一次合法游戏会话内部的跨页导航由旧页在卸载前通过一次性 handoff 交给新页
  // （sessionStorage 仅承载这一次服务端随机 sid，新页读取后立刻删除；服务端校验后轮换）。
  let sessionId = '';
  if (options.resumeSessionId && SID_RE.test(String(options.resumeSessionId))) {
    sessionId = String(options.resumeSessionId);
  }

  async function post(path, body, expectedApi = 'r5_status') {
    if (!device) throw new R5Error('R5_DEVICE_REQUIRED', 0, null);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res, text;
    try {
      res = await fetchImpl(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-r5-device': device },
        body: JSON.stringify({
          family_id: familyId,
          ...body,
          ...(sessionId ? { session_id: sessionId } : {}),
        }),
        signal: ctrl.signal,
        keepalive: body.action === 'stop',
      });
      text = await res.text();
    } catch (e) {
      const aborted = e && (e.name === 'AbortError' || /aborted/i.test(String(e.message)));
      throw new R5Error(aborted ? 'R5_TIMEOUT' : 'R5_NETWORK', 0, String(e && e.message));
    } finally {
      clearTimeout(timer);
    }
    let json = null;
    try { json = JSON.parse(text); } catch { /* keep null */ }
    if (!json) throw new R5Error('R5_BAD_RESPONSE', res.status, text);
    if (json.error) throw new R5Error(json.error, res.status, json);
    // 服务端返回体必须带 api 标记，避免把代理错误页当成合法状态
    if (json.api !== expectedApi || (expectedApi === 'r5_birthday' && !res.ok)) throw new R5Error('R5_BAD_RESPONSE', res.status, json);
    return json;
  }

  return {
    base, familyId, device,
    currentSessionId: () => sessionId,
    navigationHandoffTtlMs: NAV_HANDOFF_TTL_MS,
    armNavigationHandoff: track => armNavigationHandoff(sessionId, device, track),
    status: () => post('/v1/child/entry', {}),
    start: async () => {
      const st = await post('/v1/game/action', { action: 'start' });
      if (st && st.allowed === true && typeof st.session_id === 'string'
        && /^[a-f0-9]{32}$/.test(st.session_id)) {
        sessionId = st.session_id;
      } else if (st && st.allowed !== true) {
        sessionId = '';   // 服务端拒绝即作废，避免拿死标识反复续接
      }
      return st;
    },
    tick: () => post('/v1/game/action', { action: 'tick' }),
    /* reason：'navigate' = 换页/进后台被回收前离开（家长放行会话内允许限时续接）；
       'exit' = 显式退出 / 时间用完（服务端立刻失效，必须重新家长验证）。
       不带 reason 时服务端按 'exit' 处理，保持旧行为。 */
    stop: async (reason) => {
      const st = await post('/v1/game/action',
        reason ? { action: 'stop', reason } : { action: 'stop' });
      // 内部导航（navigate）在内存里保留 sid 供同文档 bfcache 恢复时一次性续接；
      // 显式退出/时间到/心跳失败（exit）立刻作废旧 sid。
      if (reason !== 'navigate') sessionId = '';
      return st;
    },
    claimBirthday: () => post('/v1/birthday/claim', {}, 'r5_birthday'),
    messageFor,
  };
}

/**
 * 计时会话：服务端下发心跳间隔、切后台暂停、回前台恢复、归零回调、退出停止。
 * 前端只展示 remaining_seconds；累计时间只由 DB 时钟在 tick/stop 时增加。
 */
export class R5Session {
  constructor(gate, handlers = {}) {
    this.gate = gate;
    this.onUpdate = handlers.onUpdate || (() => {});
    this.onEnded = handlers.onEnded || (() => {});
    this.onPaused = handlers.onPaused || (() => {});
    this.onError = handlers.onError || (() => {});
    this.heartbeatMs = (handlers.heartbeatSeconds || 10) * 1000;
    this.active = false;
    this.state = null;
    this._timer = null;
    this._pausedByVisibility = false;
    this._visBound = this._onVisibility.bind(this);
    this._listening = false;
    this._visibilityQueue = Promise.resolve();
    this._pendingStop = null;
    this._pendingStart = null;
    this._epoch = 0;
  }

  /** 服务端下发心跳间隔时采用（防止前端擅自改快改慢） */
  setHeartbeatSeconds(n) {
    const v = Number(n);
    if (Number.isFinite(v) && v >= 5 && v <= 60) {
      this.heartbeatMs = v * 1000;
      this._schedule();
    }
  }

  _emit(st) {
    this.state = st;
    this.onUpdate(st);
  }

  _listen() {
    if (this._listening || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this._visBound);
    this._listening = true;
  }

  _unlisten() {
    if (!this._listening || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this._visBound);
    this._listening = false;
  }

  _schedule() {
    clearInterval(this._timer);
    this._timer = null;
    if (!this.active) return;
    this._timer = setInterval(() => { this.beat(); }, this.heartbeatMs);
  }

  async begin() {
    if (this._pendingStop) await this._pendingStop;
    const epoch = ++this._epoch;
    const start = this.gate.start();
    this._pendingStart = start;
    let st;
    try { st = await start; }
    finally { if (this._pendingStart === start) this._pendingStart = null; }
    if (epoch !== this._epoch) return { ...st, active: false };
    if (st && Number(st.heartbeat_seconds) > 0) this.heartbeatMs = Number(st.heartbeat_seconds) * 1000;
    this._emit(st);
    if (st.allowed !== true || !(Number(st.remaining_seconds) > 0) || st.active !== true) {
      this.active = false;
      this._schedule();
      if (st.reason === 'TIME_LIMIT_REACHED') this.onEnded(st);
      return st;
    }
    this.active = true;
    this._pausedByVisibility = false;
    this._listen();
    this._schedule();
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      this._pausedByVisibility = true;
      return this.end('PAUSED');
    }
    return st;
  }

  async beat() {
    if (!this.active) return this.state;
    const epoch = this._epoch;
    try {
      const st = await this.gate.tick();
      if (epoch !== this._epoch || !this.active) return this.state;
      this._emit(st);
      if (!st.active || Number(st.remaining_seconds) <= 0 || !st.allowed) {
        await this.end('ENDED');
        this.onEnded(st);
      }
      return st;
    } catch (e) {
      this.onError(e);
      return this.state;
    }
  }

  async end(reason) {
    ++this._epoch;
    this.active = false;
    this._schedule();
    if (reason !== 'PAUSED') {
      this._pausedByVisibility = false;
      this._unlisten();
    }
    if (this._pendingStop) return this._pendingStop;
    const starting = this._pendingStart;
    if (!starting && this.state?.active === false) return this.state;
    /* 结束原因决定服务端是否保留「家长放行会话窗口」：
       pagehide / PAUSED（换页、进后台被系统回收）→ navigate，窗口限时保留；
       ENDED / END（时间用完、心跳失败、显式退出）→ exit，立刻失效。 */
    const stopReason = (reason === 'pagehide' || reason === 'PAUSED') ? 'navigate' : 'exit';
    this._pendingStop = Promise.resolve(starting).catch(() => {}).then(() => this.gate.stop(stopReason)).then(st => {
      this._emit(st);
      return st;
    }).catch(error => {
      this.onError(error);
      return this.state;
    }).finally(() => { this._pendingStop = null; });
    return this._pendingStop;
  }

  pauseForPageCache() {
    if (this.active || this._pendingStart) {
      this._pausedByVisibility = true;
      return this.end('PAUSED');
    }
  }

  _onVisibility() {
    if (typeof document === 'undefined') return;
    const hidden = document.visibilityState === 'hidden';
    this._visibilityQueue = this._visibilityQueue.then(async () => {
      if (hidden && this.active && !this._pausedByVisibility) {
        // 只停心跳，不调 stop：会话标识留在内存里，45 秒内回前台可原地续接；
        // 超过 45 秒服务端判会话失效，回来必须重新家长验证（不会长期免密）。
        this._pausedByVisibility = true;
        clearInterval(this._timer);
        this._timer = null;
        this.onPaused(this.state);
      } else if (!hidden && this._pausedByVisibility) {
        this._pausedByVisibility = false;
        const st = await this.begin();
        if (st.allowed !== true || st.active !== true || !(Number(st.remaining_seconds) > 0)) {
          this.onEnded(st);
        }
      }
    }).catch(error => this.onError(error));
    return this._visibilityQueue;
  }

  destroy() {
    ++this._epoch;
    this._pausedByVisibility = false;
    clearInterval(this._timer);
    this._timer = null;
    this.active = false;
    this._unlisten();
  }
}

/** Format server-canonical accuracy without trailing .0 for integer percentages. */
export function formatAccuracy(value) {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  return (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '')) + '%';
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
