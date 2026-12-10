/* ICE-V1 主装配
 * A 区 150–250 m 精品可驾驶样板（首轮范围，B/C/D 仅规划不扩建）：
 * 开阔入口 → 真实 S 弯 → 一线天 → 巨型天然冰拱门 → 弯道 → 融水潭 → 出口
 * 渲染：Three r180 / SRGBColorSpace / ACESFilmicToneMapping / PMREM 环境；
 * 暖金主太阳 + 冷蓝半球补光；阴影视锥跟随赛段；局部辉光（不做全屏泛光）。
 * 不改正式首页/车库/旧赛道，不接正式家庭，不写生产存档。
 */
import * as THREE from 'three';
import { ICE_V1, TIERS, pickTier, SEED, MARKS, SUN_DIR as SUN_D, clamp, smoothstep } from './config.mjs';
import { Track } from './track.mjs';
import { buildCanyonWalls, buildSnowField, buildMeltPool, wallFootAt } from './terrain.mjs';
import { makeIceMaterial, makeRoadMaterial, makeSnowMaterial, makeWaterMaterial, makeCrystalMaterial, iceNormalTexture, snowNormalTexture, glowTexture, iceRoughnessTexture } from './materials.mjs';
import { buildIceArch, buildPines, buildCrystals, buildEdgePosts, buildBerms, buildRocks } from './decor.mjs';
import { createPowder, createTrails, createSunGlow, createLightShafts } from './fx.mjs';
import { Vehicle } from './vehicle.mjs';
import { ChaseCamera } from './camera.mjs';

const Q = new URLSearchParams(location.search);
const FAST = Q.get('fast') === '1';
const errors = [];
window.addEventListener('error', e => errors.push({ kind: 'error', message: String(e.message || e.error), at: performance.now() }));
window.addEventListener('unhandledrejection', e => errors.push({ kind: 'rejection', message: String(e.reason && (e.reason.stack || e.reason.message) || e.reason) }));
const origError = console.error.bind(console);
console.error = (...a) => { errors.push({ kind: 'console.error', message: a.map(String).join(' ').slice(0, 900) }); origError(...a); };

const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
} catch (e) {
  document.getElementById('err').style.display = 'grid';
  document.getElementById('err').textContent = '当前环境不支持 WebGL2，无法渲染 ICE-V1 样板：' + e.message;
  throw e;
}
const TIER = pickTier(Q, innerWidth, innerHeight, navigator.userAgent);
const W0 = () => (window.visualViewport && window.visualViewport.width) || innerWidth;
const H0 = () => (window.visualViewport && window.visualViewport.height) || innerHeight;
const camera = new THREE.PerspectiveCamera(56, W0() / H0(), 0.35, 1600);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = TIER.shadow;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setPixelRatio(Math.min(TIER.dpr, window.devicePixelRatio || 1));

function resize() {
  const w = W0(), h = H0();
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
renderer.setSize(W0(), H0(), false);
resize();
/* 轻微 S 曲线 / 暖高光冷暗部：ACES 之后在合成层做一次很轻的对比+饱和（不覆盖真实渲染几何） */
canvas.style.filter = 'contrast(1.045) saturate(1.06)';

const scene = new THREE.Scene();
const FOG = new THREE.Color('#d6e8f4');
scene.fog = new THREE.FogExp2(FOG, 0.0008);

/* ---------- 天空（竖向渐变）+ PMREM 程序化环境 ---------- */
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 8; c.height = 512;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#15507f'); g.addColorStop(0.30, '#3f86b6');
  g.addColorStop(0.58, '#8fc3e2'); g.addColorStop(0.82, '#cfe6f5'); g.addColorStop(1, '#e8f4fc');
  x.fillStyle = g; x.fillRect(0, 0, 8, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
function envTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#dff2ff'); g.addColorStop(0.40, '#a7cfe8');
  g.addColorStop(0.66, '#6d9dbb'); g.addColorStop(1, '#22455c');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  /* 暖金太阳光斑（决定冰壁受光暖白） */
  const sx = 200, sy = 70;
  const w = x.createRadialGradient(sx, sy, 2, sx, sy, 120);
  w.addColorStop(0, 'rgba(255,232,190,.98)'); w.addColorStop(0.35, 'rgba(255,214,156,.42)'); w.addColorStop(1, 'rgba(255,214,156,0)');
  x.fillStyle = w; x.fillRect(0, 0, 512, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
scene.background = skyTexture();
const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envRT = pmrem.fromEquirectangular(envTexture());
scene.environment = envRT.texture;

/* ---------- 光照 ---------- */
const SUN_DIR_V = new THREE.Vector3(SUN_D.x, SUN_D.y, SUN_D.z).normalize();
const sun = new THREE.DirectionalLight(0xffe6c0, 3.2);
sun.castShadow = TIER.shadow;
sun.shadow.mapSize.set(TIER.shadowSize, TIER.shadowSize);
const SH = 62;
sun.shadow.camera.left = -SH; sun.shadow.camera.right = SH;
sun.shadow.camera.top = SH; sun.shadow.camera.bottom = -SH;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 420;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 1.0;
scene.add(sun); scene.add(sun.target);
const hemi = new THREE.HemisphereLight(0xc9e6ff, 0x4a7590, 0.85); scene.add(hemi);
const bounce = new THREE.DirectionalLight(0xffe9cf, 0.45); bounce.position.set(60, 160, -40); scene.add(bounce);
const coldFill = new THREE.DirectionalLight(0x9fd2f4, 0.30);     // 冷蓝补光，只提暗部，不染全场
coldFill.position.set(160, 90, -180); scene.add(coldFill);

/* ---------- 赛道与素材 ---------- */
const track = new Track();
const iceNormal = iceNormalTexture(256); iceNormal.repeat.set(6, 2);
const snowNormal = snowNormalTexture(128); snowNormal.repeat.set(28, 28);
const glowTex = glowTexture();
const iceWallNormal = iceNormalTexture(512); iceWallNormal.repeat.set(3.5, 2.5);
const iceWallRough = iceRoughnessTexture(256); iceWallRough.repeat.set(3.5, 2.5);
const iceMat = makeIceMaterial({ envMap: envRT.texture, rim: 0.05, normalMap: iceWallNormal,
  roughnessMap: iceWallRough, normalScale: 1.05 });
const roadMat = makeRoadMaterial({ envMap: envRT.texture, normalMap: iceNormal, fast: FAST });
const snowMatV = makeSnowMaterial({ envMap: envRT.texture, normalMap: snowNormal });
const snowInstMat = snowMatV.clone(); snowInstMat.vertexColors = false;
const waterMat = makeWaterMaterial({ envMap: envRT.texture, fast: FAST, high: TIER.transmission });
const crystalMat = makeCrystalMaterial({ envMap: envRT.texture, fast: FAST, high: TIER.transmission });
const postMat = new THREE.MeshPhysicalMaterial({ color: 0xcdefff, roughness: 0.16, metalness: 0, ior: 1.31, envMap: envRT.texture, envMapIntensity: 1.2, clearcoat: 0.7 });
const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a3b32, roughness: 0.92, metalness: 0 });
const needleMat = new THREE.MeshStandardMaterial({ color: 0x24504a, roughness: 0.86, metalness: 0, envMap: envRT.texture, envMapIntensity: 0.2 });
const rockMat = new THREE.MeshStandardMaterial({ color: 0x63798c, roughness: 0.82, metalness: 0, envMap: envRT.texture, envMapIntensity: 0.25 });

const roadGeo = track.buildRoad(TIER);
const roadMesh = new THREE.Mesh(roadGeo, roadMat);
roadMesh.receiveShadow = TIER.shadow; roadMesh.name = 'road';
scene.add(roadMesh);
const edgeMesh = new THREE.Mesh(track.buildEdgeLines(TIER), new THREE.MeshBasicMaterial({ color: 0xf2fbff }));
edgeMesh.name = 'road-edge-lines';
scene.add(edgeMesh);
scene.add(buildBerms(track, TIER, snowMatV));
scene.add(buildCanyonWalls(track, TIER, iceMat));
scene.add(buildSnowField(track, TIER, snowMatV));
const archGroup = buildIceArch(track, iceMat, TIER); scene.add(archGroup);
scene.add(buildPines(track, TIER, { barkMat, needleMat, snowMat: snowInstMat }));
scene.add(buildRocks(track, TIER, rockMat, snowInstMat));
scene.add(buildCrystals(track, TIER, crystalMat, glowTex));
scene.add(buildEdgePosts(track, TIER, postMat));
const pool = buildMeltPool(track, waterMat); scene.add(pool);

/* ---------- 特效 ---------- */
const powder = createPowder(scene, TIER.powder, glowTex);
const trails = createTrails(scene, TIER.trail, 0.24);
const sunGlow = createSunGlow(scene, glowTex, SUN_DIR_V, 820);
if (TIER.glow) createLightShafts(scene, glowTex, track, SUN_DIR_V);

/* ---------- 车辆 ---------- */
const vehicle = new Vehicle(track);
scene.add(vehicle.rig);                 // 车辆 rig 必须入场景（此前漏加 → 镜头对着不可见的车）
const chase = new ChaseCamera(camera, track);
vehicle.reset(MARKS.entrance - 6);

/* ---------- 输入（键盘 / 触屏） ---------- */
const keys = { up: false, down: false, left: false, right: false };
const isUi = t => !!(t && t.closest && t.closest('#hud,#tip'));
addEventListener('keydown', e => {
  if (isUi(e.target)) return;
  if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { keys.up = true; e.preventDefault(); }
  if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { keys.down = true; e.preventDefault(); }
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { keys.left = true; e.preventDefault(); }
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { keys.right = true; e.preventDefault(); }
}, { passive: false });
addEventListener('keyup', e => {
  if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') keys.up = false;
  if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') keys.down = false;
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
});
let touchSteer = 0, touchThrottle = 0;   // 触屏：左半屏 = +1（左转），右半屏 = -1
canvas.addEventListener('pointerdown', e => {
  const half = e.clientX < W0() / 2 ? 1 : -1;
  touchSteer = half; touchThrottle = 1;
  canvas.setPointerCapture(e.pointerId);
  e.preventDefault();
});
canvas.addEventListener('pointermove', e => {
  if (!touchThrottle) return;
  touchSteer = e.clientX < W0() / 2 ? 1 : -1;
});
const touchEnd = () => { touchThrottle = 0; touchSteer = 0; };
canvas.addEventListener('pointerup', touchEnd);
canvas.addEventListener('pointercancel', touchEnd);
addEventListener('blur', () => { keys.up = keys.down = keys.left = keys.right = false; touchEnd(); });

/* 证据脚本可直接注入输入（与键盘同一通道，仍是物理积分，不是改坐标） */
const external = { throttle: null, brake: null, steer: null, active: false };

function readInput() {
  if (external.active) {
    return { throttle: external.throttle ?? 0, brake: external.brake ?? 0, steer: external.steer ?? 0 };
  }
  const throttle = Math.max(keys.up ? 1 : 0, touchThrottle);
  const brake = keys.down ? 1 : 0;
  /* 约定：steer > 0 = 左转（航向角增大，指向 -X）；键盘/触屏在这里统一换算 */
  const steer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0) || touchSteer;
  return { throttle, brake, steer };
}

/* ---------- 帧统计 ---------- */
const stats = { frames: 0, fps: 0, lastFpsT: performance.now(), frameMs: 0, samples: [], history: [] };
let manual = false;
let trailAccum = 0, lastNow = performance.now();

function updateShadowFrustum() {
  const st = vehicle.state;
  sun.position.set(st.x + SUN_DIR_V.x * 230, st.y + SUN_DIR_V.y * 230, st.z + SUN_DIR_V.z * 230);
  sun.target.position.set(st.x, st.y, st.z);
  sun.target.updateMatrixWorld();
}

const _anchor = new THREE.Vector3();
function simulate(dt) {
  const input = readInput();
  vehicle.step(dt, input);
  const st = vehicle.state;
  /* 雪粉：绑定后轮接地点，随速度与转向 */
  if (st.v > 4 && TIER.powder > 0) {
    const n = Math.min(3, Math.ceil(st.v * dt * 1.2));
    for (let i = 0; i < n; i++) {
      const c = i % 2 ? vehicle.contact.rearL : vehicle.contact.rearR;
      powder.spawn(c.x, c.y + 0.06, c.z, st.v, Math.sin(st.heading + Math.PI), Math.cos(st.heading + Math.PI));
    }
  }
  powder.update(dt);
  /* 轮迹：每 0.09 s 落一段，沿真实轨迹 */
  trailAccum += dt;
  if (st.v > 2 && trailAccum > 0.09) {
    trailAccum = 0;
    const halfW = 0.22;
    const mk = (c, idx) => {
      const l = new THREE.Vector3(c.x - Math.cos(st.heading) * halfW, c.y, c.z + Math.sin(st.heading) * halfW);
      const r = new THREE.Vector3(c.x + Math.cos(st.heading) * halfW, c.y, c.z - Math.sin(st.heading) * halfW);
      trails.push(idx, l, r);
    };
    mk(vehicle.contact.rearL, 0); mk(vehicle.contact.rearR, 1);
  }
  trails.fade(dt);
  updateShadowFrustum();
  if (!chase.free) chase.update(dt, vehicle.anchor(_anchor), st.heading, st.v);
  sunGlow.position.set(camera.position.x + SUN_DIR_V.x * 820, camera.position.y + SUN_DIR_V.y * 820, camera.position.z + SUN_DIR_V.z * 820);
}

function render() {
  renderer.render(scene, camera);
}

function hud() {
  const st = vehicle.state;
  document.getElementById('fps').textContent = stats.fps + ' FPS';
  document.getElementById('draw').textContent = renderer.info.render.calls;
  document.getElementById('tri').textContent = (renderer.info.render.triangles / 1000).toFixed(0) + 'k';
  document.getElementById('spd').textContent = (st.v * 3.6).toFixed(0);
}

function loop(now) {
  requestAnimationFrame(loop);
  if (manual) { lastNow = now; return; }
  const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
  lastNow = now;
  const t0 = performance.now();
  simulate(dt);
  render();
  const ms = performance.now() - t0;
  stats.frameMs = stats.frameMs ? stats.frameMs * 0.9 + ms * 0.1 : ms;
  stats.frames++;
  if (now - stats.lastFpsT > 500) {
    stats.fps = Math.round(stats.frames * 1000 / (now - stats.lastFpsT));
    stats.frames = 0; stats.lastFpsT = now; hud();
  }
}

/* ---------- 证据 API ---------- */
/* 驾驶员前视跟踪参数：默认即标定值；navTune() 仅供调参脚本在快速仿真里扫参，不改交付默认 */
const NAV = { cruise: 15, minV: 6.5, gain: 1.12, damp: 0.24, lookMin: 5.5, lookK: 0.62, lookMax: 15,
  bendGain: 30, errGain: 8, narrowHw: 5.4, narrowV: 12, stopDist: 40, hardStop: 18 };

const POSES = {
  /* 前四个 = 真实追尾镜头（车在画面内，s 为赛车里程）；closeup = 冰体近景固定机位 */
  entrance: { car: true, s: 8 },
  canyon:   { car: true, s: 58 },
  arch:     { car: false, s: 104, lateral: 0, height: 3.6, lookAhead: 28, lookLateral: 0, lookY: 12.0 },
  curve:    { car: true, s: 158 },
  closeup:  { car: false, s: 88, lateral: -3.0, height: 1.5, lookAhead: 16, lookLateral: 2.0, lookY: 15.0 },
};
window.__ICE_V1__ = {
  info: {
    tag: ICE_V1, three: THREE.REVISION, tier: TIER.key, dpr: renderer.getPixelRatio(),
    trackLength: Math.round(track.length * 10) / 10, widthFull: [10, 14], seed: SEED,
    marks: MARKS, sunElevationDeg: 34, sunAzimuthDeg: -48,
    features: {
      sRGB: renderer.outputColorSpace === THREE.SRGBColorSpace,
      aces: renderer.toneMapping === THREE.ACESFilmicToneMapping,
      pmrem: !!scene.environment, shadows: renderer.shadowMap.enabled,
      transmission: TIER.transmission && !FAST, glow: TIER.glow,
    },
  },
  ready: false,
  setManual(v) { manual = !!v; lastNow = performance.now(); },
  step(dt) {
    /* 手动步进（证据截图/视频）：模拟固定 dt，渲染后强制同步读 1 像素，
       使 HUD 的 FPS/帧耗时反映真实「模拟 + 渲染」成本（不含截图 I/O）。 */
    const t0 = performance.now();
    simulate(dt); render();
    const gl = renderer.getContext();
    if (!this._px) this._px = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this._px);
    const ms = performance.now() - t0;
    stats.frameMs = stats.frameMs ? stats.frameMs * 0.8 + ms * 0.2 : ms;
    stats.fps = Math.round(1000 / stats.frameMs);
    hud();
    return this.state();
  },
  measure(n = 60) {
    /* 逐帧强制同步：gl.readPixels 会阻塞到该帧真正完成，否则 SwiftShader/GPU 异步管线
       会给出「1 ms/帧」这类不可信的虚高帧率。帧耗时含 render + finish，不含截图 I/O。 */
    const gl = renderer.getContext();
    const pix = new Uint8Array(4);
    const sync = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pix); };
    simulate(0.016); render(); sync();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { simulate(0.016); render(); sync(); }
    const ms = (performance.now() - t0) / n;
    return { frames: n, avgFrameMs: Math.round(ms * 100) / 100, fps: Math.round(1000 / ms * 10) / 10,
      drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      programs: renderer.info.programs.length, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
  },
  pose(name) {
    const p = POSES[name]; if (!p) return null;
    if (p.car) {
      vehicle.reset(p.s);
      chase.free = false; chase.yaw = vehicle.state.heading; chase.back = chase.p.back; chase.height = chase.p.height;
      for (let i = 0; i < 40; i++) simulate(1 / 60);      // 镜头/车身姿态收敛（无输入，车速 0）
      render();
    } else {
      chase.pose(p); render();
    }
    return { name, s: p.s, car: !!p.car, state: this.state() };
  },
  freeCamera(v) { chase.free = !!v; },
  /* 定点复位（证据脚本用）：出生在弧长 s 处、清空碰撞账本、镜头收敛。
     这是「重置到起点」，不是把车瞬移到赛道中间冒充驾驶。 */
  respawn(s = 8) {
    vehicle.reset(s);
    vehicle.events.length = 0;
    chase.free = false; chase.yaw = vehicle.state.heading; chase.back = chase.p.back; chase.height = chase.p.height;
    for (let i = 0; i < 40; i++) simulate(1 / 60);
    render();
    return this.state();
  },
  debugCam(o) { chase.free = true; camera.position.set(o.x, o.y, o.z); camera.lookAt(o.tx, o.ty, o.tz);
    camera.updateMatrixWorld(); render(); return camera.position.toArray(); },
  tweak(o) {
    if (o.ice) { Object.assign(iceMat, o.ice); if ('vertexColors' in o.ice || 'color' in o.ice) iceMat.needsUpdate = true; }
    if (o.road) Object.assign(roadMat, o.road);
    if (o.snow) Object.assign(snowMatV, o.snow);
    if (o.exposure != null) renderer.toneMappingExposure = o.exposure;
    if (o.sun != null) sun.intensity = o.sun;
    if (o.hemi != null) hemi.intensity = o.hemi;
    render(); return true;
  },
  /* 自检接口：赛道几何全采样 / 拱门净空 / 阴影视锥偏移 */
  trackSamples(n = 240) {
    let minFullWidth = 1e9, maxFullWidth = 0, minWall = 1e9, maxWall = 0, monotonic = true, prev = -1;
    for (let i = 0; i <= n; i++) {
      const s = track.length * i / n;
      const hw = track.halfWidthAt(s), w = track.wallHeightAt(s);
      minFullWidth = Math.min(minFullWidth, hw * 2); maxFullWidth = Math.max(maxFullWidth, hw * 2);
      minWall = Math.min(minWall, w); maxWall = Math.max(maxWall, w);
      if (s < prev) monotonic = false; prev = s;
    }
    /* 渲染与物理一致性：取路面网格顶点，反查 (s, lateral)，与 surfaceY 对比 */
    const g = roadGeo.attributes.position;
    let maxDiff = 0, samples = 0;
    for (let i = 0; i < g.count; i += Math.max(1, Math.floor(g.count / 400))) {
      const x = g.getX(i), y = g.getY(i), z = g.getZ(i);
      const q = track.query(x, z);
      const expect = track.surfaceY(q.s, q.lateral);
      maxDiff = Math.max(maxDiff, Math.abs(y - expect)); samples++;
    }
    return {
      length: Math.round(track.length * 100) / 100,
      minFullWidth: Math.round(minFullWidth * 100) / 100, maxFullWidth: Math.round(maxFullWidth * 100) / 100,
      minWall: Math.round(minWall * 100) / 100, maxWall: Math.round(maxWall * 100) / 100,
      monotonic, heightConsistent: maxDiff < 0.02,
      heightDetail: { maxDiff: +maxDiff.toFixed(5), samples },
    };
  },
  archMeta() {
    const m = archGroup && archGroup.userData.meta;
    return m ? { s: m.s, span: +m.span.toFixed(2), crown: m.crown, clearance: +m.clearance.toFixed(2) } : null;
  },
  shadowOffset() {
    const st = vehicle.state;
    return { x: +(sun.position.x - st.x).toFixed(4), y: +(sun.position.y - st.y).toFixed(4), z: +(sun.position.z - st.z).toFixed(4) };
  },
  wallColorStats() {
    const out = [];
    scene.traverse(o => {
      if (o.isMesh && /canyon-wall/.test(o.name)) {
        const c = o.geometry.attributes.color;
        if (!c) { out.push({ name: o.name, colorAttr: null }); return; }
        let mn = [9, 9, 9], mx = [-9, -9, -9], sum = [0, 0, 0], L = [];
        for (let i = 0; i < c.count; i += 37) {
          for (let j = 0; j < 3; j++) { const val = c.getComponent ? c.getComponent(i, j) : c.array[i * 3 + j];
            mn[j] = Math.min(mn[j], val); mx[j] = Math.max(mx[j], val); sum[j] += val; }
          L.push(i);
        }
        const n = L.length;
        out.push({ name: o.name, colorAttr: true, count: c.count, min: mn.map(v => +v.toFixed(4)), max: mx.map(v => +v.toFixed(4)), avg: sum.map(v => +(v / n).toFixed(4)) });
      }
    });
    return out;
  },
  hide(name, visible) { let n = 0; scene.traverse(o => { if (o.name && o.name.indexOf(name) === 0) { o.visible = !!visible; n++; } }); render(); return n; },
  sceneInfo() {
    const out = [];
    scene.traverse(n => { if (n.isMesh || n.isPoints || n.isSprite) {
      const g = n.geometry; out.push({ name: n.name || n.type, tris: g && g.index ? g.index.count / 3 : (g && g.attributes.position ? g.attributes.position.count / 3 : null),
        visible: n.visible, inst: n.isInstancedMesh ? n.count : null, mat: n.material && n.material.type });
    }});
    return out;
  },
  input(o) { external.active = true; external.throttle = o.throttle ?? null; external.brake = o.brake ?? null; external.steer = o.steer ?? null; },
  inputOff() { external.active = false; external.throttle = external.brake = external.steer = null; },
  /* 碰撞/恢复事件账本（v0.2.0）：impact / release / unstick，全部由 vehicle.step 内真实接触产生 */
  collisions() { return { events: vehicle.events.slice(), wall: { ...vehicle.wall } }; },
  clearEvents() { vehicle.events.length = 0; return true; },
  /* 中心限位口径（证据脚本用它算「距雪堤还剩多少米」，不靠猜） */
  limits(s) {
    const hw = track.halfWidthAt(s);
    return { hw: +hw.toFixed(3), driveHalf: +track.driveHalfWidthAt(s).toFixed(3),
      bodyLim: +Math.max(0.5, Math.min(track.driveHalfWidthAt(s), hw - vehicle.p.bodyHalf - vehicle.p.wallMargin)).toFixed(3),
      bodyHalf: vehicle.p.bodyHalf, wallMargin: vehicle.p.wallMargin };
  },
  /* 车身朝向紧包围盒相对雪堤的横向余量（m）：>0 = 车轮未进雪堤 */
  wallClearance() {
    const st = vehicle.state;
    const lim = Math.max(0.5, Math.min(track.driveHalfWidthAt(st.s), track.halfWidthAt(st.s) - vehicle.p.bodyHalf - vehicle.p.wallMargin));
    return { s: +st.s.toFixed(2), lateral: +st.lateral.toFixed(3), lim: +lim.toFixed(3),
      clearanceM: +(lim - Math.abs(st.lateral)).toFixed(3) };
  },
  key(name, down) { if (name in keys) keys[name] = !!down; },
  state() {
    const st = vehicle.state;
    const camBox = vehicle.screenBox(camera, W0(), H0());
    return {
      s: Math.round(st.s * 100) / 100, lateral: Math.round(st.lateral * 1000) / 1000,
      x: st.x, z: st.z, y: st.y, heading: st.heading, v: st.v, steer: st.steer, steerAngle: st.steerAngle,
      yawRate: st.yawRate, hits: st.hits, hw: st.hw,
      t: +(st.t || 0).toFixed(3),
      touching: !!st.touching, wallPen: +(st.wallPen || 0).toFixed(4),
      recoverDeg: st.recoverDeg ?? null, unstick: st.unstick || 0,
      /* 位移方向 vs 车头航向的夹角（真实输入下应≈0；蟹行/横移时此值显著非零） */
      dispDir: st.dispDir ?? null,
      slipDeg: Math.round(Math.abs((st.slip || 0)) * 180 / Math.PI * 1000) / 1000,
      anchor: vehicle.anchor(new THREE.Vector3()).toArray().map(v => Math.round(v * 100) / 100),
      camPos: camera.position.toArray().map(v => Math.round(v * 100) / 100),
      camBox, model: vehicle.modelName, wheelNames: vehicle.wheelNames || null, loadError: vehicle.loadError || null,
    };
  },
  navInput(opts = {}) {
    /* 证据脚本的前视纯跟踪（PD）：只输出转向/油门/刹车建议，最终仍由真实键盘事件注入。
       要点：① 前视距离随车速伸长但有上限，避免在窄段切内线蹭壁；
             ② 弯前按两段曲率限速，一线天自动降速；
             ③ 终点前先松油再制动并真正停住，避免冲出 A 区撞末端；
             ④ weave 为可选的换道演示叠加量，由调用方按时间给出，不覆盖驾驶员基本控制。 */
    const st = vehicle.state;
    const hw = st.hw || 6;
    const look = clamp(NAV.lookMin + st.v * NAV.lookK, NAV.lookMin, NAV.lookMax);
    const g = track.frameAt(Math.min(track.length - 0.5, st.s + look));
    let err = Math.atan2(g.pos.x - st.x, g.pos.z - st.z) - st.heading;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    const a1 = track.frameAt(Math.min(track.length - 0.5, st.s + 16)).tan;
    const a2 = track.frameAt(Math.min(track.length - 0.5, st.s + 40)).tan;
    const bend = Math.abs(Math.atan2(a1.x * a2.z - a1.z * a2.x, a1.x * a2.x + a1.z * a2.z));
    let targetV = clamp(NAV.cruise - bend * NAV.bendGain - Math.abs(err) * NAV.errGain, NAV.minV, NAV.cruise);
    if (hw < NAV.narrowHw) targetV = Math.min(targetV, NAV.narrowV);
    const remain = track.length - st.s;
    if (remain < NAV.stopDist) targetV = remain < NAV.hardStop ? 0 : Math.min(targetV, (remain - NAV.hardStop) * 0.55);
    targetV = Math.max(0, targetV);
    /* 制动：巡航留 2.5 m/s 容差（避免频繁点刹），临近停车收紧到 0.05（否则会一直蠕行） */
    const tol = targetV < 3 ? 0.05 : 2.5;
    const brake = st.v > targetV + tol ? 1 : 0;
    const throttle = brake ? 0 : (st.v < targetV ? 1 : 0);
    const steer = clamp(err * NAV.gain - st.yawRate * NAV.damp + (opts.weave || 0), -1, 1);
    /* 出口最后 ~16 m：松油 + 持续制动，真正停住（否则会以 0.2 m/s 无限蠕行） */
    if (remain < NAV.hardStop + 6) return { steer: 0, targetV: 0, throttle: 0, brake: 1, err, bend, hw, remain, stopped: true };
    return { steer, targetV, throttle, brake, err, bend, hw, remain };
  },
  navTune(o) { if (o) Object.assign(NAV, o); return { ...NAV }; },
  /* 只推进一帧物理 + 相机（不渲染）：自检取样用，速度远快于 step()，不含任何画面证据 */
  simStep(dt) { simulate(dt); return this.state(); },
  /* 仅用于「调参」的快速仿真：不渲染、不截图、不产出交付证据（交付证据一律走真实键盘 + 截图）。
     参数与真实驾驶一致的油门/刹车/转向规则，用于在没有渲染开销的情况下确认 hits=0 与居中。 */
  simRun(seconds = 30, dt = 1 / 30, opts = {}) {
    if (opts.tune) Object.assign(NAV, opts.tune);
    const out = [];
    vehicle.reset(opts.s0 || 8);
    external.active = true;
    const n = Math.round(seconds / dt);
    const wp = opts.weavePlan || null;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      let weave = 0;
      if (wp && t >= wp.t0 && t <= wp.t1) {
        const u = (t - wp.t0) / (wp.t1 - wp.t0);
        weave = wp.amp * Math.sin(u * Math.PI * 2 * (wp.periods || 1.5)) * Math.sin(Math.PI * u);
      }
      const nav = this.navInput({ weave });
      external.throttle = nav.throttle; external.brake = nav.brake; external.steer = nav.steer;
      simulate(dt);
      if (i % 3 === 0) out.push({ t: +(t).toFixed(2), s: +vehicle.state.s.toFixed(2),
        lat: +vehicle.state.lateral.toFixed(2), v: +vehicle.state.v.toFixed(2), hits: vehicle.state.hits,
        steer: +vehicle.state.steer.toFixed(2), slip: +((vehicle.state.slip || 0) * 180 / Math.PI).toFixed(1),
        over: +Math.max(0, Math.abs(vehicle.state.lateral) - (vehicle.state.hw - 1.0)).toFixed(3) });
    }
    external.active = false; external.throttle = external.brake = external.steer = null;
    const last = out[out.length - 1];
    const sAt = (t) => { const e = out.find(o => o.t >= t); return e ? e.s : null; };
    return { frames: n, endS: last.s, endV: last.v, hits: last.hits, maxOver: Math.max(...out.map(o => o.over || 0)),
      maxLatAbs: Math.max(...out.map(o => Math.abs(o.lat))),
      maxSlipAbs: Math.max(...out.map(o => Math.abs(o.slip))), maxV: Math.max(...out.map(o => o.v)),
      sAt20: sAt(20), sAt25: sAt(25), sAt28: sAt(28), samples: out };
  },
  stats() {
    return { ...stats, draw: renderer.info.render.calls, tri: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      heap: (performance.memory && performance.memory.usedJSHeapSize) || null };
  },
  errors() { return errors.slice(); },
  shaderPrograms() { return renderer.info.programs.map(p => p.name); },
};

/* 启动：先渲染一次（编译着色器），再加载真实车模 */
render();
requestAnimationFrame(loop);
vehicle.load(new URL('../../assets/karts/tiger-kart-final.glb', import.meta.url).href, { shadow: TIER.shadow, fast: FAST })
  .then(() => { window.__ICE_V1__.ready = true; window.__ICE_V1__.info.model = vehicle.modelName; })
  .catch(err => { errors.push({ kind: 'load', message: String(err) }); window.__ICE_V1__.ready = true; });
