/** AGO-WB-REAL-002 P0-2 隔离测试：四科月底测评调度规则（无云、无生产写入） */
import assert from 'node:assert/strict';
import {
  SUBJECTS, PASS_SCORE, shanghaiParts, isMonthEnd, buildMonthlyPaper,
  decidePhase, createAssessmentStore,
} from './monthly-assessment.mjs';

let n = 0;
const pass = label => { n++; console.log('PASS', label); };

const fullCourses = Object.fromEntries(SUBJECTS.map(s => [s, [
  { index: 1, completed: true }, { index: 2, completed: true }, { index: 3, completed: true },
]]));
const partialCourses = Object.fromEntries(SUBJECTS.map(s => [s, [
  { index: 1, completed: true }, { index: 2, completed: false }, { index: 3, completed: false },
]]));

// 上海时区与月末判定
const dec31 = new Date('2026-12-30T16:00:00Z'); // 上海 2026-12-31 00:00
assert.equal(shanghaiParts(dec31).iso, '2026-12-31');
assert.equal(shanghaiParts(dec31).lastDay, 31);
assert.equal(isMonthEnd(shanghaiParts(dec31)), true);
assert.equal(isMonthEnd(shanghaiParts(new Date('2026-12-20T02:00:00Z'))), false);
pass('Asia/Shanghai 时区与月末窗口判定（UTC 跨日正确）');

// 月底 + 四科全完成 -> 月底测评，且题目 kind=monthly 带月份标识
const monthly = decidePhase({ date: dec31, coursesBySubject: fullCourses });
assert.equal(monthly.phase, 'monthly');
assert.equal(monthly.reason, 'MONTHLY_ASSESSMENT_READY');
assert.equal(monthly.paper.length, SUBJECTS.length * 2); // 每科取最后 2 周
assert(monthly.paper.every(q => q.kind === 'monthly' && q.month === '2026-12'));
assert.equal(new Set(monthly.paper.map(q => q.subject)).size, 4);
pass('月底窗口 + 四科课程全完成 -> 进入月底测评；题目带 monthly 标识，四科齐备');

// 月底但课程未完 -> 正常学习日（不是周测冒充）
const monthEndIncomplete = decidePhase({ date: dec31, coursesBySubject: partialCourses });
assert.equal(monthEndIncomplete.phase, 'normal');
assert.equal(monthEndIncomplete.reason, 'NORMAL_STUDY_DAY');
assert.equal(monthEndIncomplete.paper, null);
pass('月底非周日且课程未完 -> 正常学习日，不生成月底卷、不冒充');

// 周日 + 课程未完 -> 周测（即使同在月底窗口，周日优先）
const sunday = new Date('2026-12-27T02:00:00Z'); // 上海 2026-12-27 10:00 周日
assert.equal(shanghaiParts(sunday).weekday, 'Sun');
const weekly = decidePhase({ date: sunday, coursesBySubject: partialCourses });
assert.equal(weekly.phase, 'weekly');
assert.equal(weekly.paper.kind, 'weekly');
pass('周日 + 课程未完 -> 周测（周日优先级高于月底窗口）');

// 跨月补测优先于一切
const carry = decidePhase({
  date: dec31, coursesBySubject: fullCourses,
  carryOver: { remainingCourses: [{ subject: 'en', index: 4 }], makeupDone: false },
});
assert.equal(carry.phase, 'carryover');
assert.equal(carry.reason, 'PREVIOUS_MONTH_MAKEUP_REQUIRED');
pass('上月剩余课程/未补测 -> carryover 优先，进入补测而非新月学习');

// 学习闸门阻断
const gated = decidePhase({ date: dec31, coursesBySubject: fullCourses, gate: { unlocked: false } });
assert.equal(gated.gateBlocked, true);
assert.equal(gated.phase, 'monthly');
pass('学习闸门未解锁 -> gateBlocked=true（fail-closed 由消费端执行）');

// 幂等 + 90 分阈值 + 防重复刷取
const store = createAssessmentStore();
const paper = monthly.paper;
const allCorrect = Object.fromEntries(paper.map(q => [q.id, q.answer]));
const first = store.submit({ assessmentId: 'M-202612-en-2', answers: allCorrect, paper });
assert.equal(first.status, 'PASSED');
assert.equal(first.score, 100);
const again = store.submit({ assessmentId: 'M-202612-en-2', answers: allCorrect, paper });
assert.equal(again.status, 'DUPLICATE');
assert.equal(again.duplicate, true);
pass('同一 assessmentId 重复提交 -> DUPLICATE，不重复计分/刷奖励');

const wrong = Object.fromEntries(paper.map(q => [q.id, (q.answer + 1) % 4]));
const low = store.submit({ assessmentId: 'M-202612-ma-2', answers: wrong, paper });
assert.equal(low.status, 'BELOW_THRESHOLD');
assert(low.score < PASS_SCORE);
pass(`低于 ${PASS_SCORE} 分 -> BELOW_THRESHOLD，不发通行证`);

// 防死锁：超过最大尝试次数返回 LOCK_TIMEOUT 解锁
const locked = createAssessmentStore({ maxAttempts: 2 });
const neverPass = { id: 'Q', answer: 9 };
const failPaper = [neverPass];
assert.equal(locked.submit({ assessmentId: 'retry', answers: {}, paper: failPaper }).status, 'BELOW_THRESHOLD');
assert.equal(locked.submit({ assessmentId: 'retry', answers: {}, paper: failPaper }).status, 'BELOW_THRESHOLD');
const t = locked.submit({ assessmentId: 'retry', answers: {}, paper: failPaper });
assert.equal(t.status, 'LOCK_TIMEOUT');
assert.equal(t.attempts, 3);
pass('超过最大尝试次数 -> LOCK_TIMEOUT 解锁，状态机不死锁');

console.log(`\n${n}/${n} passed`);
