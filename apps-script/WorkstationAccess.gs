// Script properties: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI,
// WORKSTATION_BOOK_ID, WORKSTATION_ROLES (JSON object mapping Google email to role).
// Configure privately in Apps Script. Never put these values in the Pages frontend.
const WEEKLY_SELF = 'weekly.self';
// 全中運訓練規劃：只給第 2 層（學生幹部）與第 3 層（教練、助理教練）。
// 內容放在私人 Apps Script 專案的 TrainingPlan.html，不可放進公開 repo。
const PLAN_READ = 'plan.read';
const LEAVE_SELF = ['leave.read','leave.submit','leave.withdraw'];
const LEAVE_REVIEW = ['leave.board','leave.review'];
const BRIEF_ACTIONS = ['brief.read','brief.write'];
const EQUIPMENT_ACTIONS = ['equipment.read','equipment.register','equipment.borrow','equipment.return','equipment.editAsset','equipment.editLoan','equipment.removeAsset'];
const WORKSTATION_ACCESS = Object.freeze({
  member: [WEEKLY_SELF, 'exam.self', 'brief.read', ...LEAVE_SELF],
  athlete: [WEEKLY_SELF],
  coach: [WEEKLY_SELF, PLAN_READ, 'alerts.read', 'alerts.resolve', 'weekly.publish', 'weekly.disable', 'weekly.preview', 'weekly.inspect', 'weekly.stage', 'weekly.approve', 'attendance.read', 'attendance.write', 'ledger.read', 'dues.read', 'contacts.read', 'exam.read', 'exam.save', 'exam.unlock', 'exam.overview', 'report.publish', 'report.read', ...LEAVE_REVIEW, ...BRIEF_ACTIONS, ...EQUIPMENT_ACTIONS],
  assistant: [WEEKLY_SELF, PLAN_READ, 'alerts.read', 'alerts.resolve', 'attendance.read', 'attendance.write', 'ledger.read', 'dues.read', 'contacts.read', 'exam.read', 'exam.save', 'report.publish', 'report.read', ...LEAVE_REVIEW, ...BRIEF_ACTIONS, ...EQUIPMENT_ACTIONS],
  secretary: [WEEKLY_SELF, PLAN_READ, 'exam.self', 'attendance.read', 'attendance.write', 'brief.read', 'leave.board', ...LEAVE_SELF],
  captain: [WEEKLY_SELF, PLAN_READ, 'exam.self', 'attendance.read', 'attendance.write', ...BRIEF_ACTIONS, 'leave.board', ...LEAVE_SELF],
  deputy: [WEEKLY_SELF, PLAN_READ, 'exam.self', 'attendance.read', 'attendance.write', ...BRIEF_ACTIONS, 'leave.board', ...LEAVE_SELF],
  treasurer: [WEEKLY_SELF, PLAN_READ, 'exam.self', 'dues.read', 'brief.read', ...LEAVE_SELF],
  manager: [WEEKLY_SELF, PLAN_READ, 'exam.self', ...EQUIPMENT_ACTIONS, 'brief.read', ...LEAVE_SELF]
});
const WORKSTATION_SESSIONS = ['晨操', '下午訓練', '週六團練', '其他'];
const WORKSTATION_ATTENDANCE = ['', '到課', '缺課', '遲到', '早退', '遲到及早退', '請假'];

function doPost(event) {
  try {
    const body = event && event.postData && event.postData.contents;
    if (!body || body.length > 1200000) return workstationJson_({error:'invalid_request'});
    const request = JSON.parse(body);
    const props = PropertiesService.getScriptProperties();
    if (request.action === 'weekly.ingest') return workstationJson_(weeklyIngest_(request, props));
    if (request.action === 'alerts.ingest') return workstationJson_(alertsIngest_(request, props));
    if (body.length > 32000 && request.action !== 'weekly.stage') return workstationJson_({error:'invalid_request'});
    const cache = CacheService.getScriptCache();
    if (['parent.login','parent.portal','parent.attendance','parent.logout'].includes(request.action))
      return workstationJson_(parentAttendance_(request, props, cache));
    if (request.action === 'login') {
      const email = workstationExchange_(request, props);
      const profile = workstationProfile_(email, props);
      if (!profile) return workstationJson_({error:'forbidden'});
      const session = Utilities.getUuid() + Utilities.getUuid();
      cache.put('workstation:' + session, email, 1800);
      return workstationJson_({session, expiresIn:1800, profile});
    }
    const email = typeof request.session === 'string' && /^[a-f0-9-]{72}$/.test(request.session)
      ? cache.get('workstation:' + request.session) : null;
    if (!email) return workstationJson_({error:'sign_in_required'});
    const profile = workstationProfile_(email, props);
    if (!profile) return workstationJson_({error:'forbidden'});
    if (request.action === 'profile') return workstationJson_({profile});
    if (!profile.actions.includes(request.action)) return workstationJson_({error:'forbidden'});
    if (request.action === PLAN_READ)
      return workstationJson_({html:HtmlService.createHtmlOutputFromFile('TrainingPlan').getContent()});
    if (request.action.startsWith('weekly.')) return workstationJson_(weeklyReports_(request, email, profile, props));
    if (request.action === 'contacts.read' || request.action === 'dues.read') {
      const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
      if (request.action === 'contacts.read') {
        const sheet = book.getSheetByName('車隊通訊錄');
        return workstationJson_({values:sheet.getRange(1,1,Math.max(1,sheet.getLastRow()),7).getDisplayValues()});
      }
      const roster = book.getSheetByName('隊費固定名單');
      const payments = book.getSheetByName('每月隊費繳納');
      const rates = book.createDeveloperMetadataFinder().withKey('xisong.monthly-dues.v1')
        .withVisibility(SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT).find()
        .map(entry=>({metadataId:entry.getId(),metadataValue:entry.getValue()}));
      return workstationJson_({
        roster:roster.getRange(1,1,Math.max(1,roster.getLastRow()),2).getDisplayValues(),
        payments:payments.getRange(1,1,Math.max(1,payments.getLastRow()),7).getDisplayValues(),
        rates
      });
    }
    if (request.action === 'ledger.read') {
      const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
      const sheet = book.getSheetByName('收支明細');
      const values = sheet.getRange(1, 1, Math.max(1, sheet.getLastRow()), 8).getDisplayValues();
      const opening = book.getSheetByName('月結').getRange('B2').getValue();
      return workstationJson_({values, opening});
    }
    if (request.action === 'exam.self') return workstationJson_(workstationStudentProgress_(profile, props));
    if (request.action === 'alerts.read' || request.action === 'alerts.resolve')
      return workstationJson_(alertsCoach_(request, props, email));
    if (request.action === 'exam.overview') return workstationJson_(workstationExamOverview_(request, props));
    if (request.action.startsWith('exam.')) return workstationJson_(workstationExam_(request, props));
    if (request.action === 'report.read')
      return workstationJson_({reports:parentReports_(SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID')))});
    if (request.action === 'report.publish') return workstationJson_(requestWorkstationReport_(request.month, props));
    if (!request.action.startsWith('attendance.')) return workstationJson_(workstationFeature_(request, profile, props));
    if (!workstationValidDate_(request.date) || !WORKSTATION_SESSIONS.includes(request.period))
      return workstationJson_({error:'invalid_period'});
    const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
    const roster = workstationSheet_(book, '隊費固定名單', ['姓名', '年級'])
      .getDataRange().getDisplayValues().slice(1)
      .filter(row => row[0].trim())
      .map(row => ({name:row[0].trim(), grade:row[1].trim()}));
    const log = workstationSheet_(book, '學生差勤', ['日期','時段','姓名','差勤','登錄時間']);
    if (request.action === 'attendance.read') {
      const statuses = Object.create(null);
      const names = new Set(roster.map(person => person.name));
      for (const [date, period, name, status] of log.getDataRange().getDisplayValues().slice(1)) {
        if (date === request.date && period === request.period && names.has(name) && WORKSTATION_ATTENDANCE.includes(status))
          statuses[name] = status;
      }
      return workstationJson_({roster, statuses});
    }
    const entries = request.entries;
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 120)
      return workstationJson_({error:'invalid_entries'});
    const names = new Set(roster.map(person => person.name));
    const seen = new Set();
    const timestamp = new Date().toISOString();
    const rows = [];
    for (const entry of entries) {
      if (!entry || !names.has(entry.name) || seen.has(entry.name) || /^[=+\-@]/.test(entry.name) ||
          !WORKSTATION_ATTENDANCE.includes(entry.status)) return workstationJson_({error:'invalid_entries'});
      seen.add(entry.name);
      rows.push([request.date, request.period, entry.name, entry.status, timestamp]);
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) return workstationJson_({error:'busy'});
    try {
      const start = log.getLastRow() + 1;
      const missing = start + rows.length - 1 - log.getMaxRows();
      if (missing > 0) log.insertRowsAfter(log.getMaxRows(), missing);
      log.getRange(start, 1, rows.length, 5).setNumberFormat('@').setValues(rows);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    return workstationJson_({saved: rows.length});
  } catch (_) {
    return workstationJson_({error:'request_failed'});
  }
}

function workstationProfile_(email, props) {
  const roles = JSON.parse(props.getProperty('WORKSTATION_ROLES') || '{}');
  const address = String(email || '').toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(roles, address)) {
    const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
    const contacts = workstationSheet_(book, '車隊通訊錄',
      ['姓名','年級','學生電話','家長／聯絡人','家長電話','備註','學生 Email']);
    const last = contacts.getLastRow();
    const rows = last < 2 ? [] : contacts.getRange(2, 1, last - 1, 7).getDisplayValues();
    const matches = rows.filter(row => row[6].trim().toLowerCase() === address);
    if (!matches.length) {
      const external = externalAthletes_(book).filter(person => person.email === address);
      return external.length === 1 ? {role:'athlete', name:external[0].name, level:1, actions:WORKSTATION_ACCESS.athlete} : null;
    }
    if (matches.length !== 1 || !matches[0][0].trim()) return null;
    const name = matches[0][0].trim();
    if (rows.filter(row => row[0].trim() === name).length !== 1) return null;
    return {role:'member', name, level:1, actions:WORKSTATION_ACCESS.member};
  }
  const account = roles[address];
  const role = typeof account === 'string' ? account : account?.role;
  if (!Object.prototype.hasOwnProperty.call(WORKSTATION_ACCESS, role)) return null;
  return {role, name:typeof account?.name==='string'?account.name:'', level: role === 'coach' || role === 'assistant' ? 3 : 2, actions: WORKSTATION_ACCESS[role]};
}

function workstationExchange_(request, props) {
  if (typeof request.code !== 'string' || !request.code || request.code.length > 2048 ||
      typeof request.verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(request.verifier))
    throw new Error('Invalid authorization code');
  const response = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method:'post', muteHttpExceptions:true, followRedirects:false,
    payload:{
      grant_type:'authorization_code',
      client_id:props.getProperty('GOOGLE_CLIENT_ID'),
      client_secret:props.getProperty('GOOGLE_CLIENT_SECRET'),
      redirect_uri:props.getProperty('GOOGLE_REDIRECT_URI'),
      code:request.code,
      code_verifier:request.verifier
    }
  });
  if (response.getResponseCode() !== 200) throw new Error('Code exchange failed');
  const {access_token} = JSON.parse(response.getContentText());
  if (typeof access_token !== 'string' || !access_token) throw new Error('Missing token');
  const identity = UrlFetchApp.fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers:{Authorization:'Bearer ' + access_token}, muteHttpExceptions:true, followRedirects:false
  });
  if (identity.getResponseCode() !== 200) throw new Error('Identity lookup failed');
  const profile = JSON.parse(identity.getContentText());
  if (profile.email_verified !== true || typeof profile.email !== 'string')
    throw new Error('Unverified account');
  return profile.email.toLowerCase();
}

function workstationSheet_(book, name, headers) {
  const sheet = book.getSheetByName(name);
  if (!sheet || !sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0]
      .every((value, index) => value.trim() === headers[index])) throw new Error('Unexpected sheet structure');
  return sheet;
}

// 週六團練 only happens on Saturdays.
function workstationPeriodFitsDate_(date, period) {
  return period !== '週六團練' || new Date(date + 'T00:00:00Z').getUTCDay() === 6;
}

function workstationValidDate_(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === date;
}

function workstationJson_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

const BRIEF_ROLES = {coach:'教練',assistant:'助理教練',captain:'隊長',deputy:'副隊長',secretary:'文書',treasurer:'總務',manager:'經理'};
const EQUIPMENT_PREFIXES = Object.freeze({
  '輪組':'WHL','車架':'FRM','休息把套件':'AER','手把':'BAR','坐墊／座管':'SAD',
  '電子功率':'ELC','齒盤傳動':'DRV','踏板':'PDL','安全裝備':'SAF','工具維修':'TLS',
  '訓練設備':'TRN','運輸收納':'STO','其他':'OTH'
});
const BRIEF_KINDS = ['待辦事項','請假登記','訓練提醒','其他交接'];

// 器材編號統一為「類別代碼-三位流水號」（例：WHL-001）。只計算符合此格式的既有編號，含已移除器材，避免重號。
function equipmentNextCode_(assets, prefix) {
  const pattern = new RegExp('^'+prefix+'-(\\d+)$');
  let last = 0;
  for (const [id] of assets) {
    const suffix = Number(String(id).normalize('NFKC').trim().toUpperCase().match(pattern)?.[1]);
    if (Number.isSafeInteger(suffix)) last = Math.max(last,suffix);
  }
  if (!Number.isSafeInteger(last+1) || last+1 > 999) throw new Error('Equipment limit');
  return prefix+'-'+String(last+1).padStart(3,'0');
}

function workstationFeature_(request, profile, props) {
  const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  if (request.action.startsWith('leave.')) return workstationLeave_(request, profile, book, today);
  if (request.action.startsWith('brief.')) {
    const role = BRIEF_ROLES[profile.role];
    const manager = profile.level === 3;
    const sheet = workstationSheet_(book,'今日交接',['日期','職務欄','類型','通知對象','留言人','事項','登錄時間']);
    if (request.action === 'brief.read') {
      const rows = sheet.getDataRange().getDisplayValues().slice(1).filter(row =>
        row[0] === today && (manager || row[1] === role || row[3] === '全體' || row[3] === role));
      return {rows:profile.role === 'member' ? rows.filter(row =>
        row[1] === '教練' && row[2] === '其他交接' && row[3] === '全體' &&
        row[5].startsWith('[今日值勤]')) : rows};
    }
    const author = profile.name || role;
    const body = workstationText_(request.body,500);
    const audience = request.audience;
    if (!BRIEF_KINDS.includes(request.kind) ||
        !['全體',...Object.values(BRIEF_ROLES)].includes(audience)) throw new Error('Invalid brief');
    const duty = manager && request.kind === '其他交接' && audience === '全體' && body.startsWith('[今日值勤]');
    return workstationLocked_(() => {
      workstationAppend_(sheet,[today,duty ? '教練' : role,request.kind,audience,author,body,new Date().toISOString()]);
      return {saved:1};
    });
  }
  const stock = workstationSheet_(book,'器材清單',['物品編號','品名','類別','總數量','存放位置','備註']);
  const loans = workstationSheet_(book,'器材借用',['登記識別碼']);
  const readStock = () => stock.getDataRange().getDisplayValues().map(row=>row.slice(0,7));
  const readLoans = () => loans.getDataRange().getDisplayValues().map(row=>row.slice(0,10));
  if (request.action === 'equipment.read') return {assets:readStock().filter((row,index)=>index===0||!row[6]), loans:readLoans()};
  return workstationLocked_(() => {
    const assets = readStock().slice(1);
    const qty = request.quantity;
    if (request.action !== 'equipment.removeAsset' && (!Number.isSafeInteger(qty) || qty < 1)) throw new Error('Invalid quantity');
    if (request.action === 'equipment.register') {
      const category = request.category;
      if (!Object.prototype.hasOwnProperty.call(EQUIPMENT_PREFIXES,category)) throw new Error('Invalid category');
      const prefix = EQUIPMENT_PREFIXES[category];
      const code = equipmentNextCode_(assets, prefix);
      workstationAppend_(stock,[code,workstationText_(request.name,180),category,qty,
        workstationText_(request.location,180,true),'']);
      return {saved:1,code};
    }
    const records = readLoans().slice(1);
    const received = row => row[8] !== '' && row[8] !== undefined ? Number(row[8]) : row[4] ? Number(row[7]||1) : 0;
    const outstanding = row => Math.max(0,Number(row[7]||1)-received(row));
    if (request.action === 'equipment.removeAsset') {
      const matches = assets.flatMap((row,index)=>row[0] && row[0]===request.code ? [index] : []);
      if (matches.length!==1) return {error:'equipment_conflict'};
      const index=matches[0], asset=assets[index];
      if (asset[6]) return {saved:1};
      if (asset[1]!==request.name) return {error:'equipment_conflict'};
      if (records.some(row=>row[0] && row[5]===request.code && !(outstanding(row)===0)))
        return {error:'equipment_on_loan'};
      const header=stock.getRange(1,7);
      if (header.getValue() && header.getValue()!=='移除時間') return {error:'equipment_conflict'};
      if (!header.getValue()) header.setValue('移除時間');
      stock.getRange(index+2,7).setValue(new Date().toISOString());
      return {saved:1};
    }
    if (request.action === 'equipment.editAsset') {
      const matches = assets.flatMap((row,index)=>row[0] && row[0]===request.code ? [index] : []);
      if (matches.length!==1) return {error:'equipment_conflict'};
      const index = matches[0], asset = assets[index];
      if (asset[6]) return {error:'equipment_conflict'};
      const current = [asset[1],asset[2],Number(asset[3]),asset[4]||'',asset[5]||''];
      if (JSON.stringify(current)!==JSON.stringify(request.original)) return {error:'equipment_conflict'};
      if (!Object.prototype.hasOwnProperty.call(EQUIPMENT_PREFIXES,request.category)) throw new Error('Invalid category');
      const open = records.filter(row=>row[0] && row[5]===request.code).reduce((sum,row)=>sum+outstanding(row),0);
      if (!(qty>=open)) return {error:'equipment_quantity'};
      let note = workstationText_(request.note,400,true);
      let code = asset[0];
      if (request.category !== asset[2]) {
        // 改類別時一併改成新類別的編號，借用紀錄跟著更新，舊編號記在備註。
        code = equipmentNextCode_(assets, EQUIPMENT_PREFIXES[request.category]);
        note = workstationText_(['原編號 '+asset[0], note].filter(Boolean).join('；'),400,true);
        records.forEach((row,i) => { if (row[0] && row[5] === asset[0]) loans.getRange(i+2,6).setValue(workstationLiteral_(code)); });
      }
      const fields = [code,workstationText_(request.name,180),request.category,qty,
        workstationText_(request.location,180,true),note];
      stock.getRange(index+2,1,1,6).setValues([fields.map(workstationLiteral_)]);
      return {saved:1,code};
    }
    if (request.action === 'equipment.editLoan') {
      const matches = records.flatMap((row,index)=>row[0] && row[0]===request.id ? [index] : []);
      if (matches.length!==1) return {error:'equipment_conflict'};
      const index = matches[0], record = records[index], returned = received(record);
      const current = [record[2],record[6]||'',Number(record[7]||1),returned,record[9]||''];
      if (JSON.stringify(current)!==JSON.stringify(request.original)) return {error:'equipment_conflict'};
      const out = String(record[3]||'').slice(0,10);
      if (request.due && (!workstationValidDate_(request.due) || (workstationValidDate_(out)&&request.due<out)))
        return {error:'equipment_due'};
      if (!Number.isSafeInteger(returned)||returned<0||qty<returned) return {error:'equipment_quantity'};
      if (qty!==current[2]) {
        const asset = assets.find(row=>row[0] && row[0]===record[5]);
        const otherLoans = records.reduce((sum,row,i)=>i!==index && row[0] && row[5]===record[5] ? sum+outstanding(row) : sum,0);
        if (!asset || (qty>current[2] && (asset[6] || !(otherLoans+qty-returned<=Number(asset[3])))))
          return {error:'equipment_quantity'};
      }
      const range = loans.getRange(index+2,3,1,8);
      const values = range.getValues()[0];
      values[0] = workstationText_(request.borrower,120);
      values[4] = request.due;
      values[5] = qty;
      values[6] = returned;
      values[7] = workstationText_(request.note,400,true);
      range.setValues([values.map(workstationLiteral_)]);
      return {saved:1};
    }
    if (request.action === 'equipment.borrow') {
      const asset = assets.find(row=>row[0] && !row[6] && row[0]===request.code);
      if (!asset || !workstationValidDate_(request.due) || request.due<today) throw new Error('Invalid loan');
      const open = records.filter(row=>row[0] && row[5]===request.code)
        .reduce((total,row)=>total+outstanding(row),0);
      if (!(qty<=Number(asset[3])-open)) throw new Error('Insufficient inventory');
      workstationAppend_(loans,[Utilities.getUuid(),asset[1],workstationText_(request.borrower,120),
        new Date().toISOString(),'',asset[0],request.due,qty,0,'']);
      return {saved:1};
    }
    const index = records.findIndex(row=>row[0] && row[0]===request.id);
    if (index<0 || !(qty<=outstanding(records[index]))) throw new Error('Invalid return');
    const row = index+2;
    // Both updated values are in one row write, preserving the other existing fields.
    const range = loans.getRange(row,5,1,5);
    const values = range.getValues()[0];
    values[0] = new Date().toISOString();
    values[4] = received(records[index])+qty;
    range.setValues([values.map(workstationLiteral_)]);
    return {saved:1};
  });
}

function workstationText_(value,max,optional=false) {
  if (typeof value !== 'string' || value.trim().length > max || (!optional && !value.trim()))
    throw new Error('Invalid text');
  return value.trim();
}

function workstationLiteral_(value) {
  return typeof value === 'string' && /^[=']/.test(value) ? "'"+value : value;
}

function workstationAppend_(sheet,row) {
  const next=sheet.getLastRow()+1;
  if (next>sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(),1);
  sheet.getRange(next,1,1,row.length).setNumberFormat('@').setValues([row.map(workstationLiteral_)]);
}

function workstationLocked_(callback) {
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(5000)) return {error:'busy'};
  try {
    const result=callback();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

// 家長月報存放在正式帳簿的「家長月報」工作表，只經登入後的後端回傳，不再寫入公開的 GitHub repo。
const PARENT_REPORT_SHEET = '家長月報';
const PARENT_REPORT_HEADERS = ['月份','月報資料','發布時間'];
const PARENT_REPORT_FIRST_MONTHS = ['2026-11','2026-12'];
const WORKSTATION_REPORT_QUEUE = 'PARENT_REPORT_PENDING_MONTHS';
const WORKSTATION_REPORT_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function requestWorkstationReport_(month, props) {
  if (typeof month !== 'string' || !WORKSTATION_REPORT_MONTH.test(month)) return {error:'report_month'};
  return workstationLocked_(() => {
    const pending = JSON.parse(props.getProperty(WORKSTATION_REPORT_QUEUE)||'[]');
    if (!pending.includes(month)) props.setProperty(WORKSTATION_REPORT_QUEUE,JSON.stringify([...pending,month].sort()));
    try {
      return {published:publishWorkstationReports_(props)};
    } catch (_) {
      return {error:'report_pending'};
    }
  });
}

// Optional clock trigger runs under the owner's account and only retries previously queued reports.
function retryParentReports() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty(WORKSTATION_REPORT_QUEUE)) return;
  workstationLocked_(()=>publishWorkstationReports_(props));
}

function parentReports_(book) {
  if (!book.getSheetByName(PARENT_REPORT_SHEET)) return [];
  const sheet = workstationSheet_(book, PARENT_REPORT_SHEET, PARENT_REPORT_HEADERS);
  return sheet.getDataRange().getDisplayValues().slice(1).filter(row => row[0])
    .map(row => JSON.parse(row[1])).sort((a,b) => a.month.localeCompare(b.month));
}

// Callers hold the script lock.
function publishWorkstationReports_(props) {
  const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
  const current = parentReports_(book);
  const queued = JSON.parse(props.getProperty(WORKSTATION_REPORT_QUEUE)||'[]');
  // The first run rebuilds the months already published before the move from GitHub.
  const pending = current.length ? queued : [...new Set([...PARENT_REPORT_FIRST_MONTHS,...queued])].sort();
  if (!pending.length) return [];
  const {reports} = buildWorkstationReports_({reports:current}, pending, book);
  const timestamp = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm');
  const rows = reports.map(report => [report.month, JSON.stringify(report), timestamp]);
  if (rows.some(row => row[1].length > 49000)) throw new Error('Monthly report is too large');
  let sheet = book.getSheetByName(PARENT_REPORT_SHEET);
  if (!sheet) {
    sheet = book.insertSheet(PARENT_REPORT_SHEET);
    sheet.getRange(1, 1, 1, 3).setValues([PARENT_REPORT_HEADERS]);
  }
  // Months are never removed, so writing every row in place leaves no stale rows behind.
  sheet.getRange(2, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  props.deleteProperty(WORKSTATION_REPORT_QUEUE);
  return pending;
}

function buildWorkstationReports_(current,pending,book) {
  const existing=current.reports;
  if(!Array.isArray(existing)||existing.some(row=>!row||!WORKSTATION_REPORT_MONTH.test(row.month)))
    throw new Error('Unexpected published report schema');
  const monthStart=pending[0];
  const months=[...new Set([...existing.map(row=>row.month),...pending])].sort();
  const sheet=workstationSheet_(book,'收支明細',['日期','用途','收入（元）','支出（元）','備註','憑證連結']);
  const [header,...rows]=sheet.getDataRange().getDisplayValues();
  const opening=book.getSheetByName('月結').getRange('B2').getDisplayValue();
  let balance=workstationMoney_(opening,true);
  const transactions=rows.filter(row=>row.slice(0,6).some(Boolean)).map(row=>{
    const match=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(row[0].trim());
    const date=match?match[1]+'-'+match[2].padStart(2,'0')+'-'+match[3].padStart(2,'0'):'';
    const category=row[1].trim();
    const credit=workstationMoney_(row[2]),debit=workstationMoney_(row[3]);
    if(!workstationValidDate_(date)||!category||Boolean(credit)===Boolean(debit))
      throw new Error('Invalid ledger transaction');
    return {date,month:workstationReportMonth_(date,category),category,credit,debit,
      note:header[7]==='公開備註'?(row[7]||'').slice(0,400):''};
  }).sort((a,b)=>a.month.localeCompare(b.month)||a.date.localeCompare(b.date));
  let index=0;
  const reports=months.map(month=>{
    if(month<monthStart)return existing.find(row=>row.month===month);
    while(index<transactions.length&&transactions[index].month<month){
      const row=transactions[index++];
      balance+=row.credit-row.debit;
    }
    const opening=balance;
    let income=0,expense=0;
    const details=[];
    while(index<transactions.length&&transactions[index].month===month){
      const row=transactions[index++];
      income+=row.credit;expense+=row.debit;
      details.push({date:row.date,kind:row.credit?'income':'expense',category:row.category,
        amount:(row.credit||row.debit)/100,note:row.note});
    }
    balance+=income-expense;
    return {month,opening:opening/100,income:income/100,expense:expense/100,closing:balance/100,
      ...(details.length?{details}:{})};
  });
  return {year:Number(months[months.length-1].slice(0,4)),reports};
}

// Dues are labelled 隊費（YYYY-MM） and belong to that month even when recorded later.
function workstationReportMonth_(date,category) {
  const tagged=/^隊費（(\d{4}-(?:0[1-9]|1[0-2]))）$/.exec(category);
  return tagged?tagged[1]:date.slice(0,7);
}

function workstationMoney_(value,signed=false) {
  const raw=String(value||'').trim().replace(/,/g,'');
  if(!raw)return 0;
  const cents=Math.round(Number(raw)*100);
  if(!/^-?\d+(?:\.\d{1,2})?$/.test(raw)||!Number.isSafeInteger(cents)||(!signed&&cents<0))
    throw new Error('Invalid ledger amount');
  return cents;
}

const WORKSTATION_LEAVE_HEADERS = ['申請編號','姓名','日期','時段','類型','原因','狀態','送件時間','處理人','處理時間'];
const WORKSTATION_LEAVE_TYPES = ['請假','預報遲到','預報早退','其他'];

function workstationLeave_(request, profile, book, today) {
  const action = request.action;
  const name = profile.name.trim();
  const readSelf = action === 'leave.read';
  const board = action === 'leave.board';
  const pendingOnly = board && request.pending === true;
  if (board && !pendingOnly && !workstationValidDate_(request.date)) return {error:'invalid_period'};
  if ((readSelf || action === 'leave.submit') && !name) return {error:'leave_identity'};
  const sheetName = '隊員差勤申請';
  const existing = () => book.getSheetByName(sheetName) &&
    workstationSheet_(book, sheetName, WORKSTATION_LEAVE_HEADERS);
  if (readSelf || board) {
    const sheet = existing();
    const rows = sheet ? sheet.getDataRange().getDisplayValues().slice(1) : [];
    return {name:readSelf ? name : '', rows:rows.filter(row => readSelf ? row[1] === name :
      pendingOnly ? row[6] === '待確認' : row[2] === request.date && ['待確認','已確認'].includes(row[6]))
      .reverse().map(([id, student, date, period, kind, reason, status]) =>
        ({id,student,date,period,kind,status,...(profile.level === 3 ? {reason} : {})}))};
  }
  return workstationLocked_(() => {
    let sheet = existing();
    if (action === 'leave.submit') {
      if (!workstationValidDate_(request.date) || request.date < today ||
          !WORKSTATION_SESSIONS.includes(request.period) || !workstationPeriodFitsDate_(request.date, request.period) ||
          !WORKSTATION_LEAVE_TYPES.includes(request.kind) ||
          typeof request.reason !== 'string' || request.reason.length > 200) return {error:'invalid_period'};
      const directory = workstationSheet_(book, '車隊通訊錄', ['姓名']);
      if (directory.getDataRange().getDisplayValues().slice(1).filter(row => row[0].trim() === name).length !== 1)
        return {error:'leave_identity'};
      if (!sheet) {
        sheet = book.insertSheet(sheetName);
        workstationAppend_(sheet, WORKSTATION_LEAVE_HEADERS);
      }
      const duplicate = sheet.getDataRange().getDisplayValues().slice(1).some(row =>
        row[1] === name && row[2] === request.date && row[3] === request.period && ['待確認','已確認'].includes(row[6]));
      if (duplicate) return {error:'leave_duplicate'};
      const reason = request.reason.trim();
      workstationAppend_(sheet, [Utilities.getUuid(),name,request.date,request.period,request.kind,
        /^[=+\-@]/.test(reason) ? "'" + reason : reason,'待確認',new Date().toISOString(),'','']);
      return {saved:1};
    }
    if (!sheet || typeof request.id !== 'string') return {error:'leave_stale'};
    const rows = sheet.getDataRange().getDisplayValues();
    const index = rows.findIndex((row, i) => i && row[0] === request.id);
    const row = rows[index];
    if (!row || row[6] !== '待確認' || (action === 'leave.withdraw' && (!name || row[1] !== name)))
      return {error:'leave_stale'};
    let status = '已撤回';
    if (action === 'leave.review') {
      if (!['approve','reject'].includes(request.decision)) return {error:'invalid_request'};
      status = request.decision === 'approve' ? '已確認' : '已退回';
      if (status === '已確認' && row[4] === '請假') {
        const log = workstationSheet_(book, '學生差勤', ['日期','時段','姓名','差勤','登錄時間']);
        const last = log.getDataRange().getDisplayValues().slice(1).reverse().find(entry =>
          entry[0] === row[2] && entry[1] === row[3] && entry[2] === row[1]);
        if (last?.[3] && last[3] !== '請假') return {error:'leave_attendance_conflict'};
        if (last?.[3] !== '請假')
          workstationAppend_(log, [row[2],row[3],row[1],'請假',new Date().toISOString()]);
      }
    }
    sheet.getRange(index + 1, 7, 1, 4).setNumberFormat('@')
      .setValues([[status,row[7],name || profile.role,new Date().toISOString()]]);
    return {saved:1};
  });
}


const WEEKLY_BINDINGS = ['Google Email','Intervals 選手 ID','狀態','通訊錄姓名'];
const WEEKLY_REPORTS = ['Google Email','Intervals 選手 ID','週結束','發布資料'];
const WEEKLY_REPORT_STORE = 'PERSONAL_WEEKLY_REPORT_BOOK_ID';

function weeklyRosterName_(value) {
  return value.replace(/\s+/g, '').replace(/^西松(?:高中|高級中學)?|西松$/g, '')
    .replace(/^([\u4E00-\u9FFF]+)[a-z]+$/i, '$1');
}

function weeklyExcludedNames_(props) {
  const names = JSON.parse(props.getProperty('WEEKLY_EXCLUDED_STUDENTS') || '[]');
  return new Set(names.map(weeklyRosterName_).filter(Boolean));
}

function weeklyDirectory_(props) {
  const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
  const sheet = book.getSheetByName('車隊通訊錄');
  if (!sheet) return [];
  const excluded = weeklyExcludedNames_(props);
  const accounts = JSON.parse(props.getProperty('WORKSTATION_ROLES') || '{}');
  const studentRoles = new Set(['member','secretary','captain','deputy','treasurer','manager']);
  const logins = Object.entries(accounts)
    .map(([email, profile]) => ({email:email.trim().toLowerCase(), role:profile?.role,
      key:typeof profile?.name === 'string' ? weeklyRosterName_(profile.name) : ''}))
    .filter(login => login.key && studentRoles.has(login.role) && weeklyEmail_(login.email));
  const students = (sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getDisplayValues())
    .filter(row => row[0].trim())
    .map(row => {
      const key = weeklyRosterName_(row[0]);
      const listed = row[6].trim().toLowerCase();
      const matches = listed ? [] : logins.filter(login => login.key === key);
      return {name:row[0].trim(), key, email:listed || (matches.length === 1 ? matches[0].email : ''),
        accountConflict:matches.length > 1};
    });
  const external = externalAthletes_(book).map(person => ({...person, key:'id:' + person.athleteId, accountConflict:false}));
  return [...students, ...external].filter(person => !excluded.has(person.key) && !excluded.has(weeklyRosterName_(person.name)));
}

// 「外部選手名冊」：西松以外、由教練在 Intervals 指導的選手（例如大學部）。只開放查看自己的週報。
// 欄位：姓名、Google Email、Intervals 選手ID、所屬單位、狀態（啟用／停用）。以 Intervals 選手 ID 綁定週報，不靠姓名比對。
const EXTERNAL_ATHLETE_SHEET = '外部選手名冊';
const EXTERNAL_ATHLETE_HEADERS = ['姓名','Google Email','Intervals 選手ID','所屬單位','狀態'];
function externalAthletes_(book) {
  const sheet = book.getSheetByName(EXTERNAL_ATHLETE_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return workstationSheet_(book, EXTERNAL_ATHLETE_SHEET, EXTERNAL_ATHLETE_HEADERS).getDataRange().getDisplayValues().slice(1)
    .map(row => ({name:row[0].trim(), email:row[1].trim().toLowerCase(), athleteId:row[2].trim(), active:row[4].trim() !== '停用'}))
    .filter(person => person.active && person.name && /^i[0-9]{1,20}$/.test(person.athleteId));
}

function weeklyActiveStudent_(email, props) {
  const rows = weeklyDirectory_(props);
  const matches = rows.filter(row => row.email === email);
  if (matches.length !== 1) return null;
  return rows.filter(row => row.key === matches[0].key).length === 1 ? matches[0].name : null;
}

function weeklyEmail_(email) {
  return email.length <= 254 && /^[a-z0-9][a-z0-9._%+\-]*@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email);
}

function weeklyStore_(props) {
  const currentId = props.getProperty(WEEKLY_REPORT_STORE);
  if (currentId) return SpreadsheetApp.openById(currentId);
  const store = SpreadsheetApp.create('西松車隊個人週報（教練專用）');
  store.getSheets()[0].setName('帳號綁定').getRange(1, 1, 1, WEEKLY_BINDINGS.length).setValues([WEEKLY_BINDINGS]);
  store.insertSheet('已發週報').getRange(1, 1, 1, WEEKLY_REPORTS.length).setValues([WEEKLY_REPORTS]);
  SpreadsheetApp.flush();
  props.setProperty(WEEKLY_REPORT_STORE, store.getId());
  return store;
}

function weeklySheetRows_(sheet) {
  return sheet.getDataRange().getDisplayValues().slice(1);
}

function weeklyWriteRow_(sheet, row, values) {
  const maxRows = sheet.getMaxRows();
  if (row > maxRows) sheet.insertRowsAfter(maxRows, row - maxRows);
  const range = sheet.getRange(row, 1, 1, values.length);
  range.setNumberFormat('@').setValues([values]);
}

function weeklyCleanReport_(input) {
  const validDay = day => typeof day === 'string' && workstationValidDate_(day);
  if (!input || ![1,2].includes(input.schema) || !/^i[0-9]{1,20}$/.test(input.athleteId) ||
      !validDay(input.weekStart) || !validDay(input.weekEnd) || !validDay(input.asOf) ||
      input.asOf < input.weekStart || input.asOf > input.weekEnd ||
      new Date(input.weekEnd + 'T00:00:00Z') - new Date(input.weekStart + 'T00:00:00Z') !== 518400000 ||
      new Date(input.weekStart + 'T00:00:00Z').getUTCDay() !== 1 ||
      !Array.isArray(input.sessions) || input.sessions.length > 80 ||
      !Array.isArray(input.trend) || input.trend.length !== 4) return null;
  const t = (value, limit = 100) => typeof value === 'string' ? value.slice(0, limit) : '';
  const n = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
  const metrics = input.metrics || {};
  const recovery = input.recovery || {};
  const cell = value => typeof value === 'string' ? value.slice(0, 12) : n(value);
  const o = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const evaluation = o(input.evaluation), health = o(input.health), power = o(input.power);
  const extras = o(input.extras), daily = o(input.recoveryDaily), exposure = o(input.sprintExposure);
  const v2 = input.schema === 2 ? {
    disciplineCode:t(input.disciplineCode,40), reportType:t(input.reportType,40),
    target:t(input.target,120), classificationNote:t(input.classificationNote,200),
    evaluation:{label:t(evaluation.label,40), systemFocus:t(evaluation.systemFocus,300),
      loadChange:n(evaluation.loadChange), hoursRatio:n(evaluation.hoursRatio),
      loadRatio:n(evaluation.loadRatio), sessionRatio:n(evaluation.sessionRatio)},
    health:{ctl:n(health.ctl), atl:n(health.atl), tsb:n(health.tsb)},
    phase:{code:['training','taper','race_week'].includes(o(input.phase).code) ? o(input.phase).code : 'training',
      name:t(o(input.phase).name,20), weeksToTarget:n(o(input.phase).weeksToTarget)},
    attention:(Array.isArray(input.attention) ? input.attention : []).slice(0,12)
      .filter(flag => ['high','medium','low'].includes(flag?.level)).map(flag => ({level:flag.level, reason:t(flag.reason,80)})),
    completeness:Object.fromEntries(['wellnessDays','expectedDays','hrvDays','restingHeartRateDays','rpeRate','fatigueRate','sleepRate']
      .map(key => [key,n(o(input.completeness)[key])])),
    power:{labels:(Array.isArray(power.labels) ? power.labels : []).slice(0,3).map(label => t(label,20)),
      rows:(Array.isArray(power.rows) ? power.rows : []).slice(0,4).map(row => ({
        weekEnd:t(row?.weekEnd,10), discipline:t(row?.discipline), load:cell(row?.load),
        values:(Array.isArray(row?.values) ? row.values : []).slice(0,3).map(cell)}))},
    sprintExposure:input.sprintExposure ? {candidateDays90:n(exposure.candidateDays90), strongDays95:n(exposure.strongDays95)} : null,
    keySessions:(Array.isArray(input.keySessions) ? input.keySessions : []).slice(0,10).map(item => ({
      date:validDay(item?.date) ? item.date : '', name:t(item?.name,160), verdict:t(item?.verdict,20), text:t(item?.text,200),
      ratios:(Array.isArray(item?.ratios) ? item.ratios : []).slice(0,20).map(n)})),
    sprintQuality:input.sprintQuality ? (q => ({verdict:t(q.verdict,20), text:t(q.text,240), fade:q.fade === true,
      phaseName:t(q.phaseName,20), best5:n(q.best5), best15:n(q.best15), best30:n(q.best30),
      days90:n(q.days90), days95:n(q.days95),
      target90:Array.isArray(q.target90) ? q.target90.slice(0,2).map(n) : null}))(o(input.sprintQuality)) : null,
    extras:Object.fromEntries(['rpe','highIntensityPlanned','highIntensityMatched','recoveryTooHard',
      'extraSessions','decoupling','sprintFade'].map(key => [key,n(extras[key])]).concat([['dataStatus',t(extras.dataStatus,40)]])),
    recoveryDaily:input.recoveryDaily ? {status:t(daily.status,20), pairedDays:n(daily.pairedDays), hrvMethod:t(daily.hrvMethod,10), excluded:n(daily.excluded),
      rows:(Array.isArray(daily.rows) ? daily.rows : []).slice(-42).filter(row => Array.isArray(row) && validDay(row[0]))
        .map(row => [row[0], ...row.slice(1,7).map(n)])} : null,
  } : {};
  return {
    ...v2,
    schema:input.schema, athleteId:input.athleteId,
    weekStart:input.weekStart, weekEnd:input.weekEnd, asOf:input.asOf,
    discipline:t(input.discipline), plan:t(input.plan),
    metrics:Object.fromEntries(['plannedSessions','matchedSessions','restrictedActivities','readableActivities',
      'plannedHours','readableHours','plannedLoad','readableLoad','distanceKm','lowIntensity','midIntensity','highIntensity'].map(key => [key,n(metrics[key])])),
    recovery:Object.fromEntries(['sleepHours','hrv','restingHeartRate','hrvDays','restingHeartRateDays',
      'pairedDays','hrvBaseline','restingHeartRateBaseline','sleepBaseline'].map(key => [key,n(recovery[key])])),
    sessions:input.sessions.map(row => ({
      date:t(row?.date,10), name:t(row?.name,160), result:t(row?.result,40),
      plannedMinutes:n(row?.plannedMinutes), actualMinutes:n(row?.actualMinutes),
      plannedLoad:n(row?.plannedLoad), actualLoad:n(row?.actualLoad),
    })),
    trend:input.trend.map(row => ({
      weekEnd:t(row?.weekEnd,10), discipline:t(row?.discipline), hours:n(row?.hours),
      load:n(row?.load), ctl:n(row?.ctl), atl:n(row?.atl), tsb:n(row?.tsb), sleepHours:n(row?.sleepHours), hrv:n(row?.hrv),
      restingHeartRate:n(row?.restingHeartRate),
    })),
  };
}

function weeklyReports_(request, email, profile, props) {
  const bookId = props.getProperty(WEEKLY_REPORT_STORE);
  if (request.action === 'weekly.self') {
    const name = weeklyActiveStudent_(email, props);
    if (!bookId || !name) return {reports:[], reason:'unbound'};
    const store = SpreadsheetApp.openById(bookId);
    const bindingSheet = store.getSheetByName('帳號綁定');
    const reportSheet = store.getSheetByName('已發週報');
    if (!bindingSheet || !reportSheet) return {reports:[], reason:'unbound'};
    const bindings = weeklySheetRows_(bindingSheet).filter(row => row[0] === email);
    if (bindings.length !== 1 || bindings[0][2] !== '啟用' || bindings[0][3] !== name) return {reports:[], reason:'unbound'};
    const athleteId = bindings[0][1];
    const rows = weeklySheetRows_(reportSheet)
      .filter(row => row[0] === email && row[1] === athleteId)
      .sort((a,b) => b[2].localeCompare(a[2])).slice(0,12);
    return {name, reports:rows.map(row => JSON.parse(row[3]))};
  }

  if (profile.role !== 'coach') return {error:'forbidden'};
  if (['weekly.preview','weekly.inspect','weekly.stage','weekly.approve'].includes(request.action))
    return weeklyQueue_(request, props);
  const recipient = typeof request.recipient === 'string' ? request.recipient.trim().toLowerCase() : '';
  if (!weeklyEmail_(recipient)) return {error:'weekly_recipient'};
  if (request.action === 'weekly.disable') {
    if (!bookId) return {disabled:false};
    return workstationLocked_(() => {
      const sheet = SpreadsheetApp.openById(bookId).getSheetByName('帳號綁定');
      if (!sheet) return {disabled:false};
      const rows = weeklySheetRows_(sheet);
      const index = rows.findIndex(row => row[0] === recipient);
      if (index < 0) return {disabled:false};
      weeklyWriteRow_(sheet, index + 2, [recipient,rows[index][1],'停用',rows[index][3]]);
      return {disabled:true};
    });
  }
  if (request.action !== 'weekly.publish') return {error:'forbidden'};
  const student = weeklyActiveStudent_(recipient, props);
  if (!student) return {error:'weekly_recipient'};
  const report = weeklyCleanReport_(request.report);
  const draftName = typeof request.report?.displayName === 'string'
    ? weeklyRosterName_(request.report.displayName) : '';
  if (!report || !draftName || draftName !== weeklyRosterName_(student) || typeof request.coachNote !== 'string' || request.coachNote.length > 500 ||
      typeof request.confirmName !== 'string' || request.confirmName.trim() !== student)
    return {error:'weekly_invalid'};
  report.coachNote = request.coachNote.trim();
  const payload = JSON.stringify(report);
  if (payload.length > 27000) return {error:'weekly_invalid'};
  return workstationLocked_(() => {
    const store = weeklyStore_(props);
    const bindingSheet = workstationSheet_(store, '帳號綁定', WEEKLY_BINDINGS);
    const reportSheet = workstationSheet_(store, '已發週報', WEEKLY_REPORTS);
    const bindings = weeklySheetRows_(bindingSheet);
    const index = bindings.findIndex(row => row[0] === recipient);
    if (bindings.some(row => row[1] === report.athleteId && row[0] !== recipient) ||
        (index >= 0 && (bindings[index][1] !== report.athleteId || bindings[index][3] !== student))) return {error:'weekly_binding_conflict'};
    const reportIndex = weeklySheetRows_(reportSheet)
      .findIndex(row => row[0] === recipient && row[1] === report.athleteId && row[2] === report.weekEnd);
    weeklyWriteRow_(reportSheet, reportIndex < 0 ? reportSheet.getLastRow() + 1 : reportIndex + 2,
      [recipient,report.athleteId,report.weekEnd,payload]);
    weeklyWriteRow_(bindingSheet, index < 0 ? bindingSheet.getLastRow() + 1 : index + 2,
      [recipient,report.athleteId,'啟用',student]);
    SpreadsheetApp.flush();
    return {published:true,name:student,weekEnd:report.weekEnd};
  });
}

const WEEKLY_QUEUE_HEADERS = ['週結束','Intervals 選手 ID','草稿','版本'];
const WEEKLY_QUEUE_TAB = '待確認週報';
const WEEKLY_INGEST_SECRET = 'WEEKLY_INGEST_SECRET';

// 訓練系統送來的資料以 HMAC 簽章驗證；scope 讓週報與每日警訊的簽章不能互相冒用。
function workstationSigned_(request, props, scope) {
  const secret = props.getProperty(WEEKLY_INGEST_SECRET);
  const {timestamp, payload, signature} = request;
  if (!secret || !Number.isSafeInteger(timestamp) || Math.abs(Date.now() - timestamp) > 600000 ||
      typeof payload !== 'string' || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature))
    return false;
  const expected = Utilities.computeHmacSha256Signature(scope + timestamp + '.' + payload, secret, Utilities.Charset.UTF_8)
    .map(byte => (byte & 255).toString(16).padStart(2,'0')).join('');
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return difference === 0;
}

function weeklyIngest_(request, props) {
  if (!workstationSigned_(request, props, '')) return {error:'forbidden'};
  const payload = request.payload;
  const staged = weeklyStage_(JSON.parse(payload), props);
  if (staged.error || !staged.staged) return {...staged, published:0};
  return {...staged, published:weeklyAutoPublish_(staged.weekEnd, props)};
}

// 每週自動匯入後，姓名、帳號與綁定都核對無誤（status 為 ready）的週報直接發布給隊員；
// 其他狀態留在「待確認週報」由教練處理。教練之後仍可在同一視窗補填或修改下週重點。
function weeklyAutoPublish_(weekEnd, props) {
  const bookId = props.getProperty(WEEKLY_REPORT_STORE);
  if (!bookId) return 0;
  return workstationLocked_(() => {
    const store = SpreadsheetApp.openById(bookId);
    // 同一週重跑時（例如週中先同步、週日再同步），資料較新的已發布週報也一併更新；下週重點保留。
    // 同一天重新產生（例如修正週報程式後重跑）且內容不同時也更新。
    const published = weeklySheetRows_(workstationSheet_(store,'已發週報',WEEKLY_REPORTS));
    const publishedReport = item => {
      const row = published.find(r => r[0] === item.email && r[1] === item.id && r[2] === weekEnd);
      try { return row ? JSON.parse(row[3]) : null; } catch (_) { return null; }
    };
    const newer = item => {
      const old = publishedReport(item);
      const asOf = String(item.report?.asOf || ''), oldAsOf = String(old?.asOf || '');
      if (asOf !== oldAsOf) return asOf > oldAsOf;
      const {coachNote, ...previous} = old || {};
      return JSON.stringify(weeklyCleanReport_(item.report)) !== JSON.stringify(previous);
    };
    const ready = weeklyCandidates_(store, weekEnd, props).filter(item => item.status === 'ready' ||
      (item.status === '已發布' && newer(item)));
    return weeklyPublishSelections_(store, weekEnd, ready.map(item => ({...item, note:null})));
  });
}

// 寫入或更新「已發週報」。同一隊員、選手 ID 與週次只保留一列；note 為 null 時沿用原本的下週重點。
function weeklyPublishSelections_(store, weekEnd, selections) {
  const reportSheet = workstationSheet_(store,'已發週報',WEEKLY_REPORTS);
  const bindingSheet = workstationSheet_(store,'帳號綁定',WEEKLY_BINDINGS);
  const bindings = weeklySheetRows_(bindingSheet);
  const reports = weeklySheetRows_(reportSheet);
  for (const {id,email,name,report,note} of selections) {
    if (!bindings.some(row => row[0] === email)) {
      const binding = [email,id,'啟用',name];
      weeklyWriteRow_(bindingSheet, bindingSheet.getLastRow() + 1, binding);
      bindings.push(binding);
    }
    const index = reports.findIndex(row => row[0] === email && row[1] === id && row[2] === weekEnd);
    const published = weeklyCleanReport_(report);
    let previousNote = '';
    if (index >= 0) { try { previousNote = JSON.parse(reports[index][3]).coachNote || ''; } catch (_) {} }
    published.coachNote = note === null ? previousNote : note.trim();
    const values = [email,id,weekEnd,JSON.stringify(published)];
    if (index >= 0) { weeklyWriteRow_(reportSheet, index + 2, values); reports[index] = values; }
    else { weeklyWriteRow_(reportSheet, reportSheet.getLastRow() + 1, values); reports.push(values); }
  }
  return selections.length;
}

function weeklyStage_(input, props) {
  if (!Array.isArray(input) || !input.length || input.length > 80) return {error:'weekly_invalid'};
  const batches = input.map(draft => {
    const report = weeklyCleanReport_(draft);
    const name = typeof draft?.displayName === 'string' ? draft.displayName.trim().slice(0,100) : '';
    return report && name ? {...report, displayName:name} : null;
  });
  if (batches.some(item => !item) || new Set(batches.map(item => item.athleteId)).size !== batches.length ||
      new Set(batches.map(item => item.weekEnd)).size !== 1 ||
      batches.some(item => JSON.stringify(item).length > 27000)) return {error:'weekly_invalid'};
  return workstationLocked_(() => {
    const directory = weeklyDirectory_(props);
    const bookId = props.getProperty(WEEKLY_REPORT_STORE);
    const previous = bookId ? SpreadsheetApp.openById(bookId) : null;
    const bindings = previous ? weeklySheetRows_(workstationSheet_(previous,'帳號綁定',WEEKLY_BINDINGS)) : [];
    const excluded = weeklyExcludedNames_(props);
    const relevant = batches.filter(item => {
      const key = weeklyRosterName_(item.displayName);
      const pins = bindings.filter(row => row[1] === item.athleteId);
      return !excluded.has(key) && !pins.some(row => excluded.has(weeklyRosterName_(row[3]))) &&
        (directory.some(person => person.key === key || person.athleteId === item.athleteId) || pins.length > 0);
    });
    if (!relevant.length) return {staged:0, weekEnd:batches[0].weekEnd};
    const store = previous || weeklyStore_(props);
    if (!store.getSheetByName(WEEKLY_QUEUE_TAB))
      store.insertSheet(WEEKLY_QUEUE_TAB).getRange(1, 1, 1, WEEKLY_QUEUE_HEADERS.length).setValues([WEEKLY_QUEUE_HEADERS]);
    const queue = workstationSheet_(store, WEEKLY_QUEUE_TAB, WEEKLY_QUEUE_HEADERS);
    const rows = weeklySheetRows_(queue);
    for (const report of relevant) {
      const index = rows.findIndex(row => row[0] === report.weekEnd && row[1] === report.athleteId);
      const payload = JSON.stringify(report);
      if (index >= 0 && (rows[index][2] === payload || JSON.parse(rows[index][2]).asOf > report.asOf)) continue;
      weeklyWriteRow_(queue, index >= 0 ? index + 2 : queue.getLastRow() + 1,
        [report.weekEnd,report.athleteId,payload,Utilities.getUuid()]);
    }
    return {staged:relevant.length, weekEnd:batches[0].weekEnd};
  });
}

function weeklyCandidates_(store, weekEnd, props) {
  const directory = weeklyDirectory_(props);
  const bindings = weeklySheetRows_(workstationSheet_(store, '帳號綁定', WEEKLY_BINDINGS));
  const published = weeklySheetRows_(workstationSheet_(store, '已發週報', WEEKLY_REPORTS));
  const rows = weeklySheetRows_(workstationSheet_(store, WEEKLY_QUEUE_TAB, WEEKLY_QUEUE_HEADERS))
    .filter(row => row[0] === weekEnd);
  const excluded = weeklyExcludedNames_(props);
  const entries = rows.map(row => ({id:row[1], report:JSON.parse(row[2]), version:row[3]}))
    .filter(entry => !excluded.has(weeklyRosterName_(entry.report.displayName)) &&
      !bindings.some(row => row[1] === entry.id && excluded.has(weeklyRosterName_(row[3]))));
  const keys = entries.map(item => {
    if (directory.some(person => person.athleteId === item.id)) return 'id:' + item.id;
    const pin = bindings.find(row => row[1] === item.id);
    return weeklyRosterName_(pin ? pin[3] : item.report.displayName);
  });
  const candidates = entries.map((entry, index) => {
    const key = keys[index];
    const originalKey = weeklyRosterName_(entry.report.displayName);
    const people = directory.filter(person => person.key === key);
    const pointsElsewhere = !key.startsWith('id:') && originalKey !== key && directory.some(person => person.key === originalKey);
    const person = people[0];
    const hasMatch = people.length === 1;
    let status = 'ready';
    if (!people.length) status = '名冊已移除';
    else if (pointsElsewhere || !hasMatch || keys.filter(name => name === key).length !== 1) status = '姓名或週報重複';
    else if (person.accountConflict) status = 'Google 帳號重複';
    else if (!weeklyEmail_(person.email)) status = '缺有效 Google 帳號';
    else if (directory.filter(other => other.email === person.email).length !== 1) status = 'Google 帳號重複';
    else if (bindings.some(row =>
      (row[0] === person.email || row[1] === entry.id) &&
      (row[0] !== person.email || row[1] !== entry.id || row[3] !== person.name || row[2] !== '啟用')))
      status = '綁定已停用或資料異動';
    else if (published.some(row => row[0] === person.email && row[1] === entry.id && row[2] === weekEnd))
      status = '已發布';
    return {...entry, name:hasMatch ? person.name : entry.report.displayName,
      email:hasMatch ? person.email : '', status};
  });
  for (const person of directory.filter(person => !keys.includes(person.key))) {
    candidates.push({name:person.name,email:person.email,status:'本週缺週報'});
  }
  return candidates.sort((a,b) => a.name.localeCompare(b.name,'zh-Hant'));
}

function weeklyUrgency_(row) {
  const rank = {high:0, medium:1, low:2};
  return Math.min(3, ...(row.attention || []).map(flag => rank[flag.level]));
}

function weeklyPublishedNote_(store, email, id, weekEnd) {
  const row = weeklySheetRows_(workstationSheet_(store,'已發週報',WEEKLY_REPORTS))
    .find(item => item[0] === email && item[1] === id && item[2] === weekEnd);
  try { return row ? JSON.parse(row[3]).coachNote || '' : ''; } catch (_) { return ''; }
}

function weeklyQueue_(request, props) {
  if (request.action === 'weekly.stage') return weeklyStage_(request.drafts, props);
  const bookId = props.getProperty(WEEKLY_REPORT_STORE);
  if (!bookId) return request.action === 'weekly.preview' ? {weeks:[], rows:[]} : {error:'weekly_stale'};
  const store = SpreadsheetApp.openById(bookId);
  const queue = store.getSheetByName(WEEKLY_QUEUE_TAB);
  if (!queue) return request.action === 'weekly.preview' ? {weeks:[], rows:[]} : {error:'weekly_stale'};
  if (request.action === 'weekly.inspect') {
    // 教練預覽：回傳與隊員看到相同的清理後內容（含已發布的下週重點）。
    const entry = weeklyCandidates_(store, request.weekEnd, props).find(item => item.id === request.id && item.report);
    if (!entry) return {error:'weekly_stale'};
    const report = weeklyCleanReport_(entry.report);
    report.coachNote = entry.status === '已發布' ? weeklyPublishedNote_(store, entry.email, entry.id, request.weekEnd) : '';
    return {name:entry.name, status:entry.status, report};
  }
  if (request.action === 'weekly.preview') {
    const weeks = [...new Set(weeklySheetRows_(queue).map(row => row[0]))].sort().reverse().slice(0,12);
    const weekEnd = weeks.includes(request.weekEnd) ? request.weekEnd : weeks[0];
    const rows = weekEnd ? weeklyCandidates_(store, weekEnd, props)
      .map(({id,name,email,status,version,report}) => ({id,name,email,status,version,
        ...(clean => ({attention:clean?.attention || [], completeness:clean?.completeness || null}))(
          report && report.schema === 2 ? weeklyCleanReport_(report) : null),
        note:status === '已發布' ? weeklyPublishedNote_(store, email, id, weekEnd) : ''}))
      .sort((a,b) => weeklyUrgency_(a) - weeklyUrgency_(b)) : [];
    return {weeks, weekEnd, rows};
  }
  if (!workstationValidDate_(request.weekEnd) || !Array.isArray(request.entries) ||
      !request.entries.length || request.entries.length > 80 ||
      new Set(request.entries.map(item => item?.id)).size !== request.entries.length ||
      request.entries.some(item => typeof item?.note !== 'string' || item.note.length > 500))
    return {error:'weekly_invalid'};
  return workstationLocked_(() => {
    const pool = weeklyCandidates_(store, request.weekEnd, props);
    const selections = request.entries.map(item => pool.find(candidate => candidate.id === item.id &&
      candidate.version === item.version && ['ready','已發布'].includes(candidate.status) && candidate.email === item.email));
    if (selections.some(item => !item)) return {error:'weekly_stale'};
    return {published:weeklyPublishSelections_(store, request.weekEnd,
      selections.map((item, index) => ({...item, note:request.entries[index].note})))};
  });
}
// 術科分組名單只存在正式帳簿的「術科分組」工作表（欄位：姓名、組別），不寫入公開程式碼。
// 第一次使用前，在 Apps Script 編輯器執行一次 setupExamGroupsSheet()，再填入每位隊員的組別。
const EXAM_GROUP_SHEET = '術科分組';
const EXAM_GROUP_NAMES = ['短距離','中長距離','公路'];
function workstationExamGroups_(book) {
  const sheet = book.getSheetByName(EXAM_GROUP_SHEET);
  if (!sheet) return {error:'exam_groups_missing'};
  const rows = workstationSheet_(book, EXAM_GROUP_SHEET, ['姓名','組別']).getDataRange().getDisplayValues().slice(1);
  const groups = [];
  const seen = new Set();
  for (const [rawName, rawGroup] of rows) {
    const name = String(rawName || '').trim();
    const group = String(rawGroup || '').trim();
    if (!name || !group) continue;
    if (!EXAM_GROUP_NAMES.includes(group) || seen.has(name)) return {error:'exam_groups_invalid'};
    seen.add(name);
    groups.push({name, group});
  }
  return {groups};
}
function setupExamGroupsSheet() {
  const props = PropertiesService.getScriptProperties();
  const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
  if (book.getSheetByName(EXAM_GROUP_SHEET)) return '「術科分組」工作表已存在，未做任何變更。';
  const names = workstationSheet_(book,'隊費固定名單',['姓名','年級']).getDataRange().getDisplayValues().slice(1)
    .map(row => row[0].trim()).filter(Boolean);
  const sheet = book.insertSheet(EXAM_GROUP_SHEET);
  sheet.getRange(1,1,1,2).setValues([['姓名','組別']]);
  sheet.setFrozenRows(1);
  if (names.length) sheet.getRange(2,1,names.length,2).setNumberFormat('@').setValues(names.map(name => [name,'']));
  sheet.getRange(2,2,Math.max(names.length,1)+50,1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(EXAM_GROUP_NAMES,true).setAllowInvalid(false).build());
  return '已建立「術科分組」，請為每位隊員選擇組別。';
}
// 學期總覽：已確認場次的術科分數平均（未測、待補測、作廢以 0 分計）− 學期差勤扣分（只算一次）
// + 全勤加分（期間沒有缺課、遲到、早退；請假不影響），結果介於 0 到 100 分。
function workstationExamOverview_(request, props) {
  const {start,end} = request;
  const bonus = request.bonus ?? 15;
  if (![start,end].every(workstationValidDate_) || start>end || !Number.isFinite(bonus) || bonus<0 || bonus>100) return {error:'exam_invalid'};
  const id = props.getProperty('WORKSTATION_EXAM_BOOK_ID');
  const records = id ? workstationExamSheet_(SpreadsheetApp.openById(id)).getDataRange().getValues().slice(1) : [];
  const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
  const grouping = workstationExamGroups_(book);
  if (grouping.error) return grouping;
  const sessions = new Map();
  for (const row of records) {
    const date = String(row[0]), event = row[1];
    if (date<start || date>end || !row[6]) continue;
    const key = date+'|'+event;
    if (!sessions.has(key)) sessions.set(key,{key,date,event,confirmed:row[15]==='已確認',rows:[]});
    sessions.get(key).rows.push({name:row[6],group:row[7],status:row[8],score:EXAM_SCORED.includes(row[8])?Number(row[10])||0:0,makeup:String(row[18]||'')});
  }
  const ordered = [...sessions.values()].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.event<b.event?-1:1);
  const counted = ordered.filter(session=>session.confirmed);
  const people = new Map(grouping.groups.map(person=>[person.name,person.group]));
  for (const session of counted) for (const row of session.rows) if (!people.has(row.name)) people.set(row.name,row.group);
  const deductions = {'缺課':2,'遲到':1,'早退':1,'遲到及早退':2};
  const latest = new Map();
  const log = workstationSheet_(book,'學生差勤',['日期','時段','姓名','差勤','登錄時間']);
  for (const [day,period,name,status] of log.getDataRange().getDisplayValues().slice(1))
    if (day>=start && day<=end && people.has(name) && WORKSTATION_SESSIONS.includes(period))
      latest.set(JSON.stringify([day,period,name]),{day,period,name,status});
  const pending = [];
  const leaves = book.getSheetByName('隊員差勤申請');
  if (leaves) for (const [,name,day,period,type,,status] of leaves.getDataRange().getDisplayValues().slice(1))
    if (status==='待確認' && day>=start && day<=end && people.has(name)) pending.push({name,day,period,type});
  const students = [...people].map(([name,group]) => {
    const scores = counted.map(session => {
      const row = session.rows.find(item=>item.name===name);
      return row ? {key:session.key,status:row.status,score:row.score,makeup:row.makeup} : null;
    });
    const taken = scores.filter(Boolean);
    const average = taken.length ? Math.round(taken.reduce((sum,item)=>sum+item.score,0)/taken.length*100)/100 : null;
    const details = [...latest.values()].filter(item=>item.name===name && deductions[item.status])
      .sort((a,b)=>a.day<b.day?-1:a.day>b.day?1:0);
    const deduction = details.reduce((sum,item)=>sum+deductions[item.status],0);
    const perfect = deduction===0;
    const semester = average===null ? null : Math.min(100,Math.max(0,Math.round((average-deduction+(perfect?bonus:0))*100)/100));
    return {name,group,scores,average,deduction,details,perfect,bonus:perfect?bonus:0,semester,
      pending:pending.filter(item=>item.name===name)};
  }).sort((a,b)=>a.group<b.group?-1:a.group>b.group?1:a.name<b.name?-1:1);
  return {start,end,bonus,
    sessions:ordered.map(({key,date,event,confirmed,rows})=>({key,date,event,confirmed,count:rows.length,
      tested:rows.filter(row=>EXAM_SCORED.includes(row.status)).length,
      awaiting:rows.filter(row=>row.status==='待補測').length})),
    students};
}

const EXAM_COLUMNS = ['測驗日期','項目','評分起日','評分迄日','滿分時間（百分秒）','扣1分間距（百分秒）','姓名','組別','狀態','原始時間（百分秒）','術科分數','差勤扣分','扣分後成績','備註','扣分明細','場次狀態','版本','更新時間','補測日期'];
const EXAM_STATES = ['未測','有效','補測','待補測','作廢'];
const EXAM_SCORED = ['有效','補測'];
// 舊的成績紀錄表沒有「補測日期」欄：第一次讀取時補上欄名，原有資料不動。
function workstationExamSheet_(book) {
  const sheet = book.getSheetByName('成績紀錄');
  if (sheet) {
    if (sheet.getMaxColumns() < EXAM_COLUMNS.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), EXAM_COLUMNS.length-sheet.getMaxColumns());
    const header = sheet.getRange(1,1,1,EXAM_COLUMNS.length).getDisplayValues()[0];
    if (header.slice(0,-1).every((value,i)=>value.trim()===EXAM_COLUMNS[i]) && !header.at(-1).trim())
      sheet.getRange(1,EXAM_COLUMNS.length).setValue(EXAM_COLUMNS.at(-1));
  }
  return workstationSheet_(book,'成績紀錄',EXAM_COLUMNS);
}
function workstationExam_(request, props) {
  const {date,event} = request;
  if (!workstationValidDate_(date) || !['climb','sprint'].includes(event)) return {error:'exam_invalid'};
  return workstationLocked_(() => {
    const id = props.getProperty('WORKSTATION_EXAM_BOOK_ID');
    let sheet = id ? workstationExamSheet_(SpreadsheetApp.openById(id)) : null;
    const all = (sheet ? sheet.getDataRange().getValues().slice(1) : []).map((row,i) => ({row,line:i+2}));
    const stored = all.filter(({row}) => row[0] === date && row[1] === event);
    // 新場次沿用同一項目最近一次場次的計分標準，不回到程式預設值。
    const previous = stored.length ? null : all.filter(({row}) => row[1] === event && String(row[0]) < date && row[4] && row[5])
      .sort((a,b) => String(a.row[0]) < String(b.row[0]) ? -1 : 1).pop()?.row;
    const first = stored[0]?.row;
    const revision = first?.[16] || '';
    const confirmed = first?.[15] === '已確認';
    if (request.action === 'exam.unlock') {
      // 只有教練可解除已確認場次；分數改回草稿，依計分標準與目前差勤重新計算，隊員在重新確認前看不到。
      if (!confirmed || request.revision !== revision) return {error:'exam_stale'};
      const next = Utilities.getUuid();
      const at = new Date().toISOString();
      for (const {line} of stored) sheet.getRange(line,16,1,3).setValues([['草稿',next,at]]);
      return {unlocked:true,revision:next};
    }
    const writing = request.action === 'exam.save';
    if (writing && (confirmed || request.revision !== revision)) return {error:'exam_stale'};
    const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
    const roster = workstationSheet_(book,'隊費固定名單',['姓名','年級']).getDataRange().getDisplayValues().slice(1);
    const names = new Set(roster.map(row=>row[0].trim()).filter(Boolean));
    const grouping = workstationExamGroups_(book);
    if (grouping.error) return grouping;
    const groups = grouping.groups;
    const other = [...names].filter(name=>!groups.some(person=>person.name===name));
    const missing = groups.filter(person=>!names.has(person.name)).map(person=>person.name);
    const eligible = stored.length ? stored.map(({row})=>({
      name:row[6],group:row[7],status:row[8],time:row[9]||null,note:row[13]||'',makeup:String(row[18]||'')
    })) : groups.filter(person=>names.has(person.name) && (event==='sprint')===(person.group==='短距離'));
    const start = request.start ?? first?.[2] ?? date;
    const end = request.end ?? first?.[3] ?? date;
    const target = request.target ?? first?.[4] ?? previous?.[4] ?? (event==='sprint'?3500:63000);
    const step = request.step ?? first?.[5] ?? previous?.[5] ?? (event==='sprint'?10:500);
    const rulesFrom = !first && previous && request.target === undefined ? String(previous[0]) : '';
    if (![start,end].every(workstationValidDate_) || start>end ||
        ![target,step].every(n=>Number.isSafeInteger(n)&&n>0&&n<=8640000)) return {error:'exam_invalid'};
    if (writing && (!eligible.length || !Array.isArray(request.entries) || request.entries.length!==eligible.length)) return {error:'exam_invalid'};
    const deductions = {'缺課':2,'遲到':1,'早退':1,'遲到及早退':2};
    const latest = new Map();
    const pending = new Map();
    if (!confirmed) {
      const relevant = new Set(eligible.map(person=>person.name));
      const log = workstationSheet_(book,'學生差勤',['日期','時段','姓名','差勤','登錄時間']);
      for (const [day,period,name,status] of log.getDataRange().getDisplayValues().slice(1))
        if (day>=start && day<=end && relevant.has(name) && WORKSTATION_SESSIONS.includes(period))
          latest.set(JSON.stringify([day,period,name]),{day,period,name,status});
      const leaves = book.getSheetByName('隊員差勤申請');
      if (leaves) for (const [,name,day,period,type,,status] of leaves.getDataRange().getDisplayValues().slice(1))
        if (type==='請假' && status==='待確認' && day>=start && day<=end && relevant.has(name)) {
          const key=JSON.stringify([day,period,name]);
          pending.set(key,{day,period,name});
        }
    }
    const rows = [];
    for (const [i,person] of eligible.entries()) {
      const entry = writing ? request.entries[i] : person;
      if (!entry || entry.name!==person.name) return {error:'exam_invalid'};
      const {status='未測', time=null, note='', makeup=''} = entry;
      if (!EXAM_STATES.includes(status) ||
          (time!==null && (!Number.isSafeInteger(time)||time<=0||time>8640000)) ||
          (EXAM_SCORED.includes(status)&&time===null) || typeof note!=='string' || note.length>300 ||
          (status==='補測' ? !workstationValidDate_(makeup) || makeup<date : makeup!=='')) return {error:'exam_invalid'};
      const historical = stored[i]?.row;
      const details = confirmed ? JSON.parse(historical[14]) : [...latest.values()].filter(item=>item.name===person.name && deductions[item.status]);
      const issues = confirmed ? [] : [...pending.values()].filter(item=>item.name===person.name)
        .map(item=>({...item,status:latest.get(JSON.stringify([item.day,item.period,item.name]))?.status||'未登錄'}));
      const deduction = confirmed ? historical[11] : details.reduce((sum,item)=>sum+deductions[item.status],0);
      const score = confirmed ? historical[10] : EXAM_SCORED.includes(status) ? Math.max(0,100-Math.ceil(Math.max(0,time-target)/step)) : null;
      const total = score===null||score==='' ? null : Math.max(0,score-deduction);
      rows.push({name:person.name,group:person.group,status,time,note,makeup,score,deduction,total,details,issues});
    }
    if (!writing) return {date,event,start,end,target,step,revision,confirmed,rows,other,missing,rulesFrom};
    if (request.confirm && rows.some(row=>row.issues.length)) return {error:'exam_pending'};
    if (request.confirm && !rows.some(row=>EXAM_SCORED.includes(row.status))) return {error:'exam_invalid'};
    if (!sheet) {
      const destination = SpreadsheetApp.create('西松自由車隊｜術科成績');
      sheet = destination.getSheets()[0].setName('成績紀錄');
      sheet.getRange(1,1,1,EXAM_COLUMNS.length).setValues([EXAM_COLUMNS]);
      sheet.setFrozenRows(1);
      props.setProperty('WORKSTATION_EXAM_BOOK_ID',destination.getId());
    }
    const line = stored[0]?.line || sheet.getLastRow()+1;
    if (stored.some((entry,i)=>entry.line!==line+i)) return {error:'exam_stale'};
    const next = Utilities.getUuid();
    const at = new Date().toISOString();
    sheet.getRange(line,1,rows.length,EXAM_COLUMNS.length).setValues(rows.map(row=>[
      "'"+date,event,"'"+start,"'"+end,target,step,row.name,row.group,row.status,row.time??'',
      row.score??'',row.deduction,row.total??'',row.note?"'"+row.note:'',JSON.stringify(row.details),
      request.confirm?'已確認':'草稿',next,at,row.makeup?"'"+row.makeup:''
    ]));
    return {revision:next,confirmed:Boolean(request.confirm),rows};
  });
}

// 隊員只讀取「已確認」場次中自己姓名的成績；草稿、他人成績與教練備註都不回傳。
function workstationStudentProgress_(profile, props) {
  const result = workstationExamSelf_(profile, props);
  if (result.error) return result;
  try { result.attendance = workstationAttendanceSelf_(profile, props); }
  catch (_) { result.attendanceError = true; }
  return result;
}

function workstationAttendanceSelf_(profile, props) {
  const name = String(profile.name || '').trim();
  if (!name) throw new Error('Missing student identity');
  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  const year = Number(today.slice(0,4)), month = Number(today.slice(5,7));
  const start = month >= 9 ? year+'-09-01' : month === 1 ? (year-1)+'-09-01' : year+'-02-01';
  const termEnd = month >= 9 ? (year+1)+'-01-31' : month === 1 ? year+'-01-31' : year+'-08-31';
  const monday = new Date(today+'T00:00:00Z');
  monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
  const weekStart = monday.toISOString().slice(0,10);
  monday.setUTCDate(monday.getUTCDate()+6);
  const weekEnd = monday.toISOString().slice(0,10);
  const book = SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
  const log = workstationSheet_(book,'學生差勤',['日期','時段','姓名','差勤','登錄時間']);
  const latest = new Map();
  for (const [day,period,student,status] of log.getDataRange().getDisplayValues().slice(1)) {
    if (String(student).trim() !== name || !workstationValidDate_(day) || day<start || day>today ||
        !WORKSTATION_SESSIONS.includes(period) || !WORKSTATION_ATTENDANCE.includes(status)) continue;
    latest.set(JSON.stringify([day,period]), {date:day,period,status:status||'未登錄'});
  }
  // Coach-approved leave takes precedence over an uninformed absence entry.
  const requests = new Map(), leave = book.getSheetByName('隊員差勤申請');
  if (leave) for (const [,student,day,period,type,reason,state] of leave.getDataRange().getDisplayValues().slice(1)) {
    if (String(student).trim() !== name || type!=='請假' || !workstationValidDate_(day) ||
        day<start || day>today || !WORKSTATION_SESSIONS.includes(period)) continue;
    requests.set(JSON.stringify([day,period]), {date:day,period,state,reason});
  }
  for (const [key,request] of requests) if (request.state==='已確認')
    latest.set(key,{date:request.date,period:request.period,status:'請假',reason:request.reason});
  const penalties={'缺課':2,'遲到':1,'早退':1,'遲到及早退':2};
  const rows=[...latest.values()].sort((a,b)=>a.date.localeCompare(b.date)||WORKSTATION_SESSIONS.indexOf(a.period)-WORKSTATION_SESSIONS.indexOf(b.period))
    .map(row=>({...row,deduction:penalties[row.status]||0,pending:requests.get(JSON.stringify([row.date,row.period]))?.state==='待確認'}));
  const count = list => {
    const counts={'到課':0,'缺課':0,'遲到':0,'早退':0,'遲到及早退':0,'請假':0,'未登錄':0};
    for (const row of list) counts[row.status]=(counts[row.status]||0)+1;
    return {counts,deduction:list.reduce((sum,row)=>sum+row.deduction,0),recordCount:list.length};
  };
  const weekly=rows.filter(row=>row.date>=weekStart && row.date<=weekEnd);
  const pending=[...requests.values()].filter(row=>row.state==='待確認').map(({date,period})=>({date,period}));
  return {start,end:today,termEnd,asOf:today,weekStart,weekEnd,rows,summary:count(rows),weekly:count(weekly),pending};
}

function workstationExamSelf_(profile, props) {
  const name = String(profile.name || '').trim();
  if (!name) return {error:'exam_identity'};
  const id = props.getProperty('WORKSTATION_EXAM_BOOK_ID');
  if (!id) return {results:[]};
  const sheet = SpreadsheetApp.openById(id).getSheetByName('成績紀錄');
  if (!sheet) return {results:[]};
  const parse = value => { try { const list = JSON.parse(value || '[]'); return Array.isArray(list) ? list : []; } catch (_) { return []; } };
  const number = value => value === '' || value === null || value === undefined ? null : Number(value);
  const results = sheet.getDataRange().getValues().slice(1)
    .filter(row => String(row[6]).trim() === name && row[15] === '已確認')
    .map(row => ({
      date:String(row[0]), event:row[1], start:String(row[2]), end:String(row[3]),
      target:number(row[4]), step:number(row[5]), group:row[7], status:row[8], time:number(row[9]),
      score:number(row[10]), deduction:number(row[11]) || 0, total:number(row[12]), makeup:String(row[18] || ''),
      details:parse(row[14]).filter(item => item && item.name === name)
        .map(item => ({day:item.day, period:item.period, status:item.status}))
    }))
    .sort((a,b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  return {results};
}

// ---- 每日警訊（教練、助理教練） ----
// 訓練系統每天早上檢查選手的恢復與疲勞指標，只有需要立即留意的狀況才送來；存在私人週報試算表。
const ALERT_SHEET = '每日警訊';
const ALERT_HEADERS = ['日期','選手ID','姓名','等級','原因','處理狀態','處理者','處理時間'];
const ALERT_KEEP_DAYS = 30;

function alertsIngest_(request, props) {
  if (!workstationSigned_(request, props, 'alerts.')) return {error:'forbidden'};
  let batch;
  try { batch = JSON.parse(request.payload); } catch (_) { return {error:'alerts_invalid'}; }
  const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!batch || !validDay(batch.date) || !Array.isArray(batch.alerts) || batch.alerts.length > 300) return {error:'alerts_invalid'};
  const alerts = batch.alerts.filter(item => item && /^i[0-9]{1,20}$/.test(item.athleteId) &&
    ['high','medium'].includes(item.level) && typeof item.reason === 'string')
    .map(item => [batch.date, item.athleteId, String(item.name || '').slice(0,40), item.level, item.reason.slice(0,120), '未處理', '', '']);
  return workstationLocked_(() => {
    const bookId = props.getProperty(WEEKLY_REPORT_STORE);
    const store = bookId ? SpreadsheetApp.openById(bookId) : weeklyStore_(props);
    if (!store.getSheetByName(ALERT_SHEET))
      store.insertSheet(ALERT_SHEET).getRange(1, 1, 1, ALERT_HEADERS.length).setValues([ALERT_HEADERS]);
    const sheet = workstationSheet_(store, ALERT_SHEET, ALERT_HEADERS);
    const names = alertNames_(store, props);
    const cutoff = Utilities.formatDate(new Date(Date.now() - ALERT_KEEP_DAYS * 86400000), 'Asia/Taipei', 'yyyy-MM-dd');
    const old = weeklySheetRows_(sheet).filter(row => row[0]);
    // 同一天重跑時保留已處理的紀錄，其餘以最新檢查結果取代。
    // 已處理的同一則警訊（同選手、同原因）7 天內不再要求重複處理，例如「授權中斷」。
    const handledFrom = Utilities.formatDate(new Date(new Date(batch.date + 'T00:00:00+08:00').getTime() - 6 * 86400000), 'Asia/Taipei', 'yyyy-MM-dd');
    const handled = old.filter(row => row[0] >= handledFrom && row[0] <= batch.date && row[5] === '已處理');
    const kept = old.filter(row => row[0] !== batch.date && row[0] >= cutoff);
    const fresh = alerts.map(row => {
      const done = handled.find(item => item[1] === row[1] && item[4] === row[4]);
      row[2] = names[row[1]] || row[2];
      return done ? [row[0], ...done.slice(1)] : row;
    });
    const rows = [...kept, ...fresh].sort((a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    const blank = ALERT_HEADERS.map(() => '');
    const total = Math.max(rows.length, old.length);
    for (let i = 0; i < total; i++) weeklyWriteRow_(sheet, i + 2, i < rows.length ? rows[i].map(String) : blank);
    return {date:batch.date, alerts:fresh.length};
  });
}

function alertNames_(store, props) {
  const names = {};
  for (const person of weeklyDirectory_(props)) if (person.athleteId) names[person.athleteId] = person.name;
  const bindings = store.getSheetByName('帳號綁定');
  if (bindings) for (const row of weeklySheetRows_(bindings)) if (row[1] && row[3] && !names[row[1]]) names[row[1]] = row[3];
  return names;
}

function alertsCoach_(request, props, email) {
  const bookId = props.getProperty(WEEKLY_REPORT_STORE);
  if (!bookId) return {alerts:[]};
  const store = SpreadsheetApp.openById(bookId);
  const sheet = store.getSheetByName(ALERT_SHEET);
  if (!sheet) return {alerts:[]};
  if (request.action === 'alerts.resolve') {
    const done = request.done !== false;
    return workstationLocked_(() => {
      const rows = weeklySheetRows_(sheet);
      const index = rows.findIndex(row => row[0] === request.date && row[1] === request.athleteId && row[4] === request.reason);
      if (index < 0) return {error:'alerts_stale'};
      const row = rows[index].slice(0, 5).concat([done ? '已處理' : '未處理', done ? email : '',
        done ? Utilities.formatDate(new Date(), 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm") : '']);
      weeklyWriteRow_(sheet, index + 2, row);
      return {saved:1};
    });
  }
  const since = Utilities.formatDate(new Date(Date.now() - 7 * 86400000), 'Asia/Taipei', 'yyyy-MM-dd');
  // 同一位選手、同一個原因連續多天出現時只列最新一筆，並標示出現天數。
  const latestByKey = new Map();
  for (const row of weeklySheetRows_(sheet).filter(row => row[0] && row[0] >= since)) {
    const key = row[1] + '\u0000' + row[4];
    const seen = latestByKey.get(key);
    latestByKey.set(key, {row: !seen || row[0] >= seen.row[0] ? row : seen.row, days:(seen?.days || 0) + 1});
  }
  const alerts = [...latestByKey.values()]
    .map(({row, days}) => ({date:row[0], athleteId:row[1], name:row[2], level:row[3], reason:row[4], status:row[5], by:row[6], at:row[7], days}))
    .sort((a,b) => (a.status === '已處理') - (b.status === '已處理') || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) ||
      (a.level === 'high' ? 0 : 1) - (b.level === 'high' ? 0 : 1));
  return {alerts, latest:alerts.reduce((max, item) => item.date > max ? item.date : max, '')};
}

function parentChildren_(email, props) {
 const book=SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
 const accounts=JSON.parse(props.getProperty('WORKSTATION_ROLES')||'{}');
 const account=Object.prototype.hasOwnProperty.call(accounts,email)?accounts[email]:null;
 const role=typeof account==='string'?account:account?.role;
 if(role==='coach'||role==='assistant'){
  const roster=workstationSheet_(book,'隊費固定名單',['姓名','年級']);
  return [...new Set(roster.getDataRange().getDisplayValues().slice(1).map(row=>row[0].trim()).filter(Boolean))];
 }
 const sheet=book.getSheetByName('家長帳號對照');
 if(!sheet)return [];
 return [...new Set(sheet.getDataRange().getDisplayValues().slice(1)
  .filter(row=>row[0].trim().toLowerCase()===email&&row[2]==='啟用')
  .map(row=>row[1].trim()).filter(Boolean))];
}
function parentAttendance_(request, props, cache) {
 if(request.action==='parent.login'){
  let email;
  if(typeof request.code==='string'){
   // The existing workstation callback forwards only a matching parent PKCE flow.
   email=workstationExchange_(request,props);
  }else{
   if(typeof request.credential!=='string'||!request.credential||request.credential.length>12000)return {error:'invalid_request'};
   const response=UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token='+encodeURIComponent(request.credential),{muteHttpExceptions:true});
   if(response.getResponseCode()!==200)return {error:'forbidden'};
   const user=JSON.parse(response.getContentText());
   if(user.aud!==props.getProperty('GOOGLE_CLIENT_ID')||!['accounts.google.com','https://accounts.google.com'].includes(user.iss)||
      ![true,'true'].includes(user.email_verified)||Number(user.exp)*1000<=Date.now()||typeof user.email!=='string')return {error:'forbidden'};
   email=user.email.toLowerCase();
  }
  const children=parentChildren_(email,props);
  if(!children.length)return {error:'parent_unmapped'};
  const session=Utilities.getUuid()+Utilities.getUuid();
  cache.put('parent:'+session,email,1800);
  return {session,children,email,expiresIn:1800};
 }
 const key=typeof request.session==='string'&&/^[a-f0-9-]{72}$/.test(request.session)?'parent:'+request.session:null;
 const email=key?cache.get(key):null;
 if(!email)return {error:'sign_in_required'};
 if(request.action==='parent.logout'){cache.remove(key);return {ok:true};}
 const children=parentChildren_(email,props);
 if(!children.length)return {error:'parent_unmapped'};
 const today=Utilities.formatDate(new Date(),'Asia/Taipei','yyyy-MM-dd');
 const start=new Date(today+'T00:00:00Z');
 start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
 const weekStart=start.toISOString().slice(0,10);
 start.setUTCDate(start.getUTCDate()+6);
 const weekEnd=start.toISOString().slice(0,10);
 const book=SpreadsheetApp.openById(props.getProperty('WORKSTATION_BOOK_ID'));
 if(request.action==='parent.portal')return parentPortal_(book,props);
 const latest=new Map();
 const log=book.getSheetByName('學生差勤');
 for(const [date,period,name,status] of log?log.getDataRange().getDisplayValues().slice(1):[]){
  if(children.includes(name)&&date>=weekStart&&date<=weekEnd&&WORKSTATION_ATTENDANCE.includes(status))
   latest.set(JSON.stringify([name,date,period]),{date,period,name,status:status||'未登錄'});
 }
 const reasons=new Map(),leave=book.getSheetByName('隊員差勤申請');
 for(const row of leave?leave.getDataRange().getDisplayValues().slice(1):[]){
  if(children.includes(row[1])&&row[2]>=weekStart&&row[2]<=weekEnd&&row[4]==='請假'&&row[6]==='已確認')
   reasons.set(JSON.stringify([row[1],row[2],row[3]]),row[5]);
 }
 const penalties={'缺課':2,'遲到':1,'早退':1,'遲到及早退':2};
 const trainingSheet=book.getSheetByName('家長課表公告');
 const training=trainingSheet && trainingSheet.getLastRow()>1
  ? trainingSheet.getRange(2,1,trainingSheet.getLastRow()-1,7).getDisplayValues()
    .filter(([from,to,,group,day])=>from===weekStart&&to===weekEnd&&group&&day>=from&&day<=to)
    .map(row=>row.slice(3))
  : [];
 return {weekStart,weekEnd,training,children:children.map(name=>{
  const rows=[...latest.values()].filter(r=>r.name===name).sort((a,b)=>a.date.localeCompare(b.date)||a.period.localeCompare(b.period))
   .map(r=>({date:r.date,period:r.period,status:r.status,reason:r.status==='請假'?(reasons.get(JSON.stringify([name,r.date,r.period]))||'未填寫'):'',deduction:penalties[r.status]||0}));
  let exams=[],examError=false;
  try{exams=workstationExamSelf_({name},props).results||[];}catch(_){examError=true;}
  return {name,rows,deduction:rows.reduce((sum,r)=>sum+r.deduction,0),exams,examError};
 })};
}

// 家長頁內部內容（隊費說明等）放在私人 Apps Script 專案的 ParentPortal.html，不可放進公開 repo。
// 這裡只回傳全隊共用內容；孩子的差勤與成績仍由 parent.attendance 依登入帳號篩選。
function parentPortal_(book,props) {
 let html;
 try{html=HtmlService.createHtmlOutputFromFile('ParentPortal').getContent();}
 catch(_){return {error:'portal_not_configured'};}
 let reports=null;
 try{
  reports=parentReports_(book);
  if(!reports.length){
   const seeded=workstationLocked_(()=>publishWorkstationReports_(props));
   reports=Array.isArray(seeded)?parentReports_(book):null;
  }
 }catch(_){reports=null;}
 return {html,reports};
}
