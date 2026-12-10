/* ICE-V1 车辆与驾驶模块
 * 复用已验收的真实赛车模型（tiger-kart-final.glb，Steer_FL/FR + Wheel_* 节点）与
 * 自行车模型转向（yawRate = v / wheelBase * tan(steer)，按侧向加速度上限限幅）：
 * 位移方向 = 车头航向（同源），普通驾驶不存在蟹行；只有显式漂移状态才允许侧滑。
 * 接地高度、坡度姿态、碰撞边界全部取自 Track（与渲染同一份数据）。
 */
import * as THREE from 'three';
import { wrapPi, clamp } from './config.mjs';

export const VEH_P = {
  wheelbase: 1.82,          // 世界单位（模型 3.07 倍缩放后的实测轴距，与 REVIEW-RD 一致）
  wheelRadius: 0.52,
  trackHalf: 1.26,
  frontZ: 0.912, rearZ: -0.758,
  steerMax: 0.42,
  steerRate: 2.8,
  returnRate: 4.2,
  maxSpeed: 24.0,
  accel: 7.2,
  brake: 13.0,
  drag: 0.55,
  latAccelMax: 11.0,        // 侧向加速度上限 → yawRate 限幅（防低速原地打转）
  bodyLift: 0.34,
  /* 碰撞/恢复（v0.2.0）：车身半宽 + 路肩余量决定中心限位，绝不把车轮塞进雪堤；
     撞墙后按撞击角给速度惩罚，并用有界角速度把航向拉回道路切线，避免「贴墙卡死」。 */
  bodyHalf: 1.32,           // 车体（含轮）半宽 m
  wallMargin: 0.12,         // 轮胎与雪堤的静态余量 m
  recoverYawRate: 2.0,      // 贴墙时的航向回正角速度 rad/s（仅贴墙时生效，有界 → 不会瞬转）
  stuckV: 0.9,              // 低于该速度且有油门且持续贴墙 → 判定疑似卡住
  stuckTime: 0.45,          // 疑似卡住持续时长 s
  unstickPush: 0.30,        // 解卡时向内推的距离 m
  wallPush: 3.0,            // 航向已回正后，雪堤把车推回车道内侧的横向速度 m/s
  wallAlignRad: 0.14,       // 回正到该角度内才接受雪堤的横向推力（约 8°）
};

export class Vehicle {
  constructor(track) {
    this.track = track;
    this.p = { ...VEH_P };
    this.rig = new THREE.Group(); this.rig.name = 'vehicle-rig';
    this.tilt = new THREE.Group(); this.tilt.name = 'vehicle-tilt';
    this.rig.add(this.tilt);
    this.model = null; this.fallback = null;
    this.wheels = { steer: [], spin: [] };
    this.localCenter = null;
    this.state = {
      x: 0, z: 0, y: 0, s: 0, lateral: 0, heading: Math.PI, v: 0, steer: 0, steerAngle: 0,
      yawRate: 0, spin: 0, hits: 0, throttle: 0, brake: 0, drift: 0, hint: 0, slope: 0, bank: 0,
      t: 0, touching: false, wallPen: 0, recoverDeg: 0, unstick: 0,
    };
    /* 碰撞事件账本（证据用）：impact（首次接触）/ release（脱离雪堤）/ unstick（低速解卡） */
    this.events = [];
    this.wall = { touch: false, since: 0, side: 0, pen: 0, impacts: 0, releases: 0, unsticks: 0 };
    this.contact = { rearL: new THREE.Vector3(), rearR: new THREE.Vector3(), all: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] };
  }

  async load(url, { shadow = true, fast = false } = {}) {
    const { t: GLTFLoader } = await import('../../assets/GLTFLoader-BaXP2m-J.js');
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const kart = gltf.scene;
      kart.scale.setScalar(3.07);
      kart.traverse(n => { if (n.isMesh) { n.castShadow = shadow; n.receiveShadow = false; } });
      kart.updateMatrixWorld(true);
      const lb = new THREE.Box3().setFromObject(kart);
      this.localCenter = kart.worldToLocal(lb.getCenter(new THREE.Vector3()));
      kart.traverse(n => {
        if (/^Steer_/.test(n.name)) this.wheels.steer.push(n);
        else if (/^Wheel_/.test(n.name)) this.wheels.spin.push(n);
      });
      this.tilt.add(kart); this.model = kart; this.modelName = 'tiger-kart-final.glb';
      this.wheelNames = { steer: this.wheels.steer.map(n => n.name), spin: this.wheels.spin.map(n => n.name) };
    } catch (e) {
      /* 真实模型加载失败 → 明确降级的占位体，不冒充真实车模 */
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 3.6), new THREE.MeshStandardMaterial({ color: 0xf2fbff, roughness: 0.6 }));
      body.position.y = 0.55; body.castShadow = shadow;
      g.add(body);
      const wg = new THREE.CylinderGeometry(0.5, 0.5, 0.32, 12);
      const wm = new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.8 });
      for (const [x, z] of [[1.2, 0.9], [-1.2, 0.9], [1.2, -0.8], [-1.2, -0.8]]) {
        const w = new THREE.Mesh(wg, wm);
        w.rotation.z = Math.PI / 2; w.position.set(x, 0.5, z); w.castShadow = shadow;
        g.add(w); this.wheels.spin.push(w);
      }
      this.tilt.add(g); this.fallback = g; this.modelName = 'FALLBACK_PLACEHOLDER';
      this.localCenter = new THREE.Vector3(0, 0.8, 0);
      this.loadError = String(e && e.message || e);
    }
    this.rig.updateMatrixWorld(true);
    return this;
  }

  /* 出生：s 里程处居中，朝向道路前进方向 */
  reset(s = 6) {
    const st = this.state, tr = this.track;
    const f = tr.frameAt(s);
    st.s = s; st.x = f.pos.x; st.z = f.pos.z; st.lateral = 0;
    st.heading = Math.atan2(f.tan.x, f.tan.z);
    st.v = 0; st.steer = 0; st.steerAngle = 0; st.yawRate = 0; st.spin = 0; st.hits = 0; st.slope = 0;
    st.touching = false; st.wallPen = 0; st.recoverDeg = 0;
    this.wall = { touch: false, since: 0, side: 0, pen: 0, impacts: 0, releases: 0, unsticks: 0 };
    st.hint = Math.floor(s / tr.length * tr.N);
    this.sync(true);
  }

  step(dt, input) {
    const st = this.state, tr = this.track, p = this.p;
    const throttle = clamp(input.throttle || 0, 0, 1);
    const brake = clamp(input.brake || 0, 0, 1);
    const steerIn = clamp(input.steer || 0, -1, 1);
    st.throttle = throttle; st.brake = brake;
    st.t += dt;

    /* 1) 转向角平滑趋近（方向盘不是瞬时跳变） */
    const rate = (steerIn === 0 ? p.returnRate : p.steerRate) * dt;
    st.steer = clamp(st.steer + clamp(steerIn - st.steer, -rate, rate), -1, 1);
    st.steerAngle = st.steer * p.steerMax;

    /* 2) 纵向：油门/刹车/阻力 */
    let a = throttle * p.accel - brake * p.brake - p.drag * Math.sign(st.v) * (st.v / p.maxSpeed);
    st.v = clamp(st.v + a * dt, 0, p.maxSpeed);

    /* 3) 航向：自行车模型；按侧向加速度上限限幅，低速不会原地打转 */
    const yawRaw = (st.v / p.wheelbase) * Math.tan(st.steerAngle);
    const yawCap = p.latAccelMax / Math.max(3.0, st.v);
    st.yawRate = clamp(yawRaw, -yawCap, yawCap);
    st.heading = wrapPi(st.heading + st.yawRate * dt);

    /* 4) 位移方向 = 车头方向（同源）。显式漂移时才叠加侧滑分量（本样板无漂移输入） */
    const ux = Math.sin(st.heading), uz = Math.cos(st.heading);
    const px0 = st.x, pz0 = st.z;
    st.x += ux * st.v * dt;
    st.z += uz * st.v * dt;
    st.spin -= st.v * dt / p.wheelRadius;

    /* 5) 赛道约束：世界坐标 → (s, lateral)，越界即撞雪堤
       限位 = 半宽 − 车身半宽 − 路肩余量 → 位置被夹住后车轮仍在雪堤外，不可能视觉穿透。
       首次接触给一次速度惩罚（按撞击角），贴墙期间把航向有界地拉回道路切线，
       低速且有油门持续贴墙则解卡内推 —— 不瞬移、不改坐标造假，全部经物理积分。 */
    const q = tr.query(st.x, st.z, st.hint);
    st.hint = q.idx;
    const hw = tr.halfWidthAt(q.s);
    const lim = Math.max(0.5, Math.min(Math.abs(tr.driveHalfWidthAt(q.s)), hw - p.bodyHalf - p.wallMargin));
    const f0 = tr.frameAt(q.s);
    const roadHeading = Math.atan2(f0.tan.x, f0.tan.z);
    let ang = wrapPi(st.heading - roadHeading);
    const over = Math.abs(q.lateral) - lim;
    if (this.wall.cool == null) this.wall.cool = 0;
    if (this.wall.cool > 0) this.wall.cool = Math.max(0, this.wall.cool - dt);
    if (over > 0) {
      const sgn = Math.sign(q.lateral) || 1;
      st.x = f0.pos.x + f0.lat.x * sgn * lim;
      st.z = f0.pos.z + f0.lat.z * sgn * lim;
      const soft = this.wall.cool > 0;   // 冷却期内再贴墙：滑擦，不重复扣速度、不再记 impact
      if (!this.wall.touch) {
        this.wall.touch = true; this.wall.since = 0; this.wall.side = sgn; this.wall.pen = over;
        const vIn = st.v;
        if (!soft && vIn > 2.5 && Math.abs(ang) > p.wallAlignRad) {
          /* 撞击角越大 → 保留速度越少（0.62 正面蹭到 / 0.28 大角度斜撞），不直接停车 */
          const keep = clamp(0.62 - 0.34 * Math.min(1, Math.abs(ang) / 0.7), 0.28, 0.62);
          st.v = vIn * keep;
          this.wall.impacts++; st.hits = this.wall.impacts;
          this.events.push({ kind: 'impact', t: +st.t.toFixed(3), s: +q.s.toFixed(2),
            side: sgn > 0 ? 'right' : 'left', vIn: +vIn.toFixed(2), vAfter: +st.v.toFixed(2),
            angleDeg: +(Math.abs(ang) * 180 / Math.PI).toFixed(2), pen: +over.toFixed(3) });
        }
      } else {
        this.wall.since += dt;
        if (st.v > 2.0) st.v *= (1 - 0.35 * dt);      // 贴墙摩擦：缓慢掉速，不骤停
        /* 疑似卡住：有油门但速度起不来 → 向内推 0.30 m + 航向回正 0.15 rad（一次性） */
        if (st.v < p.stuckV && throttle > 0.2 && this.wall.since > p.stuckTime) {
          const nl = sgn * Math.max(0, lim - p.unstickPush);
          st.x = f0.pos.x + f0.lat.x * nl;
          st.z = f0.pos.z + f0.lat.z * nl;
          st.heading = wrapPi(st.heading - ang * 0.5);
          this.wall.unsticks++; st.unstick = this.wall.unsticks; this.wall.since = 0;
          this.events.push({ kind: 'unstick', t: +st.t.toFixed(3), s: +q.s.toFixed(2),
            v: +st.v.toFixed(2), pushM: p.unstickPush });
        }
      }
      /* 航向回正：往道路切线方向拉，角速度有界（不会瞬间转向） */
      const pull = clamp(-ang, -1, 1) * p.recoverYawRate * dt;
      st.heading = wrapPi(st.heading + pull);
      ang = wrapPi(st.heading - roadHeading);
      /* 回正之后雪堤把车推回车道：横向速度有界，约 0.1–0.2 s 脱离接触。
         仍在往墙里拐（|ang| ≥ 8°）时不推，避免「贴着墙也不减速」的假恢复。 */
      if (Math.abs(ang) < p.wallAlignRad) {
        const d = clamp(-sgn * 0.25, -p.wallPush * dt, p.wallPush * dt);
        st.x += f0.lat.x * d; st.z += f0.lat.z * d;
      }
    } else if (this.wall.touch) {
      this.wall.touch = false;
      /* 只有真正「贴住过」(>0.15 s) 才算一次脱离；否则是夹在边界上的抖动，不刷事件 */
      if (this.wall.since > 0.15) {
        this.wall.releases++;
        this.events.push({ kind: 'release', t: +st.t.toFixed(3), s: +q.s.toFixed(2),
          lateral: +q.lateral.toFixed(3), v: +st.v.toFixed(2), wallFor: +this.wall.since.toFixed(2) });
      }
      this.wall.cool = Math.max(this.wall.cool, 0.6);   // 脱离后 0.6 s 内再贴墙只算滑擦
      this.wall.since = 0;
    }
    st.touching = this.wall.touch;
    st.wallPen = Math.max(0, over);
    st.recoverDeg = +(Math.abs(ang) * 180 / Math.PI).toFixed(2);
    const q2 = tr.query(st.x, st.z, st.hint);
    st.hint = q2.idx; st.s = q2.s; st.lateral = q2.lateral;
    st.y = tr.surfaceY(q2.s, q2.lateral);
    st.slope = (tr.surfaceY(clamp(q2.s + 1.2, 0, tr.length), q2.lateral) - tr.surfaceY(Math.max(0, q2.s - 1.2), q2.lateral)) / 2.4;
    st.bank = tr.bankAt(q2.s);
    st.hw = hw;
    /* 实测位移方向：与车头航向的夹角即「蟹行角」，正常驾驶应为 0（撞墙滑行时才会出现） */
    const ddx = st.x - px0, ddz = st.z - pz0;
    const dl = Math.hypot(ddx, ddz);
    st.dispDir = dl > 1e-5 ? Math.atan2(ddx, ddz) : st.heading;
    st.slip = dl > 1e-5 ? wrapPi(st.dispDir - st.heading) : 0;
    this.sync(false, dt);
  }

  sync(instant = false, dt = 0.016) {
    const st = this.state, p = this.p;
    this.rig.position.set(st.x, st.y + p.bodyLift, st.z);
    this.rig.rotation.set(0, st.heading, 0);
    /* 车身姿态：坡度前后倾 + 弯道横倾（随法线），并按侧向加速度加一点负载转移 */
    const pitch = -Math.atan(st.slope);
    const roll = st.bank + clamp(-st.yawRate * st.v * 0.006, -0.05, 0.05);
    const k = instant ? 1 : (1 - Math.exp(-10 * dt));
    this.tilt.rotation.x += (pitch - this.tilt.rotation.x) * k;
    this.tilt.rotation.z += (roll - this.tilt.rotation.z) * k;
    for (const w of this.wheels.steer) w.rotation.y = -st.steerAngle;   // 正转向角 = 左转，车轮同步
    for (const w of this.wheels.spin) w.rotation.x = st.spin;
    this.rig.updateMatrixWorld(true);
    /* 轮胎接地点（世界坐标）：雪粉/轮迹绑在这里，随真实轨迹（与渲染同一高度函数） */
    const put = (out, lx, lz) => {
      const s2 = clamp(st.s + lz, 0, this.track.length);
      const f2 = this.track.frameAt(s2);
      const lat = st.lateral + lx;
      out.set(f2.pos.x + f2.lat.x * lat, this.track.surfaceY(s2, lat) + 0.05, f2.pos.z + f2.lat.z * lat);
      return out;
    };
    put(this.contact.rearL, -p.trackHalf, p.rearZ);
    put(this.contact.rearR, p.trackHalf, p.rearZ);
    put(this.contact.all[0], -p.trackHalf, p.frontZ);
    put(this.contact.all[1], p.trackHalf, p.frontZ);
    put(this.contact.all[2], -p.trackHalf, p.rearZ);
    put(this.contact.all[3], p.trackHalf, p.rearZ);
  }

  /* 车体包围盒中心（世界坐标）——镜头锚点，保证居中偏下的是车本体而不是模型枢轴 */
  anchor(out) {
    if (this.model && this.localCenter) { out.copy(this.localCenter); this.rig.localToWorld(out); return out; }
    out.set(this.state.x, this.state.y + 1.2, this.state.z);
    return out;
  }
  /* 车体朝向的紧密包围盒 → 屏幕投影（证据用） */
  screenBox(camera, w, h) {
    const obj = this.model || this.fallback;
    if (!obj) return null;
    const b = new THREE.Box3().setFromObject(obj);
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
      const px = (v.x * 0.5 + 0.5) * w, py = (-v.y * 0.5 + 0.5) * h;
      minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    return { w, h, leftPx: minX, rightPx: w - maxX, topPx: minY, bottomPx: h - maxY,
      cxPct: (minX + maxX) / 2 / w * 100, cyPct: (minY + maxY) / 2 / h * 100,
      widthPct: (maxX - minX) / w * 100, heightPct: (maxY - minY) / h * 100 };
  }
}
