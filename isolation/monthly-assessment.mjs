/**
 * AGO-WB-REAL-002 / P0-2 — 四科月底测评调度原型（隔离，非生产）
 *
 * 事实前提：赛车仓只有周测消费端（docs/gate.html 的 WEEKLY_ASSESSMENT_*）
 * 和"月度测评 >= 90 分 / 待开放"占位；题库与课程调度在外部 V6 学习平台，
 * 本工作区 v6 目录为空壳不可得。因此本模块是按 Issue30 规则设计的【隔离原型】，
 * 仅用于证明规则可实现且可测试，不接入正式站点、不写生产数据、不冒充已上线。
 *
 * 规则来源：Issue30 正文 P0-2。
 */

export const SUBJECTS = Object.freeze(['cn', 'ma', 'en', 'sc']); // 语文/数学/英语/科学
export const SUBJECT_LABELS = Object.freeze({ cn: '语文', ma: '数学', en: '英语', sc: '科学' });
export const PASS_SCORE = 90; // 月底测评通过线（赛车前端占位文案为 >= 90）
export const WEEKLY_PASS_RATE = 0.8; // 周测 80% 沿用现有 r5_gate_status 阈值
export const SHANGHAI = 'Asia/Shanghai';

/** 上海时区的 YYYY-MM-DD 与月末判定（不依赖 Node 时区配置） */
export function shanghaiParts(date) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHANGHAI, year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]));
  const y = Number(parts.year), m = Number(parts.month), d = Number(parts.day);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { y, m, d, lastDay, weekday: parts.weekday, iso: `${parts.year}-${parts.month}-${parts.day}` };
}

/** 月底窗口：默认每月最后 7 个自然日（可配置，便于测试与课程实际长度对齐） */
export function isMonthEnd(parts, windowDays = 7) {
  return parts.d > parts.lastDay - windowDays;
}

/**
 * 课程驱动的四科月底题库：按当月课程周次生成，带 kind='monthly' 与 month 标识，
 * 与周测 kind='weekly' 严格区分，避免"周测冒充月底测评"。
 * 这里只用题目骨架（题干模板 + 标准答案），真实题目须由 V6 课程团队按当月课程填充。
 */
export function buildMonthlyPaper({ y, m, coursesBySubject, questionBank = {} }) {
  const paper = [];
  for (const subject of SUBJECTS) {
    const weeks = (coursesBySubject?.[subject] || []).filter(w => w?.completed);
    const seeds = questionBank[subject] || [];
    // 每科取当月已完成后 2 周的课程作为月底测评范围；不足 2 周则只用已有课程。
    const scope = weeks.slice(-2);
    for (const week of scope) {
      const seed = seeds.find(q => q.week === week.index);
      paper.push({
        id: `M-${y}${String(m).padStart(2, '0')}-${subject}-W${week.index}`,
        kind: 'monthly', month: `${y}-${m}`, subject, week: week.index,
        prompt: seed?.prompt || `【${SUBJECT_LABELS[subject]}·第${week.index}周 月底测评题】请按当月课程内容作答`,
        options: seed?.options || ['A', 'B', 'C', 'D'],
        answer: seed?.answer ?? 0,
      });
    }
  }
  return paper;
}

/** 周测卷（仅展示用；题目数据不在本仓），显式 kind='weekly' */
export function weeklyPaperStub(week) {
  return { kind: 'weekly', paper_week: week, subjects: SUBJECTS.map(s => ({ subject: s })) };
}

/**
 * 调度判定。返回 phase：
 *   carryover（上月有未补测→继续上月剩余课程并补测）、
 *   weekly（周日且课程未完→周测）、
 *   monthly（月底窗口且四科课程全完成→月底测评）、
 *   normal（其余→正常学习日）。
 *
 * 优先级（Issue30"处理周日优先级"）：carryover > weekly(周日) > monthly > normal。
 */
export function decidePhase({ date, coursesBySubject, carryOver = null, gate = { unlocked: true }, windowDays = 7 }) {
  const parts = shanghaiParts(date);
  const sunday = parts.weekday === 'Sun';
  const allComplete = SUBJECTS.every(s => (coursesBySubject?.[s] || []).every(w => w?.completed))
    && SUBJECTS.every(s => (coursesBySubject?.[s] || []).length > 0);
  const hasCarry = !!(carryOver && (carryOver.remainingCourses?.length || !carryOver.makeupDone));

  let phase, reason;
  if (hasCarry) { phase = 'carryover'; reason = 'PREVIOUS_MONTH_MAKEUP_REQUIRED'; }
  else if (sunday && !allComplete) { phase = 'weekly'; reason = 'SUNDAY_WEEKLY_ASSESSMENT'; }
  else if (isMonthEnd(parts, windowDays) && allComplete) { phase = 'monthly'; reason = 'MONTHLY_ASSESSMENT_READY'; }
  else { phase = 'normal'; reason = sunday ? 'SUNDAY_ALL_COURSES_COMPLETE' : 'NORMAL_STUDY_DAY'; }

  return {
    phase, reason, parts,
    allComplete,
    gateBlocked: gate.unlocked === false,
    paper: phase === 'monthly'
      ? buildMonthlyPaper({ y: parts.y, m: parts.m, coursesBySubject })
      : phase === 'weekly' ? weeklyPaperStub(carryOver?.week || 'current') : null,
  };
}

/**
 * 幂等测评提交：同一 assessmentId 重复提交返回首次结果，不重复计分（防重复刷取/重复提交）。
 * 状态机单向推进，无相互等待；最多 maxAttempts 次，超时返回 LOCK_TIMEOUT 解锁（防死锁）。
 */
export function createAssessmentStore({ maxAttempts = 3 } = {}) {
  const results = new Map();
  const attempts = new Map();
  return {
    submit({ assessmentId, answers, paper }) {
      if (!assessmentId) return { status: 'ASSESSMENT_ID_REQUIRED' };
      if (results.has(assessmentId)) return { status: 'DUPLICATE', result: results.get(assessmentId), duplicate: true };
      const n = (attempts.get(assessmentId) || 0) + 1;
      attempts.set(assessmentId, n);
      if (n > maxAttempts) return { status: 'LOCK_TIMEOUT', attempts: n };
      const correct = paper.filter(q => answers?.[q.id] === q.answer).length;
      const score = paper.length ? Math.round(correct * 100 / paper.length) : 0;
      const passed = paper.length > 0 && score >= PASS_SCORE;
      const result = { status: passed ? 'PASSED' : 'BELOW_THRESHOLD', score, correct, total: paper.length, attempts: n };
      // 只有达标才固化结果（发通行证需幂等防刷）；未达标允许有限重试，
      // 超过 maxAttempts 由上方 LOCK_TIMEOUT 解锁，避免状态机死锁。
      if (passed) results.set(assessmentId, result);
      return result;
    },
    get(assessmentId) { return results.has(assessmentId) ? { status: 'OK', result: results.get(assessmentId) } : { status: 'NOT_FOUND' }; },
  };
}
