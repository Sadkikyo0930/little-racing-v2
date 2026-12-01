/**
 * AGO-WB-REAL-002 / P1 — 冰雪大冒险赛道核心规则（隔离原型，非生产）
 *
 * 设计约束（Issue30 P1）：
 * - 原创赛道：雪山 / 冰湖 / 冰晶隧道；不复制原作者社会车辆机制。
 * - 机制：滚动雪球、冰面低抓地、预警后冰锥、撞雪人奖励。
 * - 分圈变化：正常 → 暴风雪 → 冰川道路变化。
 * - 保证可通行、提前预警、短暂减速而非严重惩罚、奖励防重复刷取。
 * - 兼顾手机性能；复用已有引擎/资产（本模块为纯逻辑，渲染层另见 ice-lab.html）。
 *
 * 本模块无 DOM / 无网络 / 无生产写入，可在 Node 下直接测试。
 */

export const SECTIONS = Object.freeze(['snowMountain', 'iceLake', 'crystalTunnel']);
export const LAP_PHASES = Object.freeze(['normal', 'blizzard', 'glacier']);
export const LAPS = 3;

/** 圈相位：第 1 圈正常、第 2 圈暴风雪、第 3 圈冰川道路变化 */
export function lapPhase(lap) {
  return LAP_PHASES[Math.min(Math.max(lap, 0), LAP_PHASES.length - 1)];
}

/** 各路段基础抓地；冰湖低抓地，暴风雪/冰川相位进一步但有限降低 */
const BASE_GRIP = Object.freeze({ snowMountain: 0.82, iceLake: 0.46, crystalTunnel: 0.7 });
const PHASE_GRIP = Object.freeze({ normal: 1, blizzard: 0.86, glacier: 0.9 });
export const MIN_GRIP = 0.34; // 下限：保证可通行，永不归零

export function gripAt(section, lap) {
  const g = (BASE_GRIP[section] ?? 0.8) * PHASE_GRIP[lapPhase(lap)];
  return Math.max(MIN_GRIP, Math.min(1, g));
}

/** 暴风雪相位提前预警秒数（>= 2s，保证玩家有反应时间） */
export const BLIZZARD_WARNING_S = 2.5;
export function blizzardWarning(phase, elapsedInLap) {
  if (phase !== 'blizzard') return null;
  const remaining = BLIZZARD_WARNING_S - elapsedInLap;
  return remaining > 0 ? { active: true, remaining } : { active: false, remaining: 0 };
}

/**
 * 冰锥：预警 -> 落下 -> 短暂减速。
 * 状态：idle -> warning(t>=WARN) -> active(t>=WARN+DROP) -> cooldown -> idle
 * 命中只施加【短暂减速 0.8s 且最低保留 62% 速度】，不停车、不死、不丢进度。
 */
export const CONE_WARN = 1.6;
export const CONE_DROP = 0.45;
export const CONE_COOLDOWN = 4;
export const HIT_SLOW_TIME = 0.8;
export const HIT_SPEED_FLOOR = 0.62;

export function coneState(elapsed, cycleStart = 0) {
  const t = (elapsed - cycleStart) % (CONE_WARN + CONE_DROP + CONE_COOLDOWN);
  if (t < CONE_WARN) return { phase: 'warning', remaining: CONE_WARN - t };
  if (t < CONE_WARN + CONE_DROP) return { phase: 'active', remaining: CONE_WARN + CONE_DROP - t };
  return { phase: 'cooldown', remaining: CONE_WARN + CONE_DROP + CONE_COOLDOWN - t };
}

export function applyConeHit(speed, slowTimer = 0) {
  const keep = Math.max(HIT_SPEED_FLOOR, 1 - 0.28);
  return { speed: speed * keep, slowTimer: Math.max(slowTimer, HIT_SLOW_TIME) };
}

/** 滚动雪球：沿赛道横向来回滚动，撞到只短暂减速（复用 cone 的温和惩罚） */
export function snowballX(elapsed, phase, trackHalfWidth = 6) {
  const speed = phase === 'blizzard' ? 1.4 : 1;
  return Math.sin(elapsed * speed) * trackHalfWidth * 0.72;
}

/**
 * 撞雪人奖励 + 防重复刷取：
 * 每个雪人有稳定 id；奖励以 (lap, snowmanId) 为幂等键，同一圈只发一次。
 * 跨圈可再得（分圈机制），但同圈掉头反复撞不再发。
 */
export function createRewardBook() {
  const claimed = new Set();
  return {
    key(lap, snowmanId) { return `${lap}:${snowmanId}`; },
    tryClaim(lap, snowmanId) {
      const k = this.key(lap, snowmanId);
      if (claimed.has(k)) return { granted: false, reason: 'ALREADY_CLAIMED' };
      claimed.add(k);
      return { granted: true, key: k };
    },
    has(lap, snowmanId) { return claimed.has(this.key(lap, snowmanId)); },
    size() { return claimed.size; },
  };
}

/** 圈进度：越过终点线才 +1，倒退不减圈（防刷圈） */
export function createLapTracker(total = LAPS) {
  let lap = 0, maxReached = 0, finished = false;
  return {
    get lap() { return lap; },
    get phase() { return lapPhase(lap); },
    get finished() { return finished; },
    crossLine() {
      if (finished) return { lap, finished: true, changed: false };
      const next = lap + 1;
      maxReached = Math.max(maxReached, next);
      lap = next;
      if (lap >= total) { finished = true; lap = total; }
      return { lap, phase: lapPhase(lap), finished, changed: true };
    },
    maxReached() { return maxReached; },
  };
}

/** 手机性能档位：像素比上限、粒子数、纹理尺寸（沿用现有 explore-v07 约定） */
export function qualityTier({ mobile = false, cores = 4, dpr = 1 } = {}) {
  if (mobile && cores <= 4) return { tier: 'low', maxPixelRatio: 1.25, particles: 90, texSize: 256 };
  if (mobile) return { tier: 'mid', maxPixelRatio: 1.5, particles: 130, texSize: 256 };
  return { tier: 'high', maxPixelRatio: 2, particles: 180, texSize: 512 };
}
