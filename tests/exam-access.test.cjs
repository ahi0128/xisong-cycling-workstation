const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');

const EXAM_HEADER = ['測驗日期','項目','評分起日','評分迄日','滿分時間（百分秒）','扣1分間距（百分秒）','姓名','組別','狀態','原始時間（百分秒）','術科分數','差勤扣分','扣分後成績','備註','扣分明細','場次狀態','版本','更新時間'];

function sheet(rows) {
 return {
  rows,
  getLastRow: () => rows.length,
  getMaxRows: () => 1000,
  getMaxColumns: () => 26,
  insertColumnsAfter() {},
  getDataRange: () => ({getDisplayValues: () => rows.map(r => r.map(String)), getValues: () => rows}),
  setFrozenRows() {},
  getRange(row, col, count, width) {
   return {
    getDisplayValues: () => rows.slice(row - 1, row - 1 + count).map(r => Array.from({length: width}, (_, j) => String(r[col - 1 + j] ?? ''))),
    setValue(value) { rows[row - 1] = rows[row - 1] || []; rows[row - 1][col - 1] = value; return this; },
    setNumberFormat() { return this; },
    setDataValidation() { return this; },
    setValues(values) {
     // Google Sheets stores a leading apostrophe as a text marker, not as content.
     values.forEach((v, i) => { rows[row - 1 + i] = v.map(x => typeof x === 'string' && x.startsWith("'") ? x.slice(1) : x); });
     return this;
    }
   };
  }
 };
}

function setup({groups} = {}) {
 const sheets = new Map(Object.entries({
  '隊費固定名單': sheet([['姓名','年級'],['甲','高二'],['乙','高一'],['丙','高一']]),
  '車隊通訊錄': sheet([['姓名','年級','學生電話','家長／聯絡人','家長電話','備註','學生 Email'],
   ['甲','','','','','','a@example.com'],['乙','','','','','','b@example.com']]),
  '學生差勤': sheet([['日期','時段','姓名','差勤','登錄時間'],['2026-12-01','晨操','甲','缺課','t'],['2026-12-01','晨操','乙','遲到','t']])
 }));
 if (groups) sheets.set('術科分組', sheet([['姓名','組別'], ...groups]));
 const book = {
  getSheetByName: name => sheets.get(name),
  insertSheet(name) { const s = sheet([]); sheets.set(name, s); return s; }
 };
 const examSheet = sheet([EXAM_HEADER]);
 const examBook = {getSheetByName: () => examSheet, getSheets: () => [examSheet]};
 const settings = {WORKSTATION_BOOK_ID:'main', WORKSTATION_EXAM_BOOK_ID:'exam', WORKSTATION_ROLES:JSON.stringify({
  'coach@example.com':'coach', 'captain@example.com':{role:'captain'}
 })};
 const emails = ['coach','a','b','captain'].map(n => n + '@example.com');
 const sessions = Object.fromEntries(emails.map((email, i) => [String(i).repeat(72), email]));
 const validation = {requireValueInList(){return this}, setAllowInvalid(){return this}, build(){return {}}};
 const context = vm.createContext({
  Utilities:{getUuid:randomUUID, formatDate:() => '2026-12-04'},
  PropertiesService:{getScriptProperties:() => ({getProperty:k => settings[k], setProperty:(k, v) => { settings[k] = v; }})},
  CacheService:{getScriptCache:() => ({get:key => sessions[key.replace('workstation:','')]})},
  SpreadsheetApp:{openById:id => id === 'exam' ? examBook : book, newDataValidation:() => validation, flush(){}},
  LockService:{getScriptLock:() => ({tryLock:() => true, releaseLock(){}})},
  ContentService:{MimeType:{JSON:'JSON'}, createTextOutput:payload => ({setMimeType:() => payload})}
 });
 vm.runInContext(fs.readFileSync(require.resolve('../apps-script/WorkstationAccess.gs'), 'utf8'), context);
 const call = (i, action, payload = {}) => JSON.parse(context.doPost({
  postData:{contents:JSON.stringify({session:String(i).repeat(72), action, ...payload})}
 }));
 return {call, context, sheets, examSheet};
}

test('public source code contains no student roster', () => {
 const source = fs.readFileSync(require.resolve('../apps-script/WorkstationAccess.gs'), 'utf8');
 assert.equal(/EXAM_GROUPS\s*=/.test(source), false);
});

test('exam sessions need the private grouping sheet', () => {
 assert.equal(setup().call(0,'exam.read',{date:'2026-12-03',event:'climb'}).error,'exam_groups_missing');
 assert.equal(setup({groups:[['甲','長距離']]}).call(0,'exam.read',{date:'2026-12-03',event:'climb'}).error,'exam_groups_invalid');
 assert.equal(setup({groups:[['甲','公路'],['甲','短距離']]}).call(0,'exam.read',{date:'2026-12-03',event:'climb'}).error,'exam_groups_invalid');
});

test('setup creates the grouping sheet from the dues roster without overwriting', () => {
 const {context, sheets} = setup();
 context.setupExamGroupsSheet();
 assert.equal(JSON.stringify(sheets.get('術科分組').rows), JSON.stringify([['姓名','組別'],['甲',''],['乙',''],['丙','']]));
 sheets.get('術科分組').rows[1][1] = '公路';
 context.setupExamGroupsSheet();
 assert.equal(sheets.get('術科分組').rows[1][1], '公路');
});

test('coach sessions use the grouping sheet and students see only their own confirmed scores', () => {
 const {call} = setup({groups:[['甲','公路'],['乙','中長距離'],['丙','短距離']]});
 const scene = call(0,'exam.read',{date:'2026-12-03',event:'climb',start:'2026-12-01',end:'2026-12-03'});
 assert.equal(scene.rows.map(r => r.name).join(), '甲,乙');
 assert.equal(call(1,'exam.read',{date:'2026-12-03',event:'climb'}).error,'forbidden');
 const entries = [{name:'甲',status:'有效',time:63000,note:'教練私註'},{name:'乙',status:'有效',time:64000,note:''}];
 const draft = call(0,'exam.save',{date:'2026-12-03',event:'climb',start:'2026-12-01',end:'2026-12-03',revision:'',entries});
 assert.ok(draft.revision);
 assert.equal(call(1,'exam.self').results.length, 0);
 assert.ok(call(0,'exam.save',{date:'2026-12-03',event:'climb',start:'2026-12-01',end:'2026-12-03',revision:draft.revision,entries,confirm:true}).confirmed);
 const mine = call(1,'exam.self').results;
 assert.equal(mine.length, 1);
 assert.equal(mine[0].score, 100);
 assert.equal(mine[0].deduction, 2);
 assert.equal(mine[0].total, 98);
 assert.equal(mine[0].note, undefined);
 assert.equal(mine[0].details.map(d => d.status).join(), '缺課');
 const other = call(2,'exam.self').results;
 assert.equal(other.length, 1);
 assert.equal(other[0].total, 97);
 assert.equal(call(3,'exam.self').error,'exam_identity');
 assert.equal(call(9,'exam.self').error,'sign_in_required');
});

test('treasurer can read dues; members and other officers cannot', () => {
 const {context} = setup();
 const access = vm.runInContext('WORKSTATION_ACCESS', context);
 assert.ok(access.treasurer.includes('dues.read'));
 for (const role of ['member','athlete','captain','deputy','secretary','manager']) assert.equal(access[role].includes('dues.read'), false, role);
});
