// 每日一讀：讀取工作站 repo 的 daily/ 資料並顯示。內容一律以純文字放入頁面。
// 工作站與家長頁各有一份相同的檔案，修改時兩邊要一致。
window.dailyRead=(()=>{
 const base='https://ahi0128.github.io/xisong-cycling-workstation/daily/';
 const style=document.createElement('style');
 style.textContent=`.daily-sheet{line-height:1.75;overflow-wrap:anywhere}.daily-sheet h2{font-size:1.45rem;line-height:1.4;margin:.4rem 0}.daily-sheet h3{font-size:1.05rem;margin:1.1rem 0 .3rem}.daily-sheet p{margin:.5rem 0}.daily-sheet ul{margin:.3rem 0;padding-inline-start:1.3em}
.daily-meta{display:flex;flex-wrap:wrap;gap:.3rem .7rem;align-items:center;font-size:.9rem}.daily-meta b{border:1px solid currentColor;border-radius:99px;padding:0 .6rem}
.daily-lead{font-size:1.08rem;font-weight:600}.daily-box{border:1px solid #8886;border-radius:10px;padding:.6rem .9rem;margin-top:1rem}.daily-box h3{margin-top:0}.daily-small{font-size:.88rem}
.daily-tools{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin-bottom:.6rem}.daily-tools label{display:block;margin:0;width:100%;min-width:0}.daily-tools select{display:block;box-sizing:border-box;font:inherit;width:100%;max-width:100%;min-width:0;padding:.4rem}
.daily-card{background:#fff;border:1px solid #8885;border-radius:12px;padding:.7rem 1rem;margin:0 0 1rem;line-height:1.7;overflow-wrap:anywhere}.daily-card summary{cursor:pointer;font-weight:700}.daily-card>summary{font-size:1.12rem;line-height:1.5}.daily-card>summary small{font-size:.85rem;font-weight:700;margin-inline-end:.4rem}.daily-card p{margin:.45rem 0}.daily-card ul{margin:.3rem 0;padding-inline-start:1.3em}.daily-card h3{font-size:1.05rem;margin:.9rem 0 .3rem}.daily-card .daily-tools{margin-top:.8rem}
.daily-print{display:none}@media print{body.printing-daily>*:not(.daily-print){display:none!important}body.printing-daily>.daily-print{display:block;font-size:10.5pt;color:#111;background:#fff}.daily-print .daily-sheet{line-height:1.5}.daily-print .daily-box{break-inside:avoid}}`;
 document.head.append(style);
 const make=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
 const list=items=>{const ul=make('ul');for(const item of items)ul.append(make('li',item));return ul;};
 const day=date=>date.replaceAll('-','/')+'（'+'日一二三四五六'[new Date(date+'T00:00:00Z').getUTCDay()]+'）';
 async function load(path){
  const response=await fetch(base+path,{cache:'no-store',credentials:'omit'});
  if(!response.ok)throw new Error('Daily read unavailable');
  return response.json();
 }
 let indexLoad;
 const index=()=>indexLoad||=load('index.json').then(({reports})=>reports.filter(row=>/^\d{4}-\d{2}-\d{2}$/.test(row.date))).catch(error=>{indexLoad=undefined;throw error;});
 function rest(report){
  const parts=report.body.map(text=>make('p',text));
  const riders=make('div',undefined,'daily-box');
  riders.append(make('h3','給選手'),list(report.forRiders),make('h3','給家長'),make('p',report.forParents));
  const sources=make('p','資料來源：','daily-small');
  report.sources.forEach((source,i)=>{
   if(i)sources.append('；');
   const label=source.title+'（'+source.publisher+'，'+source.published+'）';
   if(/^https:\/\//.test(source.url)){const link=make('a',label);link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';sources.append(link);}
   else sources.append(label);
  });
  return [...parts,riders,make('p','提醒：'+report.caution,'daily-small'),sources,make('p','本文由 AI 每日自動搜尋並摘要，內容以原始來源為準，訓練安排請依教練指示。','daily-small')];
 }
 const meta=report=>{const row=make('div',undefined,'daily-meta');row.append(make('b',report.category),make('span',day(report.date)));return row;};
 // 列印用的一頁式版面。
 function sheet(report){
  const box=make('article',undefined,'daily-sheet');
  box.append(meta(report),make('h2',report.title),make('p',report.lead,'daily-lead'),make('h3','重點'),list(report.keyPoints),...rest(report));
  return box;
 }
 function print(node){
  const copy=make('div',undefined,'daily-print');copy.append(node);
  document.body.append(copy);document.body.classList.add('printing-daily');
  window.addEventListener('afterprint',()=>{copy.remove();document.body.classList.remove('printing-daily');},{once:true});
  window.print();
 }
 // 直接顯示標題、摘要與重點，全文就地展開。沒有文章或讀取失敗時不佔版面。
 async function mount(container){
  let reports;
  try{reports=await index();}catch{return null;}
  if(!reports.length)return null;
  const card=make('details',undefined,'daily-card');card.open=true;
  const title=make('summary'),brief=make('div'),full=make('details'),content=make('div');
  full.append(make('summary','閱讀全文'),content);card.append(title,brief,full);
  const select=make('select');
  for(const row of reports){const option=make('option',row.date+'｜'+row.title);option.value=row.date;select.append(option);}
  const label=make('label','看其他日期');label.append(select);
  const button=make('button','列印／存成 PDF');button.type='button';
  const tools=make('div',undefined,'daily-tools');tools.append(label,button);
  let turn=0,shown;
  const show=async()=>{
   const current=++turn,report=await load('reports/'+select.value+'.json');
   if(current!==turn)return;
   shown=report;
   title.replaceChildren(make('small','每日一讀'),report.title);
   brief.replaceChildren(meta(report),make('p',report.lead),list(report.keyPoints));
   content.replaceChildren(...rest(report),tools);
  };
  select.onchange=()=>show().catch(()=>{content.prepend(make('p','暫時無法載入這篇文章，請稍後再試。'));});
  button.onclick=()=>print(sheet(shown));
  try{await show();}catch{return null;}
  container.replaceChildren(card);
  return card;
 }
 return {mount};
})();
