import {javaLiteral} from './judge.js';
export const parameterTypes=['int','int[]','int[][]','boolean','String','ListNode','TreeNode'];
export const returnTypes=parameterTypes.filter(t=>t!=='TreeNode');
export function slugFor(title){
 const slug=String(title).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64).replace(/-+$/,'');
 return /^[a-z]/.test(slug)?(slug.length===1?slug+'-1':slug):slug?'p-'+slug.slice(0,62):'';
}
export function starterFor(method,returns,params){
 return 'class Solution {\n    public '+returns+' '+(method||'solve')+'('+params.map((p,i)=>p.type+' '+(p.name||'arg'+(i+1))).join(', ')+') {\n        throw new UnsupportedOperationException("Your turn");\n    }\n}';
}
function integer(s){
 if(!/^[+-]?\d+$/.test(String(s).trim()))throw Error('Enter an integer.');
 return Number(s);
}
function list(s,nullable=false){
 s=s.trim();if(s.startsWith('[')){const v=JSON.parse(s);if(!Array.isArray(v))throw Error('Enter a list.');return v;}
 if(!s)return [];
 return s.split(',').map(x=>nullable&&x.trim()==='null'?null:integer(x));
}
export function parseValue(text,type,cycle='-1'){
 const s=String(text),t=s.trim();let value;
 switch(type){
 case 'String': value=s;break;
 case 'int':value=integer(t);break;
 case 'boolean':if(!['true','false'].includes(t))throw Error('Choose true or false.');value=t==='true';break;
 case 'int[]':value=list(t);break;
 case 'int[][]':value=t.startsWith('[')?JSON.parse(t):t?t.split(/[;\n]/).map(x=>list(x)):[];break;
 case 'TreeNode':value=t==='null'?null:list(t,true);break;
 case 'ListNode':{
  if(t==='null'){if(cycle.trim()!=='-1')throw Error('An empty list cannot have a cycle.');value=null;break;}
  const values=list(t),pos=integer(cycle);
  value=pos===-1?values:{values,pos};break;
 }
 default:throw Error('Unsupported type.');
 }
 javaLiteral(value,type);return value;
}
export function formatValue(value,type){
 if(type==='String')return typeof value==='string'?value:'';
 if(type==='ListNode'&&value&&typeof value==='object'&&!Array.isArray(value))value=value.values;
 if(Array.isArray(value)){
  if(type==='int[][]')return JSON.stringify(value);
  return '['+value.map(x=>x===null?'null':String(x)).join(', ')+']';
 }
 return value===undefined?'':String(value);
}
export function expectedType(returns,normalize){return normalize==='listnode-index'?'int':returns;}
