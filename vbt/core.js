'use strict';
// Pure calculations shared by import and entry screens. MV only, m/s.
function summarize(load, velocities, limit=15, reps=velocities.length) {
 if(typeof load!=='number'||!Number.isFinite(load)||load<0||!Number.isInteger(reps)||reps<1||reps>1000||!Array.isArray(velocities)||velocities.length>reps||velocities.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<=0)||!Number.isFinite(limit)||limit<=0||limit>=100) throw Error('Invalid set');
 if(velocities.length!==0&&velocities.length!==reps) throw Error('Incomplete velocities');
 let best=null,firstCrossing=null;
 const losses=velocities.map((v,i)=>{best=Math.max(best||0,v);const loss=100*(best-v)/best;if(firstCrossing===null&&loss+1e-9>=limit)firstCrossing=i+1;return loss});
 return {reps,volumeKg:load*reps,bestVelocity:best,meanVelocity:velocities.length?velocities.reduce((a,b)=>a+b,0)/reps:null,finalLoss:losses.length?losses.at(-1):null,maxLoss:losses.length?Math.max(...losses):null,firstCrossing,losses};
}
// Canonical CSV: date,exercise,set,load_kg,rep,mv_m_s. Reject ambiguous imports.
function parseCSV(input){
 if(typeof input!=='string'||input.length>1000000)throw Error('Invalid CSV size');
 const lines=input.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 if(lines.shift()!=='date,exercise,set,load_kg,rep,mv_m_s')throw Error('Unsupported header');
 const groups=new Map();
 for(const line of lines){
  const a=line.split(',');if(a.length!==6||a.some(x=>!x.trim())||a.some(x=>x.includes('"')))throw Error('Invalid CSV row');
  const [date,exercise,s,l,r,v]=a;const set=Number(s),load=Number(l),rep=Number(r),mv=Number(v);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!Number.isInteger(set)||set<1||!Number.isInteger(rep)||rep<1||!Number.isFinite(load)||load<0||!Number.isFinite(mv)||mv<=0)throw Error('Invalid CSV values');
  const key=JSON.stringify([date,exercise,set]);if(!groups.has(key))groups.set(key,{date,exercise,set,load,rows:new Map()});
  const g=groups.get(key);if(g.load!==load||g.rows.has(rep))throw Error('Duplicate rep or inconsistent load');g.rows.set(rep,mv);
 }
 if(!groups.size)throw Error('Empty CSV');
 return Array.from(groups.values(),g=>{const velocities=Array.from(g.rows.keys()).sort((a,b)=>a-b).map((r,i)=>{if(r!==i+1)throw Error('Missing rep');return g.rows.get(r)});return {date:g.date,exercise:g.exercise,set:g.set,load:g.load,velocities,...summarize(g.load,velocities)}});
}
if(typeof module!=='undefined')module.exports={summarize,parseCSV};
