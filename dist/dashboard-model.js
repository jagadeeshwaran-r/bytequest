
const DAY_MS=86400000;
function validRangeDay(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const at=Date.parse(value+'T00:00:00Z');
 return Number.isFinite(at)&&new Date(at).toISOString().slice(0,10)===value;
}
export function rollingSolveRange(days=30,now=Date.now()){
 if(![30,90,365].includes(days))throw Error('Choose a supported activity range.');
 const today=new Date(now).toISOString().slice(0,10),end=Date.parse(today+'T00:00:00Z');
 return {start:new Date(end-(days-1)*DAY_MS).toISOString().slice(0,10),end:today};
}
export function rangeKeys(start,end,now=Date.now()){
 const today=new Date(now).toISOString().slice(0,10);
 if(!validRangeDay(start)||!validRangeDay(end)||start>end||end>today)throw Error('Choose a valid date range ending no later than today (UTC).');
 const first=Date.parse(start+'T00:00:00Z'),last=Date.parse(end+'T00:00:00Z'),days=(last-first)/DAY_MS+1;
 if(days>366)throw Error('Choose a date range of up to 366 days.');
 return Array.from({length:days},(_,i)=>new Date(first+i*DAY_MS).toISOString().slice(0,10));
}
export function solveEvents(progress,catalog,now=Date.now()){const map=new Map(catalog.map(p=>[p.id,p]));return Object.entries(progress.solved||{}).filter(([id,at])=>map.has(id)&&Number.isFinite(at)&&at>0&&at<=now).map(([id,at])=>({day:new Date(at).toISOString().slice(0,10),topic:map.get(id).topic}));}
export function bucketSolves(events,{mode='daily',month=new Date().toISOString().slice(0,7),year=new Date().getUTCFullYear(),topic='',now=Date.now(),start=null,end=null}={}){const bounded=start!==null||end!==null;year=Number(year);if(!bounded&&(!Number.isInteger(year)||year<2000||year>2200||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)))throw new Error('Choose a valid date.');if(bounded)mode='daily';const keys=bounded?rangeKeys(start,end,now):mode==='daily'?Array.from({length:new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate()},(_,i)=>month+'-'+String(i+1).padStart(2,'0')):mode==='monthly'?Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0')):Array.from({length:5},(_,i)=>String(year-4+i));const counts=new Map(keys.map(k=>[k,0])),topics=new Map();for(const e of events){if(!e||!/^\d{4}-\d{2}-\d{2}$/.test(e.day)||!Number.isFinite(Date.parse(e.day+'T00:00:00Z'))||new Date(e.day+'T00:00:00Z').toISOString().slice(0,10)!==e.day||e.day>new Date(now).toISOString().slice(0,10)||topic&&e.topic!==topic)continue;const key=e.day.slice(0,mode==='daily'?10:mode==='monthly'?7:4);if(!counts.has(key))continue;counts.set(key,counts.get(key)+1);topics.set(e.topic,(topics.get(e.topic)||0)+1);}return{keys,values:keys.map(k=>counts.get(k)),topics:[...topics].sort((a,b)=>b[1]-a[1]),total:[...counts.values()].reduce((a,b)=>a+b,0)};}

// Monotone cubic interpolation keeps a smooth line inside each pair of data values.
export function smoothPath(points){
 if(!points.length)return '';const f=n=>Number(n.toFixed(2));if(points.length===1)return 'M'+points[0].map(f).join(',');
 const slopes=points.slice(1).map((p,i)=>(p[1]-points[i][1])/(p[0]-points[i][0]));
 const tangents=points.map((_,i)=>i===0?slopes[0]:i===points.length-1?slopes.at(-1):slopes[i-1]*slopes[i]<=0?0:2/(1/slopes[i-1]+1/slopes[i]));
 for(let i=0;i<slopes.length;i++){if(slopes[i]===0){tangents[i]=tangents[i+1]=0;continue;}const a=tangents[i]/slopes[i],b=tangents[i+1]/slopes[i],r=Math.hypot(a,b);if(r>3){tangents[i]=3*a/r*slopes[i];tangents[i+1]=3*b/r*slopes[i];}}
 let path='M'+points[0].map(f).join(',');for(let i=0;i<points.length-1;i++){const a=points[i],b=points[i+1],dx=(b[0]-a[0])/3;path+=' C'+[a[0]+dx,a[1]+dx*tangents[i],b[0]-dx,b[1]-dx*tangents[i+1],...b].map(f).join(',');}return path;
}


// Start profile charts on the latest month with real activity, not an empty new month.
// Never select a future or malformed event; manual month changes remain unrestricted.
export function latestActiveMonth(events=[],now=Date.now()){
 const today=new Date(now).toISOString().slice(0,10);
 let latest='';
 for(const e of events){
  const day=e?.day;
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>today||day<=latest)continue;
  const time=Date.parse(day+'T00:00:00Z');
  if(Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===day)latest=day;
 }
 return (latest||today).slice(0,7);
}

// Chart display helpers; data stays an integer number of accepted solves.
// Cumulative mode starts at zero at the beginning of the chosen window,
// never silently representing lifetime totals.
export function chartValues(values,measure='period'){
 if(measure!=='cumulative')return [...values];
 let running=0;return values.map(n=>(running+=n));
}
export function chartDomain(maxValue){
 const peak=Math.max(0,Math.ceil(Number(maxValue)||0));
 const step=Math.max(1,Math.ceil(peak/4));
 const ticks=Math.max(1,Math.ceil(peak/step));
 return {max:step*ticks,step,ticks};
}
export function straightPath(points){
 if(!points.length)return '';
 const f=n=>Number(n.toFixed(2));
 return points.map((p,i)=>(i?'L':'M')+p.map(f).join(',')).join(' ');
}
export function visiblePeriodCount(keys,mode='daily',now=Date.now()){
 const today=new Date(now).toISOString().slice(0,10);
 const bound=mode==='daily'?today:mode==='monthly'?today.slice(0,7):today.slice(0,4);
 return keys.filter(k=>k<=bound).length;
}
const topicKey=t=>String(t||'').trim().toLocaleLowerCase();
export function topicProgress(catalog=[],skills=[],events=[],opts={}){
 // Count each currently published problem once. The matching insights
 // represent accepted distinct problems, not attempts or arbitrary chart scale.
 const totals=new Map(),seen=new Set();
 for(const p of catalog){
  if(!p?.id||seen.has(p.id)||!p.topic)continue;
  seen.add(p.id);
  const key=topicKey(p.topic);
  if(!totals.has(key))totals.set(key,{name:p.topic,total:0});
  totals.get(key).total++;
 }
 const counts=new Map();
 for(const s of skills){
  const key=topicKey(s.name||s.topic);
  if(key&&Number.isFinite(Number(s.solved))){
   counts.set(key,Math.max(counts.get(key)||0,Math.max(0,Math.floor(Number(s.solved)))));
  }
 }
 const recent=bucketSolves(events,{...opts,topic:''}).topics;
 const period=new Map(recent.map(([topic,n])=>[topicKey(topic),n]));
 return [...totals].map(([key,{name,total}])=>{
  const solved=Math.min(total,counts.get(key)||0);
  const gain=Math.min(solved,Math.max(0,period.get(key)||0));
  return {name,solved,total,period:gain,percent:total?Math.round(100*solved/total):0};
 }).sort((a,b)=>b.percent-a.percent||b.solved-a.solved||a.name.localeCompare(b.name));
}


// Backward-compatible export for charts and existing JavaScript consumers.
export {forecastSolvePace} from './forecast-model.js?v=backtested-1';
