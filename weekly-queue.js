(() => {
 const get = id => document.getElementById(id);
 const coach = get('weeklyCoachDialog');
 const panel = get('weeklyQueuePanel');
 const status = get('weeklyQueueStatus');
 const week = get('weeklyQueueWeek');
 const list = get('weeklyQueueList');
 const approve = get('weeklyApprove');
 const stage = get('weeklyStage');
 const file = get('weeklyBatchFile');
 const input = get('weeklyBatchText');
 let revision = 0;
 let busy = false;
 let selection = [];
 const request = (...args) => window.workstationRole.request(...args);

 const element = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
 };
 function reset() {
  revision += 1;
  status.textContent = '';
  week.replaceChildren();
  list.replaceChildren();
  input.value = file.value = '';
  selection = [];
  approve.hidden = get('weeklyQueueWeekLabel').hidden = true;
  get('weeklyInspect').hidden = true;
  get('weeklyInspect').replaceChildren();
 }
 // 恢復問卷少於 4 天、或 RPE 填不到一半，列為「資料填寫偏低」。
 const lowFill = fill => !!fill && ((Number.isFinite(fill.wellnessDays) && fill.wellnessDays < 4) ||
  (Number.isFinite(fill.rpeRate) && fill.rpeRate < 0.5));
 function draw(result) {
  week.replaceChildren();
  for (const end of result.weeks) {
   const option = element('option', end);
   option.value = end;
   option.selected = end === result.weekEnd;
   week.append(option);
  }
  get('weeklyQueueWeekLabel').hidden = !result.weeks.length;
  list.replaceChildren();
  selection = [];
  approve.hidden = true;
  if (!result.rows.length) {
   status.textContent = '目前沒有每週草稿。';
   return;
  }
  const grid = element('table','');
  const header = grid.createTHead().insertRow();
  for (const name of ['發布','隊員／Google 帳號','狀態與下週重點']) {
   const cell = element('th',name);
   cell.scope = 'col';
   header.append(cell);
  }
  const body = grid.createTBody();
  for (const row of result.rows) {
   const line = body.insertRow();
   const check = line.insertCell();
   const who = line.insertCell();
   const detail = line.insertCell();
   who.append(element('strong',row.name),element('div',row.email || '—'));
   for (const flag of row.attention || []) {
    const tag = element('div',({high:'● 優先',medium:'● 留意',low:'● 提醒'})[flag.level] + '：' + flag.reason);
    tag.style.color = ({high:'#9C0006',medium:'#7a4b00',low:'#1F4E79'})[flag.level];
    tag.style.fontSize = '.86rem';
    who.append(tag);
   }
   const fill = row.completeness;
   if (fill) {
    const days = value => Number.isFinite(value) ? value : '—';
    const low = lowFill(fill);
    const line = element('div','資料｜恢復 ' + days(fill.wellnessDays) + '/' + (fill.expectedDays || 7) + ' 天｜HRV ' + days(fill.hrvDays) +
     ' 天｜RPE ' + (Number.isFinite(fill.rpeRate) ? Math.round(fill.rpeRate * 100) + '%' : '—'));
    line.style.fontSize = '.82rem';
    line.style.color = low ? '#9C0006' : '#5B6B7B';
    who.append(line);
   }
   if (row.id) {
    const view = element('button','查看');
    view.type = 'button';
    view.setAttribute('aria-label','查看 ' + row.name + ' 的週報');
    view.onclick = () => inspect(row);
    who.append(view);
   }
   if (row.status !== 'ready' && row.status !== '已發布') {
    detail.textContent = row.status + '｜需處理後才會發布';
    continue;
   }
   const done = row.status === '已發布';
   const selected = element('input','');
   selected.type = 'checkbox';
   selected.checked = !done;
   selected.setAttribute('aria-label',(done ? '更新 ' : '發布 ') + row.name);
   const note = element('textarea','');
   note.rows = 2;
   note.maxLength = 500;
   note.value = row.note || '';
   note.placeholder = '下週重點（選填）';
   note.setAttribute('aria-label',row.name + '的下週重點');
   if (done) note.oninput = () => { selected.checked = true; };
   check.append(selected);
   detail.append(element('div',done ? '已自動發布｜修改下週重點後勾選更新' : '可發布'),note);
   selection.push({row,selected,note});
  }
  approve.hidden = !selection.length;
  list.append(grid);
  const done = result.rows.filter(row => row.status === '已發布').length;
  const pending = result.rows.filter(row => row.status !== 'ready' && row.status !== '已發布').length;
  const urgent = result.rows.filter(row => (row.attention || []).some(flag => flag.level === 'high')).length;
  const watch = result.rows.filter(row => (row.attention || []).length).length;
  const lowData = result.rows.filter(row => lowFill(row.completeness)).length;
  status.textContent = result.weekEnd + '｜需優先關注 ' + urgent + ' 人｜有提醒 ' + watch + ' 人（排在最前面）｜已發布 ' + done + ' 人｜待發布 ' + (selection.length - done) + ' 人｜名單待處理 ' + pending + ' 人｜資料填寫偏低 ' + lowData + ' 人';
 }
 async function inspect(row) {
  const target = get('weeklyInspect');
  target.hidden = false;
  target.replaceChildren(element('p','正在讀取 ' + row.name + ' 的週報…'));
  target.scrollIntoView({block:'start'});
  try {
   const result = await request('weekly.inspect',{weekEnd:week.value,id:row.id});
   const back = element('button','← 回到名單');
   back.type = 'button';
   back.onclick = () => { target.hidden = true; target.replaceChildren(); list.scrollIntoView({block:'start'}); };
   const body = document.createElement('div');
   target.replaceChildren(back, body);
   window.weeklyReportView.render(body, result.report, {name:result.name, coachView:true});
   target.scrollIntoView({block:'start'});
  } catch (error) {
   target.replaceChildren(element('p',error.message));
  }
 }
 async function load(weekEnd, message) {
  const current = ++revision;
  status.textContent = '正在讀取配對…';
  try {
   const result = await request('weekly.preview',{weekEnd});
   if (current !== revision || !coach.open) return;
   draw(result);
   if (message) status.textContent = message + '｜' + status.textContent;
  } catch (error) {
   if (current === revision) status.textContent = error.message;
  }
 }
 async function run(operation) {
  if (busy) return;
  busy = approve.disabled = stage.disabled = week.disabled = true;
  const current = revision;
  try {
   await operation(current);
  } catch (error) {
   if (current === revision && coach.open) status.textContent = error.message;
  } finally {
   busy = approve.disabled = stage.disabled = week.disabled = false;
  }
 }
 get('openWeeklyCoach').addEventListener('click', () => {
  reset();
  panel.hidden = false;
  load();
 });
 coach.addEventListener('close',reset);
 week.onchange = () => load(week.value);
 stage.onclick = () => run(async current => {
  const source = file.files[0] ? await file.files[0].text() : input.value;
  let drafts;
  try {
   drafts = JSON.parse(source);
   if (!Array.isArray(drafts) || source.length > 1100000) throw new Error();
  } catch {
   throw new Error('請選擇或貼上整週 JSON 草稿。');
  }
  if (current !== revision || !coach.open) return;
  const response = await request('weekly.stage',{drafts});
  if (current !== revision || !coach.open) return;
  input.value = file.value = '';
  await load(response.weekEnd,'已匯入 ' + response.staged + ' 份名冊內草稿');
 });
 approve.onclick = () => run(async current => {
  const entries = selection.filter(item => item.selected.checked).map(({row,note}) =>
   ({id:row.id,version:row.version,email:row.email,note:note.value}));
  const weekEnd = week.value;
  if (!entries.length || !window.confirm('發布或更新週結束 ' + weekEnd + ' 的 ' + entries.length + ' 份個人週報？')) return;
  const response = await request('weekly.approve',{weekEnd,entries});
  if (current === revision && coach.open) await load(weekEnd,'已發布／更新 ' + response.published + ' 份週報');
 });
})();
