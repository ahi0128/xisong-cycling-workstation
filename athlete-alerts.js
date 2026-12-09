// 選手警訊（教練、助理教練）：訓練系統每天早上檢查，只列需要立即留意的選手。
(() => {
 const $ = id => document.getElementById(id);
 const button = $('openAlerts'), dialog = $('alertsDialog'), status = $('alertsStatus'), list = $('alertsList');
 const LEVEL = {high:['優先','#9C0006','#FBE8EA'], medium:['留意','#7a4b00','#FFF4DE']};
 let version = 0;
 const el = (tag, text, css) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (css) node.style.cssText = css; return node; };

 function label(count) {
  button.textContent = count ? '選手警訊（' + count + '）' : '選手警訊';
  button.style.cssText = count ? 'background:#9C0006;color:#fff;border-color:#9C0006;font-weight:700' : '';
 }

 async function load(render) {
  const current = ++version;
  try {
   const result = await window.workstationRole.request('alerts.read');
   if (current !== version) return;
   const alerts = result.alerts || [];
   label(alerts.filter(item => item.status !== '已處理').length);
   if (render) draw(alerts, result.latest);
  } catch (error) {
   if (render && current === version) status.textContent = error.message;
  }
 }

 function draw(alerts, latest) {
  list.replaceChildren();
  const open = alerts.filter(item => item.status !== '已處理').length;
  status.textContent = alerts.length
   ? '近 7 天共 ' + alerts.length + ' 則，未處理 ' + open + ' 則。最新檢查：' + (latest || '—') + '（每天早上自動檢查）'
   : '近 7 天沒有需要立即留意的選手。系統每天早上自動檢查一次。';
  for (const item of alerts) {
   const [name, color, bg] = LEVEL[item.level] || LEVEL.medium;
   const done = item.status === '已處理';
   const card = el('div', undefined, 'border:1px solid #d4dfed;border-radius:10px;padding:.6rem .75rem;margin:.5rem 0;' + (done ? 'opacity:.55' : ''));
   const top = el('div', undefined, 'display:flex;gap:.5rem;align-items:center;flex-wrap:wrap');
   top.append(el('span', name, `background:${bg};color:${color};font-weight:700;border-radius:999px;padding:0 .6rem`),
    el('strong', item.name || item.athleteId), el('span', item.date + (item.days > 1 ? '（近 7 天出現 ' + item.days + ' 天）' : ''), 'color:#5B6B7B;font-size:.85rem'));
   const reason = el('p', item.reason, 'margin:.35rem 0');
   const check = el('label', undefined, 'font-size:.9rem');
   const box = el('input'); box.type = 'checkbox'; box.checked = done;
   box.setAttribute('aria-label', '標記已處理：' + (item.name || '') + ' ' + item.reason);
   box.onchange = async () => {
    box.disabled = true;
    try {
     await window.workstationRole.request('alerts.resolve', {date:item.date, athleteId:item.athleteId, reason:item.reason, done:box.checked});
     await load(true);
    } catch (error) { status.textContent = error.message; box.checked = !box.checked; box.disabled = false; }
   };
   check.append(box, document.createTextNode(' 已處理' + (done && item.at ? '（' + item.at.replace('T', ' ') + '）' : '')));
   card.append(top, reason, check);
   list.append(card);
  }
  const hint = el('p', '「優先」：HRV 偏低且靜息心率偏高連續兩天以上，或 TSB 低於警戒線，建議當天和選手確認狀況、必要時調整課表。「留意」：只出現一天的恢復異常，可先觀察。', 'font-size:.85rem;color:#41546a;background:#F3F7FB;border-radius:8px;padding:.5rem .6rem');
  list.append(hint);
 }

 button.onclick = () => { list.replaceChildren(); status.textContent = '讀取中…'; dialog.showModal(); load(true); };
 dialog.addEventListener('close', () => { version += 1; });
 document.addEventListener('workstation-role-changed', () => {
  const allowed = Boolean(window.workstationRole?.can('alerts.read'));
  button.hidden = !allowed;
  if (allowed) load(false); else if (dialog.open) dialog.close();
 });
})();
