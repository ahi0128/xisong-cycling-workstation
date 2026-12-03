const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function setup(stock, loans) {
 const sheet = rows => ({
  rows,
  getLastRow: () => rows.length,
  getMaxRows: () => 1000,
  getDataRange: () => ({getDisplayValues: () => rows.map(r => r.map(v => v === undefined ? '' : String(v)))}),
  getRange(row, col, count = 1, width = 1) {
   return {
    getDisplayValues: () => rows.slice(row - 1, row - 1 + count).map(r => r.slice(col - 1, col - 1 + width).map(String)),
    getValue: () => rows[row - 1]?.[col - 1] ?? '',
    setValue(value) { (rows[row - 1] ||= [])[col - 1] = value; return this; },
    setNumberFormat() { return this; },
    setValues(values) { values.forEach((v, i) => { const r = (rows[row - 1 + i] ||= []); v.forEach((x, j) => { r[col - 1 + j] = x; }); }); return this; }
   };
  },
  appendRow(values) { rows.push(values); }
 });
 const sheets = {'器材清單': sheet(stock), '器材借用': sheet(loans)};
 const context = vm.createContext({
  Utilities:{getUuid:() => 'id', formatDate:() => '2026-12-04'},
  PropertiesService:{getScriptProperties:() => ({getProperty:k => ({WORKSTATION_BOOK_ID:'b', WORKSTATION_ROLES:JSON.stringify({'m@x.com':'manager'})})[k]})},
  CacheService:{getScriptCache:() => ({get:() => 'm@x.com'})},
  SpreadsheetApp:{openById:() => ({getSheetByName:name => sheets[name]}), flush(){}},
  LockService:{getScriptLock:() => ({tryLock:() => true, releaseLock(){}})},
  ContentService:{MimeType:{JSON:'JSON'}, createTextOutput:payload => ({setMimeType:() => payload})}
 });
 vm.runInContext(fs.readFileSync(require.resolve('../apps-script/WorkstationAccess.gs'), 'utf8'), context);
 const call = (action, payload) => JSON.parse(context.doPost({postData:{contents:JSON.stringify({session:'a'.repeat(72), action, ...payload})}}));
 return {call, sheets};
}
const HEAD = ['物品編號','品名','類別','總數量','存放位置','備註','移除時間'];
const LOAN_HEAD = ['登記識別碼','器材','借用人','借出時間','歸還時間','物品編號','預計歸還日','借出數量','已歸還數量','備註'];

test('new codes count only unified codes, including removed items', () => {
 const {call, sheets} = setup([HEAD, ['WHL-002','a','輪組',1,'',''], ['camp-009','b','輪組',1,'',''], ['WHL-005','c','輪組',1,'','','2026-11-01']], [LOAN_HEAD]);
 assert.equal(call('equipment.register', {category:'輪組', name:'新輪', quantity:1, location:''}).code, 'WHL-006');
 assert.equal(call('equipment.register', {category:'車架', name:'新車', quantity:1, location:''}).code, 'FRM-001');
 assert.equal(sheets['器材清單'].rows.at(-1)[0], 'FRM-001');
});

test('changing category reassigns the code and follows loan records', () => {
 const {call, sheets} = setup([HEAD, ['FRM-001','x','車架',1,'',''], ['OTH-001','FUJI','其他',1,'','']],
  [LOAN_HEAD, ['L1','FUJI','某','2026-11-30','','OTH-001','2026-12-23',1,0,'']]);
 const result = call('equipment.editAsset', {code:'OTH-001', original:['FUJI','其他',1,'',''], name:'FUJI', category:'車架', quantity:1, location:'', note:''});
 assert.equal(result.code, 'FRM-002');
 assert.equal(sheets['器材清單'].rows[2][0], 'FRM-002');
 assert.equal(sheets['器材清單'].rows[2][5], '原編號 OTH-001');
 assert.equal(sheets['器材借用'].rows[1][5], 'FRM-002');
 const same = call('equipment.editAsset', {code:'FRM-002', original:['FUJI','車架',1,'','原編號 OTH-001'], name:'FUJI 黑白', category:'車架', quantity:1, location:'', note:'原編號 OTH-001'});
 assert.equal(same.code, 'FRM-002');
});
