// REWORK-02 / P0-2: V6-derived monthly assessment policy, Isolation candidate.
// Sources read from GitHub (Sadkikyo0930/little-growth-workbench, main):
//   v6/weekly-exam.js             -> monthlyExamDay(), officialAllowed(), weeklyBestView()
//   v6/english-monthly-assessment.html -> 20Q / 100pt, independent record, no overwrite
//   v6/november-subject-schedule.js    -> real daily two-subject course schedule
// HARD RULE (supervisor 7315316296): do NOT invent a 90-point gate, do NOT add
// limited retries, do NOT change the existing 80% weekly gate or score-overwrite
// rules. Where V6 has no rule, this module returns `undefined` + a conflict flag.

export const SUBJECTS = Object.freeze({cn:'语文', ma:'数学', en:'英语', sc:'科学'});
export const SUBJECT_IDS = Object.freeze(Object.keys(SUBJECTS));

// Verified real paper locations in the V6 repo. Only English actually exists.
// The other three are NOT invented — they are reported as missing source.
export const MONTHLY_PAPERS = Object.freeze({
  en: {status:'AVAILABLE', month:'2026-11', path:'v6/english-monthly-assessment.html',
       questions:20, pointsPerQuestion:5, maxScore:100,
       passGate:undefined, note:'V6 uses score>=90 only as a praise message, not a hard gate; no pass rule defined.'},
  cn: {status:'MISSING_SOURCE', month:'2026-11', path:null, questions:null,
       passGate:undefined, note:'No Chinese monthly paper found in V6 main; must be supplied by V6 owner. Not fabricated.'},
  ma: {status:'MISSING_SOURCE', month:'2026-11', path:null, questions:null,
       passGate:undefined, note:'No math monthly paper found in V6 main; must be supplied by V6 owner. Not fabricated.'},
  sc: {status:'MISSING_SOURCE', month:'2026-11', path:null, questions:null,
       passGate:undefined, note:'No science monthly paper found in V6 main; must be supplied by V6 owner. Not fabricated.'},
});

/** Verbatim logic from V6 v6/weekly-exam.js:monthlyExamDay(). */
export function monthlyExamDay(now) {
  const d = now instanceof Date ? new Date(now.getTime()) : new Date();
  const tomorrow = new Date(d.getFullYear(), d.getMonth(), d.getDate()+1, 12);
  return tomorrow.getMonth() !== d.getMonth();
}

// V6: OFFICIAL_FIRST_DATE='2026-11-22'; officialAllowed() = sunday() && shToday()>=FIRST.
export const OFFICIAL_FIRST_DATE = '2026-11-22';
export const SH_TZ_OFFSET_HOURS = 8;

/** Asia/Shanghai calendar date (YYYY-MM-DD), matching V6 shToday(). */
export function shToday(now) {
  const d = now instanceof Date ? now : new Date();
  return new Date(d.getTime() + SH_TZ_OFFSET_HOURS*3600*1000).toISOString().slice(0,10);
}
export function isSundayShanghai(now) {
  const d = now instanceof Date ? now : new Date();
  return new Date(d.getTime() + SH_TZ_OFFSET_HOURS*3600*1000).getUTCDay() === 0;
}
/** Verbatim from V6 officialAllowed(), with injectable clock. */
export function officialAllowed(now) {
  return isSundayShanghai(now) && shToday(now) >= OFFICIAL_FIRST_DATE;
}
/** Verbatim from V6 assessmentDayLocked(). */
export function assessmentDayLocked(now) {
  return officialAllowed(now) || monthlyExamDay(now);
}

// V6 weekly gate: four subjects, 6 questions each, pass when every subject >=5
// and best-of-retries is kept (再挑战不会降低该结果). This is the existing 80% gate.
export const WEEKLY_PER_SUBJECT = 6;
export const WEEKLY_PASS_PER_SUBJECT = 5;

export function weeklyBestView(localAttempts, cloudSubjects = []) {
  const best = {}; for (const id of SUBJECT_IDS) best[id] = 0;
  for (const a of (localAttempts||[])) for (const id of SUBJECT_IDS) {
    const c = Number(a?.[id] || 0); if (c > best[id]) best[id] = c;
  }
  // Cloud merge: Math.max — V6 existing rule, never overwrite a higher local best.
  for (const s of (cloudSubjects||[])) {
    const id = SUBJECT_IDS.find(x => SUBJECTS[x] === s.subject);
    if (id) best[id] = Math.max(best[id], Number(s.correct)||0);
  }
  const total = SUBJECT_IDS.reduce((n,id)=>n+best[id],0);
  return {best, total, passed: SUBJECT_IDS.every(id=>best[id]>=WEEKLY_PASS_PER_SUBJECT)};
}

/** Monthly record is independent and never overwrites study records (V6 English behaviour). */
export function monthlyRecord({month, subject, score, correct, total, preview = false}) {
  if (preview) return {saved:false, reason:'PREVIEW_NO_SAVE'};
  const paper = MONTHLY_PAPERS[subject];
  if (!paper) return {saved:false, reason:'UNKNOWN_SUBJECT'};
  if (paper.status !== 'AVAILABLE') return {saved:false, reason:'SOURCE_MISSING', conflict:'MONTHLY_PAPER_NOT_IN_V6'};
  return {saved:true, record:{month, subject, score, correct, total, assessmentOnly:true,
    source:`${paper.path}`, note:'independent record; does not overwrite study/weekly records'},
    passGate:undefined, conflict:'PASS_GATE_UNDEFINED_IN_V6'};
}

/** Cross-month: V6 keeps remaining lessons of the old month before advancing. */
export function crossMonthPlan(schedule, completedLessons, now) {
  const month = String((now||new Date()).getMonth()+1).padStart(2,'0');
  const days = (schedule?.days||[]).filter(d => `2026-${month}`.startsWith(String(schedule?.month||'')));
  const remaining = [];
  for (const d of days) {
    for (const [key,lessonNo] of Object.entries(d.lesson||{})) {
      const k = `${month}-${String(d.day).padStart(2,'0')}-${key}`;
      if (!completedLessons?.has?.(k)) remaining.push({day:d.day, subject:key, lessonNo});
    }
  }
  return {month, remainingCount:remaining.length, remaining:remaining.slice(0,12),
    note:'carried lessons must be finished and monthly assessment taken before next month'};
}
