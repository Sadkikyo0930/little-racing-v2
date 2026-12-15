/* 冰雪大冒险 · 隔离玩法原型（P1）纯规则模块 —— 不依赖 Three/DOM，可在 Node 直接测试。
 *
 * 范围声明：赛道几何仍是已冻结的 ICE-V1 「A 区蓝冰峡谷 248.46 m」样板，
 * 本模块**不扩建** B/C/D 区、不新增地图几何、不修改 ice-v1 任何文件；
 * 「雪原 / 冰面(冰晶通道·冰拱门·融水潭) / 压实雪」只是 A 区现有路段上的玩法表面分区。
 *
 * 规则要点（对应工单 P1）：
 *  - 滚动雪球：球半径随在雪面滚过的里程增长（冰面增长慢），每圈重置，上限封顶；
 *  - 冰面低抓地：抓地系数下限 0.34（保可通行），只降低侧向加速度上限与制动力，不停车；
 *  - 预警后冰锥：进入触发区先给 1.6 s 预警，落下命中保留 62% 速度、仅 0.8 s 加速受限；
 *  - 撞雪人奖励：每圈每个雪人只发一次（键 = 圈号:雪人ID），倒车/停留不重复发；
 *  - 分圈变化：晴朗雪道 → 暴风雪(横风+低能见度+密雪) → 冰川改道(冰面区向外扩 10 m) → 循环；
 *  - 圈号只增不减；完成圈后需回退 30 m 以上才会重新武装终点，避免倒车刷圈。
 * 无任何随机数、无网络、无存储；同输入 → 同输出。
 */
export const GP = Object.freeze({
  version: 'ice-gp-v0.1.0',
  trackLength: 248.46,
  startS: 8,
  finishS: 240,
  finishRearmGap: 30,
  baseRadius: 0.55,
  maxRadius: 1.0,
  growMeters: 200,
  gripFloor: 0.34,
  latAccelBase: 11.0,
  brakeBase: 13.0,
  accelBase: 7.2,
  slow: Object.freeze({ keep: 0.62, time: 0.8, accelMul: 0.35 }),
  icicle: Object.freeze({ lead: 1.6, radius: 1.6, latRadius: 1.7, maxArm: 48, minSpeed: 2.0 }),
  snowman: Object.freeze({ radiusS: 1.9, radiusLat: 1.8, reward: 1 }),
});

/* 表面分区（A 区现有里程段；kind: snow=松雪 / packed=压实雪 / ice=冰面） */
export const SURFACES = Object.freeze([
  { from: 0,    to: 44,     kind: 'snow',   grip: 1.00, grow: 1.00, label: '入口雪原' },
  { from: 44,   to: 90,     kind: 'packed', grip: 0.85, grow: 0.75, label: 'S 弯压实雪' },
  { from: 90,   to: 110,    kind: 'ice',    grip: 0.42, grow: 0.25, label: '一线天冰晶通道' },
  { from: 110,  to: 150,    kind: 'ice',    grip: 0.40, grow: 0.20, label: '冰拱门冰面' },
  { from: 150,  to: 184,    kind: 'snow',   grip: 0.90, grow: 1.00, label: '弯道雪面' },
  { from: 184,  to: 200,    kind: 'ice',    grip: 0.34, grow: 0.10, label: '融水潭薄冰' },
  { from: 200,  to: 248.46, kind: 'snow',   grip: 1.00, grow: 1.00, label: '出口雪原' },
].map(o => Object.freeze(o)));

/* 分圈阶段：按圈号 1→2→3→1… 循环 */
export const PHASES = Object.freeze([
  Object.freeze({ id: 'normal',   name: '晴朗雪道', gripMul: 1.00, wind: 0,    fogMul: 1.0, snowMul: 1.0, iceExpand: 0 }),
  Object.freeze({ id: 'blizzard', name: '暴风雪',   gripMul: 0.86, wind: 0.55, fogMul: 2.4, snowMul: 2.2, iceExpand: 0 }),
  Object.freeze({ id: 'glacier',  name: '冰川改道', gripMul: 0.92, wind: 0,    fogMul: 1.2, snowMul: 1.1, iceExpand: 10 }),
]);

/* 冰锥点位（s, lateral）：全部落在冰面段；预警 1.6 s 后落下，命中只减速不重罚 */
export const ICICLES = Object.freeze([
  { id: 'slit-1', s: 97,  lateral: -1.6 },
  { id: 'slit-2', s: 104, lateral: 1.6 },
  { id: 'arch-1', s: 122, lateral: -1.8 },
  { id: 'arch-2', s: 131, lateral: 0.2 },
  { id: 'arch-3', s: 140, lateral: 1.8 },
  { id: 'pool-1', s: 190, lateral: -1.5 },
].map(o => Object.freeze(o)));

/* 雪人点位（s, lateral）：雪面/压实雪段，避开冰锥；每圈每个只奖励一次 */
export const SNOWMEN = Object.freeze([
  { id: 'snowman-a', s: 26,  lateral: 2.2 },
  { id: 'snowman-b', s: 64,  lateral: -2.4 },
  { id: 'snowman-c', s: 166, lateral: 2.4 },
  { id: 'snowman-d', s: 214, lateral: -2.2 },
].map(o => Object.freeze(o)));

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function phaseForLap(lap) {
  const l = Math.max(1, Math.floor(lap || 1));
  return PHASES[(l - 1) % PHASES.length];
}

/* 某里程处的基础表面（含冰川改道阶段的冰面外扩）；返回新对象，防止调用方改坏常量 */
export function surfaceAt(s, phaseId = 'normal') {
  const x = clamp(Number(s) || 0, 0, GP.trackLength);
  let base = SURFACES[SURFACES.length - 1];
  for (const seg of SURFACES) {
    if (x >= seg.from && x < seg.to) { base = seg; break; }
  }
  const ph = PHASES.find(p => p.id === phaseId) || PHASES[0];
  if (base.kind !== 'ice' && ph.iceExpand > 0) {
    for (const seg of SURFACES) {
      if (seg.kind !== 'ice') continue;
      if (x >= seg.from - ph.iceExpand && x <= seg.to + ph.iceExpand) {
        return { ...base, kind: 'ice', grip: GP.gripFloor, grow: 0.10,
          label: base.label + '（冰川封冻）', glacierPatch: true, frozenFrom: seg.label };
      }
    }
  }
  return { ...base, glacierPatch: false };
}

export function gripAt(s, lap = 1) {
  const ph = phaseForLap(lap);
  const surf = surfaceAt(s, ph.id);
  return clamp(Math.max(GP.gripFloor, surf.grip * ph.gripMul), GP.gripFloor, 1);
}

/* 物理修正（主循环把基准值乘以这些系数）：
 * 低抓地只削侧向加速度上限与制动，不碰最高速度 → 冰面依然可通行、可控。 */
export function physicsMods(s, lap = 1, slowActive = false) {
  const ph = phaseForLap(lap);
  const surf = surfaceAt(s, ph.id);
  const g = gripAt(s, lap);
  return {
    phase: ph.id,
    surface: surf,
    grip: +g.toFixed(4),
    latAccelBase: GP.latAccelBase,
    latAccelMul: +(0.45 + 0.55 * g).toFixed(4),
    brakeBase: GP.brakeBase,
    brakeMul: +(0.55 + 0.45 * g).toFixed(4),
    accelBase: GP.accelBase,
    accelMul: +((slowActive ? GP.slow.accelMul : 1) * (0.75 + 0.25 * g)).toFixed(4),
    windAccel: ph.wind,
    fogMul: ph.fogMul,
    snowMul: ph.snowMul,
  };
}

export function createGameState() {
  return {
    t: 0,
    lap: 1,
    maxLap: 1,
    phase: 'normal',
    score: 0,
    slowT: 0,
    snowMeters: 0,
    radius: GP.baseRadius,
    collected: {},          // key = `${lap}:${snowmanId}` → { lap, id, t }
    icicles: {},            // id → { state: 'idle'|'warn'|'done', t }
    finishArmed: true,
    surface: surfaceAt(GP.startS, 'normal'),
    laps: [],               // 完成圈记录
    events: [],             // 最近一帧事件（仅供调试/测试）
  };
}

/* 推进一帧玩法规则。ball = { s, lateral, v }；返回本帧事件数组。
 * 只读 ball，不改物理状态；命中减速由调用方按事件里的 keep 施加。 */
export function stepGame(state, ball, dtRaw) {
  const dt = clamp(Number(dtRaw) || 0, 0, 0.1);
  const s = clamp(Number(ball && ball.s) || 0, 0, GP.trackLength);
  const lat = Number(ball && ball.lateral) || 0;
  const v = Math.max(0, Number(ball && ball.v) || 0);
  const events = [];
  state.t += dt;
  const ph = phaseForLap(state.lap);
  state.phase = ph.id;
  const surf = surfaceAt(s, ph.id);
  state.surface = surf;

  if (state.slowT > 0) {
    state.slowT = state.slowT - dt <= 1e-9 ? 0 : state.slowT - dt;
  }

  /* 1) 滚动雪球：雪面增长快、冰面慢，每圈上限封顶 */
  if (v > 0) {
    state.snowMeters += v * dt * surf.grow;
    const k = Math.min(1, state.snowMeters / GP.growMeters);
    state.radius = +(GP.baseRadius + (GP.maxRadius - GP.baseRadius) * k).toFixed(4);
  }

  /* 2) 冰锥：触发区→预警 1.6 s→落下判定→每圈一次 */
  for (const ic of ICICLES) {
    let rec = state.icicles[ic.id];
    if (!rec) { rec = { state: 'idle', t: 0 }; state.icicles[ic.id] = rec; }
    if (rec.state === 'idle') {
      /* 预警按「到达时间」触发：以当前车速 ≤1.6 s 将到达落点时才预警（最远 48 m）。
       * 预警后 1.6 s 落下——保持车速且横向不避让才会被命中；减速/加速/横移都能避开。 */
      const dist = ic.s - s;
      if (v >= GP.icicle.minSpeed && dist > 0 && dist <= GP.icicle.maxArm && dist / v <= GP.icicle.lead) {
        rec.state = 'warn';
        rec.t = GP.icicle.lead;
        events.push({ type: 'warn', id: ic.id, s: ic.s, lateral: ic.lateral, lead: GP.icicle.lead,
          distAtWarn: +dist.toFixed(3), impactAt: +(state.t + GP.icicle.lead).toFixed(3) });
      }
    } else if (rec.state === 'warn') {
      rec.t = rec.t - dt <= 1e-9 ? 0 : rec.t - dt;
      if (rec.t <= 0) {
        rec.state = 'done';
        const hit = Math.abs(s - ic.s) <= GP.icicle.radius && Math.abs(lat - ic.lateral) <= GP.icicle.latRadius;
        if (hit) {
          state.slowT = GP.slow.time;
          events.push({ type: 'icicle-hit', id: ic.id, keep: GP.slow.keep, slowTime: GP.slow.time,
            vBefore: +v.toFixed(3), t: +state.t.toFixed(3) });
        } else {
          events.push({ type: 'icicle-miss', id: ic.id, t: +state.t.toFixed(3) });
        }
      }
    }
  }

  /* 3) 雪人：键含圈号 → 同圈同雪人只发一次；倒车回来/停留都不再发 */
  for (const sm of SNOWMEN) {
    const key = state.lap + ':' + sm.id;
    if (state.collected[key]) continue;
    if (Math.abs(s - sm.s) <= GP.snowman.radiusS && Math.abs(lat - sm.lateral) <= GP.snowman.radiusLat) {
      state.collected[key] = { lap: state.lap, id: sm.id, t: +state.t.toFixed(3) };
      state.score += GP.snowman.reward;
      events.push({ type: 'snowman', id: sm.id, key, reward: GP.snowman.reward, score: state.score });
    }
  }

  /* 4) 终点/圈：只增不减；完成后须回退 30 m 以上才重新武装 */
  if (!state.finishArmed && s < GP.finishS - GP.finishRearmGap) state.finishArmed = true;
  if (state.finishArmed && s >= GP.finishS) {
    state.laps.push({ lap: state.lap, t: +state.t.toFixed(3), score: state.score });
    const done = state.lap;
    state.lap += 1;
    state.maxLap = Math.max(state.maxLap, state.lap);
    state.finishArmed = false;
    state.slowT = 0;
    state.snowMeters = 0;
    state.radius = GP.baseRadius;
    state.icicles = {};
    state.phase = phaseForLap(state.lap).id;
    events.push({ type: 'lap-complete', lap: done, nextLap: state.lap, nextPhase: state.phase,
      nextPhaseName: phaseForLap(state.lap).name, nextSurface: surfaceAt(GP.startS, state.phase).label });
  }

  state.events = events;
  return events;
}
