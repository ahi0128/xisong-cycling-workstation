// Set window.workstationRoleConfig to {clientId, endpoint} before loading this script.
(() => {
 // Parent sign-in uses this registered callback, then returns to the parent portal.
 // A parent authorization code is never exchanged through the workstation login.
 const parentFlowKey='xisong-parent-signin';
 const parentCallback=new URLSearchParams(location.search);
 if(parentCallback.has('code')||parentCallback.has('error')){
  let parentFlow=null;
  try{parentFlow=JSON.parse(sessionStorage.getItem(parentFlowKey)||'null');}catch{}
  if(parentFlow&&typeof parentFlow.state==='string'&&parentCallback.get('state')===parentFlow.state&&
     Number.isFinite(parentFlow.created)&&Date.now()-parentFlow.created>=0&&Date.now()-parentFlow.created<600000){
   const destination=new URL('https://ahi0128.github.io/xisong-cycling-parent/');
   for(const key of ['code','state','error','error_description'])if(parentCallback.has(key))destination.searchParams.set(key,parentCallback.get(key));
   destination.hash='attendance-info';
   const message=document.getElementById('ledgerSource');if(message)message.textContent='正在返回家長查詢頁…';
   location.replace(destination.href);
   return;
  }
 }
 const config = {clientId:"724575578653-0h3khvta20slmhrcp3dj5mn8g973k543.apps.googleusercontent.com",endpoint:"https://script.google.com/macros/s/AKfycbyo3sYe-g2pTz5I7TBYchMLA0dsAxuM2bKeaOIAkhQ30AOLEjHQFkcFavihKR9RF6cBug/exec"};
 if (!config?.clientId || !config?.endpoint) { $('loadCloud').hidden=false; return; }
 const endpoint = new URL(config.endpoint);
 if (endpoint.origin !== 'https://script.google.com' || !endpoint.pathname.endsWith('/exec')) return;
 const redirect = location.origin + location.pathname;
 const storageKey = 'xisong-role-signin';
 let session, coachRole=false, allowedActions=[];
 const publicViews=['team','domestic','international'];
 const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
 async function request(action, fields = {}) {
  const response = await fetch(endpoint.href, {
   method:'POST', credentials:'omit', redirect:'follow',
   headers:{'Content-Type':'text/plain;charset=UTF-8'},
   body:JSON.stringify({action,session,...fields})
  });
  if (!response.ok) throw new Error('無法連線至工作站權限服務。');
  const result = await response.json();
  if (result.error) {
   if (result.error==='sign_in_required') {
    session=undefined;
    coachRole=false;
    allowedActions=[];
    cloudLedger=undefined;
    render();
    document.dispatchEvent(new Event('workstation-role-changed'));
    for(const id of ['home','attendance','equipment','ledger','dues','contacts','financeReview','openBrief','openTrainingPlan','openExamSelf','openAlerts','openFinanceReview','loadCloud','openWeeklyReport','openWeeklyCoach','weeklyQueuePanel']) $(id).hidden=true;
    for(const button of document.querySelectorAll('#workstationNav [data-view]'))button.hidden=!publicViews.includes(button.dataset.view);
    $('racePublishSettings').hidden=true;
    for(const id of ['briefDialog','equipmentEditDialog','weeklyReportDialog','weeklyCoachDialog','alertsDialog','examSelfDialog']){
     const dialog=$(id);
     if(dialog?.open)dialog.close();
    }
    if(!publicViews.includes(activeView))void switchView('team');
    $('roleLogin').hidden=false;
   }
   throw new Error({
    forbidden:'此 Google 帳號沒有這項工作站權限。',
    sign_in_required:'登入已失效，請重新登入。',
    equipment_on_loan:'這項器材仍有未歸還的借用，請先登記歸還。',
    equipment_conflict:'紀錄已被更新，請關閉視窗並重新整理後再編輯。',
    equipment_quantity:'數量與庫存、已借出或已歸還數量不符。',
    equipment_due:'預計歸還日不能早於借出日。',
    leave_identity:'帳號尚未對應隊員名冊，請聯繫教練。',
    leave_duplicate:'同一天同一時段已有申請。',
    leave_stale:'申請已處理或已撤回，請重新整理。',
    leave_attendance_conflict:'正式差勤已有紀錄，請先核對。',
    invalid_period:'請確認日期、時段和申請類型。',
    weekly_recipient:'請確認 Google 帳號是否唯一登錄於車隊通訊錄。',
    weekly_stale:'草稿、帳號或發布狀態已有更新，請重新核對名單。',
    weekly_invalid:'請確認週報草稿和通訊錄姓名相符，並核對日期及欄位。',
    weekly_binding_conflict:'此帳號或 Intervals 選手 ID 已有其他綁定，請先核對。',
    exam_invalid:'請核對測驗場次、名單、原始計時與評分期間。',
    exam_stale:'場次已確認或被更新，請重新開啟場次。',
    exam_pending:'評分期間仍有請假待審，請先處理並更新差勤。',
    exam_groups_missing:'尚未建立「術科分組」工作表，請教練先在 Apps Script 執行 setupExamGroupsSheet。',
    exam_groups_invalid:'「術科分組」有重複姓名或無效組別，請核對工作表。',
    alerts_stale:'這則警訊已更新，請重新開啟清單。',
    alerts_invalid:'警訊資料格式不正確。',
    exam_identity:'帳號尚未對應隊員姓名，請聯繫教練。',
    busy:'資料正在儲存，請稍後重試。'
   }[result.error]||'無法完成這項操作，請重新核對資料。');
  }
  return result;
 }
 async function start() {
  if(window.xisongLineBrowser){feedback('請複製上方網址，改用 Safari 或 Chrome 登入。','ledgerSource','error');return;}
  const verifier = random();
  const state = random();
  sessionStorage.setItem(storageKey,JSON.stringify({state,verifier,created:Date.now()}));
  const challenge = encode(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
   client_id:config.clientId,redirect_uri:redirect,response_type:'code',scope:'openid email',
   state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'
  });
  location.assign(url.href);
 }
 const control = $('roleLogin');
 control.hidden=false;
 control.onclick=()=>start().catch(error=>feedback(error.message,'ledgerSource','error'));
 async function restore() {
  if(window.xisongLineBrowser){feedback('LINE 內無法正常登入，請改用 Safari 或 Chrome。','ledgerSource','error');return;}
  const params = new URLSearchParams(location.search);
  if (!params.has('code') && !params.has('error')) return;
  const saved = sessionStorage.getItem(storageKey);
  sessionStorage.removeItem(storageKey);
  for (const key of ['code','state','error','error_description','scope','authuser','prompt','iss']) params.delete(key);
  const search = params.toString();
  history.replaceState(null,'',redirect+(search?'?'+search:'')+location.hash);
  const previous = JSON.parse(saved || 'null');
  const callback = new URLSearchParams(restoreQuery);
  if (!previous || callback.get('state')!==previous.state || Date.now()-previous.created>600000)
   throw new Error('登入驗證已失效，請重新登入。');
  if (!callback.get('code')) throw new Error('Google 登入未完成。');
  const result = await request('login',{code:callback.get('code'),verifier:previous.verifier});
  const profile = result.profile;
  if (!profile || (!profile.actions.length && profile.role!=='treasurer')) throw new Error('此帳號的工作站功能尚未開通。');
  session=result.session;
  allowedActions=profile.actions;
  document.dispatchEvent(new Event('workstation-role-changed'));
  control.hidden=true;
  const views = ['attendance','equipment','dues'].filter(view=>profile.actions.includes(view+'.read'));
  const isCoach = profile.level === 3;
  // 總務等非教練角色只能檢視隊費繳納，隱藏修改按鈕（實際寫入仍需教練的帳簿權限）。
  $('dues').classList.toggle('readonly', !isCoach);
  coachRole=isCoach;
  $('openFinanceReview').hidden=!(isCoach||profile.role==='treasurer');
  for(const button of document.querySelectorAll('#workstationNav [data-view]')) {
   button.hidden=button.dataset.view==='exams' ? !allowedActions.includes('exam.read') : !isCoach && !views.includes(button.dataset.view) && !publicViews.includes(button.dataset.view);
  }
  $('loadCloud').hidden=!isCoach;
  if(isCoach) $('loadCloud').textContent=allowedActions.includes('ledger.read')?'重新整理正式帳簿':'連線正式帳簿';
  $('openBrief').hidden=!profile.actions.includes('brief.read');
  $('workstationNav').hidden=false;
  feedback('第 '+profile.level+' 層｜已登入工作站。','ledgerSource','success');
  if(isCoach) await switchView('home');
  else if(views.length) await switchView(views[0]);
  if(profile.actions.includes('brief.read')) {
   const canPost=profile.actions.includes('brief.write');
   $('briefForm').hidden=!canPost;
   if(canPost){
    const roles={coach:'教練',assistant:'助理教練',captain:'隊長',deputy:'副隊長'};
    $('briefRole').value=roles[profile.role];
    $('briefRole').disabled=true;
    const author=$('briefForm').elements.namedItem('author');
    author.value=profile.name||roles[profile.role];
    author.readOnly=true;
   }
   await openBrief(true);
  }
 }
 const restoreQuery = location.search;
 window.workstationRole = {active:()=>Boolean(session), isCoach:()=>coachRole, can:action=>allowedActions.includes(action), request};
 window.workstationAttendance = {
  active:()=>Boolean(session),
  read:(date,period)=>request('attendance.read',{date,period}),
  write:(date,period,entries)=>request('attendance.write',{date,period,entries})
 };
 restore().catch(error=>feedback(error.message,'ledgerSource','error'));
})();
