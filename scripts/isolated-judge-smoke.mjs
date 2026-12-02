/**
 * Synthetic-only deployment probe. Never uses real problem data or student code.
 * Run against the dedicated staging judge after operator isolation checks.
 */
import assert from "node:assert/strict";
import { makeIsolatedJudge } from "../supabase/functions/bytequest-firebase/isolated-judge.js";

const judge = makeIsolatedJudge({
  url: process.env.BYTEQUEST_ISOLATED_JUDGE_URL,
  apiKey: process.env.BYTEQUEST_ISOLATED_JUDGE_KEY,
  languageIds: {
    java: Number(process.env.BYTEQUEST_ISOLATED_JAVA_ID),
    python: Number(process.env.BYTEQUEST_ISOLATED_PYTHON_ID),
    c: Number(process.env.BYTEQUEST_ISOLATED_C_ID),
    cpp: Number(process.env.BYTEQUEST_ISOLATED_CPP_ID),
  },
});
assert.ok(judge.ready, "Missing dedicated judge configuration");

const problem = {
  method: "add", returns: "int",
  params: [{name:"a",type:"int"},{name:"b",type:"int"}],
};
const cases = [{args:[2,3],expected:5},{args:[-7,3],expected:-4}];
const fixtures = {
  java: ["class Solution { int add(int a,int b){return a+b;} }","class Solution { int add(int a,int b){return 0;} }"],
  python: ["def add(a,b):\n    return a+b\n","def add(a,b):\n    return 0\n"],
  c: ["int add(int a,int b){return a+b;}","int add(int a,int b){return 0;}"],
  cpp: ["int add(int a,int b){return a+b;}","int add(int a,int b){return 0;}"],
};
for (const [language,[correct,wrong]] of Object.entries(fixtures)) {
  const good = await judge.run(correct,problem,cases,language);
  assert.equal(good.status,"accepted",language+" correct solution");
  assert.equal(good.total,cases.length);
  const bad = await judge.run(wrong,problem,cases,language);
  assert.equal(bad.status,"wrong_answer",language+" incorrect solution");
  console.log(language + ": correct and incorrect synthetic verdicts verified");
}
const invalid = await judge.run("class Solution { int add( }",problem,cases,"java");
assert.equal(invalid.status,"compile_error");
const crash = await judge.run("class Solution { int add(int a,int b){throw new RuntimeException();} }",problem,cases,"java");
assert.equal(crash.status,"runtime_error");
const timeout = await judge.run("class Solution { int add(int a,int b){while(true){} } }",problem,cases,"java");
assert.equal(timeout.status,"time_limit_exceeded");
const recovery = await judge.run(fixtures.java[0],problem,cases,"java");
assert.equal(recovery.status,"accepted");
console.log("PASS: dedicated host verdicts, deadline enforcement and post-timeout recovery.");
