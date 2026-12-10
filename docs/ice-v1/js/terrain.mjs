/* ICE-V1 地形模块
 * 冰壁不是 Box/Cone 堆砌：沿样条采样底部轮廓，多高度不规则截面、多尺度噪声、倾斜断层、
 * 挤压褶皱、纵裂冰脊、侵蚀凹面，全部由固定种子驱动；雪帽按法线朝向/高度/凹度分布。
 * 渲染高度、轮胎接地与碰撞共用 Track.surfaceY / driveHalfWidthAt 的同一份数据。
 */
import * as THREE from 'three';
import { clamp, lerp, smoothstep, fbm2, noise2, warp2, gauss, SUN_DIR as SUN_D } from './config.mjs';
import { beerLambert, transmittance } from './materials.mjs';

const SUN_DIR = new THREE.Vector3(SUN_D.x, SUN_D.y, SUN_D.z).normalize();
const C_DEEP = new THREE.Color('#0a3f6e');    // 暗部深青蓝
const C_LIT = new THREE.Color('#fff6e4');     // 受光暖白（暖金主太阳）
const C_SNOW = new THREE.Color('#ffffff');
const C_ICE_WHITE = new THREE.Color(0xdfefff);

/* 冰壁底部横向偏移：融水潭段向侧后方凹进去形成口袋 */
export function wallFootAt(track, s, side) {
  const hw = track.halfWidthAt(s);
  let foot = hw + 3.4 + 1.0 * fbm2(s * 0.035, side * 7.3, 3, 5);
  if (side > 0) foot += 7.5 * gauss(s, 176, 20);           // 融水潭口袋（同 MARKS.pool）
  return foot;
}

/* 冰壁表面横向位置：命名的轮廓 + 多尺度细节（冰脊/断层/褶皱/纵裂） */
export function wallLateral(track, s, side, v) {
  const foot = wallFootAt(track, s, side);
  const top = Math.max(2.2, foot + track.wallTopAt(s, side));   // 顶部绝对横向位置（负偏移=压顶）
  const profile = Math.pow(v, 1.22);
  let lateral = foot + (top - foot) * profile;
  /* 倾斜断层：块状阶跃（不是平滑噪声），产生断裂层叠感 */
  const fault = Math.floor((fbm2(s * 0.045, side * 3.1, 2, 31) * 0.5 + 0.5) * 6) / 6 - 0.5;
  lateral += fault * 1.5 * Math.pow(v, 1.4);
  /* 挤压褶皱：沿高度方向的正弦 + 噪声，形成斜向层理起伏 */
  const fold = Math.sin(v * 8.5 + s * 0.14 + side) * 0.5 + Math.sin(v * 19 + s * 0.36) * 0.24;
  lateral += fold * (0.30 + 0.50 * v);
  /* 多尺度冰脊：近壁面中下段明显，顶部收敛（顶部只留雪檐，不长尖刺） */
  const ridge = Math.abs(fbm2(s * 0.38, v * 2.2 + side * 9, 3, 47));
  lateral -= ridge * 2.1 * Math.pow(1 - v, 0.45) * (1 - 0.5 * v);
  /* 纵裂：竖向裂缝，高宽比很大（不是圆点/蜂窝） */
  const crack = Math.pow(Math.abs(Math.sin(s * 0.9 + fbm2(s * 0.2, v, 2, 59) * 3.0)), 26);
  lateral -= crack * 0.75 * (1 - v * 0.5);
  /* 侵蚀凹面：低频凹陷 */
  lateral -= Math.max(0, fbm2(s * 0.08 + 11, v * 3.2, 3, 71)) * 1.15;
  /* 雪檐：顶部 10% 向外鼓出一点，形成有厚度的檐口（不是涂白） */
  lateral += 1.25 * smoothstep(0.86, 1.0, v);
  return lateral;
}

/* 壁顶高度细节（雪檐/雪岭） */
function wallTopNoise(track, s, side, v) {
  if (v < 0.80) return 0;
  const k = smoothstep(0.80, 1.0, v);
  /* 顶部只做柔和雪岭起伏，不做尖刺（尖刺会让剪影变成碎玻璃） */
  return k * (0.85 * fbm2(s * 0.075, side * 5.5, 3, 101) + 0.45 * Math.sin(s * 0.28 + side));
}

export function buildCanyonWalls(track, tier, iceMat) {
  const group = new THREE.Group();
  const nS = tier.wallS, nV = tier.wallV;
  const meshes = [];
  for (const side of [-1, 1]) {
    const positions = [], uvs = [], thick = [], relief = [], indices = [];
    for (let i = 0; i <= nS; i++) {
      const s = track.length * i / nS;
      const f = track.frameAt(s);
      const h = track.wallHeightAt(s);
      for (let j = 0; j <= nV; j++) {
        const v = j / nV;
        const lat = wallLateral(track, s, side, v) * side;
        const y = track.surfaceY(s, 0) + v * h + wallTopNoise(track, s, side, v);
        positions.push(f.pos.x + f.lat.x * lat, y, f.pos.z + f.lat.z * lat);
        uvs.push(s / 10, v * 3.2);
        /* 厚度代理：底部/内部厚、上部薄；用作 Beer-Lambert 吸收长度 */
        const tnoise = 0.5 + 0.5 * fbm2(s * 0.12, v * 4.0 + side, 3, 151);
        thick.push(0.45 + 5.4 * Math.pow(1 - v, 1.55) * (0.75 + 0.5 * tnoise));
        /* 起伏代理：相对理想轮廓的横向偏移（突出=脊，凹入=缝），用于把几何细节烘进颜色 */
        const ideal = wallFootAt(track, s, side) + (Math.max(2.2, wallFootAt(track, s, side) + track.wallTopAt(s, side)) - wallFootAt(track, s, side)) * Math.pow(v, 1.22);
        relief.push(lat / side - ideal);
      }
    }
    for (let i = 0; i < nS; i++) {
      for (let j = 0; j < nV; j++) {
        const a = i * (nV + 1) + j, b = a + 1, c = a + nV + 1, d = c + 1;
        if (side > 0) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    /* 第二遍：按真实法线定颜色（受光浅青暖白 / 暗部深青蓝 / 平台积雪） */
    const pos = geo.attributes.position, nrm = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const tmp = new THREE.Color(), tmp2 = new THREE.Color(), snowC = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const nx = nrm.getX(k), ny = nrm.getY(k), nz = nrm.getZ(k);
      /* 几何法线朝壁外；着色要按「朝向赛道的那一面」算受光 */
      const n = new THREE.Vector3(nx, ny, nz).normalize().multiplyScalar(side > 0 ? -1 : 1);
      const row = Math.floor(k / (nV + 1));
      const sV = track.length * row / nS;
      const v = ((k % (nV + 1)) / nV);
      const wy = pos.getY(k) - track.surfaceY(sV, 0);
      /* 峡谷自遮挡：34° 主太阳在窄谷里只能照到壁上部一条带（真实几何决定），
         下部整片是深青蓝暗部——这是「一线天/幽蓝谷底」的来源，不是全局染色。 */
      const H = track.wallHeightAt(sV);
      const Wc = 2 * (track.halfWidthAt(sV) + 3.4);
      const shadowLine = H - 0.675 * Wc;
      const direct = smoothstep(shadowLine - 4.0, shadowLine + 6.0, wy);
      const L = clamp(n.dot(SUN_DIR), 0, 1) * direct;
      /* 目标色（暗部深青蓝 / 受光暖白）按受光量插值，再乘 Beer-Lambert 透过率：
         先把「光」定下来，再让冰体厚度决定吸收（厚冰深蓝、薄冰浅青），不会越乘越黑。 */
      transmittance(thick[k], undefined, tmp2);
      const Ls = smoothstep(0.10, 0.72, L);
      tmp.copy(C_DEEP).lerp(C_LIT, Math.pow(Ls, 1.7)).multiply(tmp2);
      /* 大尺度层理：沿高度分层明暗；中尺度：斜向层带偏移 */
      const band = 0.90 + 0.10 * Math.sin(wy * 0.62 + pos.getX(k) * 0.035 + pos.getZ(k) * 0.028)
        + 0.04 * Math.sin(wy * 2.1 + v * 3.0);
      tmp.multiplyScalar(band);
      /* 壁脚压暗（贴地 crevice） */
      tmp.multiplyScalar(0.74 + 0.26 * smoothstep(0, 8.0, wy));
      /* 几何起伏 → 明暗：冰脊迎光提亮、凹缝压暗（近景可辨的层理/褶皱，不依赖光照） */
      const rel = clamp((relief[k] + 1.6) / 3.2, 0, 1);
      tmp.multiplyScalar(0.72 + 0.56 * rel);
      /* 雪：水平面厚、垂直面薄；叠加低频斑块，柔边过渡 */
      const patch = 0.5 + 0.5 * fbm2(pos.getX(k) * 0.09, pos.getZ(k) * 0.09, 3, 211);
      let snow = smoothstep(0.52, 0.86, n.y) * (0.45 + 0.75 * patch);
      snow += smoothstep(0.90, 0.99, v) * 0.85;              // 顶部雪檐：真实厚度感
      snow = clamp(snow, 0, 1);
      snowC.copy(C_SNOW).lerp(new THREE.Color('#c9e0f2'), (1 - L) * 0.55).multiplyScalar(0.93 + 0.07 * L);
      tmp.lerp(snowC, snow * 0.90);
      colors[k * 3] = tmp.r; colors[k * 3 + 1] = tmp.g; colors[k * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, iceMat);
    mesh.castShadow = tier.shadow; mesh.receiveShadow = tier.shadow;
    mesh.name = 'canyon-wall-' + (side > 0 ? 'right' : 'left');
    group.add(mesh); meshes.push(mesh);
  }
  group.userData.wallMeshes = meshes;
  return group;
}

/* 雪原地面：路面附近压平，向外隆起雪堆；颜色按高度/坡度变化，禁止简单涂白 */
export function buildSnowField(track, tier, snowMat) {
  const size = 620, seg = tier.snowField;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const white = new THREE.Color('#ffffff'), shade = new THREE.Color('#b9d3e4'), blue = new THREE.Color('#9dbdd6');
  let hint = 0;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i), z = -pos.getY(i);
    const q = track.query(wx, z, hint); hint = q.idx;
    const hw = track.halfWidthAt(q.s), foot = wallFootAt(track, q.s, q.lateral > 0 ? 1 : -1);
    const d = Math.abs(q.lateral);
    /* 路缘 → 壁脚是雪坡（不是一直平到墙脚），壁脚之外才是开阔雪原 */
    const ramp = smoothstep(hw + 0.15, foot + 2.5, d);
    const undul = fbm2(wx * 0.035, z * 0.035, 4, 303) * 3.2 + fbm2(wx * 0.12, z * 0.12, 2, 311) * 0.9;
    const y = track.surfaceY(q.s, 0) - 0.28 + ramp * (1.15 + undul * 0.9) + smoothstep(foot, foot + 40, d) * undul * 1.6;
    pos.setZ(i, y);
    const t = clamp(0.5 + undul * 0.16, 0, 1);
    c.copy(white).lerp(shade, t * 0.55);
    c.lerp(blue, clamp((d - hw) / 40, 0, 1) * 0.30 + clamp((d - foot) / 90, 0, 1) * 0.25);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, snowMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = tier.shadow;
  mesh.name = 'snow-field';
  return mesh;
}

/* 融水小潭：浅盘状水面 + 冰缘，位于侧面口袋；重点水面复用环境反射（不新建反射相机） */
export function buildMeltPool(track, waterMat) {
  const s = 176, lateral = 15.5;
  const f = track.frameAt(s);
  const base = new THREE.Vector3(f.pos.x + f.lat.x * lateral, track.surfaceY(s, 0) - 0.42, f.pos.z + f.lat.z * lateral);
  const geo = new THREE.CircleGeometry(6.4, 48);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const r = Math.hypot(x, y);
    pos.setZ(i, (fbm2(x * 0.5, y * 0.5, 3, 401) * 0.06) * (r / 6.4));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, waterMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(base);
  mesh.name = 'melt-pool';
  const rim = new THREE.Mesh(new THREE.RingGeometry(6.2, 7.6, 48), waterMat.clone());
  rim.rotation.x = -Math.PI / 2; rim.position.copy(base).setY(base.y + 0.01);
  rim.material.color = new THREE.Color('#dff2fd');
  rim.material.roughness = 0.5; rim.material.transmission = 0; rim.material.transparent = false;
  const g = new THREE.Group(); g.add(mesh); g.add(rim); g.name = 'melt-pool-group';
  return g;
}

export { SUN_DIR, wallFootAt as _wallFootAt, C_SNOW, C_LIT, C_DEEP };
