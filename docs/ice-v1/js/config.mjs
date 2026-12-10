/* ICE-V1 / AGO-WB-REAL-002 —— 配置、确定性噪声与性能分档
 * 严格单一种子（SEED）驱动全部程序化几何/装饰，保证同一候选可复现同一画面。
 * 三档（流畅/均衡/电影）只影响分辨率、阴影、细分与实例数量，不影响赛道与地标布局。
 */
export const ICE_V1 = 'WB-REAL-002-ICE-V1';
export const SEED = 20261210;

/* ---------- 确定性随机 / 噪声（无外部依赖） ---------- */
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(ix, iy, seed = SEED) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
export function noise2(x, y, seed = SEED) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fade(fx), v = fade(fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
export function fbm2(x, y, oct = 4, seed = SEED) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += amp * (noise2(x * f, y * f, seed + i * 131) * 2 - 1); f *= 2.03; amp *= 0.5; }
  return s;
}
/* 域扭曲：用来做冰体的挤压褶皱/裂隙，避免规则蜂窝或满屏黑线 */
export function warp2(x, y, seed = SEED) {
  const wx = fbm2(x * 0.35, y * 0.35, 3, seed + 11);
  const wy = fbm2(x * 0.35 + 5.2, y * 0.35 - 3.7, 3, seed + 17);
  return [x + wx * 2.4, y + wy * 2.4];
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a || 1e-6), 0, 1); return t * t * (3 - 2 * t); };
export const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
export const gauss = (x, c, w) => Math.exp(-((x - c) * (x - c)) / (2 * w * w));

/* ---------- 性能分档（主管 ICE-V1 §6：DPR 1/1.5/2，阴影 1024/1024-2048/2048） ---------- */
export const TIERS = {
  low:  { key: 'low',  dpr: 1.0, shadow: false, shadowSize: 1024, wallS: 150, wallV: 22, roadSeg: 150,
          snowField: 56, powder: 200, pines: 22, crystals: 8,  trail: 36, glow: false, transmission: false, antialias: false },
  mid:  { key: 'mid',  dpr: 1.5, shadow: true,  shadowSize: 1024, wallS: 300, wallV: 40, roadSeg: 260,
          snowField: 74, powder: 380, pines: 34, crystals: 16, trail: 60, glow: true,  transmission: false, antialias: true },
  high: { key: 'high', dpr: 2.0, shadow: true,  shadowSize: 2048, wallS: 340, wallV: 50, roadSeg: 300,
          snowField: 96, powder: 560, pines: 46, crystals: 24, trail: 84, glow: true,  transmission: true,  antialias: true },
};
export function pickTier(q, w, h, ua) {
  const asked = (q.get('tier') || '').toLowerCase();
  if (TIERS[asked]) return TIERS[asked];
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua || '') || Math.min(w, h) < 820;
  const mem = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 4;
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  if (mobile && (mem <= 2 || cores <= 4)) return TIERS.low;
  if (mobile) return TIERS.mid;
  return mem <= 4 ? TIERS.mid : TIERS.high;
}

/* ---------- A 区赛道控制点（世界坐标，z 递减；全长约 245 m） ----------
 * 开阔入口 → 真实 S 弯 → 一线天 → 冰拱门 → 弯道 → 融水潭 → 出口
 * B/C/D 区只做规划，不在首轮扩建（见 evidence/ICE-V1-PLAN.md）。 */
export const CTRL_POINTS = [
  [0, 0.00, 46],
  [0, 0.15, 8],
  [-10, 1.00, -36],
  [-5, 1.90, -72],
  [11, 1.55, -108],
  [7, 0.95, -140],
  [-7, 1.45, -176],
  [-3, 0.55, -193],
];

/* 关键里程（米，沿弧长）：入口/一线天/冰拱门/融水潭/出口 */
export const MARKS = { entrance: 12, slit: 96, arch: 132, pool: 176, exit: 232 };

/* 主太阳：高度 34°（ICE-V1 §1 建议 25–40°）、方位 -48°（左后侧掠射，冰壁受光/暗部分明） */
export const SUN_ELEVATION = 34 * Math.PI / 180;
export const SUN_AZIMUTH = -48 * Math.PI / 180;
export const SUN_DIR = {
  x: Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH),
  y: Math.sin(SUN_ELEVATION),
  z: Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
};
