const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function setup() {
 const contacts = [
  ['姓名','年級','學生電話','家長／聯絡人','家長電話','備註','學生 Email'],
  ['甲','','','','','','a@example.com'],
  ['乙','','','','','','b@example.com']
 ];
 function makeSheet(rows, rename = () => {}) {
  return {
   getLastRow: () => rows.length,
   getMaxRows: () => 1000,
   getDataRange: () => ({getDisplayValues: () => rows}),
   setName(name) { rename(name, this); return this; },
   getRange(row, col, count, width) {
    return {
     getDisplayValues: () => rows.slice(row - 1, row - 1 + count).map(r => r.slice(col - 1, col - 1 + width)),
     setNumberFormat() { return this; },
     setValues(values) { rows.splice(row - 1, values.length, ...values); return this; }
    };
   }
  };
 }
 const sheets = new Map();
 const firstSheet = makeSheet([], (name, sheet) => sheets.set(name, sheet));
 const book = {
  getId: () => 'weekly-private',
  getSheets: () => [firstSheet],
  getSheetByName: name => sheets.get(name),
  insertSheet(name) { const sheet = makeSheet([]); sheets.set(name, sheet); return sheet; }
 };
 const emails = ['coach','a','b','assistant'].map(name => name + '@example.com');
 const sessions = Object.fromEntries(emails.map((email,i) => [String(i).repeat(72),email]));
 const settings = {WORKSTATION_BOOK_ID:'directory',WORKSTATION_ROLES:JSON.stringify({
  'coach@example.com':'coach','assistant@example.com':'assistant'
 })};
 const context = vm.createContext({
  PropertiesService:{getScriptProperties:() => ({getProperty:key=>settings[key],setProperty:(key,value)=>{settings[key]=value;}})},
  CacheService:{getScriptCache:() => ({get:key=>sessions[key.replace('workstation:','')]})},
  SpreadsheetApp:{
   openById:id => id === 'directory' ? {getSheetByName:() => makeSheet(contacts)} : book,
   create:() => book, flush(){}
  },
  LockService:{getScriptLock:() => ({tryLock:() => true, releaseLock(){}})},
  ContentService:{MimeType:{JSON:'JSON'},createTextOutput:payload=>({setMimeType:()=>payload})}
 });
 vm.runInContext(fs.readFileSync(require.resolve('../apps-script/WorkstationAccess.gs'),'utf8'),context);
 const call = (i, action, payload = {}) => JSON.parse(context.doPost({
  postData:{contents:JSON.stringify({session:String(i).repeat(72),action,...payload})}
 }));
 const publish = (i, who, athleteId, name, extra = {}) => call(i,'weekly.publish',{
  recipient:who+'@example.com',confirmName:name,coachNote:'下週安排',
  report:{schema:1,athleteId,displayName:'西松'+name,weekStart:'2026-11-23',weekEnd:'2026-11-29',
   asOf:'2026-11-29',sessions:[],trend:[{},{},{},{}],internalCoachNote:'保密',...extra}
 });
 return {call,publish,contacts,settings};
}

test('public and non-coach sessions cannot publish individual reports', () => {
 const {call,publish,settings} = setup();
 assert.equal(call(9,'weekly.self').error,'sign_in_required');
 assert.equal(publish(1,'a','i1','甲').error,'forbidden');
 assert.equal(publish(3,'a','i1','甲').error,'forbidden');
 assert.equal(settings.PERSONAL_WEEKLY_REPORT_BOOK_ID,undefined);
 assert.deepEqual(call(1,'weekly.self').reports,[]);
 assert.ok(call(1,'profile').profile.actions.includes('leave.submit'));
});

test('a member can view only published reports bound to their own email', () => {
 const {call,publish,contacts} = setup();
 assert.equal(publish(0,'a','i1','甲',{displayName:'西松高中 甲 aka'}).published,true);
 assert.deepEqual(call(2,'weekly.self',{athleteId:'i1',recipient:'a@example.com'}).reports,[]);
 assert.equal(publish(0,'b','i2','乙').published,true);
 const report = call(1,'weekly.self',{athleteId:'i2'}).reports[0];
 assert.equal(report.athleteId,'i1');
 assert.equal(report.coachNote,'下週安排');
 assert.equal(report.internalCoachNote,undefined);
 assert.equal(report.displayName,undefined);
 contacts[1][0] = '新隊員';
 assert.deepEqual(call(1,'weekly.self').reports,[]);
});

test('validates recipient and week, prevents conflicting bindings and supports idempotent revisions', () => {
 const {call,publish} = setup();
 assert.equal(publish(0,'missing','i1','甲').error,'weekly_recipient');
 assert.equal(publish(0,'a','i1','甲',{displayName:'西松乙'}).error,'weekly_invalid');
 assert.equal(publish(0,'a','i1','甲',{asOf:'2026-11-30'}).error,'weekly_invalid');
 assert.equal(publish(0,'a','i1','甲').published,true);
 assert.equal(publish(0,'a','i1','甲',{plan:'更新'}).published,true);
 assert.equal(publish(0,'a','i2','甲').error,'weekly_binding_conflict');
 assert.equal(publish(0,'b','i1','乙').error,'weekly_binding_conflict');
 const {reports} = call(1,'weekly.self');
 assert.equal(reports.length,1);
 assert.equal(reports[0].plan,'更新');
 assert.equal(call(1,'weekly.disable',{recipient:'a@example.com'}).error,'forbidden');
 assert.equal(call(0,'weekly.disable',{recipient:'a@example.com'}).disabled,true);
 assert.deepEqual(call(1,'weekly.self').reports,[]);
});
