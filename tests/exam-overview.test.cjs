const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'apps-script/WorkstationAccess.gs'), 'utf8');
const sheet = rows => ({getMaxColumns: () => 26, getRange: (r, c, h = 1, w = 1) => ({getDisplayValues: () => rows.slice(r - 1, r - 1 + h).map(row => row.slice(c - 1, c - 1 + w).map(String))}), getDataRange: () => ({getValues: () => rows.map(r => [...r]), getDisplayValues: () => rows.map(r => r.map(String))}), getLastRow: () => rows.length});

function setup({exams = [], attendance = [], leaves = []}) {
 const context = {};
 vm.createContext(context);
 vm.runInContext(source, context);
 const header = vm.runInContext('EXAM_COLUMNS', context);
 const team = {
  '術科分組': sheet([['姓名', '組別'], ['甲', '中長距離'], ['乙', '公路'], ['丙', '短距離']]),
  '學生差勤': sheet([['日期', '時段', '姓名', '差勤', '登錄時間'], ...attendance]),
  '隊員差勤申請': sheet([['申請編號', '姓名', '日期', '時段', '類型', '原因', '狀態'], ...leaves])
 };
 context.SpreadsheetApp = {openById: id => ({getSheetByName: name => id === 'exam' ? (name === '成績紀錄' ? sheet([header, ...exams]) : null) : team[name] || null})};
 const props = {getProperty: key => ({WORKSTATION_EXAM_BOOK_ID: 'exam', WORKSTATION_BOOK_ID: 'team'})[key]};
 return {overview: request => context.workstationExamOverview_(request, props), access: vm.runInContext('WORKSTATION_ACCESS', context)};
}
// date, event, start, end, target, step, name, group, status, time, score, deduction, total, note, details, state, revision, updated
const exam = (date, event, name, status, score, state = '已確認') =>
 [date, event, '2026-09-01', date, 63000, 500, name, '中長距離', status, status === '有效' ? 65000 : '', status === '有效' ? score : '', 9, 0, '', '[]', state, 'r', 't'];
const range = {start: '2026-09-01', end: '2027-01-21', bonus: 15};

test('semester = average of confirmed scores (absent = 0) − semester attendance once + full-attendance bonus, capped 0–100', () => {
 const {overview} = setup({
  exams: [
   exam('2026-10-15', 'climb', '甲', '有效', 90), exam('2026-10-15', 'climb', '乙', '有效', 80),
   exam('2026-12-03', 'climb', '甲', '有效', 96), exam('2026-12-03', 'climb', '乙', '未測', ''),
   exam('2026-12-20', 'climb', '甲', '有效', 10, '草稿'),          // draft: listed, not counted
   exam('2026-08-20', 'climb', '甲', '有效', 0)                     // outside the semester
  ],
  attendance: [
   ['2026-10-01', '晨操', '乙', '缺課', 't'], ['2026-10-01', '晨操', '乙', '請假', 't2'], // approved later: latest wins
   ['2026-10-02', '晨操', '乙', '遲到', 't'], ['2026-11-05', '下午訓練', '乙', '缺課', 't'],
   ['2026-10-03', '晨操', '甲', '請假', 't']                                              // leave does not break 全勤
  ]
 });
 const result = overview(range);
 assert.deepEqual([...result.sessions.map(s => s.key + ':' + s.confirmed)], ['2026-10-15|climb:true', '2026-12-03|climb:true', '2026-12-20|climb:false']);
 const 甲 = result.students.find(s => s.name === '甲'), 乙 = result.students.find(s => s.name === '乙');
 assert.equal(甲.average, 93);
 assert.equal(甲.deduction, 0);
 assert.equal(甲.perfect, true);
 assert.equal(甲.semester, 100); // 93 + 15 capped at 100
 assert.equal(乙.average, 40);    // (80 + 0) / 2
 assert.equal(乙.deduction, 3);   // 遲到 1 + 缺課 2; the 10/01 absence was replaced by an approved leave
 assert.equal(乙.perfect, false);
 assert.equal(乙.semester, 37);
 assert.deepEqual([...乙.details.map(d => d.day + d.status)], ['2026-10-02遲到', '2026-11-05缺課']);
});

test('students without a confirmed session get no semester score; pending leave requests are flagged', () => {
 const {overview} = setup({exams: [exam('2026-12-03', 'climb', '甲', '有效', 90)], leaves: [['x', '丙', '2026-12-10', '晨操', '請假', '', '待確認']]});
 const 丙 = overview(range).students.find(s => s.name === '丙');
 assert.equal(丙.semester, null);
 assert.equal(丙.pending.length, 1);
});

test('the overview rejects bad periods and is for the coach only', () => {
 const {overview, access} = setup({});
 assert.equal(overview({start: '2027-01-21', end: '2026-09-01'}).error, 'exam_invalid');
 assert.equal(overview({start: '2026-09-01', end: '2027-01-21', bonus: -1}).error, 'exam_invalid');
 assert.deepEqual(Object.keys(access).filter(role => access[role].includes('exam.overview')), ['coach']);
});

test('a make-up result counts in the average and keeps its date; 待補測 stays 0 and is counted as awaiting', () => {
 const makeup = [...exam('2026-12-03', 'climb', '甲', '補測', 88)]; makeup[9] = 66000; makeup[10] = 88; makeup[18] = '2026-12-20';
 const {overview} = setup({exams: [makeup, exam('2026-12-03', 'climb', '乙', '待補測', '')]});
 const result = overview(range);
 const 甲 = result.students.find(s => s.name === '甲'), 乙 = result.students.find(s => s.name === '乙');
 assert.equal(甲.average, 88);
 assert.equal(甲.scores[0].makeup, '2026-12-20');
 assert.equal(乙.average, 0);
 assert.equal(result.sessions[0].awaiting, 1);
 assert.equal(result.sessions[0].tested, 1);
});
