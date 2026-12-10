/* ICE-V1 装饰模块
 * 巨型天然冰拱门（唯一核心地标之一）、悬垂冰锥、积雪松林、冰晶簇、路侧冰桩、雪堤。
 * 重复物件一律 InstancedMesh 且按材质分组（不做 firstMaterial 暴力合并）；
 * 全部由固定种子定位，和赛道样条共用弧长坐标。
 */
import * as THREE from 'three';
import { MARKS, clamp, fbm2, noise2, gauss, mulberry32, SEED, SUN_DIR as SUN_D } from './config.mjs';
import { beerLambert, transmittance } from './materials.mjs';

const C_ICE_WHITE = new THREE.Color(0xdcefff);
const C_DEEP = new THREE.Color('#123a52');
const C_LIT = new THREE.Color('#f6fdfd');
const C_SNOW = new THREE.Color('#ffffff');
const SUN_DIR = new THREE.Vector3(SUN_D.x, SUN_D.y, SUN_D.z).normalize();

/* ---------- 巨型天然冰拱门 ---------- */
export function buildIceArch(track, iceMat, tier) {
  const s0 = MARKS.arch;
  const f = track.frameAt(s0);
  const hw = track.halfWidthAt(s0);
  const span = hw + 7.2;         // 拱脚横向位置：落在冰壁体内，拱门像从壁里长出来
  const crown = 14.2;            // 拱顶中心高度（离路面净空 ≈ 9.5 m，车高约 2.5 m）
  const nTheta = 52, nRing = 14, depth = 7.2;
  const positions = [], thick = [], uvs = [], indices = [];
  const arcPoint = (th) => {
    const u = span * Math.sin(th);
    const y = crown * Math.cos(th) + 0.4 * Math.cos(th * 3.0);
    return { u, y };
  };
  for (let i = 0; i <= nTheta; i++) {
    const th = -Math.PI / 2 + Math.PI * i / nTheta;
    const { u, y } = arcPoint(th);
    /* 拱体半径：沿弧长起伏（天然冰拱不是等粗圆管） */
    const rr = 4.55 + 0.85 * fbm2(th * 2.2, 1.7, 3, 611) + 0.35 * Math.sin(th * 7.0);
    /* 弧的外法线（在 lateral/up 平面内） */
    const du = Math.cos(th) * span, dy = -Math.sin(th) * crown;
    const dl = Math.hypot(du, dy) || 1;
    const nu = du / dl, ny = dy / dl;
    for (let j = 0; j < nRing; j++) {
      const ph = j / nRing * Math.PI * 2;
      const rad = (rr + 0.42 * fbm2(th * 3.1, ph * 1.4, 2, 617 + j)) * (1 + 0.06 * Math.cos(ph));
      const lx = u + nu * Math.cos(ph) * rad;
      const ly = y + ny * Math.cos(ph) * rad;
      const lz = Math.sin(ph) * rad * (depth / 5.6);
      const wy = track.surfaceY(s0, 0) + ly;
      positions.push(f.pos.x + f.lat.x * lx + f.tan.x * lz, wy, f.pos.z + f.lat.z * lx + f.tan.z * lz);
      uvs.push(i / nTheta * 4, j / nRing);
      const tnoise = 0.5 + 0.5 * fbm2(th * 2.0, ph, 3, 631);
      thick.push(0.6 + 2.6 * (0.5 + 0.5 * Math.cos(ph)) * (0.7 + 0.6 * tnoise));
    }
  }
  for (let i = 0; i < nTheta; i++) {
    for (let j = 0; j < nRing; j++) {
      const a = i * nRing + j, b = i * nRing + (j + 1) % nRing;
      const c = (i + 1) * nRing + j, d = (i + 1) * nRing + (j + 1) % nRing;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, posA = geo.attributes.position;
  const colors = new Float32Array(posA.count * 3);
  const tmp = new THREE.Color();
  for (let k = 0; k < posA.count; k++) {
    const n = new THREE.Vector3(nrm.getX(k), nrm.getY(k), nrm.getZ(k)).normalize();
    const L = clamp(n.dot(SUN_DIR), 0, 1);
    transmittance(thick[k], undefined, tmp);
    tmp.multiply(C_DEEP.clone().lerp(C_LIT, Math.pow(L, 0.85)));
    const snow = clamp(smoothstepN(0.55, 0.9, n.y) * (0.6 + 0.5 * fbm2(posA.getX(k) * 0.2, posA.getZ(k) * 0.2, 2, 641)), 0, 1);
    tmp.lerp(C_SNOW, snow * 0.9);
    colors[k * 3] = tmp.r; colors[k * 3 + 1] = tmp.g; colors[k * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const arch = new THREE.Mesh(geo, iceMat);
  arch.castShadow = tier.shadow; arch.receiveShadow = tier.shadow;
  arch.name = 'ice-arch';
  const group = new THREE.Group(); group.name = 'ice-arch-group'; group.add(arch);

  /* 拱下悬垂冰锥（实例化，一次 draw） */
  const icicleGeo = new THREE.ConeGeometry(0.24, 1.0, 6, 1);
  icicleGeo.rotateX(Math.PI);          // 尖端朝下
  icicleGeo.translate(0, -0.5, 0);     // 基部在 y=0，向下延伸 1 单位
  const nIc = 18;
  const icMat = new THREE.MeshPhysicalMaterial({ color: 0xd8f2ff, roughness: 0.12, metalness: 0, ior: 1.31, envMap: iceMat.envMap, envMapIntensity: 1.2, clearcoat: 0.8 });
  const icicles = new THREE.InstancedMesh(icicleGeo, icMat, nIc);
  const d = new THREE.Object3D(); const rnd = mulberry32(SEED + 3);
  for (let i = 0; i < nIc; i++) {
    const th = -1.05 + 2.1 * (i + 0.5) / nIc + (rnd() - 0.5) * 0.05;
    const { u, y } = arcPoint(th);
    const rr = 4.05 + 0.75 * fbm2(th * 2.2, 1.7, 3, 611);
    const lx = u * 0.97, ly = y - rr * 1.02;          // 贴住拱腹下缘，不留缝
    const lz = (rnd() - 0.5) * depth * 0.30;
    d.position.set(f.pos.x + f.lat.x * lx + f.tan.x * lz,
                   track.surfaceY(s0, 0) + ly,
                   f.pos.z + f.lat.z * lx + f.tan.z * lz);
    const sc = 0.30 + rnd() * 0.75;                    // 真实冰锥：0.45–1.6 m
    d.scale.set(0.5 + rnd() * 0.5, sc, 0.5 + rnd() * 0.5);
    d.rotation.set(0, rnd() * 6.28, 0);
    d.updateMatrix(); icicles.setMatrixAt(i, d.matrix);
  }
  icicles.castShadow = false;
  group.add(icicles);
  group.userData.meta = { s: s0, span, crown, clearance: crown - 4.55 - 0.6 };
  return group;
}
function smoothstepN(a, b, x) { const t = clamp((x - a) / (b - a || 1e-6), 0, 1); return t * t * (3 - 2 * t); }

/* ---------- 积雪松林（实例化，按材质分组） ---------- */
export function buildPines(track, tier, { barkMat, needleMat, snowMat }) {
  const n = tier.pines;
  const rnd = mulberry32(SEED + 17);
  const place = [];
  for (let i = 0; i < n; i++) {
    const s = 8 + (track.length - 26) * (i + 0.5) / n + (rnd() - 0.5) * 5;
    const side = rnd() > 0.5 ? 1 : -1;
    const foot = (track.halfWidthAt(s) + 4.6);
    const lateral = side * (foot + 2.5 + rnd() * 10);
    const f = track.frameAt(s);
    const y = track.surfaceY(s, 0) - 0.1 + 0.4 * rnd();
    place.push({
      pos: new THREE.Vector3(f.pos.x + f.lat.x * lateral, y, f.pos.z + f.lat.z * lateral),
      h: 5.2 + rnd() * 5.0, rot: rnd() * 6.283, lean: (rnd() - 0.5) * 0.09,
    });
  }
  const group = new THREE.Group(); group.name = 'pines';
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.30, 1, 6, 1);
  trunkGeo.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, barkMat, n);
  const tierGeos = [
    new THREE.ConeGeometry(1.0, 1, 8, 1),
  ];
  const foliage = [];
  for (let t = 0; t < 3; t++) {
    const g = new THREE.ConeGeometry(1, 1, 9, 1);
    g.translate(0, 0.5, 0);
    foliage.push(new THREE.InstancedMesh(g, needleMat, n));
  }
  const snowCaps = [];
  for (let t = 0; t < 2; t++) snowCaps.push(new THREE.InstancedMesh(tierGeos[0].clone(), snowMat, n));
  const dummy = new THREE.Object3D();
  const tiers = [[0.42, 1.55, 1.2], [0.62, 1.30, 0.95], [0.80, 1.05, 0.66]];  // [起点高度比例, 半径, 高度比例]
  for (let i = 0; i < n; i++) {
    const p = place[i];
    dummy.position.copy(p.pos);
    dummy.rotation.set(p.lean, p.rot, p.lean * 0.6);
    dummy.scale.set(1, p.h, 1);
    dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
    for (let t = 0; t < 3; t++) {
      const [y0, rad, hh] = tiers[t];
      dummy.position.set(p.pos.x, p.pos.y + p.h * y0, p.pos.z);
      dummy.rotation.set(p.lean, p.rot, p.lean * 0.6);
      dummy.scale.set(rad * (0.9 + 0.2 * Math.sin(p.rot * 3)), p.h * hh, rad * (0.9 + 0.2 * Math.cos(p.rot * 2)));
      dummy.updateMatrix(); foliage[t].setMatrixAt(i, dummy.matrix);
      if (t < 2) {
        /* 积雪层：比针叶略大、略薄，只在层顶——真实厚度柔边 */
        dummy.position.set(p.pos.x, p.pos.y + p.h * (y0 + hh * 0.62), p.pos.z);
        dummy.scale.set(rad * 1.02, p.h * hh * 0.34, rad * 1.02);
        dummy.updateMatrix(); snowCaps[t].setMatrixAt(i, dummy.matrix);
      }
    }
  }
  for (const m of [trunks, ...foliage, ...snowCaps]) { m.castShadow = tier.shadow; m.receiveShadow = false; group.add(m); }
  return group;
}

/* ---------- 冰晶簇（实例化 + 局部辉光精灵，仅重点冰晶） ---------- */
export function buildCrystals(track, tier, crystalMat, glowTex) {
  const n = tier.crystals;
  const rnd = mulberry32(SEED + 29);
  const geo = new THREE.OctahedronGeometry(1, 0);
  const inst = new THREE.InstancedMesh(geo, crystalMat, n);
  const d = new THREE.Object3D();
  const group = new THREE.Group(); group.name = 'crystals';
  const glowMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xfff4d6, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < n; i++) {
    const s = 18 + (track.length - 40) * (i + 0.35) / n + (rnd() - 0.5) * 6;
    const side = i % 2 ? 1 : -1;
    const lateral = side * (track.halfWidthAt(s) + 1.7 + rnd() * 1.6);
    const f = track.frameAt(s);
    const y = track.surfaceY(s, lateral) + 0.35 + rnd() * 0.7;
    d.position.set(f.pos.x + f.lat.x * lateral, y, f.pos.z + f.lat.z * lateral);
    const sc = 0.22 + rnd() * 0.5;
    d.scale.set(sc * (0.8 + rnd() * 0.5), sc * (1.6 + rnd() * 1.2), sc * (0.8 + rnd() * 0.5));
    d.rotation.set((rnd() - 0.5) * 0.5, rnd() * 6.28, (rnd() - 0.5) * 0.5);
    d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
    if (tier.glow && i % 3 === 0) {
      const sp = new THREE.Sprite(glowMat.clone());
      sp.position.copy(d.position); sp.scale.setScalar(1.6 + rnd() * 1.4);
      sp.material.opacity = 0.20 + rnd() * 0.16;
      group.add(sp);
    }
  }
  inst.castShadow = false;
  group.add(inst);
  return group;
}

/* ---------- 路侧冰桩（边界可辨）+ 雪堤 ---------- */
export function buildEdgePosts(track, tier, mat) {
  const step = 7.5;
  const count = Math.floor(track.length / step) * 2;
  const geo = new THREE.CylinderGeometry(0.16, 0.22, 1.15, 6, 1);
  geo.translate(0, 0.575, 0);
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const d = new THREE.Object3D();
  let k = 0;
  for (let s = 6; s < track.length - 4 && k < count; s += step) {
    const hw = track.halfWidthAt(s);
    for (const side of [-1, 1]) {
      if (k >= count) break;
      const lateral = side * (hw + 0.35);
      const f = track.frameAt(s);
      const y = track.surfaceY(s, lateral) + 0.05;
      d.position.set(f.pos.x + f.lat.x * lateral, y, f.pos.z + f.lat.z * lateral);
      d.rotation.set(0, Math.atan2(f.tan.x, f.tan.z), 0);
      d.scale.set(1, 1, 1); d.updateMatrix(); inst.setMatrixAt(k++, d.matrix);
    }
  }
  inst.count = k;
  inst.castShadow = false; inst.receiveShadow = false;
  inst.name = 'edge-posts';
  return inst;
}

/* 雪堤：路肩外侧 0.35 m 高的雪坡（视觉边界；碰撞仍是 driveHalfWidthAt） */
export function buildBerms(track, tier, snowMat) {
  const segs = Math.floor(tier.roadSeg * 0.75);
  const positions = [], colors = [], indices = [];
  const white = new THREE.Color('#ffffff'), shade = new THREE.Color('#c9dcea');
  const lanes = [[1, 0.0], [1, 0.75], [1, 1.5], [1, 2.4]];
  let vi = 0;
  for (const side of [-1, 1]) {
    const start = vi;
    for (let i = 0; i <= segs; i++) {
      const s = track.length * i / segs;
      const f = track.frameAt(s), hw = track.halfWidthAt(s);
      for (let j = 0; j < lanes.length; j++) {
        const off = lanes[j][1];
        const lateral = side * (hw + off);
        const prof = [0.06, 0.26, 0.34, 0.10][j];        // 平滑雪坡剖面（不是阶梯）
        const y = track.surfaceY(s, lateral * 0.98) + prof + 0.05 * fbm2(s * 0.4, off, 2, 701);
        positions.push(f.pos.x + f.lat.x * lateral, y, f.pos.z + f.lat.z * lateral);
        const c = white.clone().lerp(shade, (j === 2 ? 0.18 : 0.5) + 0.12 * fbm2(s * 0.2, j, 2, 707));
        colors.push(c.r, c.g, c.b);
        vi++;
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < lanes.length - 1; j++) {
        const a = start + i * lanes.length + j, b = a + 1, c = a + lanes.length, d = c + 1;
        if (side > 0) indices.push(a, b, c, b, d, c); else indices.push(a, c, b, b, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, snowMat);
  mesh.receiveShadow = tier.shadow;
  mesh.name = 'snow-berms';
  return mesh;
}

/* ---------- 岩石与雪丘（低多边形，实例化） ---------- */
export function buildRocks(track, tier, rockMat, snowMat) {
  const n = Math.max(8, Math.round(tier.pines * 0.6));
  const rnd = mulberry32(SEED + 41);
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const pos = rockGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 0.78 + 0.42 * fbm2(x * 1.7, z * 1.7, 2, 811);
    pos.setXYZ(i, x * k, y * k * 0.8, z * k);
  }
  rockGeo.computeVertexNormals();
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, n);
  const caps = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), snowMat, n);
  const d = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const s = 14 + (track.length - 30) * (i + 0.5) / n;
    const side = i % 2 ? 1 : -1;
    const lateral = side * (track.halfWidthAt(s) + 6 + rnd() * 9);
    const f = track.frameAt(s);
    const y = track.surfaceY(s, 0);
    const sc = 1.1 + rnd() * 2.6;
    d.position.set(f.pos.x + f.lat.x * lateral, y + sc * 0.25, f.pos.z + f.lat.z * lateral);
    d.rotation.set(rnd() * 0.3, rnd() * 6.28, rnd() * 0.3);
    d.scale.set(sc, sc * 0.8, sc * 1.1); d.updateMatrix(); rocks.setMatrixAt(i, d.matrix);
    d.position.y += sc * 0.58; d.scale.set(sc * 0.86, sc * 0.42, sc * 0.9); d.updateMatrix(); caps.setMatrixAt(i, d.matrix);
  }
  rocks.castShadow = tier.shadow; caps.castShadow = tier.shadow;
  const g = new THREE.Group(); g.name = 'rocks'; g.add(rocks); g.add(caps);
  return g;
}
