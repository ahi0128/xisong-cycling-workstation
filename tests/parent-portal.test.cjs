const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const session = '0'.repeat(72);
const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Taipei'}).format(new Date());

function server({email = 'parent@example.com', signedIn = true, portalFile = true} = {}) {
 const tables = {
  '隊費固定名單':[['姓名','年級'],['甲','高一'],['乙','高二']],
  '家長帳號對照':[['Email','學生姓名','狀態'],['parent@example.com','甲','啟用'],['old@example.com','乙','停用']],
  '車隊通訊錄':[['姓名','年級','學生電話','家長／聯絡人','家長電話','備註','學生 Email'],['甲','','','','','','student@example.com']],
  '外部選手名冊':[['姓名','Google Email','Intervals 選手ID','所屬單位','狀態']],
  '學生差勤':[['日期','時段','姓名','差勤','登錄時間'],[today,'晨操','甲','遲到',''],[today,'晨操','乙','缺課','']],
  '收支明細':[['日期','用途','收入（元）','支出（元）','備註','憑證連結','登記識別碼','公開備註'],
   ['2026/11/03','加油','','1715','內部備註','https://receipt','id',''],['2026/12/03','隊費（2026-12）','500','','','','dues:2026-12:乙','']],
  '月結':[['',''],['','0']]
 };
 const sheet = rows => ({
  getLastRow:() => rows.length,
  getDataRange:() => ({getDisplayValues:() => rows}),
  getRange:(r, c, n = 1, w = 1) => {
   if (typeof r === 'string') return {getDisplayValue:() => '0'};
   const range = {
    getDisplayValues:() => rows.slice(r-1, r-1+n).map(x => Array.from({length:w}, (_, i) => x[c-1+i] ?? '')),
    setNumberFormat:() => range,
    setValues:values => { values.forEach((v, i) => { rows[r-1+i] = [...v]; }); return range; }
   };
   return range;
  }
 });
 const book = {getSheetByName:name => tables[name] ? sheet(tables[name]) : null,
  insertSheet:name => { tables[name] = []; return sheet(tables[name]); }};
 const settings = {WORKSTATION_BOOK_ID:'main', WORKSTATION_ROLES:JSON.stringify({'coach@example.com':'coach','captain@example.com':{role:'captain',name:'乙'}})};
 const context = vm.createContext({
  PropertiesService:{getScriptProperties:() => ({getProperty:k => settings[k] ?? null, setProperty:(k,v) => { settings[k] = v; }, deleteProperty:k => { delete settings[k]; }})},
  CacheService:{getScriptCache:() => ({get:() => signedIn ? email : null, remove() {}, put() {}})},
  LockService:{getScriptLock:() => ({tryLock:() => true, releaseLock() {}})},
  SpreadsheetApp:{openById:() => book, flush() {}},
  Utilities:{formatDate:() => today},
  ContentService:{MimeType:{JSON:'json'}, createTextOutput:text => ({setMimeType:() => text})},
  HtmlService:{createHtmlOutputFromFile:() => { if (!portalFile) throw new Error('missing'); return {getContent:() => '<p>內部內容</p>'}; }}
 });
 vm.runInContext(fs.readFileSync(path.join(root, 'apps-script/WorkstationAccess.gs'), 'utf8'), context);
 return {tables, call:(action, extra = {}) => JSON.parse(context.doPost({postData:{contents:JSON.stringify({action, session, ...extra})}}))};
}

test('mapped parent opens the portal with rebuilt reports and no private ledger fields', () => {
 const {tables, call} = server();
 const result = call('parent.portal');
 assert.equal(result.html, '<p>內部內容</p>');
 assert.deepEqual(result.reports.map(r => [r.month, r.income, r.expense, r.closing]), [['2026-11',0,1715,-1715],['2026-12',500,0,-1215]]);
 assert.doesNotMatch(JSON.stringify(result), /內部備註|receipt|dues:|乙|甲/);
 assert.equal(tables['家長月報'].length, 3);
 assert.deepEqual(call('parent.portal').reports, result.reports);
});
test('parents only receive their own child', () => {
 const result = server().call('parent.attendance');
 assert.deepEqual(result.children.map(c => c.name), ['甲']);
 assert.doesNotMatch(JSON.stringify(result), /乙/);
});
test('coach can open the portal', () => {
 assert.equal(server({email:'coach@example.com'}).call('parent.portal').html, '<p>內部內容</p>');
});
for (const email of ['stranger@example.com','old@example.com','student@example.com','captain@example.com'])
 test(email + ' cannot open the portal', () => {
  assert.deepEqual(server({email}).call('parent.portal'), {error:'parent_unmapped'});
 });
test('signed-out visitors get nothing', () => {
 assert.deepEqual(server({signedIn:false}).call('parent.portal'), {error:'sign_in_required'});
});
test('missing private file is reported', () => {
 assert.deepEqual(server({portalFile:false}).call('parent.portal'), {error:'portal_not_configured'});
});
test('publishing updates the private sheet and only coaches can read it back', () => {
 const {tables, call} = server({email:'coach@example.com'});
 call('parent.portal');
 tables['收支明細'].push(['2026/12/05','補給','','300','','','x','']);
 assert.deepEqual(call('report.publish', {month:'2026-12'}), {published:['2026-12']});
 assert.equal(call('report.read').reports[1].expense, 300);
 assert.deepEqual(server({email:'captain@example.com'}).call('report.read'), {error:'forbidden'});
});
test('private content and GitHub publication stay out of the public repository', () => {
 assert.equal(fs.existsSync(path.join(root, 'apps-script/ParentPortal.html')), false);
 for (const file of ['index.html','apps-script/WorkstationAccess.gs'])
  assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /contents\/ledger-summary\.json/);
});
