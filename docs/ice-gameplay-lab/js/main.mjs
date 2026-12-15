/* 冰雪大冒险 · 隔离玩法原型 ICE-GP v0.1（AGO-WB-REAL-002 / P1）
 * 复用冻结的 ICE-V1 A 区蓝冰峡谷样板（只读 import ../ice-v1/js/*，不改其任何文件、不扩 B/C/D 区），
 * 在其上叠加玩法层：
 *   - 玩家 = 滚动雪球（程序化球体，复用既有 Vehicle 物理/碰撞/追尾镜头/雪粉轮迹）
 *   - 表面分区：松雪 / 压实雪 / 冰面（低抓地，下限 0.34 保可通行）
 *   - 冰锥：按到达时间提前 1.6 s 预警，落下命中保留 62% 速度、0.8 s 加速受限（非重罚）
 *   - 雪人：每圈每个一次奖励（键=圈号:雪人ID），倒车/停留不刷
 *   - 分圈变化：晴朗雪道 → 暴风雪（横风/低能见度/密雪）→ 冰川改道（冰面外扩 10 m）→ 循环
 *   - 圈：A 区样板未闭环，跑到出口(s>=240)记一圈并复位回入口；圈号只增不减
 * 仅 127.0.0.1 隔离试玩；无网络请求、无存储、不写生产。
 */
import * as THREE from 'three';
import { TIERS, pickTier, SEED, MARKS, SUN_DIR as SUN_D, clamp, smoothstep } from '../../ice-v1/js/config.mjs';
import { Track } from '../../ice-v1/js/track.mjs';
import { buildCanyonWalls, buildSnowField, buildMeltPool } from '../../ice-v1/js/terrain.mjs';
import { makeIceMaterial, makeRoadMaterial, makeSnowMaterial, makeWaterMaterial, makeCrystalMaterial, iceNormalTexture, snowNormalTexture, glowTexture, iceRoughnessTexture } from '../../ice-v1/js/materials.mjs';
import { buildIceArch, buildPines, buildCrystals, buildEdgePosts, buildBerms, buildRocks } from '../../ice-v1/js/decor.mjs';
import { createPowder, createTrails, createSunGlow, createLightShafts } from '../../ice-v1/js/fx.mjs';
import { Vehicle } from '../../ice-v1/js/vehicle.mjs';
import { ChaseCamera } from '../../ice-v1/js/camera.mjs';
import { GP, ICICLES, SNOWMEN, phaseForLap, surfaceAt, gripAt, physicsMods, createGameState, stepGame } from './gameplay.mjs';

const Q = new URLSearchParams(location.search);
const FAST = Q.get('fast') === '1';
const errors = [];
const gpLog = [];
window.addEventListener('error', e => errors.push({ kind: 'error', message: String(e.message || e.error), at: performance.now() }));
window.addEventListener('unhandledrejection', e => errors.push({ kind: 'rejection', message: String(e.reason && (e.reason.stack || e.reason.message) || e.reason) }));
const origError = console.error.bind(console);
console.error = (...a) => { errors.push({ kind: 'console.error', message: a.map(String).join(' ').slice(0, 900) }); origError(...a); };
function logEvent(ev) {
  const o = { t: +gp.t.toFixed(3), ...ev };
  gpLog.push(o);
  if (gpLog.length > 300) gpLog.shift();
}

const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
} catch (e) {
  document.getElementById('err').style.display = 'grid';
  document.getElementById('err').textContent = '当前环境不支持 WebGL2，无法渲染冰雪玩法原型：' + e.message;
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
canvas.style.filter = 'contrast(1.045) saturate(1.06)';

/* ---------- 场景 / 天空 / 环境（沿用 ICE-V1 冻结样板同一套光照与素材） ---------- */
const scene = new THREE.Scene();
const BASE_FOG = 0.0008;
scene.fog = new THREE.FogExp2(new THREE.Color('#d6e8f4'), BASE_FOG);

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
const coldFill = new THREE.DirectionalLight(0x9fd2f4, 0.30);
coldFill.position.set(160, 90, -180); scene.add(coldFill);

/* ---------- 冻结赛道与素材（全程序化复用，0 新增外部资源） ---------- */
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
const baseRoadColor = roadMat.color.clone();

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

const powder = createPowder(scene, TIER.powder, glowTex);
const trails = createTrails(scene, TIER.trail, 0.24);
const sunGlow = createSunGlow(scene, glowTex, SUN_DIR_V, 820);
if (TIER.glow) createLightShafts(scene, glowTex, track, SUN_DIR_V);

/* ---------- 玩家：滚动雪球（复用 Vehicle 物理，仅把外观换成程序化球体） ---------- */
const vehicle = new Vehicle(track);
scene.add(vehicle.rig);
Object.assign(vehicle.p, { wheelbase: 1.05, maxSpeed: 19.0, accel: 7.2, brake: 13.0, drag: 0.5,
  latAccelMax: 11.0, steerMax: 0.5, steerRate: 3.0, returnRate: 4.5 });
const ballMat = new THREE.MeshStandardMaterial({ color: 0xf3fbff, roughness: 0.66, metalness: 0.0,
  envMap: envRT.texture, envMapIntensity: 0.55 });
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), ballMat);
ballMesh.castShadow = TIER.shadow; ballMesh.name = 'snowball';
vehicle.tilt.add(ballMesh);
vehicle.model = ballMesh; vehicle.localCenter = new THREE.Vector3(0, 0, 0); vehicle.modelName = 'procedural-snowball';
vehicle.anchor = out => out.set(vehicle.state.x, vehicle.state.y + gp.radius, vehicle.state.z);
const chase = new ChaseCamera(camera, track);

const gp = createGameState();
vehicle.reset(GP.startS);

function applyBallVisual() {
  const r = gp.radius;
  ballMesh.scale.setScalar(r);
  ballMesh.position.set(0, r - vehicle.p.bodyLift, 0);
  ballMesh.rotation.x = vehicle.state.spin * (0.52 / r);
  vehicle.p.bodyHalf = r + 0.10;
  vehicle.p.trackHalf = Math.max(0.25, r * 0.70);
  vehicle.p.frontZ = r * 0.50; vehicle.p.rearZ = -r * 0.55;
}

/* ---------- 冰锥（悬挂 + 地面预警圈）与雪人（3 球 + 眼 + 胡萝卜鼻） ---------- */
const icicleGeo = new THREE.ConeGeometry(0.16, 1.15, 6);
icicleGeo.rotateX(Math.PI); icicleGeo.translate(0, -0.575, 0);
const ringGeo = new THREE.RingGeometry(GP.icicle.radius * 0.85, GP.icicle.radius * 1.08, 28);
const icicleObjs = ICICLES.map(ic => {
  const f = track.frameAt(ic.s);
  const gy = track.surfaceY(ic.s, ic.lateral);
  const x = f.pos.x + f.lat.x * ic.lateral, z = f.pos.z + f.lat.z * ic.lateral;
  const hangY = gy + 6.4;
  const mesh = new THREE.Mesh(icicleGeo, iceMat);
  mesh.position.set(x, hangY, z); mesh.name = 'gp-icicle-' + ic.id; mesh.castShadow = false;
  scene.add(mesh);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffc857, transparent: true,
    opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(x, gy + 0.05, z); ring.visible = false; ring.name = 'gp-warn-' + ic.id;
  scene.add(ring);
  /* 预警光柱：让 1.6 s 预警在雪雾里也能一眼看见 */
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.30, 5.2, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffcf5a, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false }));
  beacon.position.set(x, gy + 2.6, z); beacon.visible = false; beacon.name = 'gp-beacon-' + ic.id;
  scene.add(beacon);
  return { ic, mesh, ring, beacon, x, z, gy, hangY };
});
const ringActive = new Map();

function syncIcicleVisuals(dt) {
  ringActive.clear();
  for (const o of icicleObjs) {
    const rec = gp.icicles[o.ic.id];
    const mv = o.mesh, ring = o.ring;
    if (!rec || rec.state === 'idle') {
      mv.visible = true; mv.position.set(o.x, o.hangY, o.z); mv.rotation.set(0, 0, 0);
      ring.visible = false; o.beacon.visible = false;
    } else if (rec.state === 'warn') {
      ring.visible = true; o.beacon.visible = true; ringActive.set(o.ic.id, rec.t);
      const pulse = 0.5 + 0.5 * Math.sin(gp.t * 14);
      ring.material.opacity = 0.42 + 0.5 * pulse;
      const s = 1 + 0.14 * pulse; ring.scale.set(s, s, 1);
      o.beacon.material.opacity = 0.28 + 0.30 * pulse;
      const drop = rec.t < 0.18 ? (0.18 - rec.t) / 0.18 : 0;
      mv.visible = true;
      mv.position.set(o.x + Math.sin(gp.t * 60) * 0.03, o.hangY - drop * (o.hangY - o.gy - 0.35), o.z);
      mv.rotation.set(0, 0, Math.sin(gp.t * 45) * 0.05);
    } else {
      ring.visible = false; o.beacon.visible = false;
      mv.visible = true;
      mv.position.set(o.x, o.gy + 0.16, o.z);
      mv.rotation.set(0, 0, 1.25);
    }
  }
}

const snowBodyMat = new THREE.MeshStandardMaterial({ color: 0xf6fcff, roughness: 0.8, metalness: 0 });
const snowDarkMat = new THREE.MeshStandardMaterial({ color: 0x1b242c, roughness: 0.6 });
const carrotMat = new THREE.MeshStandardMaterial({ color: 0xf08a2e, roughness: 0.7 });
function makeSnowman() {
  const g = new THREE.Group();
  const add = (geo, mat, y, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(0, y, z); m.castShadow = TIER.shadow; g.add(m); return m; };
  add(new THREE.SphereGeometry(0.72, 16, 12), snowBodyMat, 0.70);
  add(new THREE.SphereGeometry(0.50, 14, 10), snowBodyMat, 1.50);
  add(new THREE.SphereGeometry(0.36, 14, 10), snowBodyMat, 2.10);
  add(new THREE.SphereGeometry(0.055, 8, 6), snowDarkMat, 2.17, 0.31).position.x = -0.12;
  add(new THREE.SphereGeometry(0.055, 8, 6), snowDarkMat, 2.17, 0.31).position.x = 0.12;
  const nose = add(new THREE.ConeGeometry(0.07, 0.34, 8), carrotMat, 2.08, 0.48);
  nose.rotation.x = Math.PI / 2;
  return g;
}
const snowmanObjs = SNOWMEN.map(sm => {
  const f = track.frameAt(sm.s);
  const gy = track.surfaceY(sm.s, sm.lateral);
  const g = makeSnowman();
  g.position.set(f.pos.x + f.lat.x * sm.lateral, gy, f.pos.z + f.lat.z * sm.lateral);
  g.rotation.y = Math.atan2(-f.lat.x, -f.lat.z);
  g.name = 'gp-' + sm.id;
  scene.add(g);
  return { sm, g };
});
function syncSnowmanVisuals() {
  for (const o of snowmanObjs) o.g.visible = !gp.collected[gp.lap + ':' + o.sm.id];
}

/* ---------- 输入（键盘 / 触屏 / 证据注入同一通道） ---------- */
const keys = { up: false, down: false, left: false, right: false };
const isUi = t => !!(t && t.closest && t.closest('#hud,#tip,#driveTip,#warn'));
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
let touchSteer = 0, touchThrottle = 0;
canvas.addEventListener('pointerdown', e => {
  const half = e.clientX < W0() / 2 ? 1 : -1;
  touchSteer = half; touchThrottle = 1;
  if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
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

const external = { throttle: null, brake: null, steer: null, active: false };
function readInput() {
  if (external.active) {
    return { throttle: external.throttle ?? 0, brake: external.brake ?? 0, steer: external.steer ?? 0 };
  }
  const throttle = Math.max(keys.up ? 1 : 0, touchThrottle);
  const brake = keys.down ? 1 : 0;
  const steer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0) || touchSteer;
  return { throttle, brake, steer };
}

/* ---------- 主模拟 ---------- */
const stats = { frames: 0, fps: 0, lastFpsT: performance.now(), frameMs: 0 };
let manual = false;
let trailAccum = 0, lastNow = performance.now();
let curPhase = '';
let warnShow = false;

function applyPhaseVisuals(phaseId) {
  if (phaseId === curPhase) return;
  curPhase = phaseId;
  const ph = phaseForLap(gp.lap);
  scene.fog.density = BASE_FOG * ph.fogMul;
  hemi.intensity = ph.id === 'blizzard' ? 0.72 : 0.85;
  sun.intensity = ph.id === 'blizzard' ? 2.55 : 3.2;
  roadMat.color.copy(baseRoadColor);
  if (ph.id === 'glacier') roadMat.color.lerp(new THREE.Color(0x8fd0ff), 0.24);
  roadMat.needsUpdate = true;
  if (ph.id === 'blizzard') scene.background = skyTextureBlizzard(); else scene.background = skyDay;
}
const skyDay = scene.background;
let skyStorm = null;
function skyTextureBlizzard() {
  if (skyStorm) return skyStorm;
  const c = document.createElement('canvas'); c.width = 8; c.height = 512;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#5d7488'); g.addColorStop(0.5, '#9fb3c4'); g.addColorStop(1, '#d7e3ec');
  x.fillStyle = g; x.fillRect(0, 0, 8, 512);
  skyStorm = new THREE.CanvasTexture(c); skyStorm.colorSpace = THREE.SRGBColorSpace;
  return skyStorm;
}

function updateShadowFrustum() {
  const st = vehicle.state;
  sun.position.set(st.x + SUN_DIR_V.x * 230, st.y + SUN_DIR_V.y * 230, st.z + SUN_DIR_V.z * 230);
  sun.target.position.set(st.x, st.y, st.z);
  sun.target.updateMatrixWorld();
}

const _anchor = new THREE.Vector3();
function simulate(dt) {
  const input = readInput();
  const st = vehicle.state;
  const mods = physicsMods(st.s, gp.lap, gp.slowT > 0);
  vehicle.p.latAccelMax = mods.latAccelBase * mods.latAccelMul;
  vehicle.p.brake = mods.brakeBase * mods.brakeMul;
  vehicle.p.accel = mods.accelBase * mods.accelMul;
  vehicle.step(dt, input);

  /* 暴风雪横风：轻微侧推（会被雪堤碰撞约束，不会推出赛道） */
  if (mods.windAccel > 0 && st.v > 0.5) {
    const q = track.query(st.x, st.z, st.hint);
    const f = track.frameAt(q.s);
    st.x += f.lat.x * mods.windAccel * dt;
    st.z += f.lat.z * mods.windAccel * dt;
  }

  const events = stepGame(gp, { s: st.s, lateral: st.lateral, v: st.v }, dt);
  for (const ev of events) {
    if (ev.type === 'icicle-hit') {
      st.v = Math.max(0, st.v * ev.keep);      // 命中保留 62% 速度（配合 slowT=0.8 的加速受限）
      ev.vAfter = +st.v.toFixed(3);
      logEvent(ev);
    } else if (ev.type === 'snowman' || ev.type === 'warn' || ev.type === 'icicle-miss') {
      logEvent(ev);
    } else if (ev.type === 'lap-complete') {
      logEvent(ev);
      vehicle.reset(GP.startS);
      vehicle.events.length = 0;
      syncSnowmanVisuals();
    }
  }

  applyPhaseVisuals(mods.phase);
  applyBallVisual();
  syncIcicleVisuals(dt);

  const st2 = vehicle.state;
  if (st2.v > 4 && TIER.powder > 0) {
    const n = Math.min(4, Math.ceil(st2.v * dt * 1.2 * mods.snowMul));
    for (let i = 0; i < n; i++) {
      const c = i % 2 ? vehicle.contact.rearL : vehicle.contact.rearR;
      powder.spawn(c.x, c.y + 0.06, c.z, st2.v, Math.sin(st2.heading + Math.PI), Math.cos(st2.heading + Math.PI));
    }
  }
  powder.update(dt);
  trailAccum += dt;
  if (st2.v > 2 && trailAccum > 0.09) {
    trailAccum = 0;
    const halfW = Math.max(0.18, gp.radius * 0.55);
    const mk = (c, idx) => {
      const l = new THREE.Vector3(c.x - Math.cos(st2.heading) * halfW, c.y, c.z + Math.sin(st2.heading) * halfW);
      const r = new THREE.Vector3(c.x + Math.cos(st2.heading) * halfW, c.y, c.z - Math.sin(st2.heading) * halfW);
      trails.push(idx, l, r);
    };
    mk(vehicle.contact.rearL, 0); mk(vehicle.contact.rearR, 1);
  }
  trails.fade(dt);
  updateShadowFrustum();
  if (!chase.free) chase.update(dt, vehicle.anchor(_anchor), st2.heading, st2.v);
  sunGlow.position.set(camera.position.x + SUN_DIR_V.x * 820, camera.position.y + SUN_DIR_V.y * 820, camera.position.z + SUN_DIR_V.z * 820);
}

function render() { renderer.render(scene, camera); }

function hud() {
  const st = vehicle.state;
  const $ = id => document.getElementById(id);
  if ($('fps')) $('fps').textContent = stats.fps + ' FPS';
  if ($('draw')) $('draw').textContent = renderer.info.render.calls;
  if ($('tri')) $('tri').textContent = (renderer.info.render.triangles / 1000).toFixed(0) + 'k';
  if ($('spd')) $('spd').textContent = (st.v * 3.6).toFixed(0);
  const ph = phaseForLap(gp.lap);
  if ($('lap')) $('lap').textContent = gp.lap;
  if ($('phase')) $('phase').textContent = ph.name;
  if ($('grip')) $('grip').textContent = gripAt(st.s, gp.lap).toFixed(2);
  if ($('rad')) $('rad').textContent = gp.radius.toFixed(2);
  if ($('score')) $('score').textContent = gp.score;
  if ($('surf')) $('surf').textContent = surfaceAt(st.s, ph.id).label + (gp.slowT > 0 ? ' · 减速中' : '');
  const warnEl = $('warn');
  if (warnEl) {
    if (ringActive.size) {
      let minT = 9, id = '';
      for (const [k, t] of ringActive) if (t < minT) { minT = t; id = k; }
      warnEl.style.display = 'block';
      warnEl.textContent = '⚠ 冰锥预警 ' + id + ' · ' + minT.toFixed(1) + ' s 后落下';
      warnShow = true;
    } else if (warnShow) {
      warnEl.style.display = 'none'; warnShow = false;
    }
  }
}

function loop(now) {
  requestAnimationFrame(loop);
  if (manual) { lastNow = now; return; }
  const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
  lastNow = now;
  const t0 = performance.now();
  simulate(dt);
  render();
  hud();
  const ms = performance.now() - t0;
  stats.frameMs = stats.frameMs ? stats.frameMs * 0.9 + ms * 0.1 : ms;
  stats.frames++;
  if (now - stats.lastFpsT > 500) {
    stats.fps = Math.round(stats.frames * 1000 / (now - stats.lastFpsT));
    stats.frames = 0; stats.lastFpsT = now;
  }
}

/* ---------- 证据驾驶员（只输出油门/刹车/转向；用于可复现证据，不是游戏功能） ---------- */
function navInput(opts = {}) {
  const st = vehicle.state;
  const look = clamp(6 + st.v * 0.55, 6, 15);
  const g = track.frameAt(Math.min(track.length - 0.5, st.s + look));
  const lat = opts.lateral != null ? opts.lateral : 0;
  const tx = g.pos.x + g.lat.x * lat, tz = g.pos.z + g.lat.z * lat;
  let err = Math.atan2(tx - st.x, tz - st.z) - st.heading;
  while (err > Math.PI) err -= Math.PI * 2;
  while (err < -Math.PI) err += Math.PI * 2;
  const a1 = track.frameAt(Math.min(track.length - 0.5, st.s + 12)).tan;
  const a2 = track.frameAt(Math.min(track.length - 0.5, st.s + 34)).tan;
  const bend = Math.abs(Math.atan2(a1.x * a2.z - a1.z * a2.x, a1.x * a2.x + a1.z * a2.z));
  const hw = track.halfWidthAt(st.s);
  let targetV = clamp((opts.cruise || 12) - bend * 26 - Math.abs(err) * 6, 4.5, opts.cruise || 12);
  if (hw < 5.6) targetV = Math.min(targetV, 10.5);
  if (opts.stopAt != null) {
    const remain = opts.stopAt - st.s;
    targetV = Math.min(targetV, Math.max(0, remain * 0.8));
  }
  const brake = st.v > targetV + 1.8 ? 1 : 0;
  const throttle = brake ? 0 : (st.v < targetV ? 1 : 0);
  const steer = clamp(err * 1.5 - st.yawRate * 0.22, -1, 1);
  return { throttle, brake, steer };
}

/* ---------- 证据 API ---------- */
window.__ICE_GP__ = {
  version: GP.version,
  info: {
    tag: GP.version, three: THREE.REVISION, tier: TIER.key, dpr: renderer.getPixelRatio(),
    trackLength: Math.round(track.length * 10) / 10, zone: 'A', expansionApproved: false,
    seed: SEED, gp: { baseRadius: GP.baseRadius, maxRadius: GP.maxRadius, gripFloor: GP.gripFloor,
      slowKeep: GP.slow.keep, slowTime: GP.slow.time, icicleLead: GP.icicle.lead },
    surfaces: GP.trackLength, icicles: ICICLES.length, snowmen: SNOWMEN.length,
    features: { sRGB: renderer.outputColorSpace === THREE.SRGBColorSpace, aces: renderer.toneMapping === THREE.ACESFilmicToneMapping,
      pmrem: !!scene.environment, shadows: renderer.shadowMap.enabled },
    model: vehicle.modelName, reusedEngine: 'docs/ice-v1 (frozen, read-only import)', network: false,
  },
  ready: false,
  setManual(v) { manual = !!v; lastNow = performance.now(); },
  step(dt) {
    const t0 = performance.now();
    simulate(dt); render(); hud();
    const gl = renderer.getContext();
    if (!this._px) this._px = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this._px);
    const ms = performance.now() - t0;
    stats.frameMs = stats.frameMs ? stats.frameMs * 0.8 + ms * 0.2 : ms;
    stats.fps = Math.round(1000 / stats.frameMs);
    return this.state();
  },
  measure(n = 40) {
    const gl = renderer.getContext();
    const pix = new Uint8Array(4);
    const sync = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pix); };
    simulate(0.016); render(); sync();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { simulate(0.016); render(); sync(); }
    const ms = (performance.now() - t0) / n;
    return { frames: n, avgFrameMs: Math.round(ms * 100) / 100, fps: Math.round(1000 / ms * 10) / 10,
      drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
  },
  respawn(s = GP.startS) {
    vehicle.reset(s);
    vehicle.events.length = 0;
    chase.free = false; chase.yaw = vehicle.state.heading; chase.back = chase.p.back; chase.height = chase.p.height;
    applyBallVisual();
    for (let i = 0; i < 30; i++) simulate(1 / 60);
    render();
    return this.state();
  },
  reseed() { vehicle.reset(GP.startS); const fresh = createGameState(); Object.assign(gp, fresh); gpLog.length = 0; return this.state(); },
  pose(name) {
    const P = { entrance: 10, canyon: 58, arch: 112, curve: 158, pool: 184 };
    const s = typeof name === 'number' ? name : P[name]; if (s == null) return null;
    vehicle.reset(s);
    chase.free = false; chase.yaw = vehicle.state.heading; chase.back = chase.p.back; chase.height = chase.p.height;
    for (let i = 0; i < 40; i++) simulate(1 / 60);
    render(); hud();
    return this.state();
  },
  debugCam(o) { chase.free = true; camera.position.set(o.x, o.y, o.z); camera.lookAt(o.tx, o.ty, o.tz);
    camera.updateMatrixWorld(); render(); return camera.position.toArray(); },
  input(o) { external.active = true; external.throttle = o.throttle ?? null; external.brake = o.brake ?? null; external.steer = o.steer ?? null; },
  inputOff() { external.active = false; external.throttle = external.brake = external.steer = null; },
  key(name, down) { if (name in keys) keys[name] = !!down; },
  events() { return gpLog.slice(); },
  clearEvents() { gpLog.length = 0; return true; },
  /* 自动驾驶员快速仿真（不渲染、不产出画面证据）：可复现测试整圈/多圈/冰锥/雪人。 */
  autoRun(seconds = 10, dt = 1 / 30, opts = {}) {
    const out = [];
    const n = Math.round(seconds / dt);
    external.active = true;
    for (let i = 0; i < n; i++) {
      const nav = navInput(opts);
      external.throttle = nav.throttle; external.brake = nav.brake; external.steer = nav.steer;
      simulate(dt);
      if (i % 6 === 0) {
        const st = vehicle.state;
        out.push({ t: +(i * dt).toFixed(2), s: +st.s.toFixed(2), lat: +st.lateral.toFixed(2), v: +st.v.toFixed(2),
          lap: gp.lap, phase: gp.phase, grip: gripAt(st.s, gp.lap), radius: gp.radius, score: gp.score, slowT: +gp.slowT.toFixed(2) });
      }
    }
    external.active = false; external.throttle = external.brake = external.steer = null;
    return { frames: n, samples: out, end: this.state() };
  },
  /* 直接观察某里程/圈号的表面与物理修正（只读纯函数） */
  probe(s, lap, slow = false) { return physicsMods(s, lap, slow); },
  state() {
    const st = vehicle.state;
    const ph = phaseForLap(gp.lap);
    const warn = [];
    for (const ic of ICICLES) {
      const r = gp.icicles[ic.id];
      if (r && r.state === 'warn') warn.push({ id: ic.id, remain: +r.t.toFixed(2), s: ic.s, lateral: ic.lateral });
    }
    const snapped = k => Math.round(k * 100) / 100;
    return {
      s: snapped(st.s), lateral: Math.round(st.lateral * 1000) / 1000, x: snapped(st.x), z: snapped(st.z), y: snapped(st.y),
      v: snapped(st.v), speedKmh: Math.round(st.v * 3.6), heading: snapped(st.heading),
      lap: gp.lap, maxLap: gp.maxLap, phase: ph.id, phaseName: ph.name, surface: surfaceAt(st.s, ph.id),
      grip: gripAt(st.s, gp.lap), radius: gp.radius, score: gp.score, slowT: +gp.slowT.toFixed(3),
      t: +gp.t.toFixed(3), warnings: warn, icicles: JSON.parse(JSON.stringify(gp.icicles)),
      collected: Object.keys(gp.collected), laps: gp.laps.slice(),
      fogDensity: +(scene.fog.density).toFixed(5), windAccel: ph.wind,
      touching: !!st.touching, wallPen: +(st.wallPen || 0).toFixed(4), hits: st.hits || 0,
      anchor: vehicle.anchor(new THREE.Vector3()).toArray().map(snapped),
      camPos: camera.position.toArray().map(snapped), model: vehicle.modelName,
    };
  },
  errors() { return errors.slice(); },
  stats() { return { ...stats, draw: renderer.info.render.calls, tri: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }; },
  frozenMeta() { return { zone: 'A', expansionApproved: false, trackLength: +track.length.toFixed(2) }; },
};

applyPhaseVisuals('normal');
applyBallVisual();
vehicle.sync(true);
syncSnowmanVisuals();
syncIcicleVisuals(0);
render();
hud();
window.__ICE_GP__.ready = true;
requestAnimationFrame(loop);
