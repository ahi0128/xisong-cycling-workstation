const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const HEADER = ['日期','用途','收入（元）','支出（元）','備註','憑證連結'];
// November dues collected on 12/02 (as in the real ledger), one December due, two expenses.
const ROWS = [
 ['2026/11/03','加油','','1715','',''],
 ['2026/12/02','隊費（2026-11）','500','','',''],
 ['2026/12/02','隊費（2026-11）','500','','',''],
 ['2026/12/03','隊費（2026-12）','500','','',''],
 ['2026/12/05','補給','','300','',''],
 ['','','','','','']
];

function serverContext() {
 const context = {};
 vm.createContext(context);
 vm.runInContext(fs.readFileSync(path.join(root, 'apps-script/WorkstationAccess.gs'), 'utf8'), context);
 return context;
}

function book(rows) {
 const ledger = [HEADER, ...rows];
 return {
  getSheetByName: name => name === '收支明細'
   ? {getLastRow: () => ledger.length, getRange: () => ({getDisplayValues: () => [HEADER]}), getDataRange: () => ({getDisplayValues: () => ledger.map(r => r.map(String))})}
   : name === '月結' ? {getRange: () => ({getDisplayValue: () => '0'})} : null
 };
}

test('server report: tagged dues count in their own month, totals carry over', () => {
 const {buildWorkstationReports_} = serverContext();
 const current = {year: 2026, reports: [{month: '2026-11', opening: 0, income: 0, expense: 1715, closing: -1715}]};
 const {reports} = buildWorkstationReports_(current, ['2026-11', '2026-12'], book(ROWS));
 const [nov, dec] = reports;
 assert.deepEqual([nov.month, nov.opening, nov.income, nov.expense, nov.closing], ['2026-11', 0, 1000, 1715, -715]);
 assert.deepEqual([dec.month, dec.opening, dec.income, dec.expense, dec.closing], ['2026-12', -715, 500, 300, -515]);
 // The actual receipt date stays visible in the details.
 assert.ok(nov.details.some(row => row.category === '隊費（2026-11）' && row.date === '2026-12-02'));
 assert.ok(!dec.details.some(row => row.category === '隊費（2026-11）'));
});

test('server report: untagged rows and malformed tags still use the entry date', () => {
 const {workstationReportMonth_} = serverContext();
 assert.equal(workstationReportMonth_('2026-12-02', '隊費（2026-11）'), '2026-11');
 assert.equal(workstationReportMonth_('2026-12-02', '隊費（2026-13）'), '2026-12');
 assert.equal(workstationReportMonth_('2026-12-02', '隊費 2026-11'), '2026-12');
 assert.equal(workstationReportMonth_('2026-12-02', '補給'), '2026-12');
});

test('workstation page uses the same month rule as the server', () => {
 const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
 const source = ['reportMonth', 'buildCloudMonth'].map(name => {
  const match = new RegExp('function ' + name + '\\(.*?\\n}\\n', 's').exec(html);
  assert.ok(match, name + ' not found');
  return match[0];
 }).join('\n');
 const context = {};
 vm.createContext(context);
 vm.runInContext(source, context);
 const rows = ROWS.filter(r => r[0]).map(([date, title, credit, debit]) => ({
  date: date.replaceAll('/', '-'), title, kind: credit ? 'income' : 'expense', amount: Number(credit || debit) * 100
 }));
 const nov = context.buildCloudMonth(rows, '2026-11', 0).values;
 const dec = context.buildCloudMonth(rows, '2026-12', 0).values;
 assert.deepEqual({...nov}, {opening: 0, income: 100000, expense: 171500, closing: -71500});
 assert.deepEqual({...dec}, {opening: -71500, income: 50000, expense: 30000, closing: -51500});
});
