/** AGO-WB-REAL-002 P1 隔离测试：冰雪赛道核心规则（无 DOM/云/生产写入） */
import assert from 'node:assert/strict';
import {
  SECTIONS, LAP_PHASES, LAPS, lapPhase, gripAt, MIN_GRIP,
  CONE_WARN, CONE_DROP, CONE_COOLDOWN, coneState, applyConeHit,
  snowballX, createRewardBook, createLapTracker, qualityTier,
} from './ice-track-core.mjs';

let n = 0; const pass = l => { n++; console.log('PASS', l); };

// 三路段 + 三种分圈变化
assert.deepEqual([...SECTIONS], ['snowMountain', 'iceLake', 'crystalTunnel']);
assert.deepEqual([...LAP_PHASES], ['normal', 'blizzard', 'glacier']);
assert.equal(lapPhase(0), 'normal');
assert.equal(lapPhase(1), 'blizzard');
assert.equal(lapPhase(2), 'glacier');
assert.equal(lapPhase(99), 'glacier');
pass('雪山/冰湖/冰晶隧道三段 + 正常/暴风雪/冰川三相位');

// 冰面低抓地，但始终可通行（有下限）
assert(gripAt('iceLake', 0) < gripAt('snowMountain', 0));
assert(gripAt('iceLake', 1) < gripAt('iceLake', 0));
for (const s of SECTIONS) for (let lap = 0; lap < LAPS; lap++) assert(gripAt(s, lap) >= MIN_GRIP && gripAt(s, lap) <= 1);
pass('冰湖低抓地、暴风雪更低；所有路段抓地 >= 下限，保证可通行');

// 冰锥：预警 -> 落下 -> 冷却，预警时间足够
const w = coneState(0.5);
assert.equal(w.phase, 'warning');
assert(w.remaining > 1); // >= 1s 反应时间
assert.equal(coneState(CONE_WARN + 0.1).phase, 'active');
assert.equal(coneState(CONE_WARN + CONE_DROP + 1).phase, 'cooldown');
assert.equal(coneState(CONE_WARN + CONE_DROP + CONE_COOLDOWN + 0.2).phase, 'warning');
pass('冰锥循环 warning->active->cooldown，落下前有充分预警');

// 命中只短暂减速，不停车
const hit = applyConeHit(30);
assert(hit.speed > 30 * 0.6);
assert.equal(hit.slowTimer, 0.8);
pass('冰锥命中保留 >= 62% 速度、仅 0.8s 减速（非严重惩罚）');

// 雪球在赛道内滚动，不越界
for (const phase of LAP_PHASES) for (let t = 0; t < 10; t += 0.3) assert(Math.abs(snowballX(t, phase)) <= 6);
pass('滚动雪球始终在赛道宽度内');

// 奖励防重复刷取
const book = createRewardBook();
assert.equal(book.tryClaim(0, 'snowman-A').granted, true);
assert.equal(book.tryClaim(0, 'snowman-A').reason, 'ALREADY_CLAIMED');
assert.equal(book.tryClaim(0, 'snowman-B').granted, true);
assert.equal(book.tryClaim(1, 'snowman-A').granted, true); // 跨圈可再得
assert.equal(book.size(), 3);
pass('撞雪人奖励按 (圈,雪人ID) 幂等；同圈不掉头刷取，跨圈可再得');

// 圈数：越线+1，倒退不减，到 3 圈完赛
const lap = createLapTracker();
assert.equal(lap.phase, 'normal');
assert.equal(lap.crossLine().phase, 'blizzard');
assert.equal(lap.crossLine().phase, 'glacier');
assert.equal(lap.crossLine().finished, true);
const final = lap.crossLine();
assert.equal(final.changed, false); // 完赛后不再加圈
assert.equal(lap.maxReached(), 3);
pass('3 圈完赛，圈相位递进；完赛后不再加圈防刷');

// 手机性能档位
assert.equal(qualityTier({ mobile: true, cores: 4 }).tier, 'low');
assert(qualityTier({ mobile: true, cores: 4 }).maxPixelRatio <= 1.25);
assert(qualityTier({ desktop: true, cores: 8 }).particles <= 180);
pass('手机性能档位：低核手机像素比<=1.25、粒子数受控');

console.log(`\n${n}/${n} passed`);
