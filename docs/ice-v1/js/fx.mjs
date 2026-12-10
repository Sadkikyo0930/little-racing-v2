/* ICE-V1 特效模块
 * 1 雪粉：绑定轮胎接地点的粒子池（固定容量，不在每帧创建几何/纹理）
 * 2 轮迹：沿真实轨迹铺设的缎带，按时间淡出（每条 = 一段可复用环形缓冲）
 * 3 局部辉光：太阳与重点冰晶的加性精灵（克制 Bloom，不做全屏泛光）
 * 4 间隙阳光：一线天/拱门的体积光薄片（加性，随视角不强闪）
 */
import * as THREE from 'three';
import { clamp, mulberry32, SEED } from './config.mjs';

/* ---------- 雪粉粒子池 ---------- */
export function createPowder(scene, max, glowTex) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    uniforms: { uColor: { value: new THREE.Color(0xf4fbff) } },
    vertexShader: `attribute float aSize; attribute float aAlpha; varying float vA;
      void main(){ vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (420.0 / max(0.6, -mv.z)); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying float vA;
      void main(){ vec2 d = gl_PointCoord - vec2(0.5); float r = length(d);
        float a = smoothstep(0.5, 0.12, r) * vA; if (a <= 0.002) discard;
        gl_FragColor = vec4(uColor, a); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  const parts = new Array(max);
  for (let i = 0; i < max; i++) parts[i] = { x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, ttl: 1, s: 0.3 };
  let cursor = 0;
  return {
    mesh: points,
    count: max,
    spawn(x, y, z, speed, dirX, dirZ) {
      const p = parts[cursor]; cursor = (cursor + 1) % max;
      p.x = x; p.y = y; p.z = z;
      p.vx = dirX * (0.6 + speed * 0.06) + (Math.random() - 0.5) * 1.4;
      p.vy = 0.7 + Math.random() * 1.5; p.vz = dirZ * (0.6 + speed * 0.06) + (Math.random() - 0.5) * 1.4;
      p.life = 0; p.ttl = 0.55 + Math.random() * 0.6; p.s = 0.18 + Math.random() * 0.26;
    },
    update(dt) {
      for (let i = 0; i < max; i++) {
        const p = parts[i];
        if (p.life >= p.ttl) { pos[i * 3 + 1] = -999; alpha[i] = 0; continue; }
        p.life += dt;
        p.vy -= 3.4 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.vx *= 0.96; p.vz *= 0.96;
        const k = 1 - p.life / p.ttl;
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
        size[i] = p.s * (1.4 - 0.6 * k);
        alpha[i] = 0.55 * k * k;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
    },
  };
}

/* ---------- 轮迹缎带 ---------- */
export function createTrails(scene, maxSeg, width = 0.20) {
  const group = new THREE.Group(); group.name = 'wheel-trails';
  const make = () => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(maxSeg * 2 * 3), alp = new Float32Array(maxSeg * 2);
    const idx = [];
    for (let i = 0; i < maxSeg - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alp, 1));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(0xdff2ff) } },
      vertexShader: `attribute float aAlpha; varying float vA;
        void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying float vA;
        void main(){ if (vA <= 0.01) discard; gl_FragColor = vec4(uColor, vA * 0.55); }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    group.add(mesh);
    return { mesh, geo, pos, alp, head: 0, count: 0 };
  };
  const trails = [make(), make()];
  scene.add(group);
  return {
    group,
    push(index, left, right) {
      const t = trails[index % 2];
      const i = t.head;
      const o = i * 6;
      t.pos[o] = left.x; t.pos[o + 1] = left.y; t.pos[o + 2] = left.z;
      t.pos[o + 3] = right.x; t.pos[o + 4] = right.y; t.pos[o + 5] = right.z;
      t.alp[i * 2] = 1; t.alp[i * 2 + 1] = 1;
      t.head = (i + 1) % maxSeg;
      t.count = Math.min(maxSeg, t.count + 1);
      if (t.head === 0 && t.count >= maxSeg) { /* 环形绕回：清空旧段 */ t.count = maxSeg; }
    },
    fade(dt) {
      for (const t of trails) {
        let dirty = false;
        for (let i = 0; i < maxSeg * 2; i++) {
          if (t.alp[i] > 0) { t.alp[i] = Math.max(0, t.alp[i] - dt * 0.22); dirty = true; }
        }
        if (dirty) { t.geo.attributes.position.needsUpdate = true; t.geo.attributes.aAlpha.needsUpdate = true; }
      }
    },
  };
}

/* ---------- 太阳辉光（局部加性精灵） ---------- */
export function createSunGlow(scene, glowTex, sunDir, distance = 900) {
  const mat = new THREE.SpriteMaterial({ map: glowTex, color: 0xfff0cf, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.position.copy(sunDir).multiplyScalar(distance);
  sp.scale.setScalar(260);
  sp.name = 'sun-glow';
  scene.add(sp);
  return sp;
}

/* ---------- 间隙阳光薄片（一线天 / 拱门） ---------- */
export function createLightShafts(scene, glowTex, track, sunDir) {
  const group = new THREE.Group(); group.name = 'light-shafts';
  const spots = [96, 134];
  for (const s of spots) {
    const f = track.frameAt(s);
    const g = new THREE.PlaneGeometry(5.5, 40, 1, 1);
    const mat = new THREE.MeshBasicMaterial({
      map: glowTex, color: 0xffeed2, transparent: true, opacity: 0.085,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      /* 中心亮、四边全透明：竖向光柱不该有硬边 */
    });
    const m = new THREE.Mesh(g, mat);
    m.position.set(f.pos.x, track.surfaceY(s, 0) + 16, f.pos.z);
    m.rotation.set(0.10, Math.atan2(sunDir.x, sunDir.z) + 0.35, 0.06);
    group.add(m);
  }
  scene.add(group);
  return group;
}
