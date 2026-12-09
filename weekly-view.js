// 個人週報顯示（隊員「我的週報」與教練預覽共用）。
// 版面對應訓練系統的一頁式週報，並為學生加上白話說明。資料只用 textContent 寫入，不解析 HTML。
(() => {
 const SVG = 'http://www.w3.org/2000/svg';
 const COLORS = {blue:'#2F75B5', orange:'#C66A10', red:'#A04454', green:'#467341', grid:'#DCE5ED', ink:'#172C41', muted:'#5B6B7B'};
 const finite = value => typeof value === 'number' && Number.isFinite(value);
 const fmt = (value, digits = 0, unit = '') => finite(value) ? Number(value.toFixed(digits)).toLocaleString('zh-TW') + unit : '—';
 const pct = value => finite(value) ? Math.round(value * 100) + '%' : '—';
 const signed = value => finite(value) ? (value > 0 ? '+' : '') + Math.round(value * 100) + '%' : '—';
 const md = day => typeof day === 'string' && day.length >= 10 ? day.slice(5, 10).replace('-', '/') : (day || '—');

 function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
 }
 function svg(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
 }
 function section(root, title, hint) {
  const box = el('section', 'wr-card');
  box.append(el('h3', 'wr-title', title));
  root.append(box);
  if (hint) {
   const details = el('details', 'wr-hint');
   details.append(el('summary', '', '怎麼看？'), el('p', '', hint));
   box.append(details);
  }
  return box;
 }
 function note(box, text, tone = '') {
  const p = el('p', 'wr-note' + (tone ? ' wr-' + tone : ''), text);
  box.append(p);
  return p;
 }
 function table(box, columns, rows) {
  const wrap = el('div', 'wr-scroll');
  const grid = el('table', 'wr-table');
  const head = grid.createTHead().insertRow();
  for (const name of columns) { const th = el('th', '', name); th.scope = 'col'; head.append(th); }
  const body = grid.createTBody();
  for (const row of rows) { const line = body.insertRow(); for (const item of row) line.append(el('td', '', item === null || item === undefined || item === '' ? '—' : String(item))); }
  wrap.append(grid);
  box.append(wrap);
 }
 function legend(box, items) {
  const row = el('div', 'wr-legend');
  for (const [label, color, dashed] of items) {
   const item = el('span', 'wr-key');
   const swatch = el('i');
   swatch.style.borderTop = '3px ' + (dashed ? 'dashed ' : 'solid ') + color;
   item.append(swatch, document.createTextNode(label));
   row.append(item);
  }
  box.append(row);
 }

 // ---- 白話解讀 ----
 const EVALUATION = {
  '達標': ['good', '本週訓練量和計畫差不多，執行得很好。'],
  '部分達標': ['warn', '有部分課表沒完成、量不足，或關鍵課功率沒騎到目標。不用自己補練，照下週課表走就好。'],
  '未達標': ['warn', '本週完成的訓練明顯少於計畫（可能是缺課、提早結束或關鍵課沒完成）。原因和做法看下方「下週重點」。'],
  '超出計畫': ['warn', '練得比計畫多或恢復課騎太強。額外加量會提高受傷和過度疲勞的風險，請先和教練討論。'],
  '資料不足': ['info', '本週資料不夠完整（例如有活動讀不到或沒有課表），系統不做好壞判斷。'],
  '恢復不足': ['bad', '恢復指標顯示你偏累。優先睡飽、吃好，高強度課前若仍疲勞請告訴教練。'],
  '恢復警示': ['bad', '恢復指標出現警訊。先注意睡眠與身體狀況，有不舒服請告訴教練。'],
  '數據摘要': ['info', '短距離的課程品質主要看峰值功率，本週以數據摘要為主。'],
  '狀態在線': ['good', '衝刺峰值有出來，接近或超過你一年內的最佳。'],
  '接近個人最佳': ['good', '衝刺峰值接近你一年內的最佳，狀態不錯。'],
  '符合一般準備期': ['good', '現在是一般準備期，重點在肌力和基礎，衝刺峰值不是這個階段的重點。'],
  '量足但峰值沒出來': ['warn', '有做衝刺，但峰值沒有出來。可能是疲勞、睡不夠或暖身不夠，原因看下方「下週重點」。'],
  '峰值偏低': ['warn', '本週接近最佳的高品質衝刺很少。'],
  '高品質刺激不足': ['warn', '這個階段需要更多接近個人最佳的衝刺日，本週少於目標。'],
  '高強度刺激偏多': ['warn', '接近最佳的衝刺日超過這個階段的目標，要留意恢復。'],
  '同週切換': ['info', '本週中途換了訓練計畫，逐堂評價依各自日期判斷。'],
  '計畫分類待確認': ['info', '教練還沒確認你目前的訓練項目，本週只列出事實數據。'],
 };
 function tsbText(tsb, sprint) {
  if (!finite(tsb)) return '';
  if (tsb <= (sprint ? -20 : -25)) return '目前疲勞累積偏多，請特別注意睡眠和恢復。';
  if (tsb <= -10) return '訓練期的正常疲勞，照課表練、照顧好恢復即可。';
  if (tsb < 5) return '疲勞和體能大致平衡。';
  return '狀態偏新鮮，通常出現在減量或休息之後。';
 }
 function loadChangeText(change) {
  if (!finite(change)) return '';
  if (change >= 0.3) return '比上週增加很多，留意身體反應。';
  if (change >= 0.1) return '比上週增加。';
  if (change <= -0.3) return '比上週減少很多（減量週、比賽或缺課都會這樣）。';
  if (change <= -0.1) return '比上週減少。';
  return '和上週差不多。';
 }

 // ---- 圖表 ----
 function donut(box, parts) {
  const total = parts.reduce((sum, [, value]) => sum + (finite(value) ? value : 0), 0);
  if (!(total > 0)) { note(box, '本週沒有可用的強度時間紀錄。'); return; }
  const graph = svg('svg', {viewBox:'0 0 120 120', class:'wr-donut', role:'img', 'aria-label':'本週各強度時間占比'});
  const radius = 44, length = 2 * Math.PI * radius;
  let offset = 0;
  for (const [, value, color] of parts) {
   const share = (finite(value) ? value : 0) / total;
   graph.append(svg('circle', {cx:60, cy:60, r:radius, fill:'none', stroke:color, 'stroke-width':18,
    'stroke-dasharray':(share * length) + ' ' + length, 'stroke-dashoffset':-offset, transform:'rotate(-90 60 60)'}));
   offset += share * length;
  }
  const row = el('div', 'wr-donut-row');
  const keys = el('ul', 'wr-donut-keys');
  for (const [label, value, color] of parts) {
   const item = el('li');
   const dot = el('i'); dot.style.background = color;
   item.append(dot, document.createTextNode(label + ' ' + pct(value)));
   keys.append(item);
  }
  row.append(graph, keys);
  box.append(row);
 }

 // lines: [{values, color, dashed, axis:'left'|'right', dots}]
 function lineChart(box, labels, lines, {label, rightZero = false, height = 170} = {}) {
  const width = 340, pad = {l:34, r:lines.some(line => line.axis === 'right') ? 34 : 10, t:10, b:22};
  const axes = {left:[], right:[]};
  for (const line of lines) for (const value of line.values) if (finite(value)) axes[line.axis || 'left'].push(value);
  if (!axes.left.length && !axes.right.length) { note(box, '期間內沒有可畫的數值。'); return; }
  const range = (values, zero) => {
   if (!values.length) return null;
   let lo = Math.min(...values), hi = Math.max(...values);
   if (zero) lo = Math.min(0, lo);
   if (lo === hi) { lo -= 1; hi += 1; }
   const margin = (hi - lo) * 0.1;
   return [zero ? lo : lo - margin, hi + margin];
  };
  const scales = {left:range(axes.left, false), right:range(axes.right, rightZero)};
  const graph = svg('svg', {viewBox:`0 0 ${width} ${height}`, class:'wr-chart', role:'img', 'aria-label':label || '趨勢圖'});
  const x = i => pad.l + (labels.length < 2 ? (width - pad.l - pad.r) / 2 : i * (width - pad.l - pad.r) / (labels.length - 1));
  const y = (value, axis) => { const [lo, hi] = scales[axis]; return pad.t + (1 - (value - lo) / (hi - lo)) * (height - pad.t - pad.b); };
  for (const axis of ['left', 'right']) {
   if (!scales[axis]) continue;
   const [lo, hi] = scales[axis];
   for (let k = 0; k <= 3; k++) {
    const value = lo + (hi - lo) * k / 3, yy = y(value, axis);
    if (axis === 'left' || !scales.left) graph.append(svg('line', {x1:pad.l, x2:width - pad.r, y1:yy, y2:yy, stroke:COLORS.grid, 'stroke-width':0.6}));
    graph.append(svg('text', {x:axis === 'left' ? pad.l - 4 : width - pad.r + 4, y:yy + 3, 'font-size':9,
     'text-anchor':axis === 'left' ? 'end' : 'start', fill:axis === 'right' ? COLORS.green : COLORS.muted}, Math.round(value)));
   }
  }
  const step = Math.max(1, Math.ceil(labels.length / 6));
  labels.forEach((text, i) => {
   const last = labels.length - 1;
   if (i === last || (i % step === 0 && last - i >= step * 0.7))
    graph.append(svg('text', {x:x(i), y:height - 6, 'font-size':9, fill:COLORS.muted,
     'text-anchor':labels.length > 1 && i === labels.length - 1 ? 'end' : labels.length > 1 && i === 0 ? 'start' : 'middle'}, text));
  });
  if (scales.left && scales.left[0] < 0 && scales.left[1] > 0)
   graph.append(svg('line', {x1:pad.l, x2:width - pad.r, y1:y(0, 'left'), y2:y(0, 'left'), stroke:'#9AA9B8', 'stroke-width':0.8}));
  for (const line of lines) {
   const axis = line.axis || 'left';
   let path = '', open = false;
   line.values.forEach((value, i) => {
    if (!finite(value)) { open = false; return; }
    path += (open ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(value, axis).toFixed(1) + ' ';
    open = true;
   });
   if (path) graph.append(svg('path', {d:path, fill:'none', stroke:line.color, 'stroke-width':line.width || 1.6,
    'stroke-dasharray':line.dashed ? '4 3' : 'none', 'stroke-linejoin':'round'}));
   if (line.dots) line.values.forEach((value, i) => {
    if (finite(value)) graph.append(svg('circle', {cx:x(i), cy:y(value, axis), r:line.dots, fill:line.color}));
   });
  }
  box.append(graph);
 }

 // ---- 主畫面 ----
 function render(container, report, {name = '', coachView = false} = {}) {
  container.replaceChildren();
  if (!report) return;
  const root = el('div', 'wr');
  container.append(root);
  const m = report.metrics || {}, r = report.recovery || {}, ev = report.evaluation || {};
  const sprint = report.disciplineCode === 'track_sprint';
  const v2 = report.schema === 2;

  // 標題
  const header = el('header', 'wr-header');
  header.append(el('h3', 'wr-heading', (name ? name + '｜' : '') + (report.reportType || '個人週報')));
  header.append(el('p', '', md(report.weekStart) + '–' + md(report.weekEnd) + '｜資料截至 ' + report.asOf));
  header.append(el('p', '', '備戰 ' + (report.discipline || '待確認') + (report.plan ? '｜計畫 ' + report.plan : '') +
   (report.target ? '｜目標 ' + report.target : '')));
  if (v2 && report.phase?.code && report.phase.code !== 'training')
   header.append(el('p', 'wr-phase', report.phase.name + (finite(report.phase.weeksToTarget) ? '｜距目標賽事約 ' + Math.max(0, Math.round(report.phase.weeksToTarget * 7)) + ' 天' : '')));
  if (report.classificationNote) header.append(el('p', 'wr-small', report.classificationNote));
  root.append(header);

  // 下週重點（教練有填就顯示教練的，否則顯示系統建議）
  const focus = section(root, '下週重點');
  const coachNote = (report.coachNote || '').trim();
  const focusText = coachNote || ev.systemFocus || '';
  focus.append(el('p', 'wr-focus', focusText || '本週沒有特別提醒，照課表執行。'));
  if (focusText) focus.append(el('p', 'wr-small', coachNote ? '教練填寫' : '系統依本週數據產生；有疑問請問教練。'));

  // 本週提醒（與教練看到的需注意項目相同）
  if (v2 && report.attention?.length) {
   const box = section(root, '本週提醒', '系統依本週數據自動列出值得注意的地方，教練也會看到同一份清單。「優先」請盡快和教練聊聊；「留意」和「提醒」照著調整就好。');
   const list = el('ul', 'wr-flags');
   for (const flag of report.attention) {
    const item = el('li', 'wr-flag wr-' + ({high:'bad', medium:'warn', low:'info'})[flag.level]);
    item.append(el('strong', '', ({high:'優先', medium:'留意', low:'提醒'})[flag.level]), document.createTextNode(flag.reason));
    list.append(item);
   }
   box.append(list);
  }

  // 訓練評價
  if (v2 && ev.label) {
   const box = section(root, '本週評價', '系統比對「計畫課表」和「你實際上傳的活動」，再加上恢復資料（睡眠、HRV、靜息心率）自動判斷。評價是參考，不代表成績好壞。');
   const [tone, plain] = EVALUATION[ev.label] || ['info', '資料不夠完整時只列出數字，補齊後會更準確。'];
   const badge = el('p', 'wr-badge wr-' + tone, ev.label);
   box.append(badge, el('p', '', plain));
   if (finite(ev.loadChange)) box.append(el('p', 'wr-small', '訓練負荷較上週 ' + signed(ev.loadChange) + '：' + loadChangeText(ev.loadChange)));
  }

  // 完成度
  {
   const box = section(root, '本週訓練完成度', '「計畫」是教練排的課表，「實際」是你上傳到 Intervals 的活動。完成率 = 實際 ÷ 計畫。負荷代表訓練總壓力（時間 × 強度）。');
   const partial = m.restrictedActivities > 0;
   const rows = [
    ['課表（堂）', m.plannedSessions, m.matchedSessions, finite(ev.sessionRatio) ? ev.sessionRatio : (m.plannedSessions > 0 ? m.matchedSessions / m.plannedSessions : null), 0],
    ['時數（小時）', m.plannedHours, m.readableHours, finite(ev.hoursRatio) ? ev.hoursRatio : (m.plannedHours > 0 ? m.readableHours / m.plannedHours : null), 1],
    ['負荷', m.plannedLoad, m.readableLoad, finite(ev.loadRatio) ? ev.loadRatio : (m.plannedLoad > 0 ? m.readableLoad / m.plannedLoad : null), 0],
   ];
   for (const [label, plan, actual, ratio, digits] of rows) {
    const line = el('div', 'wr-bar-row');
    line.append(el('span', 'wr-bar-label', label));
    const bar = el('span', 'wr-bar');
    const fill = el('i');
    fill.style.width = Math.min(100, Math.max(0, (finite(ratio) ? ratio : 0) * 100)) + '%';
    fill.style.background = !finite(ratio) ? '#c5d0db' : ratio >= 0.9 && ratio <= 1.1 ? COLORS.green : ratio > 1.1 ? COLORS.orange : COLORS.blue;
    bar.append(fill);
    line.append(bar, el('span', 'wr-bar-value', fmt(actual, digits) + ' / ' + fmt(plan, digits) + '（' + pct(ratio) + '）'));
    box.append(line);
   }
   if (partial) note(box, '有 ' + m.restrictedActivities + ' 筆活動內容無法讀取（例如 Strava 權限），時數與負荷只計算可讀的部分。', 'warn');
   if (finite(m.distanceKm)) box.append(el('p', 'wr-small', '騎乘距離 ' + fmt(m.distanceKm, 1, ' km') +
    (v2 && finite(report.extras?.rpe) ? '｜平均 RPE ' + fmt(report.extras.rpe, 1) : '')));
  }

  // 強度分布 或 短距離峰值曝露
  if (sprint && v2) {
   const box = section(root, '短距離峰值曝露', '系統檢查每次訓練的 5～30 秒最高功率。達到個人歷史最佳 90% 的日子算「峰值候選日」，達到 95% 算「強峰值日」。這是用來看你有沒有練到真正的高速衝刺。');
   const e = report.sprintExposure || {};
   const q = report.sprintQuality;
   const goal = q && Array.isArray(q.target90) && finite(q.target90[0]) ? q.target90[0] + '–' + q.target90[1] + ' 天' : '—';
   table(box, ['項目', '本週天數', q?.phaseName ? q.phaseName + '目標' : '階段目標'],
    [['90% 峰值候選日', fmt(e.candidateDays90, 0, ' 天'), goal], ['95% 強峰值日', fmt(e.strongDays95, 0, ' 天'), '']]);
   if (q && [q.best5, q.best15, q.best30].some(finite)) {
    box.append(el('p', 'wr-small', '本週最佳功率 ÷ 你一年內的最佳（100% 代表追平或創新高）：'));
    for (const [label, value] of [['5 秒', q.best5], ['15 秒', q.best15], ['30 秒', q.best30]]) {
     const line = el('div', 'wr-bar-row');
     line.append(el('span', 'wr-bar-label', label));
     const bar = el('span', 'wr-bar');
     const fill = el('i');
     fill.style.width = Math.min(100, Math.max(0, (finite(value) ? value : 0) * 100)) + '%';
     fill.style.background = !finite(value) ? '#c5d0db' : value >= 0.95 ? COLORS.green : value >= 0.9 ? COLORS.blue : COLORS.orange;
     bar.append(fill);
     line.append(bar, el('span', 'wr-bar-value', pct(value)));
     box.append(line);
    }
   }
   if (q?.fade) note(box, '衝刺峰值已連續兩週下滑，但訓練量沒有減少，可能是疲勞累積。', 'warn');
   if (finite(report.extras?.sprintFade)) note(box, '5 秒到 30 秒功率衰減 ' + pct(report.extras.sprintFade) + '：數字越小，代表越能把速度維持到最後。');
  } else {
   const box = section(root, '本週各強度時間占比', '低強度是輕鬆騎、能聊天的強度；中強度是節奏騎；高強度是間歇和衝刺。耐力選手大部分時間應該在低強度，高強度只占一小部分。');
   donut(box, [['低強度', m.lowIntensity, COLORS.blue], ['中強度', m.midIntensity, COLORS.orange], ['高強度', m.highIntensity, COLORS.red]]);
   if (v2 && report.extras && finite(report.extras.highIntensityPlanned) && report.extras.highIntensityPlanned > 0)
    box.append(el('p', 'wr-small', '高強度課完成 ' + fmt(report.extras.highIntensityMatched) + '/' + fmt(report.extras.highIntensityPlanned) + ' 堂' +
     (report.extras.recoveryTooHard ? '｜恢復課騎太強 ' + report.extras.recoveryTooHard + ' 堂' : '') +
     (report.extras.extraSessions ? '｜課表外活動 ' + report.extras.extraSessions + ' 堂' : '')));
   if (v2 && finite(report.extras?.decoupling)) {
    const d = report.extras.decoupling;
    note(box, '心率功率解耦 ' + pct(d) + '：' + (d < 0.05 ? '長時間騎乘心率穩定，有氧耐力表現良好。' :
     d < 0.1 ? '後段心率有上升，可留意補水、天氣或疲勞。' : '後段心率上升明顯，可能是疲勞、天熱或補給不足。'));
   }
  }

  // 關鍵課品質（耐力：每一趟有沒有騎到目標功率）
  if (v2 && Array.isArray(report.keySessions) && report.keySessions.length) {
   const box = section(root, '關鍵課品質', '系統把教練排的間歇目標功率，和你實際每一趟的平均功率比對。落在目標 95%～110% 算達標；太低代表沒騎到，太高代表衝太猛，後面幾趟容易掉。只檢查 2 分鐘以上、強度 88% FTP 以上的段落。戶外騎乘常被切成很多小段，抓不到完整分段時，改算「達到目標 90% 以上」的累積時間。');
   const tone = {'達標':'good', '分段達標':'good', '騎太猛':'warn', '無法判斷':'info'};
   for (const k of report.keySessions) {
    const item = el('div', 'wr-key');
    item.append(el('div', 'wr-session-top'));
    item.firstChild.append(el('span', 'wr-date', md(k.date)), el('span', 'wr-session-name', k.name || '—'),
     el('span', 'wr-badge wr-' + (tone[k.verdict] || 'warn'), k.verdict || '—'));
    item.append(el('p', 'wr-small', k.text || ''));
    if (k.ratios?.length) {
     const reps = el('div', 'wr-reps');
     k.ratios.forEach((ratio, index) => {
      const rep = el('span', 'wr-rep', (index + 1) + '｜' + pct(ratio));
      rep.style.background = !finite(ratio) ? '#c5d0db' : ratio > 1.1 ? COLORS.orange : ratio >= 0.95 ? COLORS.green : ratio >= 0.9 ? COLORS.blue : COLORS.red;
      reps.append(rep);
     });
     item.append(reps);
    }
    box.append(item);
   }
  }

  // 近四週趨勢（體能、疲勞、狀態）
  const trend = (report.trend || []).slice(-4);
  if (trend.length) {
   const box = section(root, '近四週體能、疲勞與負荷',
    'CTL（體能）：約 6 週訓練的累積，慢慢上升代表體能在進步。ATL（疲勞）：最近一週的訓練壓力。TSB（狀態）= CTL − ATL，負值代表正在累積疲勞、正值代表比較新鮮。綠色虛線是每週訓練負荷（右側刻度）。');
   lineChart(box, trend.map(w => md(w.weekEnd)), [
    {values:trend.map(w => w.ctl), color:COLORS.blue, dots:2.5},
    {values:trend.map(w => w.atl), color:COLORS.orange, dots:2.5},
    {values:trend.map(w => w.tsb), color:COLORS.red, dots:2.5},
    {values:trend.map(w => w.load), color:COLORS.green, dashed:true, axis:'right', dots:2},
   ], {label:'近四週 CTL、ATL、TSB 與週負荷', rightZero:true});
   legend(box, [['CTL 體能', COLORS.blue], ['ATL 疲勞', COLORS.orange], ['TSB 狀態', COLORS.red], ['週負荷', COLORS.green, true]]);
   const h = report.health || {};
   const tsb = finite(h.tsb) ? h.tsb : trend.at(-1)?.tsb;
   const tapering = v2 && report.phase?.code && report.phase.code !== 'training';
   if (finite(tsb)) note(box, '目前 TSB ' + fmt(tsb, 1) + '：' + (tapering
    ? (tsb <= -10 ? '已進入' + report.phase.name + '，TSB 仍偏低，代表疲勞還沒消。照課表減量、不要加練。' : '已進入' + report.phase.name + '，TSB 正在回升，疲勞逐漸消除，狀態朝比賽調整中。')
    : tsbText(tsb, sprint)), tsb <= (sprint ? -20 : -25) || (tapering && tsb <= -10) ? 'warn' : '');
  }

  // 近四週峰值功率
  if (v2 && report.power?.rows?.length) {
   const box = section(root, '近四週訓練負荷與峰值功率', sprint
    ? '每週 5、15、30 秒的最高功率，代表你的爆發力和衝刺維持能力。數字往上代表進步；連續下滑可能是疲勞或沒練到衝刺。'
    : '每週 1、5、20 分鐘的最高功率，分別反映無氧能力、最大攝氧能力和閾值耐力。只有當週有全力騎才會出現好數字，所以單週變低不一定是退步。');
   table(box, ['週結束', '項目', '負荷', ...report.power.labels], report.power.rows.map(row =>
    [md(row.weekEnd), row.discipline, finite(row.load) ? fmt(row.load) : row.load, ...row.values.map(value => finite(value) ? fmt(value) : value)]));
   box.append(el('p', 'wr-small', '異項 = 當週備戰項目不同，不比較。無紀錄 = 沒有活動。缺值 = 沒有可用數值。'));
  }

  // 恢復
  {
   const box = section(root, '恢復狀態', 'HRV（心率變異度）越高通常代表恢復越好；靜息心率比平常高，可能是疲勞、睡不夠或快生病。系統拿「最近 7 天平均」和你自己「前 28 天的平常值」比較，不和別人比。早上起床後量最準。');
   const daily = report.recoveryDaily;
   if (daily?.status) note(box, daily.status === '恢復需留意'
    ? '恢復需留意：HRV 偏低、同時靜息心率偏高，而且連續出現。請早點睡，若感覺不適告訴教練。'
    : daily.status === '資料不足' ? '資料不足：這週量測天數太少，無法判斷恢復趨勢。每天早上記得量。' : '恢復狀態正常：沒有出現需要留意的組合。',
    daily.status === '恢復需留意' ? 'bad' : daily.status === '資料不足' ? 'warn' : 'good');
   if (daily?.excluded > 0) note(box, '本週有 ' + daily.excluded + ' 筆 HRV／靜息心率和你平常差太多（多半是量測錯誤），已略過不列入判斷。請確認手錶佩戴或量測方式；如果身體真的不舒服，告訴教練。', 'warn');
   const rows = daily?.rows || [];
   if (rows.length) {
    const labels = rows.map(row => md(row[0]));
    if (rows.some(row => finite(row[1]))) {
     box.append(el('h4', 'wr-sub', 'HRV ' + fmt(r.hrv, 1, ' ms') + (finite(r.hrvDays) ? '（本週 ' + r.hrvDays + '/7 天）' : '')));
     lineChart(box, labels, [
      {values:rows.map(row => row[1]), color:COLORS.blue, width:0.8, dots:1.6},
      {values:rows.map(row => row[2]), color:COLORS.orange, width:2},
      {values:rows.map(row => row[3]), color:COLORS.green, dashed:true},
     ], {label:'每日 HRV', height:140});
    }
    if (rows.some(row => finite(row[4]))) {
     box.append(el('h4', 'wr-sub', '靜息心率 ' + fmt(r.restingHeartRate, 1, ' bpm') + (finite(r.restingHeartRateDays) ? '（本週 ' + r.restingHeartRateDays + '/7 天）' : '')));
     lineChart(box, labels, [
      {values:rows.map(row => row[4]), color:COLORS.blue, width:0.8, dots:1.6},
      {values:rows.map(row => row[5]), color:COLORS.orange, width:2},
      {values:rows.map(row => row[6]), color:COLORS.green, dashed:true},
     ], {label:'每日靜息心率', height:140});
    }
    legend(box, [['每日紀錄', COLORS.blue], ['7 日平均', COLORS.orange], ['前 28 天平常值', COLORS.green, true]]);
   } else {
    table(box, ['指標', '本週平均', '平常值（前 28 天）'], [
     ['HRV', fmt(r.hrv, 1, ' ms'), fmt(r.hrvBaseline, 1, ' ms')],
     ['靜息心率', fmt(r.restingHeartRate, 1, ' bpm'), fmt(r.restingHeartRateBaseline, 1, ' bpm')],
     ['睡眠', fmt(r.sleepHours, 1, ' 小時'), fmt(r.sleepBaseline, 1, ' 小時')],
    ]);
   }
   if (finite(r.sleepHours)) box.append(el('p', 'wr-small', '本週平均睡眠 ' + fmt(r.sleepHours, 1, ' 小時') +
    (finite(r.sleepBaseline) ? '（平常 ' + fmt(r.sleepBaseline, 1, ' 小時') + '）' : '') + '。高中選手建議每晚睡 8 小時以上。'));
  }

  // 資料填寫
  if (v2 && report.completeness) {
   const c = report.completeness;
   const box = section(root, '我的資料填寫', '週報準不準，取決於你每天記錄的資料。起床量 HRV 和靜息心率、填睡眠和疲勞，每次騎完填 RPE（1～10 分的主觀費力程度）。漏填越多，系統越難判斷你是不是太累。');
   const days = (value, total) => finite(value) ? value + '/' + (finite(total) ? total : 7) + ' 天' : '—';
   const items = [
    ['恢復問卷（睡眠、疲勞等）', days(c.wellnessDays, c.expectedDays), finite(c.wellnessDays) ? c.wellnessDays / (c.expectedDays || 7) : null],
    ['HRV', days(c.hrvDays, 7), finite(c.hrvDays) ? c.hrvDays / 7 : null],
    ['靜息心率', days(c.restingHeartRateDays, 7), finite(c.restingHeartRateDays) ? c.restingHeartRateDays / 7 : null],
    ['騎完填 RPE', pct(c.rpeRate), c.rpeRate],
   ];
   for (const [label, text, ratio] of items) {
    const line = el('div', 'wr-bar-row');
    line.append(el('span', 'wr-bar-label', label));
    const bar = el('span', 'wr-bar');
    const fill = el('i');
    fill.style.width = Math.min(100, Math.max(0, (finite(ratio) ? ratio : 0) * 100)) + '%';
    fill.style.background = !finite(ratio) ? '#c5d0db' : ratio >= 0.8 ? COLORS.green : ratio >= 0.5 ? COLORS.orange : COLORS.red;
    bar.append(fill);
    line.append(bar, el('span', 'wr-bar-value', text));
    box.append(line);
   }
   const low = items.filter(([, , ratio]) => finite(ratio) && ratio < 0.8).map(([label]) => label);
   note(box, low.length ? '下週加油，以下項目請盡量填完整：' + low.join('、') + '。' : '資料填得很完整，繼續保持！', low.length ? 'warn' : 'good');
  }

  // 逐堂課表
  {
   const box = section(root, '逐堂課表', '每一堂計畫課表和你實際完成的對照。「額外訓練」是課表外的活動；「資料受限」是活動內容讀不到。');
   const sessions = report.sessions || [];
   if (!sessions.length) note(box, '本週沒有逐堂紀錄。');
   const list = el('ul', 'wr-sessions');
   for (const s of sessions) {
    const item = el('li');
    const top = el('div', 'wr-session-top');
    top.append(el('span', 'wr-date', md(s.date)), el('span', 'wr-session-name', s.name || '—'), el('span', 'wr-result', s.result || '—'));
    const pair = (plan, actual, unit) => finite(plan) ? fmt(plan) + '→' + fmt(actual) + unit : fmt(actual) + unit;
    item.append(top, el('div', 'wr-small', (finite(s.plannedMinutes) ? '計畫→實際｜' : '實際｜') +
     '時間 ' + pair(s.plannedMinutes, s.actualMinutes, ' 分') + '｜負荷 ' + pair(s.plannedLoad, s.actualLoad, '')));
    list.append(item);
   }
   box.append(list);
  }

  root.append(el('p', 'wr-footer', coachView ? '教練預覽：此畫面與該隊員登入後看到的內容相同。' : '看不懂或覺得數字不對，直接問教練。'));
 }

 const style = document.createElement('style');
 style.textContent = `
 .wr{color:#172C41;font-size:15px;line-height:1.5}
 .wr-header{background:#1F4E79;color:#fff;border-radius:10px;padding:.8rem 1rem;margin-bottom:.8rem}
 .wr-header p{margin:.15rem 0}.wr-heading{margin:0 0 .3rem;font-size:1.15rem}
 .wr-card{border:1px solid #d4dfed;border-radius:10px;padding:.75rem .9rem;margin-bottom:.8rem;background:#fff}
 .wr-title{margin:0 0 .4rem;font-size:1.02rem;color:#1F4E79}
 .wr-sub{margin:.7rem 0 .2rem;font-size:.95rem}
 .wr-hint{margin:-.2rem 0 .5rem;font-size:.86rem;color:#41546a}.wr-hint summary{cursor:pointer;color:#2F75B5}
 .wr-hint p{background:#F3F7FB;border-radius:8px;padding:.5rem .6rem;margin:.3rem 0 0}
 .wr-focus{font-size:1.05rem;font-weight:600;margin:.2rem 0}
 .wr-small{font-size:.84rem;color:#5B6B7B;margin:.3rem 0}
 .wr-note{border-radius:8px;padding:.45rem .6rem;margin:.5rem 0;background:#F3F7FB;font-size:.9rem}
 .wr-good{background:#E7F3EA;color:#2d5a34}.wr-warn{background:#FFF4DE;color:#7a4b00}.wr-bad{background:#FBE8EA;color:#7d2430}.wr-info{background:#EAF2FA;color:#1F4E79}
 .wr-badge{display:inline-block;font-weight:700;border-radius:999px;padding:.15rem .8rem;margin:.1rem 0 .4rem}
 .wr-bar-row{display:grid;grid-template-columns:7.2rem 1fr;gap:.2rem .6rem;align-items:center;margin:.35rem 0}
 .wr-bar{height:.7rem;background:#EEF2F6;border-radius:999px;overflow:hidden}.wr-bar i{display:block;height:100%}
 .wr-bar-value{grid-column:2;font-size:.84rem;color:#41546a}
 .wr-donut-row{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}.wr-donut{width:120px;height:120px}
 .wr-donut-keys{list-style:none;padding:0;margin:0}.wr-donut-keys li{margin:.2rem 0}
 .wr-donut-keys i,.wr-legend i{display:inline-block;width:.8rem;height:.8rem;border-radius:3px;margin-right:.35rem;vertical-align:-1px}
 .wr-legend{display:flex;flex-wrap:wrap;gap:.3rem .9rem;font-size:.82rem;margin:.2rem 0}.wr-legend i{width:1.1rem;height:0;border-radius:0}
 .wr-chart{width:100%;height:auto;display:block}
 .wr-scroll{overflow-x:auto}.wr-table{border-collapse:collapse;width:100%;font-size:.88rem}
 .wr-table th,.wr-table td{border-bottom:1px solid #e3eaf2;padding:.35rem .4rem;text-align:left;white-space:nowrap}.wr-table th{background:#ECF3F9}
 .wr-key{border-bottom:1px solid #e3eaf2;padding:.45rem 0}.wr-key .wr-badge{margin:0 0 0 auto;font-size:.8rem;padding:.05rem .5rem}
 .wr-reps{display:flex;flex-wrap:wrap;gap:.3rem;margin-top:.25rem}.wr-rep{color:#fff;border-radius:6px;padding:.05rem .45rem;font-size:.8rem}
 .wr-sessions{list-style:none;padding:0;margin:0}.wr-sessions li{border-bottom:1px solid #e3eaf2;padding:.45rem 0}
 .wr-session-top{display:flex;gap:.5rem;align-items:baseline}.wr-date{color:#5B6B7B;font-size:.84rem;min-width:2.8rem}
 .wr-session-name{flex:1;font-weight:600}.wr-result{font-size:.84rem;background:#ECF3F9;border-radius:6px;padding:0 .4rem;white-space:nowrap}
 .wr-phase{display:inline-block;background:#FFF4DE;color:#7a4b00;border-radius:999px;padding:.1rem .7rem;font-weight:700;margin:.35rem 0 .1rem!important}
 .wr-flags{list-style:none;padding:0;margin:0}.wr-flag{border-radius:8px;padding:.4rem .6rem;margin:.35rem 0;font-size:.92rem}
 .wr-flag strong{margin-right:.5rem}
 .wr-bar-row .wr-bar-label{font-size:.9rem}
 .wr-footer{font-size:.84rem;color:#5B6B7B;text-align:center;margin:.4rem 0 .2rem}`;
 document.head.append(style);
 window.weeklyReportView = {render};
})();
