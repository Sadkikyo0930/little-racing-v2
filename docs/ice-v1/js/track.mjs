/* ICE-V1 赛道模块
 * 单一三维样条中心线驱动：路面、护栏/雪堤、地形高度、碰撞边界、装饰定位、车辆接地高度
 * 全部共用同一份弧长采样数据 → 渲染、轮胎接地、碰撞不可能互相错位（ICE-V1 §3）。
 */
import * as THREE from 'three';
import { CTRL_POINTS, MARKS, clamp, lerp, smoothstep, gauss, fbm2, noise2 } from './config.mjs';

export class Track {
  constructor() {
    const pts = CTRL_POINTS.map(p => new THREE.Vector3(p[0], p[1], p[2]));
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    this.curve.arcLengthDivisions = 2400;
    this.length = this.curve.getLength();
    this.N = 720;
    this.pts = [];
    this.tan = [];
    this.lat = [];
    this.sArr = [];
    const up = new THREE.Vector3(0, 1, 0);
    const raw = this.curve.getSpacedPoints(this.N);
    for (let i = 0; i <= this.N; i++) {
      const p = raw[i].clone();
      const q = raw[Math.min(this.N, i + 1)], o = raw[Math.max(0, i - 1)];
      const t = new THREE.Vector3(q.x - o.x, 0, q.z - o.z).normalize();
      const l = new THREE.Vector3().crossVectors(up, t).normalize(); // 指向行进方向右侧
      this.pts.push(p); this.tan.push(t); this.lat.push(l);
      this.sArr.push(this.length * i / this.N);
    }
    this.hwMax = 7;
  }

  /* 弧长 s 上的插值帧（位置/切线/横向），供车辆、镜头、装饰使用 */
  frameAt(s, out) {
    const sClamped = clamp(s, 0, this.length);
    const f = sClamped / this.length * this.N;
    const i = clamp(Math.floor(f), 0, this.N - 1), t = f - i;
    const p = new THREE.Vector3().copy(this.pts[i]).lerp(this.pts[i + 1], t);
    const tan = new THREE.Vector3().copy(this.tan[i]).lerp(this.tan[i + 1], t).normalize();
    const lat = new THREE.Vector3().copy(this.lat[i]).lerp(this.lat[i + 1], t).normalize();
    if (out) { out.pos.copy(p); out.tan.copy(tan); out.lat.copy(lat); return out; }
    return { pos: p, tan, lat };
  }

  /* 路宽 10–14 m（**总宽**，即半宽 5–7 m）：入口最宽，一线天最窄，冰拱门处略放开 */
  halfWidthAt(s) {
    let w = 6.0;
    w += 1.0 * (1 - smoothstep(0, 55, s));
    w -= 1.0 * gauss(s, MARKS.slit, 13);
    w += 0.7 * gauss(s, MARKS.arch, 15);
    return clamp(w, 5.0, 7.0);
  }

  /* 冰壁高度 20–45 m：入口开阔低矮，一线天最高 */
  wallHeightAt(s) {
    let h = 19 + 8 * smoothstep(26, 92, s);           // 入口略低 → 中段高耸（20–27 m）
    h += 13 * gauss(s, MARKS.slit, 17);               // 一线天最高（约 40 m）
    h += 3.0 * gauss(s, MARKS.arch, 24);
    h -= 9 * smoothstep(MARKS.exit - 34, this.length, s);
    return clamp(h, 18, 45);
  }

  /* 冰壁顶部相对壁脚的横向偏移：正=外扩（见天），负=内收（一线天压顶） */
  wallTopAt(s, side) {
    const slit = gauss(s, MARKS.slit, 20);
    /* 陡壁：横向只允许小幅变化（≤ 高度 * 0.35），否则会退化成「幕布/浪头」 */
    let top = 2.4 - 13.0 * slit;                       // 基本竖直（略外扩）→ 一线天内收压顶
    top += 1.6 * gauss(s, MARKS.arch + 8, 26);
    top += 1.1 * Math.sin(s * 0.021 + (side > 0 ? 0.6 : 2.4));
    return top;
  }

  /* 弯道横倾（可适度）：由曲率符号与大小决定，最大约 2.4° */
  bankAt(s) {
    const ds = 3.0;
    const a = this.frameAt(clamp(s - ds, 0, this.length)).tan;
    const b = this.frameAt(clamp(s + ds, 0, this.length)).tan;
    const cross = a.x * b.z - a.z * b.x;
    const curv = Math.asin(clamp(cross, -1, 1)) / (2 * ds);
    return clamp(curv * 7.0, -0.045, 0.045);
  }

  /* 路面/雪面的接地高度：同一函数供渲染与物理使用，禁止两套高度 */
  surfaceY(s, lateral) {
    const f = this.frameAt(s);
    const bank = this.bankAt(s);
    const hw = this.halfWidthAt(s);
    const crown = 0.06 * (1 - Math.min(1, Math.abs(lateral) / Math.max(0.001, hw)) ** 2); // 路拱
    return f.pos.y + Math.sin(bank) * clamp(lateral, -hw, hw) + crown;
  }

  /* 世界坐标 → (s, 横向偏移)。cachedIdx 用于逐帧行走，避免全局搜索 */
  query(x, z, hint = -1) {
    let best = -1, bestD = Infinity;
    const from = hint >= 0 ? Math.max(0, hint - 90) : 0;
    const to = hint >= 0 ? Math.min(this.N, hint + 90) : this.N;
    for (let i = from; i <= to; i++) {
      const p = this.pts[i];
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (hint >= 0 && (best === from || best === to)) {         // 走到窗口边缘 → 退化为全局
      for (let i = 0; i <= this.N; i++) {
        const p = this.pts[i];
        const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    const p = this.pts[best], t = this.tan[best], l = this.lat[best];
    const dx = x - p.x, dz = z - p.z;
    const along = dx * t.x + dz * t.z;
    const lateral = dx * l.x + dz * l.z;
    const s = clamp(this.sArr[best] + along, 0, this.length);
    return { s, lateral, idx: best, dist2: bestD };
  }

  /* ---------- 路面缎带 + 亮边线 + 雪堤（渲染） ---------- */
  buildRoad(tier) {
    const segs = tier.roadSeg;
    const cols = 8;                    // 横向细分（含路拱与横倾）
    const rnd = (i, j) => fbm2(i * 0.07, j * 0.05, 3);
    const positions = [], uvs = [], colors = [], indices = [];
    const deep = new THREE.Color('#10344d'), light = new THREE.Color('#4a83a8'), tint = new THREE.Color('#b9d9ec');
    for (let i = 0; i <= segs; i++) {
      const s = this.length * i / segs;
      const f = this.frameAt(s);
      const hw = this.halfWidthAt(s), bank = this.bankAt(s);
      for (let j = 0; j <= cols; j++) {
        const u = j / cols, lateral = (u * 2 - 1) * hw;
        const y = this.surfaceY(s, lateral);
        positions.push(f.pos.x + f.lat.x * lateral, y, f.pos.z + f.lat.z * lateral);
        uvs.push(u, s / 9);
        /* 冰面颜色：中间压暗一点、靠边偏亮（沿车辙的抛光带），并叠低频斑驳 */
        const m = 0.5 + 0.5 * Math.sin(s * 0.33 + lateral * 0.22) * 0.35 + rnd(i, j) * 0.25;
        const c = light.clone().lerp(tint, clamp(m, 0, 1) * 0.6);
        c.lerp(deep, 0.24 + 0.40 * (1 - Math.abs(u * 2 - 1)) ** 1.7);
        /* 两条车辙抛光带（±1.15 m）：更暗更光亮，读得出「有人开过的冰面」 */
        const band = Math.exp(-(((Math.abs(lateral) - 1.15) / 0.6) ** 2));
        c.multiplyScalar(1 - 0.20 * band);
        colors.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < cols; j++) {
        const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /* 冰面亮边线：贴地 2 cm 的窄条，让弯道边界在纯白雪面上明确可辨（不参与碰撞） */
  buildEdgeLines(tier) {
    const segs = Math.max(120, Math.floor(tier.roadSeg * 0.8));
    const positions = [], indices = [];
    let vi = 0;
    for (const side of [-1, 1]) {
      const start = vi;
      for (let i = 0; i <= segs; i++) {
        const s = this.length * i / segs;
        const f = this.frameAt(s), hw = this.halfWidthAt(s);
        for (const inner of [0.30, 0.92]) {
          const lateral = side * (hw - inner);
          positions.push(f.pos.x + f.lat.x * lateral, this.surfaceY(s, lateral) + 0.022, f.pos.z + f.lat.z * lateral);
          vi++;
        }
      }
      for (let i = 0; i < segs; i++) {
        const a = start + i * 2, b = a + 1, c = a + 2, d = a + 3;
        if (side > 0) indices.push(a, b, c, b, d, c); else indices.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    return g;
  }

  /* 只在公路两侧的碰撞/接地边界上使用：真实可行驶半宽（车身半宽 1.26 m 时仍不越路缘） */
  driveHalfWidthAt(s) { return this.halfWidthAt(s) - 1.0; }

  /* 关键地标里程（供装饰/证据定位） */
  markS(name) { return MARKS[name] != null ? MARKS[name] : 0; }
}

/* 沿样条切线的侧向量（世界 xz），用于摆放路侧物件 */
export function sidePoint(track, s, lateral, outY) {
  const f = track.frameAt(s);
  const y = track.surfaceY(s, lateral);
  if (outY != null) outY.y = y;
  return new THREE.Vector3(f.pos.x + f.lat.x * lateral, y, f.pos.z + f.lat.z * lateral);
}

export { MARKS, clamp, lerp, smoothstep, gauss, noise2 };
