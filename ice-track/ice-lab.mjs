/**
 * 冰雪大冒险 · 隔离试玩渲染/驾驶层（AGO-WB-REAL-002 P1）
 * 纯 canvas 2D 俯视、无 three/WebGL 依赖、无网络、无生产写入。
 * 规则来自 ./ice-track-core.mjs（同一套被测试覆盖的逻辑）。
 * 复用现有手机性能约定：低核手机降低粒子与像素比。
 */
import {
  SECTIONS, LAPS, gripAt, coneState, applyConeHit,
  snowballX, createRewardBook, createLapTracker, qualityTier,
} from './ice-track-core.mjs';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const hud = {
  lap: document.getElementById('lap'), phase: document.getElementById('phase'),
  speed: document.getElementById('speed'), grip: document.getElementById('grip'),
  reward: document.getElementById('reward'), cone: document.getElementById('cone'),
  warn: document.getElementById('warn'),
};

const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
const q = qualityTier({ mobile, cores: navigator.hardwareConcurrency || 4, dpr: devicePixelRatio || 1 });
const DPR = Math.min(devicePixelRatio || 1, q.maxPixelRatio);

function resize() { canvas.width = innerWidth * DPR; canvas.height = innerHeight * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
addEventListener('resize', resize); resize();

// 赛道：闭合椭圆环，按角度分三段（雪山/冰湖/冰晶隧道）
const CX = innerWidth / 2, CY = innerHeight / 2;
const RX = Math.min(innerWidth * 0.34, 300), RY = Math.min(innerHeight * 0.34, 210);
const ROAD_W = 34;
function sectionAt(t) {
  const a = ((t % 1) + 1) % 1;
  return a < 1 / 3 ? SECTIONS[0] : a < 2 / 3 ? SECTIONS[1] : SECTIONS[2];
}
function posOnTrack(t) {
  const a = t * Math.PI * 2;
  return { x: CX + Math.cos(a) * RX, y: CY + Math.sin(a) * RY, a };
}

// 车辆状态
const car = { t: 0.02, speed: 8, slow: 0, steered: 0 };
const lap = createLapTracker();
const book = createRewardBook();
const snowmen = [
  { id: 'snowman-A', t: 0.14 }, { id: 'snowman-B', t: 0.48 }, { id: 'snowman-C', t: 0.81 },
];
let rewardCount = 0;
let elapsed = 0, lastT = 0, coneCycle = 0;
const input = { left: false, right: false };
const key = (id, on) => {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', e => { e.preventDefault(); input[on] = true; });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { input[on] = false; });
};
key('left', 'left'); key('right', 'right');
addEventListener('keydown', e => { if (e.key === 'ArrowLeft') input.left = true; if (e.key === 'ArrowRight') input.right = true; });
addEventListener('keyup', e => { if (e.key === 'ArrowLeft') input.left = false; if (e.key === 'ArrowRight') input.right = false; });

function step(dt) {
  elapsed += dt;
  const phase = lap.phase;
  const sec = sectionAt(car.t);
  const grip = gripAt(sec, lap.lap);
  // 加减速：冰面低抓地导致转向响应变慢、滑行更远
  car.speed += (input.left ? -1 : 0) * 16 * dt + (input.right ? 1 : 0) * 16 * dt;
  car.speed *= 1 - 0.12 * dt * (2 - grip); // 低抓地阻力更小 → 更难减速
  car.speed = Math.max(6, Math.min(30, car.speed));
  if (car.slow > 0) { car.slow -= dt; car.speed = Math.max(car.speed, 0); }
  car.t += car.speed * dt / (Math.PI * 2 * ((RX + RY) / 2)) * (0.6 + grip * 0.5);
  if (car.t >= 1) { car.t -= 1; const r = lap.crossLine(); if (r.changed && r.finished) finish(); }

  // 冰锥（每圈一个周期）
  const c = coneState(elapsed, coneCycle);
  if (c.phase === 'active' && Math.abs(((car.t % 0.333) / 0.333) - 0.2) < 0.06 && car.slow <= 0) {
    const h = applyConeHit(car.speed, car.slow); car.speed = h.speed; car.slow = h.slowTimer;
  }
  // 雪球：只短暂减速
  const sb = snowballX(elapsed, phase);
  if (Math.abs(sb - Math.sin(car.t * Math.PI * 2) * 14) < 4 && car.slow <= 0) {
    const h = applyConeHit(car.speed, car.slow); car.speed = h.speed; car.slow = h.slowTimer;
  }
  // 雪人奖励：幂等防刷
  for (const s of snowmen) if (Math.abs(car.t - s.t) < 0.012) {
    const r = book.tryClaim(lap.lap, s.id); if (r.granted) rewardCount++;
  }

  hud.lap.textContent = `${lap.lap}/${LAPS}`;
  hud.phase.textContent = phase === 'blizzard' ? '暴风雪' : phase === 'glacier' ? '冰川道路' : '正常';
  hud.speed.textContent = Math.round(car.speed * 3.6);
  hud.grip.textContent = grip.toFixed(2);
  hud.reward.textContent = String(rewardCount);
  hud.cone.textContent = c.phase === 'warning' ? `${c.remaining.toFixed(1)}s 后落下` : c.phase === 'active' ? '已落下' : '—';
  hud.warn.classList.toggle('on', phase === 'blizzard' ? (elapsed % 8 < 2.5) : c.phase === 'warning');
}

function finish() {
  hud.warn.textContent = `完赛！共获得 ${rewardCount} 个雪人奖励（刷新页面重试）`;
  hud.warn.classList.add('on');
}

const colors = { snowMountain: '#b9d4e8', iceLake: '#8fd7f0', crystalTunnel: '#a88fe0' };
function draw() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  // 背景：雪原
  ctx.fillStyle = '#dbe9f4'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  // 赛道三段
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    const a0 = i / 3 * Math.PI * 2, a1 = (i + 1) / 3 * Math.PI * 2;
    ctx.ellipse(CX, CY, RX + ROAD_W / 2, RY + ROAD_W / 2, 0, a0, a1);
    ctx.ellipse(CX, CY, RX - ROAD_W / 2, RY - ROAD_W / 2, 0, a1, a0, true);
    ctx.closePath(); ctx.fillStyle = colors[SECTIONS[i]]; ctx.fill();
  }
  // 雪人
  for (const s of snowmen) {
    const p = posOnTrack(s.t);
    ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#ff8a3d'; ctx.fill();
  }
  // 雪球
  const sb = snowballX(elapsed, lap.phase);
  const ball = posOnTrack((elapsed * 0.03) % 1);
  ctx.beginPath(); ctx.arc(ball.x + sb, ball.y, 12, 0, Math.PI * 2); ctx.fillStyle = '#f4fbff'; ctx.fill();
  // 冰锥预警
  const c = coneState(elapsed, coneCycle);
  if (c.phase !== 'cooldown') {
    const p = posOnTrack(0.2);
    ctx.beginPath(); ctx.arc(p.x, p.y, c.phase === 'warning' ? 14 : 20, 0, Math.PI * 2);
    ctx.strokeStyle = c.phase === 'warning' ? '#ffcc00' : '#ff5555'; ctx.lineWidth = 3; ctx.stroke();
  }
  // 车
  const pc = posOnTrack(car.t);
  ctx.save(); ctx.translate(pc.x, pc.y); ctx.rotate(pc.a + Math.PI / 2);
  ctx.fillStyle = '#ff7a3d'; ctx.fillRect(-9, -13, 18, 26);
  ctx.fillStyle = '#fff'; ctx.fillRect(-6, -8, 12, 8);
  ctx.restore();
}

let prev = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  step(dt); draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.__iceDemo = () => ({ tier: q.tier, particles: q.particles, lap: lap.lap, phase: lap.phase, rewardCount, grip: gripAt(sectionAt(car.t), lap.lap), cloudRequests: 0, isolated: true });
