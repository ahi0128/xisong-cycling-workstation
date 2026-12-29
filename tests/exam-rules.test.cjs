const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'apps-script/WorkstationAccess.gs'), 'utf8');

function sheet(rows) {
 return {
  rows,
  getDataRange: () => ({getValues: () => rows.map(r => [...r]), getDisplayValues: () => rows.map(r => r.map(String))}),
  getRange: (r, c, h = 1, w = 1) => ({
   setValue: value => { rows[r - 1] = rows[r - 1] || []; rows[r - 1][c - 1] = value; },
   getDisplayValues: () => rows.slice(r - 1, r - 1 + h).map(row => Array.from({length: w}, (_, j) => String(row[c - 1 + j] ?? ''))),
   setValues: values => values.forEach((line, i) => {
    rows[r - 1 + i] = rows[r - 1 + i] || [];
    // Like Sheets, a leading apostrophe only marks the value as text.
    line.forEach((value, j) => { rows[r - 1 + i][c - 1 + j] = typeof value === 'string' && value.startsWith("'") ? value.slice(1) : value; });
   })
  }),
  getLastRow: () => rows.length,
  getMaxRows: () => 1000,
  getMaxColumns: () => 26,
  insertColumnsAfter() {}
 };
}

function setup(examRows, {oldHeader = false} = {}) {
 const context = {};
 vm.createContext(context);
 vm.runInContext(source, context);
 const header = vm.runInContext('EXAM_COLUMNS', context).slice(0, oldHeader ? -1 : undefined);
 const exams = sheet([header, ...examRows]);
 const team = {
  '隊費固定名單': sheet([['姓名', '年級'], ['甲', '2'], ['乙', '2']]),
  '術科分組': sheet([['姓名', '組別'], ['甲', '中長距離'], ['乙', '公路']]),
  '學生差勤': sheet([['日期', '時段', '姓名', '差勤', '登錄時間']])
 };
 context.LockService = {getScriptLock: () => ({tryLock: () => true, releaseLock() {}})};
 context.SpreadsheetApp = {
  flush() {},
  openById: id => ({getSheetByName: name => id === 'exam' ? (name === '成績紀錄' ? exams : null) : team[name] || null})
 };
 context.Utilities = {getUuid: () => 'rev'};
 const props = {getProperty: key => ({WORKSTATION_EXAM_BOOK_ID: 'exam', WORKSTATION_BOOK_ID: 'team'})[key]};
 return {exam: request => context.workstationExam_(request, props), exams};
}

const saved = (date, event, target, step) =>
 [date, event, date, date, target, step, '甲', '中長距離', '有效', 65000, 0, 0, 0, '', '[]', '已確認', 'r', 't']
;

test('a new session uses the latest earlier session rules of the same event', () => {
 const {exam} = setup([saved('2026-12-03', 'climb', 60000, 1000), saved('2026-11-20', 'climb', 63000, 500), saved('2026-12-05', 'sprint', 3300, 20)]);
 const result = exam({action: 'exam.read', date: '2026-12-14', event: 'climb'});
 assert.equal(result.target, 60000);
 assert.equal(result.step, 1000);
 assert.equal(result.rulesFrom, '2026-12-03');
 // 65000 vs 60000 with 10-second steps: ceil(50/10)=5 points off.
 assert.equal(result.rows.find(row => row.name === '甲').score, null); // not yet tested in the new session
});

test('without earlier sessions the built-in defaults still apply, and explicit rules win', () => {
 const {exam} = setup([]);
 const fresh = exam({action: 'exam.read', date: '2026-12-14', event: 'climb'});
 assert.deepEqual([fresh.target, fresh.step, fresh.rulesFrom], [63000, 500, '']);
 const {exam: exam2} = setup([saved('2026-12-03', 'climb', 60000, 1000)]);
 const chosen = exam2({action: 'exam.read', date: '2026-12-14', event: 'climb', target: 62000, step: 200});
 assert.deepEqual([chosen.target, chosen.step, chosen.rulesFrom], [62000, 200, '']);
});

test('saving recomputes every score from the submitted rules', () => {
 const {exam} = setup([]);
 const saved = exam({action: 'exam.save', date: '2026-12-14', event: 'climb', revision: '', target: 60000, step: 1000,
  start: '2026-12-01', end: '2026-12-14', entries: [{name: '甲', status: '有效', time: 65000, note: ''}, {name: '乙', status: '有效', time: 61001, note: ''}]});
 assert.deepEqual([...saved.rows.map(row => row.score)], [95, 98]);
});

test('a coach can unlock a confirmed session; scores then follow the current rules again', () => {
 const confirmedRow = [...saved('2026-12-03', 'climb', 63000, 500)];
 confirmedRow[10] = 80; confirmedRow[12] = 80; // locked score from older rules
 const {exam} = setup([confirmedRow]);
 const locked = exam({action: 'exam.read', date: '2026-12-03', event: 'climb'});
 assert.equal(locked.confirmed, true);
 assert.equal(locked.rows[0].score, 80);
 assert.equal(exam({action: 'exam.unlock', date: '2026-12-03', event: 'climb', revision: 'wrong'}).error, 'exam_stale');
 const unlocked = exam({action: 'exam.unlock', date: '2026-12-03', event: 'climb', revision: 'r'});
 assert.equal(unlocked.unlocked, true);
 const draft = exam({action: 'exam.read', date: '2026-12-03', event: 'climb'});
 assert.equal(draft.confirmed, false);
 assert.equal(draft.rows[0].score, 96); // 65000 vs 63000, 5-second steps: 4 points off
 assert.equal(exam({action: 'exam.unlock', date: '2026-12-03', event: 'climb', revision: draft.revision}).error, 'exam_stale');
});

test('only the coach role may unlock', () => {
 const context = {};
 vm.createContext(context);
 vm.runInContext(source, context);
 const access = vm.runInContext('WORKSTATION_ACCESS', context);
 assert.deepEqual(Object.keys(access).filter(role => access[role].includes('exam.unlock')), ['coach']);
});

test('補測 needs a time and a make-up date on or after the test day, and scores with the session rules', () => {
 const {exam} = setup([]);
 const base = {action: 'exam.save', date: '2026-12-14', event: 'climb', revision: '', target: 60000, step: 1000, start: '2026-12-01', end: '2026-12-14'};
 const entries = makeup => [{name: '甲', status: '補測', time: 65000, note: '', makeup}, {name: '乙', status: '待補測', time: null, note: ''}];
 assert.equal(exam({...base, entries: entries('')}).error, 'exam_invalid');
 assert.equal(exam({...base, entries: entries('2026-12-10')}).error, 'exam_invalid');
 assert.equal(exam({...base, entries: [{name: '甲', status: '有效', time: 65000, note: '', makeup: '2026-12-20'}, entries('')[1]]}).error, 'exam_invalid');
 const saved = exam({...base, entries: entries('2026-12-20')});
 assert.equal(saved.rows[0].score, 95);
 assert.equal(saved.rows[0].makeup, '2026-12-20');
 assert.equal(saved.rows[1].score, null);
 const reopened = exam({action: 'exam.read', date: '2026-12-14', event: 'climb'});
 assert.deepEqual([reopened.rows[0].status, reopened.rows[0].makeup], ['補測', '2026-12-20']);
});

test('an older 成績紀錄 sheet gets the 補測日期 header added without touching data', () => {
 const old = [...saved('2026-12-03', 'climb', 63000, 500)];
 const {exam, exams} = setup([old], {oldHeader: true});
 const result = exam({action: 'exam.read', date: '2026-12-03', event: 'climb'});
 assert.equal(result.rows[0].makeup, '');
 assert.equal(exams.rows[0].at(-1), '補測日期');
 assert.deepEqual(exams.rows[1].slice(0, 18), old);
});
