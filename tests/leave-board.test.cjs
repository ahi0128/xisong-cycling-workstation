const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'apps-script/WorkstationAccess.gs'), 'utf8');
const LEAVE = ['申請編號','姓名','日期','時段','類型','原因','狀態','送件時間','處理人','處理時間'];

function fakeSheet(rows) {
 return {
  rows,
  getDataRange: () => ({getDisplayValues: () => rows.map(row => [...row])}),
  getRange: (r, c, h = 1, w = 1) => ({
   getDisplayValues: () => rows.slice(r - 1, r - 1 + h).map(row => row.slice(c - 1, c - 1 + w)),
   setNumberFormat() { return this; },
   setValues: values => values.forEach((line, i) => {
    rows[r - 1 + i] = rows[r - 1 + i] || [];
    line.forEach((value, j) => { rows[r - 1 + i][c - 1 + j] = value; });
   })
  }),
  getLastRow: () => rows.length,
  getMaxRows: () => 1000,
  insertRowsAfter() {}
 };
}

function setup(leaveRows) {
 const sheets = {
  '隊員差勤申請': fakeSheet([LEAVE, ...leaveRows]),
  '車隊通訊錄': fakeSheet([['姓名'], ['王小明']])
 };
 const context = {
  LockService: {getScriptLock: () => ({tryLock: () => true, releaseLock() {}})},
  SpreadsheetApp: {flush() {}},
  Utilities: {getUuid: () => 'new-id'}
 };
 vm.createContext(context);
 vm.runInContext(source, context);
 const book = {getSheetByName: name => sheets[name] || null, insertSheet: () => { throw new Error('unexpected'); }};
 return {leave: context.workstationLeave_, book, sheets};
}

const coach = {name: '黃智盈', level: 3, role: 'coach'};
const student = {name: '王小明', level: 1, role: 'member'};
const rows = [
 ['a', '甲', '2026-11-29', '晨操', '請假', '考駕照', '待確認', 't'],
 ['b', '乙', '2026-12-14', '晨操', '請假', '睡過頭', '待確認', 't'],
 ['c', '丙', '2026-12-14', '晨操', '請假', '', '已確認', 't'],
 ['d', '丁', '2026-12-01', '晨操', '請假', '', '已退回', 't']
];

test('leave.board with pending returns every unreviewed request across dates', () => {
 const {leave, book} = setup(rows);
 const result = leave({action: 'leave.board', pending: true}, coach, book, '2026-12-14');
 assert.deepEqual(result.rows.map(row => row.id).sort(), ['a', 'b']);
 assert.equal(result.rows.find(row => row.id === 'a').reason, '考駕照');
});

test('leave.board by date still works and still requires a valid date', () => {
 const {leave, book} = setup(rows);
 const result = leave({action: 'leave.board', date: '2026-12-14'}, coach, book, '2026-12-14');
 assert.deepEqual(result.rows.map(row => row.id).sort(), ['b', 'c']);
 assert.equal(leave({action: 'leave.board'}, coach, book, '2026-12-14').error, 'invalid_period');
 assert.equal(leave({action: 'leave.board', pending: 'yes'}, coach, book, '2026-12-14').error, 'invalid_period');
});

test('leave.submit rejects 週六團練 on a day that is not Saturday', () => {
 const {leave, book, sheets} = setup([]);
 const base = {action: 'leave.submit', kind: '請假', reason: ''};
 assert.equal(leave({...base, date: '2026-12-18', period: '週六團練'}, student, book, '2026-12-14').error, 'invalid_period');
 assert.equal(leave({...base, date: '2026-12-19', period: '週六團練'}, student, book, '2026-12-14').saved, 1);
 assert.equal(leave({...base, date: '2026-12-18', period: '晨操'}, student, book, '2026-12-14').saved, 1);
 assert.equal(sheets['隊員差勤申請'].rows.length, 3);
});
