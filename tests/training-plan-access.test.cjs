const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const session = '0'.repeat(72);
function call(role, {signedIn = true} = {}) {
 const files = [];
 const contacts = [['姓名','年級','學生電話','家長／聯絡人','家長電話','備註','學生 Email'],
  ...(role === 'member' ? [['甲','','','','','','x@example.com']] : [])];
 const external = [['姓名','Google Email','Intervals 選手ID','所屬單位','狀態'],
  ...(role === 'athlete' ? [['乙','x@example.com','i1','大學','啟用']] : [])];
 const sheet = rows => ({getLastRow:() => rows.length, getDataRange:() => ({getDisplayValues:() => rows}),
  getRange:(r,c,n,w) => ({getDisplayValues:() => rows.slice(r-1,r-1+n).map(x => x.slice(c-1,c-1+w))})});
 const settings = {WORKSTATION_BOOK_ID:'main',
  WORKSTATION_ROLES:JSON.stringify(['member','athlete'].includes(role) ? {} : {'x@example.com':{role,name:'甲'}})};
 const context = vm.createContext({
  PropertiesService:{getScriptProperties:() => ({getProperty:key => settings[key]})},
  CacheService:{getScriptCache:() => ({get:() => signedIn ? 'x@example.com' : null})},
  SpreadsheetApp:{openById:() => ({getSheetByName:name => ({'車隊通訊錄':sheet(contacts),'外部選手名冊':sheet(external)})[name]})},
  ContentService:{MimeType:{JSON:'json'}, createTextOutput:text => ({setMimeType:() => text})},
  HtmlService:{createHtmlOutputFromFile:name => { files.push(name); return {getContent:() => '<p>plan</p>'}; }}
 });
 vm.runInContext(fs.readFileSync('apps-script/WorkstationAccess.gs','utf8'), context);
 const result = JSON.parse(context.doPost({postData:{contents:JSON.stringify({action:'plan.read',session})}}));
 return {result, files};
}

for (const role of ['coach','assistant','captain','deputy','secretary','treasurer','manager'])
 test(role + ' can read the training plan', () => {
  const {result, files} = call(role);
  assert.deepEqual(result, {html:'<p>plan</p>'});
  assert.deepEqual(files, ['TrainingPlan']);
 });
for (const role of ['member','athlete'])
 test(role + ' cannot read the training plan', () => {
  const {result, files} = call(role);
  assert.deepEqual(result, {error:'forbidden'});
  assert.deepEqual(files, []);
 });
test('signed-out visitors cannot read the training plan', () => {
 assert.deepEqual(call('coach', {signedIn:false}).result, {error:'sign_in_required'});
});
test('public repository does not contain the plan', () => {
 assert.equal(fs.existsSync('apps-script/TrainingPlan.html'), false);
});
