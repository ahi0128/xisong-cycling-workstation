// 每日一讀：讀取工作站 repo 的 daily/ 資料並顯示。內容一律以純文字放入頁面。
// 工作站與家長頁各有一份相同的檔案，修改時兩邊要一致。
window.dailyRead=(()=>{
 const base='https://ahi0128.github.io/xisong-cycling-workstation/daily/';
 const style=document.createElement('style');
 style.textContent=`.daily-sheet{line-height:1.75;overflow-wrap:anywhere}.daily-sheet h2{font-size:1.45rem;line-height:1.4;margin:.4rem 0}.daily-sheet h3{font-size:1.05rem;margin:1.1rem 0 .3rem}.daily-sheet p{margin:.5rem 0}.daily-sheet ul{margin:.3rem 0;padding-inline-start:1.3em}
.daily-meta{display:flex;flex-wrap:wrap;gap:.3rem .7rem;align-items:center;font-size:.9rem}.daily-meta b{border:1px solid currentColor;border-radius:99px;padding:0 .6rem}
.daily-lead{font-size:1.08rem;font-weight:600}.daily-box{border:1px solid #8886;border-radius:10px;padding:.6rem .9rem;margin-top:1rem}.daily-box h3{margin-top:0}.daily-small{font-size:.88rem}
.daily-tools{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin-bottom:.6rem}.daily-tools label{display:block;margin:0;width:100%;min-width:0}.daily-tools select{display:block;box-sizing:border-box;font:inherit;width:100%;max-width:100%;min-width:0;padding:.4rem}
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
 function sheet(report){
  const box=make('article',undefined,'daily-sheet');
  const meta=make('div',undefined,'daily-meta');meta.append(make('b',report.category),make('span',day(report.date)));
  box.append(meta,make('h2',report.title),make('p',report.lead,'daily-lead'),make('h3','重點'),list(report.keyPoints));
  for(const paragraph of report.body)box.append(make('p',paragraph));
  const riders=make('div',undefined,'daily-box');
  riders.append(make('h3','給選手'),list(report.forRiders),make('h3','給家長'),make('p',report.forParents));
  box.append(riders,make('p','提醒：'+report.caution,'daily-small'));
  const sources=make('p','資料來源：','daily-small');
  report.sources.forEach((source,i)=>{
   if(i)sources.append('；');
   const label=source.title+'（'+source.publisher+'，'+source.published+'）';
   if(/^https:\/\//.test(source.url)){const link=make('a',label);link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';sources.append(link);}
   else sources.append(label);
  });
  box.append(sources,make('p','本文由 AI 每日自動搜尋並摘要，內容以原始來源為準，訓練安排請依教練指示。','daily-small'));
  return box;
 }
 function print(node){
  const copy=make('div',undefined,'daily-print');copy.append(node.cloneNode(true));
  document.body.append(copy);document.body.classList.add('printing-daily');
  window.addEventListener('afterprint',()=>{copy.remove();document.body.classList.remove('printing-daily');},{once:true});
  window.print();
 }
 async function mount(container,date){
  container.replaceChildren(make('p','載入每日一讀中…'));
  try{
   const reports=await index();
   if(!reports.length){container.replaceChildren(make('p','目前還沒有文章。'));return;}
   const select=make('select');
   for(const row of reports){const option=make('option',row.date+'｜'+row.title);option.value=row.date;select.append(option);}
   select.value=reports.some(row=>row.date===date)?date:reports[0].date;
   const label=make('label','文章 ');label.append(select);
   const button=make('button','列印／存成 PDF');button.type='button';
   const tools=make('div',undefined,'daily-tools');tools.append(label,button);
   const view=make('div');container.replaceChildren(tools,view);
   let turn=0;
   const show=async()=>{
    const current=++turn;view.replaceChildren(make('p','載入中…'));
    try{const report=await load('reports/'+select.value+'.json');if(current===turn)view.replaceChildren(sheet(report));}
    catch{if(current===turn)view.replaceChildren(make('p','暫時無法載入這篇文章，請稍後再試。'));}
   };
   select.onchange=()=>void show();
   button.onclick=()=>{const node=view.querySelector('.daily-sheet');if(node)print(node);};
   await show();
  }catch{container.replaceChildren(make('p','暫時無法載入每日一讀，請稍後再試。'));}
 }
 return {index,mount,day};
})();
