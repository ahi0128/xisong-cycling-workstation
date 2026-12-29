const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const {createHmac, randomUUID} = require('node:crypto');

function setup() {
 const external = [];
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
 const emails = ['coach','a','b','assistant','uni','off'].map(name => name + '@example.com');
 const sessions = Object.fromEntries(emails.map((email,i) => [String(i).repeat(72),email]));
 const settings = {WORKSTATION_BOOK_ID:'directory',WORKSTATION_ROLES:JSON.stringify({
  'coach@example.com':'coach','assistant@example.com':'assistant'
 })};
 const context = vm.createContext({
  Utilities:{
   getUuid:randomUUID, Charset:{UTF_8:'UTF-8'},
   formatDate:(date, zone, pattern) => {
    const local = new Date(date.getTime() + 8 * 3600000).toISOString();
    return pattern === 'yyyy-MM-dd' ? local.slice(0,10) : local.slice(0,16);
   },
   computeHmacSha256Signature:(message,secret) => [...createHmac('sha256',secret).update(message).digest()]
  },
  PropertiesService:{getScriptProperties:() => ({getProperty:key=>settings[key],setProperty:(key,value)=>{settings[key]=value;}})},
  CacheService:{getScriptCache:() => ({get:key=>sessions[key.replace('workstation:','')]})},
  SpreadsheetApp:{
   openById:id => id === 'directory' ? {getSheetByName:name => name === '車隊通訊錄' ? makeSheet(contacts) :
    name === '外部選手名冊' && external.length > 1 ? makeSheet(external) : null} : book,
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
 return {call,publish,contacts,settings,external};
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

const queueDraft = (id, name, end = '2026-11-29') => ({
 schema:1,athleteId:id,displayName:name,weekStart:end === '2026-11-29' ? '2026-11-23' : '2026-11-30',
 weekEnd:end,asOf:end,sessions:[],trend:[{},{},{},{}]
});
const selectionFor = (row, note = '') => ({id:row.id,version:row.version,email:row.email,note});

test('signed ingestion auto-publishes verified students and leaves exceptions for the coach', () => {
 const {call,settings,contacts} = setup();
 settings.WEEKLY_INGEST_SECRET = 'a'.repeat(64);
 contacts[2][6] = '';
 const payload = JSON.stringify([queueDraft('i1','西松高中 甲'),queueDraft('i2','乙'),queueDraft('i3','外隊')]);
 const timestamp = Date.now();
 const signature = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update(timestamp+'.'+payload).digest('hex');
 assert.equal(call(9,'weekly.ingest',{payload,timestamp,signature:'0'.repeat(64)}).error,'forbidden');
 const result = call(9,'weekly.ingest',{payload,timestamp,signature});
 assert.equal(result.staged,2);
 assert.equal(result.published,1);
 assert.equal(call(1,'weekly.self').reports.length,1);
 assert.equal(call(1,'weekly.self').reports[0].coachNote,'');
 assert.equal(call(2,'weekly.self').error,'forbidden');
 assert.equal(call(1,'weekly.preview').error,'forbidden');
 let preview = call(0,'weekly.preview');
 assert.equal(preview.rows.find(row=>row.id==='i1').status,'已發布');
 assert.equal(preview.rows.find(row=>row.id==='i2').status,'缺有效 Google 帳號');
 const entry = selectionFor(preview.rows.find(row=>row.id==='i1'),'照計畫執行');
 assert.equal(call(1,'weekly.approve',{weekEnd:preview.weekEnd,entries:[entry]}).error,'forbidden');
 assert.equal(call(0,'weekly.approve',{weekEnd:preview.weekEnd,entries:[entry]}).published,1);
 const reports = call(1,'weekly.self').reports;
 assert.equal(reports.length,1);
 assert.equal(reports[0].coachNote,'照計畫執行');
 preview = call(0,'weekly.preview');
 assert.equal(preview.rows.find(row=>row.id==='i1').note,'照計畫執行');
 const again = Date.now();
 const resend = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update(again+'.'+payload).digest('hex');
 assert.equal(call(9,'weekly.ingest',{payload,timestamp:again,signature:resend}).published,0);
 assert.equal(call(1,'weekly.self').reports[0].coachNote,'照計畫執行');
});

test('duplicate names, missing emails, disabled accounts and stale drafts stay blocked', () => {
 const {call,contacts} = setup();
 contacts[2][6] = '';
 assert.equal(call(0,'weekly.stage',{drafts:[queueDraft('i1','甲'),queueDraft('i3','西松甲'),queueDraft('i2','乙')]}).staged,3);
 let preview = call(0,'weekly.preview');
 assert.equal(preview.rows.filter(row => row.status === '姓名或週報重複').length,2);
 assert.equal(preview.rows.find(row=>row.id==='i2').status,'缺有效 Google 帳號');
 assert.equal(call(0,'weekly.stage',{drafts:[queueDraft('i1','甲','2026-12-06')]}).staged,1);
 preview = call(0,'weekly.preview');
 const first = selectionFor(preview.rows.find(row=>row.id==='i1'));
 const updated = {...queueDraft('i1','甲','2026-12-06'),plan:'updated'};
 assert.equal(call(0,'weekly.stage',{drafts:[updated]}).staged,1);
 assert.equal(call(0,'weekly.approve',{weekEnd:preview.weekEnd,entries:[first]}).error,'weekly_stale');
 preview = call(0,'weekly.preview');
 assert.equal(call(0,'weekly.approve',{weekEnd:preview.weekEnd,entries:[selectionFor(preview.rows.find(row=>row.id==='i1'))]}).published,1);
 assert.equal(call(0,'weekly.disable',{recipient:'a@example.com'}).disabled,true);
 assert.equal(call(0,'weekly.preview').rows.find(row=>row.id==='i1').status,'綁定已停用或資料異動');
});

test('a previously confirmed athlete ID still matches after a harmless display-name change', () => {
 const {call,publish} = setup();
 assert.equal(publish(0,'a','i1','甲').published,true);
 assert.equal(call(0,'weekly.stage',{drafts:[queueDraft('i1','changed alias','2026-12-06')]}).staged,1);
 const preview = call(0,'weekly.preview');
 assert.equal(preview.rows.find(row=>row.id==='i1').email,'a@example.com');
 assert.equal(preview.rows.find(row=>row.id==='i1').status,'ready');
});

test('an explicitly named student login can fill a blank directory email', () => {
 const {call,contacts,settings} = setup();
 contacts[1][6] = '';
 const accounts = JSON.parse(settings.WORKSTATION_ROLES);
 accounts['a@example.com'] = {role:'captain',name:'甲'};
 accounts['other@example.com'] = {role:'assistant',name:'甲'};
 settings.WORKSTATION_ROLES = JSON.stringify(accounts);
 assert.equal(call(0,'weekly.stage',{drafts:[queueDraft('i1','西松甲')]}).staged,1);
 let preview = call(0,'weekly.preview');
 assert.equal(preview.rows.find(row=>row.id==='i1').email,'a@example.com');
 accounts['other@example.com'] = {role:'deputy',name:'甲'};
 settings.WORKSTATION_ROLES = JSON.stringify(accounts);
 assert.equal(call(0,'weekly.preview').rows.find(row=>row.id==='i1').status,'Google 帳號重複');
 assert.equal(call(0,'weekly.approve',{weekEnd:preview.weekEnd,entries:[selectionFor(preview.rows.find(row=>row.id==='i1'))]}).error,'weekly_stale');
 delete accounts['other@example.com'];
 settings.WORKSTATION_ROLES = JSON.stringify(accounts);
 preview = call(0,'weekly.preview');
 assert.equal(call(0,'weekly.approve',{weekEnd:preview.weekEnd,entries:[selectionFor(preview.rows.find(row=>row.id==='i1'))]}).published,1);
 assert.equal(call(1,'weekly.self').reports[0].athleteId,'i1');
});

test('weekly exclusions cover pending drafts, known aliases and direct access', () => {
 const {call,publish,settings} = setup();
 assert.equal(publish(0,'a','i1','甲').published,true);
 assert.equal(call(0,'weekly.stage',{drafts:[queueDraft('i1','西松甲'),queueDraft('i2','乙')]}).staged,2);
 const ready = call(0,'weekly.preview');
 assert.equal(ready.rows.length,2);
 settings.WEEKLY_EXCLUDED_STUDENTS = '["甲"]';
 assert.deepEqual(call(0,'weekly.preview').rows.map(row=>row.name),['乙']);
 assert.equal(call(0,'weekly.stage',{drafts:[queueDraft('i1','changed alias','2026-12-06')]}).staged,0);
 assert.deepEqual(call(1,'weekly.self').reports,[]);
 assert.ok(call(1,'profile').profile.actions.includes('leave.submit'));
 assert.equal(publish(0,'a','i1','甲').error,'weekly_recipient');
 assert.equal(call(0,'weekly.approve',{weekEnd:ready.weekEnd,entries:[selectionFor(ready.rows.find(row=>row.id==='i1'))]}).error,'weekly_stale');
});

test('schema 2 drafts keep one-page sections and drop unknown fields', () => {
 const {call,publish} = setup();
 assert.equal(publish(0,'a','i1','甲',{schema:2,evaluation:{label:'達標',systemFocus:'維持課表執行。',loadChange:0.08},
  health:{ctl:54,atl:59,tsb:-5},power:{labels:['1 分 W','5 分 W','20 分 W'],rows:[{weekEnd:'2026-11-29',discipline:'公路',load:500,values:[600,'缺值',300]}]},
  recoveryDaily:{status:'未達共同警示',pairedDays:7,rows:[['2026-11-29',60,61,62,48,47.5,47],['bad',1,2,3,4,5,6]]},
  extras:{rpe:6,secret:'x'},sprintExposure:null,somethingElse:'drop'}).published,true);
 const report = call(1,'weekly.self').reports[0];
 assert.equal(report.schema,2);
 assert.equal(report.evaluation.systemFocus,'維持課表執行。');
 assert.equal(report.power.rows[0].values[1],'缺值');
 assert.equal(report.recoveryDaily.rows.length,1);
 assert.equal(report.extras.rpe,6);
 assert.equal(report.extras.secret,undefined);
 assert.equal(report.somethingElse,undefined);
 assert.equal(report.sprintExposure,null);
});

test('only the coach can inspect a queued report exactly as the student will see it', () => {
 const {call,settings} = setup();
 settings.WEEKLY_INGEST_SECRET = 'a'.repeat(64);
 const draft = {...queueDraft('i1','甲'),schema:2,evaluation:{label:'達標',systemFocus:'維持課表執行。'}};
 const payload = JSON.stringify([draft]);
 const timestamp = Date.now();
 const signature = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update(timestamp+'.'+payload).digest('hex');
 assert.equal(call(9,'weekly.ingest',{payload,timestamp,signature}).published,1);
 assert.equal(call(1,'weekly.inspect',{weekEnd:'2026-11-29',id:'i1'}).error,'forbidden');
 assert.equal(call(3,'weekly.inspect',{weekEnd:'2026-11-29',id:'i1'}).error,'forbidden');
 const view = call(0,'weekly.inspect',{weekEnd:'2026-11-29',id:'i1'});
 assert.equal(view.name,'甲');
 assert.equal(view.report.evaluation.systemFocus,'維持課表執行。');
 assert.equal(view.report.displayName,undefined);
 assert.equal(JSON.stringify(view.report),JSON.stringify(call(1,'weekly.self').reports[0]));
 assert.equal(call(0,'weekly.inspect',{weekEnd:'2026-11-29',id:'i9'}).error,'weekly_stale');
});

test('coach queue lists students with attention flags first', () => {
 const {call,settings} = setup();
 settings.WEEKLY_INGEST_SECRET = 'a'.repeat(64);
 const calm = {...queueDraft('i1','甲'),schema:2,attention:[]};
 const urgent = {...queueDraft('i2','乙'),schema:2,attention:[{level:'high',reason:'TSB -30，疲勞累積偏多'},{level:'bogus',reason:'drop'}],
  phase:{code:'taper',name:'賽前減量期',weeksToTarget:1.6},completeness:{wellnessDays:3,expectedDays:7,rpeRate:0.4}};
 const payload = JSON.stringify([calm,urgent]);
 const timestamp = Date.now();
 const signature = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update(timestamp+'.'+payload).digest('hex');
 call(9,'weekly.ingest',{payload,timestamp,signature});
 const rows = call(0,'weekly.preview').rows;
 assert.equal(rows[0].name,'乙');
 assert.equal(rows[0].attention.length,1);
 assert.equal(rows[0].attention[0].level,'high');
 const report = call(0,'weekly.inspect',{weekEnd:'2026-11-29',id:'i2'}).report;
 assert.equal(report.phase.code,'taper');
 assert.equal(report.completeness.rpeRate,0.4);
 assert.equal(rows[0].completeness.wellnessDays,3);
 assert.equal(rows.find(row => row.name === '甲').completeness.rpeRate,null);
});

test('key-session and sprint quality pass through the whitelist', () => {
 const {call,settings} = setup();
 settings.WEEKLY_INGEST_SECRET = 'a'.repeat(64);
 const draft = {...queueDraft('i2','乙'),schema:2,
  keySessions:[{date:'2026-11-25',name:'V02 5×5',verdict:'略低於目標',text:'目標 5 趟',ratios:[1.0,0.97,'x',0.9],extra:'drop'}],
  sprintQuality:{verdict:'狀態在線',text:'本週最佳',fade:'yes',best5:0.97,days90:2,target90:[2,3,9],secret:'drop'}};
 const payload = JSON.stringify([draft]);
 const timestamp = Date.now();
 const signature = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update(timestamp+'.'+payload).digest('hex');
 call(9,'weekly.ingest',{payload,timestamp,signature});
 const report = call(0,'weekly.inspect',{weekEnd:'2026-11-29',id:'i2'}).report;
 assert.deepEqual(report.keySessions,[{date:'2026-11-25',name:'V02 5×5',verdict:'略低於目標',text:'目標 5 趟',ratios:[1,0.97,null,0.9]}]);
 assert.equal(report.sprintQuality.fade,false);
 assert.deepEqual(report.sprintQuality.target90,[2,3]);
 assert.equal(report.sprintQuality.secret,undefined);
});

test('external athletes (e.g. university) see only their own weekly report, bound by Intervals ID', () => {
 const {call,settings,external} = setup();
 external.push(['姓名','Google Email','Intervals 選手ID','所屬單位','狀態'],
  ['林浩','uni@example.com','i50','大學部','啟用'],
  ['停用者','off@example.com','i51','大學部','停用']);
 settings.WEEKLY_INGEST_SECRET = 'a'.repeat(64);
 const payload = JSON.stringify([queueDraft('i50','Lin Hao'),queueDraft('i51','停用者'),queueDraft('i1','甲')]);
 const timestamp = Date.now();
 const signature = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update(timestamp+'.'+payload).digest('hex');
 const result = call(9,'weekly.ingest',{payload,timestamp,signature});
 assert.equal(result.staged,2);
 assert.equal(result.published,2);
 const profile = call(4,'profile').profile;
 assert.equal(profile.role,'athlete');
 assert.equal(profile.name,'林浩');
 assert.deepEqual([...profile.actions],['weekly.self']);
 const reports = call(4,'weekly.self').reports;
 assert.equal(reports.length,1);
 assert.equal(reports[0].athleteId,'i50');
 assert.equal(call(5,'profile').error,'forbidden');
 for (const action of ['brief.read','leave.read','exam.self','attendance.read','contacts.read','weekly.preview'])
  assert.equal(call(4,action).error,'forbidden');
 const row = call(0,'weekly.preview').rows.find(item => item.id === 'i50');
 assert.equal(row.name,'林浩');
 assert.equal(row.status,'已發布');
 assert.equal(call(0,'weekly.preview').rows.some(item => item.id === 'i51'),false);
});

test('a later run for the same week updates the published report and keeps the coach note', () => {
 const {call,settings} = setup();
 settings.WEEKLY_INGEST_SECRET = 'a'.repeat(64);
 const send = drafts => {
  const payload = JSON.stringify(drafts);
  const timestamp = Date.now();
  const signature = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update(timestamp+'.'+payload).digest('hex');
  return call(9,'weekly.ingest',{payload,timestamp,signature});
 };
 const midweek = {...queueDraft('i1','甲'),asOf:'2026-11-27'};
 assert.equal(send([midweek]).published,1);
 const entry = selectionFor(call(0,'weekly.preview').rows.find(row => row.id === 'i1'),'照計畫執行');
 call(0,'weekly.approve',{weekEnd:'2026-11-29',entries:[entry]});
 assert.equal(send([{...queueDraft('i1','甲'),asOf:'2026-11-29'}]).published,1);
 const reports = call(1,'weekly.self').reports;
 assert.equal(reports.length,1);
 assert.equal(reports[0].asOf,'2026-11-29');
 assert.equal(reports[0].coachNote,'照計畫執行');
 assert.equal(send([{...queueDraft('i1','甲'),asOf:'2026-11-29'}]).published,0);
 // 同一天修正後重跑：內容不同就更新已發布的週報，下週重點保留；再送一次相同內容不重複發布。
 assert.equal(send([{...queueDraft('i1','甲'),asOf:'2026-11-29',plan:'116全中運｜公路組'}]).published,1);
 const corrected = call(1,'weekly.self').reports;
 assert.equal(corrected[0].plan,'116全中運｜公路組');
 assert.equal(corrected[0].coachNote,'照計畫執行');
 assert.equal(send([{...queueDraft('i1','甲'),asOf:'2026-11-29',plan:'116全中運｜公路組'}]).published,0);
 // 較舊的資料不會蓋掉較新的已發布週報。
 assert.equal(send([{...queueDraft('i1','甲'),asOf:'2026-11-27',plan:'舊'}]).published,0);
});

test('daily alerts: signed ingest, coach-only reading, resolve survives a same-day rerun', () => {
 const {call,settings} = setup();
 settings.WEEKLY_INGEST_SECRET = 'a'.repeat(64);
 const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
 const send = (alerts, scope = 'alerts.') => {
  const payload = JSON.stringify({date:today, alerts});
  const timestamp = Date.now();
  const signature = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update(scope+timestamp+'.'+payload).digest('hex');
  return call(9,'alerts.ingest',{payload,timestamp,signature});
 };
 const alerts = [{athleteId:'i1',name:'西松 甲',level:'high',reason:'HRV 偏低且靜息心率偏高（連續出現）'},
  {athleteId:'i2',name:'乙',level:'medium',reason:'今日 HRV 偏低且靜息心率偏高'},
  {athleteId:'bad',name:'x',level:'high',reason:'drop'},{athleteId:'i3',name:'y',level:'low',reason:'drop'}];
 assert.equal(send(alerts,'').error,'forbidden');
 assert.equal(send(alerts).alerts,2);
 for (const who of [1,2]) assert.equal(call(who,'alerts.read').error,'forbidden');
 let list = call(0,'alerts.read').alerts;
 assert.equal(list.length,2);
 assert.equal(list[0].level,'high');
 assert.equal(call(3,'alerts.read').alerts.length,2);
 assert.equal(call(0,'alerts.resolve',{date:today,athleteId:'i1',reason:alerts[0].reason}).saved,1);
 assert.equal(send(alerts.slice(0,2)).alerts,2);
 list = call(0,'alerts.read').alerts;
 assert.equal(list.find(item => item.athleteId === 'i1').status,'已處理');
 assert.equal(list[0].status,'未處理');
 assert.equal(call(0,'alerts.resolve',{date:today,athleteId:'i9',reason:'x'}).error,'alerts_stale');
 // 同一則警訊處理過後，之後幾天重複出現時維持「已處理」
 const tomorrow = new Date(Date.now() + 32 * 3600000).toISOString().slice(0,10);
 const payload = JSON.stringify({date:tomorrow, alerts:alerts.slice(0,2)});
 const timestamp = Date.now();
 const signature = createHmac('sha256',settings.WEEKLY_INGEST_SECRET).update('alerts.'+timestamp+'.'+payload).digest('hex');
 assert.equal(call(9,'alerts.ingest',{payload,timestamp,signature}).alerts,2);
 const next = call(0,'alerts.read').alerts.filter(item => item.date === tomorrow);
 assert.equal(next.find(item => item.athleteId === 'i1').status,'已處理');
 assert.equal(next.find(item => item.athleteId === 'i2').status,'未處理');
});
