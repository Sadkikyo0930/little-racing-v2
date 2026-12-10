/* ICE-V1 材质模块
 * 蓝冰 PBR：metalness=0、roughness 0.18–0.38、IOR 1.31；
 * 颜色由 Beer-Lambert 吸收（T = exp(-sigma * thickness)，RGB 分通道）烘焙到顶点色 →
 * 厚冰深蓝、薄冰浅青，并叠加菲涅尔边缘散射（shader 注入，仅一次编译期补丁）。
 * 大型冰壁保持不透明 PBR 主体，不做全峡谷透射；仅入口冰晶等局部薄冰按档位开 transmission。
 */
import * as THREE from 'three';
import { clamp, fbm2, noise2, warp2, smoothstep } from './config.mjs';

/* Beer-Lambert 透过率：T = exp(-sigma * thickness)，RGB 分通道（厚冰偏蓝、薄冰近白） */
export function transmittance(thickness, sigma = { r: 0.26, g: 0.11, b: 0.045 }, out) {
  const c = out || new THREE.Color();
  c.setRGB(Math.exp(-sigma.r * thickness), Math.exp(-sigma.g * thickness), Math.exp(-sigma.b * thickness));
  return c;
}

/* Beer-Lambert：base 为冰的“白”，thickness 米，sigma 每米吸收系数 */
export function beerLambert(base, thickness, sigma = { r: 0.26, g: 0.11, b: 0.045 }, out) {
  const c = out || new THREE.Color();
  c.setRGB(
    base.r * Math.exp(-sigma.r * thickness),
    base.g * Math.exp(-sigma.g * thickness),
    base.b * Math.exp(-sigma.b * thickness)
  );
  return c;
}

/* ---------- 程序化纹理 ---------- */
function heightToNormal(size, heightFn, strength = 2.0) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = heightFn(x, y, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
      const u = h[((y - 1 + size) % size) * size + x], d = h[((y + 1) % size) * size + x];
      let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1.0;
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* 冰面细划痕/裂纹法线：三尺度域扭曲，无规则蜂窝 */
export function iceNormalTexture(size = 512) {
  return heightToNormal(size, (x, y, n) => {
    const u = x / n * 6, v = y / n * 6;
    const [wx, wy] = warp2(u, v, 91);
    const big = fbm2(wx * 1.2, wy * 1.2, 4, 7) * 0.55;          // 结构裂隙
    const mid = fbm2(u * 4.5, v * 4.5, 3, 23) * 0.30;           // 层理
    const fine = noise2(u * 26, v * 26, 41) * 0.12;              // 划痕
    /* 竖向流纹：频率随 u 变化（避免整墙等距"百褶"），幅度压低，只做细长生长纹 */
    const freq = 20 + 16 * fbm2(u * 1.4, 0.3, 2, 61);
    const flow = Math.sin(v * freq + fbm2(u * 2.2, v * 0.8, 2, 55) * 5.0) * 0.085;
    /* 水平层理：冰层堆积的横向台阶，与竖纹叠加才不像布料 */
    const layer = Math.sin(v * 7.5 + fbm2(u * 1.5, v * 2.0, 2, 17) * 2.4) * 0.12
      + Math.pow(1 - Math.abs(fbm2(u * 2.0, v * 9.0, 3, 71)), 6) * 0.18;
    /* 锐利裂隙：值噪声折叠成薄脊，形成可见的斜向裂纹 */
    const cr = Math.pow(1 - Math.abs(fbm2(wx * 2.6, wy * 2.6, 3, 31)), 9) * 0.7;
    return big + mid + fine + flow + layer + cr;
  }, 3.4);
}

/* 冰壁粗糙度贴图：目标区间 0.18–0.38（指令要求），与法线同尺度；
   three 里 roughness 会与 roughnessMap.g 相乘，因此材质 roughness 传 1.0。 */
export function iceRoughnessTexture(size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size * 6, v = y / size * 6;
      const [wx, wy] = warp2(u, v, 91);
      const base = 0.26 + 0.085 * fbm2(wx * 1.4, wy * 1.4, 3, 5);
      const streak = 0.05 * Math.sin(v * 26 + fbm2(u * 3, v * 1.2, 2, 9) * 3.0);
      const r = clamp(base + streak, 0.18, 0.38);
      const i = (y * size + x) * 4;
      const g = Math.round(r * 255);
      img.data[i] = g; img.data[i + 1] = g; img.data[i + 2] = g; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* 雪面法线：低频雪堆起伏，避免塑料平整 */
export function snowNormalTexture(size = 128) {
  return heightToNormal(size, (x, y, n) => {
    const u = x / n * 5, v = y / n * 5;
    return fbm2(u, v, 4, 77) * 0.7 + noise2(u * 14, v * 14, 88) * 0.3;
  }, 1.5);
}

/* 太阳/冰晶局部辉光贴图（克制 Bloom：只用于太阳与重点冰晶） */
export function glowTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,244,214,.72)');
  g.addColorStop(0.45, 'rgba(255,226,170,.20)');
  g.addColorStop(1, 'rgba(255,226,170,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------- 冰壁材质：顶点色吸收 + 菲涅尔散射 ---------- */
export function makeIceMaterial({ envMap, rim = 0.05, rimColor = '#d8f4ff', roughness = 1.0, normalMap = null,
  roughnessMap = null, normalScale = 1.05 }) {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, metalness: 0.0, roughness, ior: 1.31,
    roughnessMap, normalScale: new THREE.Vector2(normalScale, normalScale),
    clearcoat: 0.06, clearcoatRoughness: 0.42,
    envMap, envMapIntensity: 0.30,
    specularIntensity: 0.42, flatShading: false, side: THREE.DoubleSide,
    emissive: new THREE.Color(0x0b2740), emissiveIntensity: 0.36,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: new THREE.Color(rimColor) };
    shader.uniforms.uRimStrength = { value: rim };
    shader.uniforms.uRimPow = { value: 5.0 };
    shader.vertexShader = 'varying vec3 vIceN;\nvarying vec3 vIceV;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vIceN = normalize(normalMatrix * normal);\n  vIceV = normalize((modelViewMatrix * vec4(position, 1.0)).xyz);'
    );
    shader.fragmentShader = 'uniform vec3 uRimColor;\nuniform float uRimStrength;\nuniform float uRimPow;\nvarying vec3 vIceN;\nvarying vec3 vIceV;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        '#include <opaque_fragment>\n' +
        '  vec3 _in = normalize(vIceN);\n' +
        '  vec3 _iv = normalize(-vIceV);\n' +
        '  float _fres = pow(1.0 - clamp(dot(_in, _iv), 0.0, 1.0), uRimPow);\n' +
        /* 只保留很窄的边缘辉光：否则整面掠射时会把冰壁糊成一层白 */
        '  _fres = smoothstep(0.80, 1.0, _fres) * uRimStrength;\n' +
        '  gl_FragColor.rgb += uRimColor * _fres;\n'
      );
    mat.userData.shader = shader;
  };
  return mat;
}

export function makeRoadMaterial({ envMap, normalMap, fast }) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0.03, roughness: 0.26, ior: 1.31,
    normalMap, normalScale: new THREE.Vector2(0.20, 0.20),
    envMap, envMapIntensity: 0.50,
    clearcoat: fast ? 0.0 : 0.85, clearcoatRoughness: 0.10,
    vertexColors: true,
  });
  return mat;
}

export function makeSnowMaterial({ envMap, normalMap }) {
  return new THREE.MeshStandardMaterial({
    color: 0xdde9f4, roughness: 0.86, metalness: 0.0,
    vertexColors: true, envMap, envMapIntensity: 0.22,
    normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
  });
}

export function makeWaterMaterial({ envMap, fast, high }) {
  return new THREE.MeshPhysicalMaterial({
    color: 0x2c6f86, roughness: 0.07, metalness: 0.0,
    ior: 1.33, envMap, envMapIntensity: 1.35,
    clearcoat: fast ? 0.2 : 1.0, clearcoatRoughness: 0.03,
    transmission: (high && !fast) ? 0.55 : 0.0,
    thickness: (high && !fast) ? 1.4 : 0.0,
    transparent: (high && !fast),
    opacity: (high && !fast) ? 1.0 : 0.92,
  });
}

/* 局部薄冰晶体：透射只在电影档开启（移动端降级为普通 PBR） */
export function makeCrystalMaterial({ envMap, fast, high }) {
  if (high && !fast) {
    return new THREE.MeshPhysicalMaterial({
      color: 0xd6f4ff, metalness: 0, roughness: 0.10, ior: 1.31,
      transmission: 0.62, thickness: 0.9, envMap, envMapIntensity: 1.4,
      clearcoat: 1.0, clearcoatRoughness: 0.04,
    });
  }
  return new THREE.MeshPhysicalMaterial({
    color: 0xcfeeff, metalness: 0.0, roughness: 0.14, ior: 1.31,
    envMap, envMapIntensity: 1.3, clearcoat: 0.9, clearcoatRoughness: 0.06,
  });
}

export { clamp, smoothstep, noise2, fbm2 };
