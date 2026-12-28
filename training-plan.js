// 全中運訓練規劃只由後端在驗證登入與層級後傳回，前端不存放內容。
(() => {
 const get = id => document.getElementById(id);
 const dialog = get('trainingPlanDialog'), frame = get('trainingPlanFrame');
 const button = get('openTrainingPlan'), status = get('trainingPlanStatus');
 const role = () => window.workstationRole;
 let sequence = 0;
 function clear() {
  sequence++;
  frame.removeAttribute('srcdoc');
  frame.hidden = true;
  status.textContent = '';
 }
 button.onclick = async () => {
  clear();
  const turn = sequence;
  status.textContent = '正在讀取訓練規劃…';
  dialog.showModal();
  try {
   const {html} = await role().request('plan.read');
   if (turn !== sequence || !dialog.open) return;
   if (typeof html !== 'string' || !html) throw new Error('訓練規劃尚未設定。');
   // 沒有這個 base，章節連結會把工作站本身載入視窗。
   frame.srcdoc = html.replace('<head>', '<head><base href="about:srcdoc">');
   frame.hidden = false;
   status.textContent = '';
  } catch (error) {
   if (turn === sequence) status.textContent = error.message;
  }
 };
 get('closeTrainingPlan').onclick = () => dialog.close();
 dialog.addEventListener('close', clear);
 document.addEventListener('workstation-role-changed', () => {
  button.hidden = !role()?.can('plan.read');
  if (button.hidden) {
   if (dialog.open) dialog.close();
   clear();
  }
 });
})();
