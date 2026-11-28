(() => {
 const get = id => document.getElementById(id);
 const role = () => window.workstationRole;
 const learner = get('weeklyReportDialog');
 const coach = get('weeklyCoachDialog');
 const status = get('weeklyReportStatus');
 const content = get('weeklyReportContent');
 const picker = get('weeklyWeek');
 const form = get('weeklyPublishForm');
 const publish = get('weeklyPublish');
 const disable = get('weeklyDisable');
 const coachStatus = get('weeklyCoachStatus');
 let readVersion = 0;
 let fileVersion = 0;
 let reports = [];
 let draft;
 let saving = false;
 const text = (tag, value) => {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
 };
 const value = (number, unit = '') =>
  Number.isFinite(number) ? Number(number.toFixed(2)) + unit : '—';
 const dayCount = (count, expected) => Number.isFinite(count) ? count + '/' + expected + ' 天' : '—';
 const ratio = (actual, planned) =>
  Number.isFinite(actual) && planned > 0 ? Math.round(actual / planned * 100) + '%' : '—';
 function table(title, columns, rows) {
  content.append(text('h3', title));
  const wrapper = document.createElement('div');
  wrapper.className = 'weekly-table';
  const grid = document.createElement('table');
  const header = grid.createTHead().insertRow();
  for (const name of columns) {
   const cell = text('th', name);
   cell.scope = 'col';
   header.append(cell);
  }
  const body = grid.createTBody();
  for (const row of rows) {
   const line = body.insertRow();
   for (const item of row) line.append(text('td', item || '—'));
  }
  wrapper.append(grid);
  content.append(wrapper);
 }
 function render(report) {
  if (!report) return;
  content.replaceChildren();
  const m = report.metrics;
  const r = report.recovery;
  const days = Math.round((Date.parse(report.asOf) - Date.parse(report.weekStart)) / 86400000) + 1;
  content.append(text('p', '截至 ' + report.asOf + '｜備戰 ' + (report.discipline || '待確認') +
   (report.plan ? '｜計畫 ' + report.plan : '')));
  content.append(text('h3', '下週重點'));
  content.append(text('p', report.coachNote || '教練尚未填寫本週調整建議。'));
  const partial = m.restrictedActivities > 0;
  table('本週訓練', ['項目', '計畫', partial ? '配對／可讀小計' : '實際', '完成率'], [
   ['課表配對', value(m.plannedSessions), value(m.matchedSessions), ratio(m.matchedSessions, m.plannedSessions)],
   ['訓練時間', value(m.plannedHours, ' 小時'), value(m.readableHours, ' 小時'), partial ? '—' : ratio(m.readableHours, m.plannedHours)],
   ['訓練負荷', value(m.plannedLoad), value(m.readableLoad), partial ? '—' : ratio(m.readableLoad, m.plannedLoad)]
  ]);
  if (partial) content.append(text('p', '可讀取 ' + m.readableActivities + ' 筆活動，另有 ' +
   m.restrictedActivities + ' 筆內容受限。時數與負荷為可讀小計。'));
  if (Number.isFinite(m.distanceKm)) content.append(text('p',
   (partial ? '可讀距離 ' : '騎乘距離 ') + value(m.distanceKm, ' km')));
  if ([m.lowIntensity,m.midIntensity,m.highIntensity].some(Number.isFinite)) {
   content.append(text('p', '強度時間占比（依可用區間或單堂強度估算）｜低 ' +
    ratio(m.lowIntensity,1) + '｜中 ' + ratio(m.midIntensity,1) + '｜高 ' + ratio(m.highIntensity,1)));
  }
  table('本週恢復', ['指標', '本週平均', '前 28 天個人基準', '有效紀錄'], [
   ['HRV', value(r.hrv, ' ms'), value(r.hrvBaseline, ' ms'), dayCount(r.hrvDays, days)],
   ['靜息心率', value(r.restingHeartRate, ' bpm'), value(r.restingHeartRateBaseline, ' bpm'), dayCount(r.restingHeartRateDays, days)],
   ['睡眠', value(r.sleepHours, ' 小時'), value(r.sleepBaseline, ' 小時'), '—'],
   ['HRV 與靜息心率同日', '—', '—', dayCount(r.pairedDays, days)]
  ]);
  table('近四週訓練與恢復', ['週結束', '當週備戰', '時數', '負荷', 'CTL', 'ATL', 'TSB', '睡眠 h', 'HRV ms', '靜息 bpm'],
   report.trend.map(w => [w.weekEnd,w.discipline,value(w.hours),value(w.load),value(w.ctl),value(w.atl),
    value(w.tsb),value(w.sleepHours),value(w.hrv),value(w.restingHeartRate)]));
  if (report.sessions.length) {
   table('逐堂課表', ['日期', '課表／活動', '結果', '計畫→實際分鐘', '計畫→實際負荷'],
    report.sessions.map(s => [s.date,s.name,s.result,value(s.plannedMinutes) + ' → ' + value(s.actualMinutes),
     value(s.plannedLoad) + ' → ' + value(s.actualLoad)]));
  } else {
   content.append(text('p', '本週無逐堂課表紀錄。'));
  }
 }
 function clearLearner() {
  readVersion += 1;
  reports = [];
  picker.replaceChildren();
  get('weeklyWeekLabel').hidden = true;
  content.replaceChildren();
  status.textContent = '';
 }
 get('openWeeklyReport').onclick = async () => {
  clearLearner();
  const version = readVersion;
  learner.showModal();
  status.textContent = '正在讀取週報…';
  try {
   const result = await role().request('weekly.self');
   if (version !== readVersion || !learner.open) return;
   reports = result.reports;
   if (!reports.length) {
    status.textContent = '目前沒有可查閱的個人週報。請教練確認帳號與發布狀態。';
    return;
   }
   status.textContent = result.name;
   for (const report of reports) {
    const option = text('option', report.weekStart + ' 至 ' + report.weekEnd);
    option.value = report.weekEnd;
    picker.append(option);
   }
   get('weeklyWeekLabel').hidden = false;
   render(reports[0]);
  } catch (error) {
   if (version === readVersion) status.textContent = error.message;
  }
 };
 picker.onchange = () => render(reports.find(report => report.weekEnd === picker.value));
 learner.addEventListener('close', clearLearner);

 function clearCoach() {
  fileVersion += 1;
  draft = undefined;
  form.reset();
  publish.disabled = true;
  get('weeklyDraftLabel').textContent = '';
  coachStatus.textContent = '';
 }
 get('openWeeklyCoach').onclick = () => {
  clearCoach();
  coach.showModal();
 };
 coach.addEventListener('close', clearCoach);
 get('weeklyDraft').onchange = async event => {
  const version = ++fileVersion;
  draft = undefined;
  publish.disabled = true;
  get('weeklyDraftLabel').textContent = '';
  coachStatus.textContent = '';
  const file = event.target.files[0];
  if (!file) return;
  try {
   if (file.size > 90000) throw new Error();
   const data = JSON.parse(await file.text());
   if (version !== fileVersion || !coach.open) return;
   if (data.schema !== 1 || typeof data.displayName !== 'string' ||
       !/^i[0-9]+$/.test(data.athleteId) || typeof data.weekEnd !== 'string') throw new Error();
   draft = data;
   get('weeklyDraftLabel').textContent = data.displayName + '｜' + data.athleteId + '｜週結束 ' + data.weekEnd;
   publish.disabled = saving;
  } catch {
   if (version === fileVersion) coachStatus.textContent = '請選擇系統匯出的個人週報 JSON 草稿。';
  }
 };
 async function save(action, fields, message) {
  const version = fileVersion;
  saving = true;
  publish.disabled = disable.disabled = true;
  coachStatus.textContent = '正在處理…';
  try {
   const response = await role().request(action, fields);
   if (coach.open && version === fileVersion) coachStatus.textContent = message(response);
  } catch (error) {
   if (coach.open && version === fileVersion) coachStatus.textContent = error.message;
  } finally {
   saving = false;
   publish.disabled = !draft;
   disable.disabled = false;
  }
 }
 form.onsubmit = async event => {
  event.preventDefault();
  if (!draft || saving) return;
  const recipient = get('weeklyRecipient').value.trim();
  if (!window.confirm('將 ' + draft.displayName + '（' + draft.weekEnd + '）的週報發布給 ' + recipient + '？')) return;
  await save('weekly.publish', {recipient,report:draft,
   confirmName:get('weeklyConfirmName').value,coachNote:get('weeklyCoachNote').value},
  result => '已發布給 ' + result.name + '｜週結束 ' + result.weekEnd);
 };
 disable.onclick = async () => {
  const input = get('weeklyRecipient');
  if (saving || !input.reportValidity() || !window.confirm('停用 ' + input.value.trim() + ' 的個人週報？')) return;
  await save('weekly.disable', {recipient:input.value.trim()}, result =>
   result.disabled ? '已停用該帳號的週報。' : '該帳號沒有週報綁定。');
 };

 document.addEventListener('workstation-role-changed', () => {
  get('openWeeklyReport').hidden = !role()?.can('weekly.self');
  get('openWeeklyCoach').hidden = !role()?.can('weekly.publish');
  if (!role()?.active()) {
   if (learner.open) learner.close();
   clearLearner();
   if (coach.open) coach.close();
   clearCoach();
  }
 });
})();
