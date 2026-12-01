// Read-only smoke checks against the public deployment. No account tokens,
// private data, mutations, or hosted compiler requests are used.
import assert from 'node:assert/strict';
import {cloudConfig} from '../dist/config.js';

const base=new URL('https://jagadeeshwaran-r.github.io/bytequest/');
const api=cloudConfig.url+'/functions/v1/bytequest-firebase';
const timeout=()=>AbortSignal.timeout(15000);
const checks=[];
async function check(name,fn){
 try{await fn();checks.push(true);console.log('PASS: '+name);}
 catch(error){checks.push(false);console.error('FAIL: '+name+' — '+error.message);}
}
for(const page of ['index.html','leaderboard.html','community.html','studio.html']){
 await check('Public page '+page,async()=>{
  const r=await fetch(new URL(page,base),{signal:timeout(),redirect:'error'});
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-type')||'',/text\/html/i);
  assert.match(await r.text(),/ProSolver/i);
 });
}
const headers={apikey:cloudConfig.publishableKey,Origin:base.origin};
await check('Account API health',async()=>{
 const r=await fetch(api+'/health',{headers,signal:timeout()});
 assert.equal(r.status,200);
 assert.equal((await r.json()).provider,'firebase');
 assert.equal(r.headers.get('access-control-allow-origin'),base.origin);
});
await check('Anonymous private progress request denied',async()=>{
 const r=await fetch(api,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({action:'progress'}),signal:timeout()});
 assert.equal(r.status,401);
});
await check('Unapproved browser origin denied',async()=>{
 const r=await fetch(api+'/health',{headers:{...headers,Origin:'https://example.invalid'},signal:timeout()});
 assert.equal(r.status,403);
 assert.equal(r.headers.get('access-control-allow-origin'),null);
});
console.log(checks.filter(Boolean).length+'/'+checks.length+' public smoke checks passed.');
if(checks.includes(false))process.exitCode=1;
