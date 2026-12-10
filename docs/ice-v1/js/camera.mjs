/* ICE-V1 追尾镜头模块
 * 依据车辆世界坐标、车头航向与道路高度：后上方看前方；朝向与距离走指数阻尼
 * alpha = 1 - exp(-lambda * dt)，产生自然的短暂惯性差。
 * 关键：机位始终位于「车锚点 + 平滑航向」这条轴上 → 车在数学上恒在画面中线，
 * 不会为了居中而覆盖真实旋转（ICE-V1 §5）。
 */
import * as THREE from 'three';
import { wrapPi, clamp } from './config.mjs';

export const CAM_P = {
  back: 11.0, height: 4.45, lookAhead: 16.0, lookY: 0.60,
  yawLambda: 7.2, distLambda: 5.0, heightLambda: 5.0,
};

export class ChaseCamera {
  constructor(camera, track, opts = {}) {
    this.camera = camera; this.track = track;
    this.p = { ...CAM_P, ...opts };
    this.yaw = null; this.back = this.p.back; this.height = this.p.height;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.fwd = new THREE.Vector3(0, 0, -1);
    this.free = false;
  }

  update(dt, anchor, heading, speed) {
    const p = this.p;
    if (this.yaw == null) this.yaw = heading;
    const kYaw = 1 - Math.exp(-p.yawLambda * dt);
    this.yaw = wrapPi(this.yaw + wrapPi(heading - this.yaw) * kYaw);
    /* 速度越快，机位略拉远、略降低（真实追尾相机的呼吸感），也走同一阻尼 */
    const wantBack = p.back + clamp(speed, 0, 26) * 0.075;
    const wantHeight = p.height - clamp(speed, 0, 26) * 0.018;
    this.back += (wantBack - this.back) * (1 - Math.exp(-p.distLambda * dt));
    this.height += (wantHeight - this.height) * (1 - Math.exp(-p.heightLambda * dt));

    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.fwd.set(fx, 0, fz);
    this.pos.set(anchor.x - fx * this.back, anchor.y + this.height, anchor.z - fz * this.back);
    /* 防穿墙：若机位落在冰壁内，缩短后距（只会更靠近车，不会丢车） */
    let back = this.back;
    for (let i = 0; i < 4; i++) {
      const q = this.track.query(this.pos.x, this.pos.z);
      const foot = this.track.halfWidthAt(q.s) + 3.1 - 1.1;
      if (Math.abs(q.lateral) <= foot || back < 3.2) break;
      back *= 0.72;
      this.pos.set(anchor.x - fx * back, anchor.y + this.height, anchor.z - fz * back);
    }
    this.look.set(anchor.x + fx * p.lookAhead, anchor.y + p.lookY, anchor.z + fz * p.lookAhead);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  /* 固定机位（仅证据截图用；不参与驾驶帧） */
  pose({ s, lateral = 0, height = 3.2, lookAhead = 22, lookLateral = 0, lookY = null, lookUp = 0 }) {
    const f = this.track.frameAt(s);
    const baseY = this.track.surfaceY(s, 0);
    this.camera.position.set(f.pos.x + f.lat.x * lateral, baseY + height, f.pos.z + f.lat.z * lateral);
    const s2 = clamp(s + lookAhead, 0, this.track.length);
    const g = this.track.frameAt(s2);
    const ly = (lookY != null ? lookY : this.track.surfaceY(s2, lookLateral) + height * 0.55) + lookUp;
    this.camera.lookAt(g.pos.x + g.lat.x * lookLateral, ly, g.pos.z + g.lat.z * lookLateral);
    this.free = true;
    return { pos: this.camera.position.toArray().map(v => Math.round(v * 100) / 100) };
  }
}
