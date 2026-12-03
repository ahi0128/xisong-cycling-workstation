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
 let learnerName = '';
 function render(report) {
  if (report) window.weeklyReportView.render(content, report, {name:learnerName});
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
   learnerName = result.name || '';
   status.textContent = '';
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
   if (![1,2].includes(data.schema) || typeof data.displayName !== 'string' ||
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
