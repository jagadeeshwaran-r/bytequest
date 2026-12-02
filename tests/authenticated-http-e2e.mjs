/**
 * Authenticated HTTP integration test with real RS256 verification and real
 * Cloud/handler code. Database, identity issuer and judge are fixtures.
 * This is not a test of the deployed Google, Supabase or sandbox services.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { generateKeyPair, SignJWT } from "jose";
import { Cloud } from "../dist/cloud.js";
import { blankProgress, mergeProgress } from "../dist/progress.js";
import { createHandler, HttpError } from "../supabase/functions/bytequest-firebase/handler.js";
import { verifyFirebaseToken } from "../supabase/functions/bytequest-firebase/auth.js";

const projectId = "prosolver-fixture";
const origin = "https://fixture.example.invalid";
const prefix = "firebase:" + projectId + ":";
const alice = prefix + "alice", bob = prefix + "bob";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const evil = await generateKeyPair("RS256");
const now = Math.floor(Date.now()/1000);

async function token(uid, patch = {}, key = privateKey) {
  return new SignJWT({
    sub:uid, iss:"https://securetoken.google.com/"+projectId, aud:projectId,
    iat:now, exp:now+3600, auth_time:now, email:uid+"@example.invalid",
    email_verified:true, firebase:{sign_in_provider:"google.com"}, ...patch,
  }).setProtectedHeader({alg:"RS256",kid:"fixture"}).sign(key);
}
const tokens = { [alice]:await token("alice"), [bob]:await token("bob") };
const progress = new Map(), submissions = new Map();
const clone = x => structuredClone(x);
let conflictCount = 0, writes = 0, judgeCalls = 0, judgeDown = false;
const problem = {
  id:"fixture-sum", method:"sum", returns:"int", params:[{name:"x",type:"int"}],
  tests:[{args:[2],expected:2},{args:[0],expected:0}], hiddenCount:1,
};
const hidden = [{args:[-3],expected:-3}];

const db = {
  async touchAccount(identity) { assert.ok([alice,bob].includes(identity.id)); },
  async isEditor() { return false; },
  async isLibraryAdmin() { return false; },
  async progress(owner) { return clone(progress.get(owner) || null); },
  async sync(owner,payload,revision) {
    const current=progress.get(owner)||{payload:blankProgress(),revision:0};
    if(current.revision!==revision){conflictCount++;return {...clone(current),applied:false};}
    const row={payload:clone(payload),revision:revision+1};
    progress.set(owner,row);
    return {...clone(row),applied:true};
  },
  async privateProblem(id) { return id===problem.id?{content:problem,revision:1,hidden}:null; },
  async claimOnlineRun() { return true; },
  async existingSubmission(owner,nonce) { return submissions.get(owner+":"+nonce)||null; },
  async recordSubmission(owner,data) {
    writes++;
    const saved={id:randomUUID(),problem_id:data.problemId,problem_revision:data.revision,
      source:data.source,language:data.language,benchmark_version:data.benchmarkVersion,
      shared:data.shared,runtime_ms:data.runtimeMs,memory_bytes:data.memoryBytes,compiler:data.compiler};
    submissions.set(owner+":"+data.nonce,saved);
    return {id:saved.id,language:saved.language};
  },
  async reference(owner,id,revision) {
    if(![...submissions.entries()].some(([key,s])=>key.startsWith(owner+":")&&s.problem_id===id&&s.problem_revision===revision))
      throw new HttpError(403,"Reference locked");
    return {reference:"class Solution { int sum(int x){return x;} }",revision};
  },
};
const handler=createHandler({
  projectId,allowedOrigins:[origin],
  verifyToken:t=>verifyFirebaseToken(t,{projectId,keyResolver:async()=>publicKey}),
  db,isolatedJudge:{ready:true,run:async(source,p,cases)=>{
    judgeCalls++;
    assert.equal(p.id,problem.id);assert.deepEqual(cases,[...problem.tests,...hidden]);
    if(judgeDown)return {accepted:false,status:"unavailable"};
    if(source.includes("return 0"))return {accepted:false,status:"wrong_answer"};
    return {accepted:true,status:"accepted",passed:3,total:3,runtimeMs:3,memoryBytes:4096,
      memoryMetric:"process_peak_rss",compiler:"fixture-isolated",benchmarkVersion:"bq-isolated-v1"};
  }},
  benchmarkJudge:{run:async()=>assert.fail("No strict-mode fallback")},
});

// A real loopback HTTP boundary: request serialization, headers and response
// status are exercised through fetch, not by invoking the handler in tests.
const server=createServer(async(req,res)=>{
  try{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const request=new Request("http://127.0.0.1"+req.url,{
      method:req.method,headers:req.headers,...(req.method==="POST"?{body:Buffer.concat(chunks)}:{}),
    });
    const reply=await handler(request);
    res.writeHead(reply.status,Object.fromEntries(reply.headers));
    res.end(Buffer.from(await reply.arrayBuffer()));
  }catch{res.writeHead(500);res.end();}
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const url="http://127.0.0.1:"+server.address().port;
const send=(body,jwt,site=origin)=>fetch(url,{method:"POST",headers:{
  "Content-Type":"application/json",Origin:site,...(jwt?{Authorization:"Bearer "+jwt}:{}),
},body:JSON.stringify(body)});
const client=owner=>{
  const cloud=new Cloud(()=>{},{
    config:{url:"https://fixture.example.invalid",publishableKey:"sb_publishable_fixture"},
    sessionFactory:()=>({tokenFor:async id=>{assert.equal(id,owner);return tokens[id];}}),
    fetchImpl:(_url,options)=>fetch(url,{...options,headers:{...options.headers,Origin:origin}}),
    storage:null,
  });
  cloud.user={id:owner};
  return cloud;
};
function draft(id,value,at=Date.now()){
  return {...blankProgress(),drafts:{[id]:value},modified:{[id]:{drafts:at}}};
}
try{
  assert.equal((await send({action:"progress"},null)).status,401);
  for(const bad of [await token("alice",{email_verified:false}),await token("alice",{aud:"wrong"}),await token("alice",{exp:now-60}),await token("alice",{firebase:{sign_in_provider:"custom"}}),await token("alice",{},evil.privateKey)]){
    assert.equal((await send({action:"account"},bad)).status,401);
  }
  assert.equal((await send({action:"progress"},tokens[alice],"https://evil.invalid")).status,403);
  const a=client(alice),a2=client(alice),b=client(bob);
  assert.equal((await a.account(alice)).user.id,alice);
  assert.equal((await b.account(bob)).user.id,bob);
  assert.equal((await a.account(alice)).admin,false);
  const denial=await send({action:"maintenance-admin-get",admin:true,owner_id:bob},tokens[alice]);
  assert.equal(denial.status,403);

  await a.syncProgress(alice,draft("fixture-sum","A private draft"),mergeProgress);
  await b.syncProgress(bob,draft("fixture-sum","B private draft"),mergeProgress);
  assert.equal((await a2.request("progress")).payload.drafts["fixture-sum"],"A private draft");
  assert.equal((await b.request("progress",{owner_id:alice})).payload.drafts["fixture-sum"],"B private draft");
  const base=await a.request("progress");
  const old=await a2.request("progress");
  assert.equal(base.revision,old.revision);
  await a.request("sync",{payload:mergeProgress(base.payload,draft("device-one","one")),revision:base.revision});
  const stale=await a2.request("sync",{payload:mergeProgress(old.payload,draft("device-two","two")),revision:old.revision});
  assert.equal(stale.applied,false);assert.ok(conflictCount>0);
  await a2.syncProgress(alice,draft("device-two","two"),mergeProgress);
  const merged=(await a.request("progress")).payload;
  assert.equal(merged.drafts["device-one"],"one");
  assert.equal(merged.drafts["device-two"],"two");
  assert.equal((await b.request("progress")).payload.drafts["device-one"],undefined);

  const request={problemId:problem.id,revision:1,language:"java",
    source:"class Solution { int sum(int x){return x;} }",nonce:randomUUID(),shared:false};
  await assert.rejects(()=>a.request("reference-read",{problemId:problem.id,revision:1}),e=>e.httpStatus===403);
  await assert.rejects(()=>a.request("submission-create",{...request,revision:2}),e=>e.httpStatus===409);
  judgeDown=true;
  assert.equal((await a.request("submission-create",request)).status,"unavailable");
  assert.equal(writes,0);
  judgeDown=false;
  assert.equal((await a.request("submission-create",{...request,nonce:randomUUID(),source:"class Solution { int sum(int x){return 0;} }"})).status,"wrong_answer");
  assert.equal(writes,0);
  const accepted=await a.request("submission-create",request);
  assert.equal(accepted.accepted,true);assert.equal(writes,1);
  const count=judgeCalls;
  const retry=await a2.request("submission-create",request);
  assert.equal(retry.submission.id,accepted.submission.id);
  assert.equal(writes,1);assert.equal(judgeCalls,count);
  await assert.rejects(()=>a.request("submission-create",{...request,source:request.source+" // changed"}),e=>e.httpStatus===409);
  assert.equal((await a.request("reference-read",{problemId:problem.id,revision:1})).revision,1);
  await assert.rejects(()=>b.request("reference-read",{problemId:problem.id,revision:1}),e=>e.httpStatus===403);
  // A cached account cannot make requests for a different signed-in identity.
  a.user={id:bob};
  await assert.rejects(()=>a.request("progress",{},alice),/Sign in/);
  console.log("PASS: authenticated HTTP, JWT rejection, owner isolation, two-device CAS recovery, admin denial, strict submission verdict and replay boundaries.");
} finally {
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
