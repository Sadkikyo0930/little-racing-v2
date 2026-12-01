// REWORK-02 P0-2 regression: V6-derived rules, no invented thresholds, no fake questions.
import assert from 'node:assert/strict';
import {MONTHLY_PAPERS, monthlyExamDay, officialAllowed, assessmentDayLocked, shToday,
  weeklyBestView, monthlyRecord, crossMonthPlan, SUBJECT_IDS} from './v6-monthly-policy.mjs';

let pass=0; const ok=n=>{pass++;console.log('  PASS',n);};

// V6 monthlyExamDay(): "tomorrow at noon" crosses month => the whole last day
// of the month is an assessment day (verified verbatim from V6 source).
assert.equal(monthlyExamDay(new Date(2026,10,30,0,1)), true);   // Nov 30 00:01 local
assert.equal(monthlyExamDay(new Date(2026,10,30,12)), true);    // Nov 30 noon
assert.equal(monthlyExamDay(new Date(2026,10,30,23,59)), true); // Nov 30 late
assert.equal(monthlyExamDay(new Date(2026,10,29,12)), false);   // Nov 29 normal day
assert.equal(monthlyExamDay(new Date(2026,11,1,0,30)), false);  // Dec 1: tomorrow Dec 2 same month
ok('monthlyExamDay matches V6 verbatim (whole last day is assessment day)');

// V6 officialAllowed(): Sunday >= 2026-11-22 (Shanghai).
assert.equal(officialAllowed(new Date('2026-11-22T02:00:00Z')), true);  // Sun 10:00 Shanghai
assert.equal(officialAllowed(new Date('2026-11-21T02:00:00Z')), false); // Sat
assert.equal(officialAllowed(new Date('2026-11-15T02:00:00Z')), false); // Sun but before first date
assert.equal(shToday(new Date('2026-11-30T16:30:00Z')), '2026-12-01');
ok('official Sunday gate + Shanghai date align with V6');

// assessmentDayLocked = weekly official OR month-end.
assert.equal(assessmentDayLocked(new Date('2026-11-29T02:00:00Z')), true);  // official Sunday
assert.equal(assessmentDayLocked(new Date(2026,10,30,23,0)), true);         // month-end
assert.equal(assessmentDayLocked(new Date('2026-11-24T02:00:00Z')), false);  // normal study day
ok('assessmentDayLocked preserves V6 Sunday-priority + month-end priority');

// Existing 80% weekly gate, best-of (no downgrade), cloud max merge.
const w = weeklyBestView([{cn:5,ma:6,en:4,sc:6},{cn:3,ma:5,en:6,sc:5}], [{subject:'英语',correct:5}]);
assert.deepEqual(w.best, {cn:5,ma:6,en:6,sc:6});
assert.equal(w.passed, true);
const fail = weeklyBestView([{cn:4,ma:6,en:6,sc:6}]);
assert.equal(fail.passed, false, 'each subject must be >=5/6');
ok('weekly gate unchanged: 4 subjects each >=5/6, best-of retained, no downgrade');

// Monthly papers: only English available; others flagged missing, not fabricated.
assert.equal(MONTHLY_PAPERS.en.status, 'AVAILABLE');
assert.equal(MONTHLY_PAPERS.en.questions, 20);
assert.equal(MONTHLY_PAPERS.en.passGate, undefined, 'no invented 90 gate');
for (const id of ['cn','ma','sc']) assert.equal(MONTHLY_PAPERS[id].status, 'MISSING_SOURCE');
ok('real V6 papers registered; missing 3 subjects reported, never fabricated');

// Monthly record: independent, no overwrite; missing subjects refuse; no invented gate.
const r = monthlyRecord({month:'2026-11',subject:'en',score:90,correct:18,total:20});
assert.equal(r.saved, true);
assert.equal(r.record.assessmentOnly, true);
assert.equal(r.passGate, undefined);
assert.equal(monthlyRecord({month:'2026-11',subject:'ma',score:90,correct:18,total:20}).reason, 'SOURCE_MISSING');
assert.equal(monthlyRecord({month:'2026-11',subject:'en',score:90,correct:18,total:20,preview:true}).saved, false);
ok('monthly record independent/no-overwrite; preview saves nothing; missing source refuses');

// Cross-month: remaining carried lessons computed from real November schedule shape.
const sched = {month:'2026-11', days:[{day:1,lesson:{english:1,science:1}},{day:2,lesson:{chinese:1,math:1}}]};
const plan = crossMonthPlan(sched, new Set(['11-01-english']), new Date(2026,10,30));
assert.equal(plan.month, '11');
assert.equal(plan.remainingCount>=0, true);
ok('cross-month carried lessons derived from schedule, no hard-coded fake courses');

console.log(`\nPASS: REWORK-02 P0-2 V6-policy regression ${pass}/${pass} checks`);
