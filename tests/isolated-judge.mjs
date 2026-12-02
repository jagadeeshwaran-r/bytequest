import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeIsolatedJudge, isolatedProgram, checkIsolatedOutput } from "../supabase/functions/bytequest-firebase/isolated-judge.js";
import { submitSolution } from "../supabase/functions/bytequest-firebase/submissions.js";

const p = { id: "fixture-add", method: "add", params: [{name:"a",type:"int"},{name:"b",type:"int"}], returns:"int", tests:[{args:[2,3],expected:5}] };
const cases = [...p.tests, {args:[-4,9],expected:5,label:"PRIVATE_LABEL_DO_NOT_LEAK"}];
const sources = {
  java:"class Solution { public int add(int a,int b){ return a+b; } }",
  python:"def add(a,b):\n    return a+b\n",
  c:"int add(int a,int b){return a+b;}",
  cpp:"int add(int a,int b){return a+b;}",
};
const ids = {java:91,python:71,c:50,cpp:54};
const token = "11111111-1111-4111-8111-111111111111";
const key = "fixture-not-a-real-secret-123456";
const options = {url:"https://private-judge.example.invalid",apiKey:key,languageIds:ids,sleep:async()=>{}};
const marker = (i,actual) => "__BYTEQUEST_CASE_"+i+"__"+JSON.stringify({ok:true,actual});
const output = [marker(0,5),marker(1,5)].join("\n");
const base64 = s => Buffer.from(s,"utf8").toString("base64");
const json = (x,status=200) => new Response(JSON.stringify(x),{status});
const finished = (extra={}) => ({token,status:{id:3},stdout:base64(output),time:"0.002",memory:4096,...extra});

assert.equal(makeIsolatedJudge({...options,url:"https://ce.judge0.com"}).ready,false);
assert.equal(makeIsolatedJudge({...options,apiKey:"short"}).ready,false);
assert.equal(makeIsolatedJudge({...options,url:"http://private-judge.example.invalid"}).ready,false);
assert.equal(makeIsolatedJudge({...options,languageIds:{...ids,cpp:50}}).ready,false);
assert.equal(makeIsolatedJudge(options).ready,true);
assert.equal(checkIsolatedOutput(output,p,cases).accepted,true);
for(const bad of [marker(0,5),marker(1,5)+"\n"+marker(0,5),output+"\n"+marker(1,5),"__BYTEQUEST_CASE_0__oops\n"+marker(1,5)]) {
  assert.equal(checkIsolatedOutput(bad,p,cases).status,"runtime_error");
}
assert.equal(checkIsolatedOutput(marker(0,5)+"\n"+marker(1,6),p,cases).status,"wrong_answer");

const dir=mkdtempSync(join(tmpdir(),"prosolver-isolated-"));
try {
  const commands={
    java:[["javac","Main.java"],["java","-cp",".","Main"]],
    python:[["python3","solution.py"]],
    c:[["gcc","-std=c11","solution.c","-o","solution-c"],["./solution-c"]],
    cpp:[["g++","-std=c++17","solution.cpp","-o","solution-cpp"],["./solution-cpp"]],
  };
  const filenames={java:"Main.java",python:"solution.py",c:"solution.c",cpp:"solution.cpp"};
  for(const language of Object.keys(sources)){
    const program=isolatedProgram(sources[language],p,cases,language);
    const secretProgram=isolatedProgram(sources[language],p,[{args:[2,3],expected:987654321,label:"PRIVATE_LABEL_DO_NOT_LEAK"}],language);
    assert.ok(!secretProgram.includes("987654321")&&!secretProgram.includes("PRIVATE_LABEL_DO_NOT_LEAK"));
    writeFileSync(join(dir,filenames[language]),program);
    let stdout;
    for(const [bin,...args] of commands[language]){
      const run=spawnSync(bin,args,{cwd:dir,encoding:"utf8",timeout:20000,maxBuffer:256*1024});
      assert.ifError(run.error);
      assert.equal(run.status,0,run.stderr);
      stdout=run.stdout;
    }
    assert.equal(checkIsolatedOutput(stdout,p,cases).accepted,true,language);
  }
  // Actual Java structural cases: list, cycle identity and 2D return values.
  for(const [problem,source,tests] of [
    [{method:"identity",params:[{type:"ListNode"}],returns:"ListNode"},"class Solution { ListNode identity(ListNode x){return x;} }",[{args:[[1,2,3]],expected:[1,2,3]},{args:[null],expected:[]}]],
    [{method:"cycle",params:[{type:"ListNode"}],returns:"ListNode",normalize:"listnode-index"},"class Solution { ListNode cycle(ListNode x){return x.next;} }",[{args:[{values:[1,2,3],pos:1}],expected:1}]],
    [{method:"matrix",params:[{type:"int[][]"}],returns:"int[][]"},"class Solution { int[][] matrix(int[][] x){return x;} }",[{args:[[[1,2],[-3]]],expected:[[1,2],[-3]]}]],
    [{method:"root",params:[{type:"TreeNode"}],returns:"int"},"class Solution { int root(TreeNode x){return x.val;} }",[{args:[[4,null,8]],expected:4}]],
  ]){
    writeFileSync(join(dir,"Main.java"),isolatedProgram(source,problem,tests,"java"));
    for(const [bin,...args] of commands.java){
      const run=spawnSync(bin,args,{cwd:dir,encoding:"utf8",timeout:20000});
      assert.ifError(run.error);assert.equal(run.status,0,run.stderr);
      if(bin==="java")assert.equal(checkIsolatedOutput(run.stdout,problem,tests).accepted,true,run.stdout);
    }
  }
} finally {rmSync(dir,{recursive:true,force:true});}

let posts=0,gets=0;
const judge=makeIsolatedJudge({...options,fetchImpl:async(url,req)=>{
  assert.equal(url.hostname,"private-judge.example.invalid");
  assert.equal(req.redirect,"error");
  assert.equal(req.headers["X-Auth-Token"],key);
  if(req.method==="POST"){
    posts++;
    const body=JSON.parse(req.body);
    assert.equal(body.enable_network,false);
    assert.equal(body.number_of_runs,1);
    assert.equal(body.memory_limit,262144);
    assert.equal(body.max_processes_and_or_threads,64);
    assert.ok(!Object.hasOwn(body,"expected_output"));
    assert.ok(!Buffer.from(body.source_code,"base64").toString().includes("PRIVATE_LABEL"));
    return json({token},201);
  }
  gets++;
  if(gets===1)return json({token,status:{id:1}});
  if(gets===2)return json({error:"busy"},503);
  if(gets===3)return json({token,status:{id:2}});
  return json(finished());
}});
const passed=await judge.run(sources.java,p,cases);
assert.equal(passed.accepted,true);assert.equal(posts,1);assert.equal(gets,4);
assert.equal(passed.runtimeMs,2);assert.equal(passed.memoryBytes,4194304);
assert.equal(passed.total,2);
async function verdict(reply){
  return makeIsolatedJudge({...options,fetchImpl:async(_url,req)=>req.method==="POST"?json({token},201):json(reply)})
    .run(sources.java,p,cases);
}
for(const [id,status] of [[5,"time_limit_exceeded"],[6,"compile_error"],[7,"runtime_error"],[13,"unavailable"],[14,"unavailable"]]){
  const r=await verdict(finished({status:{id},stdout:base64("PRIVATE_LEAK")}));
  assert.equal(r.status,status);assert.equal(r.accepted,false);assert.ok(!JSON.stringify(r).includes("PRIVATE_LEAK"));
}
for(const bad of [{token:"wrong"},{time:null},{memory:"0"},{stdout:"invalid!"},{stdout:base64("PRIVATE_LEAK")}]){
  const r=await verdict(finished(bad));assert.equal(r.accepted,false);assert.ok(!JSON.stringify(r).includes("PRIVATE_LEAK"));
}
let attempts=0;
const lost=makeIsolatedJudge({...options,fetchImpl:async()=>{attempts++;throw Error("unknown POST result");}});
assert.equal((await lost.run(sources.java,p,cases)).status,"unavailable");
assert.equal(attempts,1);
let clock=0;
const pending=makeIsolatedJudge({...options,now:()=>clock,sleep:async ms=>{clock+=ms},deadlineMs:1500,
  fetchImpl:async(_url,req)=>req.method==="POST"?json({token},201):json({token,status:{id:2}})});
assert.equal((await pending.run(sources.java,p,cases)).status,"unavailable");

const body={problemId:p.id,revision:1,language:"java",source:sources.java,nonce:token,shared:false};
let writes=0;
const db={
  existingSubmission:async()=>null,
  privateProblem:async()=>({revision:1,content:{...p,hiddenCount:1},hidden:cases.slice(1)}),
  claimOnlineRun:async()=>true,
  recordSubmission:async(_owner,data)=>{writes++;assert.equal(data.testCount,2);assert.equal(data.suiteKind,"private");return{id:"receipt"};},
};
const fallback={run:async()=>assert.fail("Strict verification must never use a public or legacy judge")};
const run=(isolatedJudge,overrides={})=>submitSolution({owner:"fixture",body,db,benchmarkJudge:fallback,privateJudge:{ready:true,...fallback},isolatedJudge,allowExternalHiddenJudge:true,...overrides});
await assert.rejects(()=>run({ready:false}),e=>e.status===503);
assert.equal((await run({ready:true,run:async()=>({accepted:false,status:"unavailable"})})).accepted,false);
await assert.rejects(()=>run({ready:true,run:async()=>({...passed,total:1})}),e=>e.status===503);
await assert.rejects(()=>run({ready:true,run:async()=>assert.fail("Incomplete private suite must not execute")},{db:{...db,privateProblem:async()=>({revision:1,content:{...p,hiddenCount:2},hidden:cases.slice(1)})}}),e=>e.status===503);
assert.equal(writes,0);
assert.equal((await run({ready:true,run:async(_source,_p,suite)=>{assert.deepEqual(suite,cases);return passed;}})).accepted,true);
assert.equal(writes,1);
console.log("PASS: real four-language harness compilation, structural Java, external comparison, bounded queue polling and fail-closed strict submission routing.");
