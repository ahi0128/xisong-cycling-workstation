// 全中運訓練規劃只由後端在驗證登入與層級後傳回，前端不存放內容。
(() => {
 const get = id => document.getElementById(id);
 const dialog = get('trainingPlanDialog'), frame = get('trainingPlanFrame');
 const button = get('openTrainingPlan'), status = get('trainingPlanStatus');
 const role = () => window.workstationRole;
 const intentKey = 'xisong-open-plan';
 let sequence = 0;
 function clear() {
  sequence++;
  frame.removeAttribute('srcdoc');
  frame.hidden = true;
  status.textContent = '';
 }
 function needLogin(message) {
  sessionStorage.setItem(intentKey, '1');
  feedback(message, 'ledgerSource', 'error');
  get('roleLogin').focus();
 }
 // 從訓練模式或選單開啟，都沿用目前的登入狀態，不重新載入工作站。
 async function openPlan() {
  if (!role()?.active()) {
   needLogin('請先登入工作站，登入後會自動開啟全中運訓練規劃。');
   return;
  }
  clear();
  const turn = sequence;
  status.textContent = '正在讀取訓練規劃…';
  if (!dialog.open) dialog.showModal();
  if (!role().can('plan.read')) {
   status.textContent = '全中運訓練規劃只開放給教練與學生幹部，這個帳號沒有權限。';
   return;
  }
  try {
   const {html} = await role().request('plan.read');
   if (turn !== sequence || !dialog.open) return;
   if (typeof html !== 'string' || !html) throw new Error('訓練規劃尚未設定。');
   // 沒有這個 base，章節連結會把工作站本身載入視窗。
   frame.srcdoc = html.replace('<head>', '<head><base href="about:srcdoc">');
   frame.hidden = false;
   status.textContent = '';
  } catch (error) {
   if (!role()?.active()) needLogin('登入已失效，請重新登入，登入後會自動開啟全中運訓練規劃。');
   else if (turn === sequence) status.textContent = error.message;
  }
 }
 button.onclick = openPlan;
 get('closeTrainingPlan').onclick = () => dialog.close();
 dialog.addEventListener('close', clear);
 document.addEventListener('workstation-role-changed', () => {
  button.hidden = !role()?.can('plan.read');
  if (button.hidden) {
   if (dialog.open) dialog.close();
   clear();
  }
  if (role()?.active() && sessionStorage.getItem(intentKey)) {
   sessionStorage.removeItem(intentKey);
   void openPlan();
  }
 });
 window.addEventListener('message', event => {
  const mode = get('trainingModeFrame');
  if (event.origin !== location.origin || event.source !== mode.contentWindow || event.data !== 'open-training-plan') return;
  get('trainingModeDialog').close();
  mode.removeAttribute('src');
  void openPlan();
 });
 if (location.hash === '#training-plan') {
  history.replaceState(null, '', location.pathname + location.search);
  needLogin('請先登入工作站，登入後會自動開啟全中運訓練規劃。');
 }
})();
