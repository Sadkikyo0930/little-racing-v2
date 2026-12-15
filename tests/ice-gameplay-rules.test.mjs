/* 冰雪玩法原型 · 纯规则单测（无 DOM/无 Three，可直接 node --test）
 * 覆盖：表面分区/抓地下限、分圈阶段、冰川道路变化、冰锥预警与命中、雪人防刷、圈号只增不减、确定性。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GP, SURFACES, PHASES, ICICLES, SNOWMEN, phaseForLap, surfaceAt, gripAt,
  physicsMods, createGameState, stepGame,
} from '../docs/ice-gameplay-lab/js/gameplay.mjs';

const ball = (s, lateral = 0, v = 10) => ({ s, lateral, v });

test('表面分区连续覆盖 0..248.46 且无重叠', () => {
  assert.equal(SURFACES[0].from, 0);
  assert.equal(SURFACES[SURFACES.length - 1].to, GP.trackLength);
  for (let i = 1; i < SURFACES.length; i++) assert.equal(SURFACES[i].from, SURFACES[i - 1].to);
  assert.ok(SURFACES.some(x => x.kind === 'ice') && SURFACES.some(x => x.kind === 'snow') && SURFACES.some(x => x.kind === 'packed'));
});

test('抓地系数永不低于 0.34（冰面保可通行）', () => {
  for (let lap = 1; lap <= 9; lap++) {
    for (let s = 0; s <= GP.trackLength; s += 1.7) {
      const g = gripAt(s, lap);
      assert.ok(g >= GP.gripFloor - 1e-9 && g <= 1 + 1e-9, `grip ${g} @s=${s} lap=${lap}`);
      const m = physicsMods(s, lap, false);
      assert.ok(m.latAccelMul >= 0.63 && m.latAccelMul <= 1.0001, '侧向加速度上限保留 ≥63%');
      assert.ok(m.brakeMul >= 0.70 && m.brakeMul <= 1.0001, '制动力保留 ≥70%');
      assert.ok(m.accelMul > 0.7 && m.accelMul <= 1.0001);
    }
  }
  const ice = physicsMods(190, 1, false);
  const snow = physicsMods(10, 1, false);
  assert.equal(ice.surface.kind, 'ice');
  assert.ok(ice.grip < snow.grip, '冰面抓地低于雪面');
  assert.ok(ice.latAccelMul < snow.latAccelMul);
});

test('分圈阶段按 晴朗→暴风雪→冰川→晴朗 循环', () => {
  assert.deepEqual(PHASES.map(p => p.id), ['normal', 'blizzard', 'glacier']);
  assert.equal(phaseForLap(1).id, 'normal');
  assert.equal(phaseForLap(2).id, 'blizzard');
  assert.equal(phaseForLap(3).id, 'glacier');
  assert.equal(phaseForLap(4).id, 'normal');
  assert.equal(phaseForLap(6).id, 'glacier');
  assert.equal(phaseForLap(7).id, 'normal');
  const b = phaseForLap(2);
  assert.ok(b.wind > 0 && b.fogMul > 1 && b.snowMul > 1);
});

test('暴风雪：横风>0、抓地降低但不低于下限', () => {
  const n = physicsMods(10, 1, false);
  const b = physicsMods(10, 2, false);
  assert.ok(b.grip < n.grip);
  assert.ok(b.windAccel > 0);
  assert.ok(b.fogMul > n.fogMul && b.snowMul > n.snowMul);
  assert.ok(physicsMods(190, 2, false).grip >= GP.gripFloor);
});

test('冰川改道：冰面区向外扩 10 m（A 区同一几何，仅表面状态变化）', () => {
  assert.equal(surfaceAt(48, 'normal').kind, 'packed');
  assert.equal(surfaceAt(48, 'glacier').kind, 'packed', '距冰区 42 m，冰川段不覆盖');
  const g = surfaceAt(84, 'glacier');
  assert.equal(g.kind, 'ice');
  assert.equal(g.glacierPatch, true);
  assert.equal(g.grip, GP.gripFloor);
  assert.equal(surfaceAt(84, 'normal').kind, 'packed');
  assert.equal(surfaceAt(88, 'glacier').kind, 'ice', '冰区后沿 90+10 内也算冰面');
  assert.equal(surfaceAt(10, 'glacier').kind, 'snow', '远离冰区仍是雪面');
  assert.equal(surfaceAt(194, 'glacier').kind, 'ice');
});

test('冰锥点位全部在冰面段；命中/预警不会落在纯雪面', () => {
  for (const ic of ICICLES) {
    assert.equal(surfaceAt(ic.s, 'normal').kind, 'ice', ic.id);
    assert.ok(ic.s > 0 && ic.s < GP.finishS);
  }
});

test('雪人点位在非冰面且不与冰锥点重叠', () => {
  for (const sm of SNOWMEN) {
    assert.notEqual(surfaceAt(sm.s, 'normal').kind, 'ice', sm.id);
    for (const ic of ICICLES) assert.ok(Math.abs(sm.s - ic.s) > 5, `${sm.id} vs ${ic.id}`);
  }
});

test('滚动雪球：雪面增长快于冰面、封顶 1.0、每圈重置', () => {
  const a = createGameState();
  for (let i = 0; i < 40; i++) stepGame(a, ball(10, 0, 8), 1 / 30);     // 雪面 ≈10.7 m
  const grewSnow = a.radius;
  assert.ok(grewSnow > GP.baseRadius);

  const b = createGameState();
  for (let i = 0; i < 40; i++) stepGame(b, ball(190, 0, 8), 1 / 30);    // 冰面同样里程
  assert.ok(b.radius < grewSnow, '冰面滚雪增长更慢');

  const c = createGameState();
  for (let i = 0; i < 5000; i++) stepGame(c, ball(10, 0, 20), 1 / 30);
  assert.equal(c.radius, GP.maxRadius, '半径封顶');
});

test('冰锥：1.6 s 预警→命中保留 62% 速度，0.8 s 加速受限后恢复', () => {
  const st = createGameState();
  const ic = ICICLES[1];                                       // slit-2 s=104 lateral=1.6
  const v = 10, dt = 1 / 30;
  let warns = 0, hits = 0, hit = null, warnEv = null, tWarn = null;
  for (let s = 60; s <= ic.s + 4; s += v * dt) {
    const evs = stepGame(st, ball(s, ic.lateral, v), dt).filter(e => e.id === ic.id);
    for (const e of evs) {
      if (e.type === 'warn') { warns++; warnEv = { ...e }; tWarn = st.t; assert.equal(e.lead, 1.6);
        assert.ok(e.distAtWarn <= v * 1.6 + 1e-6, '预警时距落点 ≤ 1.6 s 车程'); }
      if (e.type === 'icicle-hit') { hits++; hit = { ...e }; assert.equal(st.slowT > 0, true); }
    }
  }
  assert.equal(warns, 1, '同圈同一冰锥只预警一次');
  assert.equal(hits, 1);
  assert.ok(hit.keep >= 0.62, '命中后至少保留 62% 速度');
  assert.equal(hit.slowTime, 0.8, '减速仅 0.8 s');
  assert.equal(warnEv.distAtWarn, 15.667, '10 m/s 时在落点前 ≈16 m 预警（1 帧步进误差内）');
  assert.ok(Math.abs(warnEv.distAtWarn - 16) < 0.6);
  assert.ok(st.t - tWarn >= 1.6 - 1e-6, '预警到命中 ≥1.6 s');

  // 再靠近同一冰锥不会二次触发
  for (let i = 0; i < 10; i++) stepGame(st, ball(ic.s, ic.lateral, 8), dt);
  assert.equal(st.icicles[ic.id].state, 'done');
});

test('冰锥：横向避开落点则不命中（只落空一次）', () => {
  const ic = ICICLES[1];                                       // lateral=1.6，命中带 1.7
  const run = (lat) => {
    const st = createGameState();
    let hit = 0, miss = 0, warns = 0;
    for (let s = 60; s <= ic.s + 4; s += 10 / 30) {
      for (const e of stepGame(st, ball(s, lat, 10), 1 / 30).filter(x => x.id === ic.id)) {
        if (e.type === 'icicle-hit') hit++;
        if (e.type === 'icicle-miss') miss++;
        if (e.type === 'warn') warns++;
      }
    }
    return { hit, miss, warns, state: st.icicles[ic.id].state };
  };
  const hitRun = run(1.6);
  assert.deepEqual([hitRun.hit, hitRun.miss, hitRun.warns, hitRun.state], [1, 0, 1, 'done']);
  const missRun = run(-2.6);                                   // 横向差 4.2 m > 1.7 m
  assert.deepEqual([missRun.hit, missRun.miss, missRun.warns, missRun.state], [0, 1, 1, 'done']);
});

test('冰锥：预警按到达时间触发——减速后推迟预警，但反应时间仍为 1.6 s', () => {
  const st = createGameState();
  const ic = ICICLES[1];
  let warnAt = null, impactAt = null;
  for (let i = 0; i < 400; i++) {
    const s = 60 + i * (5 / 30);                         // 以 5 m/s 匀速驶向落点
    for (const e of stepGame(st, ball(s, ic.lateral, 5), 1 / 30).filter(x => x.id === ic.id)) {
      if (e.type === 'warn') warnAt = { t: st.t, dist: e.distAtWarn, lead: e.lead };
      if (e.type === 'icicle-hit' || e.type === 'icicle-miss') impactAt = { t: st.t, type: e.type };
    }
  }
  assert.ok(warnAt && impactAt);
  assert.equal(warnAt.lead, 1.6);
  assert.ok(Math.abs(warnAt.dist - 5 * 1.6) < 0.5, '5 m/s 时在落点前 ≈8 m 预警');
  assert.ok(Math.abs((impactAt.t - warnAt.t) - 1.6) < 0.05, '预警到命中恒约 1.6 s');
  assert.equal(impactAt.type, 'icicle-hit');
});

test('减速效果温和：slow 期间加速系数 <0.5 且 ≥0.25；0.8 s 后复原', () => {
  const normal = physicsMods(10, 1, false);
  const slow = physicsMods(10, 1, true);
  assert.ok(slow.accelMul < normal.accelMul * 0.5);
  assert.ok(slow.accelMul >= 0.25);
  assert.equal(slow.latAccelMul, normal.latAccelMul, '减速不额外削转向');
  const st = createGameState();
  st.slowT = 0.8;
  for (let i = 0; i < 24; i++) stepGame(st, ball(8, 0, 0), 1 / 30);  // 0.8 s，静止不打冰锥
  assert.equal(st.slowT, 0);
});

test('雪人奖励：同圈同雪人只发一次，倒车/停留不重复刷', () => {
  const st = createGameState();
  const sm = SNOWMEN[0];
  let rewards = 0, gained = 0;
  const pass = (s, lat) => {
    for (const e of stepGame(st, ball(s, lat, 6), 1 / 30)) {
      if (e.type === 'snowman') { rewards++; gained += e.reward; }
    }
  };
  pass(sm.s - 1, sm.lateral);         // 进入
  pass(sm.s, sm.lateral);             // 命中
  pass(sm.s + 1, sm.lateral);
  pass(sm.s, sm.lateral);             // 停留/抖动
  pass(sm.s - 1, sm.lateral);         // 倒车回来
  pass(sm.s + 1, sm.lateral);
  assert.equal(rewards, 1);
  assert.equal(st.score, 1);
  assert.equal(st.collected['1:' + sm.id].id, sm.id);
  assert.deepEqual(Object.keys(st.collected), ['1:' + sm.id]);
});

test('雪人奖励：不同雪人分别计分；下一圈可再拿但键不同', () => {
  const st = createGameState();
  const ev1 = stepGame(st, ball(SNOWMEN[0].s, SNOWMEN[0].lateral, 6), 1 / 30);
  assert.equal(ev1.filter(e => e.type === 'snowman').length, 1);
  const ev2 = stepGame(st, ball(SNOWMEN[2].s, SNOWMEN[2].lateral, 6), 1 / 30);
  assert.equal(ev2.filter(e => e.type === 'snowman').length, 1);
  assert.equal(st.score, 2);
  // 直接推进到第 2 圈（不经过终点重复触发）
  const ev3 = stepGame(st, ball(GP.finishS, 0, 6), 1 / 30);
  assert.ok(ev3.some(e => e.type === 'lap-complete' && e.nextLap === 2));
  assert.equal(st.lap, 2);
  const ev4 = stepGame(st, ball(SNOWMEN[0].s, SNOWMEN[0].lateral, 6), 1 / 30);
  assert.equal(ev4.filter(e => e.type === 'snowman').length, 1, '第 2 圈不同键，可再拿');
  assert.equal(st.score, 3);
  assert.equal(Object.keys(st.collected).length, 3);
});

test('圈号只增不减；未回退 30 m 不重复触发终点；回退后重新武装', () => {
  const st = createGameState();
  let evs = stepGame(st, ball(240, 0, 8), 1 / 30);
  assert.ok(evs.some(e => e.type === 'lap-complete'));
  assert.equal(st.lap, 2);
  evs = stepGame(st, ball(241, 0, 8), 1 / 30);
  assert.ok(!evs.some(e => e.type === 'lap-complete'));
  evs = stepGame(st, ball(230, 0, 8), 1 / 30);   // 只退 10 m（<30）
  assert.equal(st.finishArmed, false);
  evs = stepGame(st, ball(239.5, 0, 8), 1 / 30);
  assert.ok(!evs.some(e => e.type === 'lap-complete'), '回退不足仍未武装');
  evs = stepGame(st, ball(200, 0, 8), 1 / 30);   // 退 40 m
  assert.equal(st.finishArmed, true);
  assert.equal(st.lap, 2, '倒车不降圈');
  evs = stepGame(st, ball(240, 0, 8), 1 / 30);
  assert.ok(evs.some(e => e.type === 'lap-complete'));
  assert.equal(st.lap, 3);
});

test('完成一圈：半径/慢速/冰锥重置，阶段切到下一圈', () => {
  const st = createGameState();
  st.radius = 0.93; st.slowT = 0.5; st.snowMeters = 150;
  let ic = ICICLES[0];
  stepGame(st, ball(85, 0, 8), 1 / 30);            // 距 slit-1(97) 12 m = 1.5 s 车程 → 进入预警
  assert.equal(st.icicles[ic.id].state, 'warn');
  const evs = stepGame(st, ball(240, 0, 8), 1 / 30);
  assert.equal(st.lap, 2);
  assert.equal(st.phase, 'blizzard');
  assert.equal(st.radius, GP.baseRadius);
  assert.equal(st.slowT, 0);
  assert.deepEqual(st.icicles, {});
  const lapEv = evs.find(e => e.type === 'lap-complete');
  assert.equal(lapEv.nextPhaseName, '暴风雪');
});

test('三圈阶段循环与终点事件：normal→blizzard→glacier→normal', () => {
  const st = createGameState();
  const seen = [st.phase];
  for (let i = 0; i < 3; i++) {
    const evs = stepGame(st, ball(240, 0, 8), 1 / 30);
    const ev = evs.find(e => e.type === 'lap-complete');
    assert.ok(ev);
    seen.push(ev.nextPhase);
    stepGame(st, ball(8, 0, 8), 1 / 30);       // 回起点重新武装
  }
  assert.deepEqual(seen, ['normal', 'blizzard', 'glacier', 'normal']);
  assert.equal(st.lap, 4);
});

test('确定性：同一输入序列两次运行状态完全一致（无随机、无时间依赖）', () => {
  const run = () => {
    const st = createGameState();
    let t = 0;
    for (let s = 0; s <= 242; s += 0.31) {
      t += 0.03;
      stepGame(st, { s, lateral: Math.sin(s * 0.09) * 2.6, v: 9 + Math.sin(s * 0.05) * 3 }, 0.03);
    }
    const { events, ...rest } = st;
    return JSON.stringify(rest);
  };
  assert.equal(run(), run());
});

test('全程可通行性：任意圈阶段下物理倍率有限且 < 1.01，不会把可控性归零', () => {
  for (let lap = 1; lap <= 6; lap++) {
    for (let s = 0; s <= GP.trackLength; s += 2.3) {
      for (const slow of [false, true]) {
        const m = physicsMods(s, lap, slow);
        assert.ok(m.latAccelMul > 0.3 && m.latAccelMul <= 1.0001);
        assert.ok(m.brakeMul > 0.3 && m.brakeMul <= 1.0001);
        assert.ok(m.accelMul > 0.2 && m.accelMul <= 1.0001);
      }
    }
  }
});
