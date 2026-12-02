/**
 * Real staging-only browser + API E2E. Uses genuine Google/Firebase sessions
 * captured out of band from two disposable, non-admin test accounts.
 * Never print authentication state, request bodies or response bodies.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { stagingSettings, playwright, guardedContext, sessionState, expectedOwner, fixtureEmail } from "./staging-settings.mjs";

let currentStep="staging preflight", browser, settings;
async function step(label,fn){
  currentStep=label;
  await fn();
  console.log("PASS: "+label);
}
async function eventually(fn, timeout=45000){
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){
    if(await fn())return;
    await delay(750);
  }
  throw Error("Timed out waiting for expected state");
}
const fixture=Date.now().toString(36)+"-"+randomUUID().slice(0,8);
const id="e2e-sum-"+fixture, title="E2E Sum "+fixture;
const source="class Solution { public int sum(int a, int b) { return a + b; } }";
const problem={
  id,title,topic:"Mathematics",difficulty:"Easy",minutes:5,method:"sum",
  params:[{name:"a",type:"int"},{name:"b",type:"int"}],returns:"int",
  description:"Synthetic staging fixture: return the sum of two integers.",
  constraints:"Both integers are between -100 and 100.",
  starter:"class Solution { public int sum(int a, int b) { return 0; } }",
  reference:source,idea:"Add the two input values.",invariant:"Return their exact sum.",
  complexity:{time:"O(1)",space:"O(1)",tradeoff:"No extra storage is needed."},
  hints:["Use integer addition."],trace:"custom",
  tests:[{args:[2,3],expected:5,label:"Positive"},{args:[-5,2],expected:-3,label:"Negative"}],
};
const hiddenTests=[{args:[-19,-21],expected:-40,label:"E2E_PRIVATE_CASE"}];

async function identity(page,label){
  // Use exactly the SDK and named app used by the deployed application.
  // This reads its existing session; it does not replace or bypass auth.
  const token=await page.evaluate(async()=>{
    const app=await import("https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js");
    const auth=await import("https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js");
    const instance=auth.getAuth(app.getApp("bytequest"));
    await instance.authStateReady();
    if(!instance.currentUser)throw Error("No authenticated staging session");
    return await instance.currentUser.getIdToken();
  });
  const account=await apiToken(token,"account");
  assert.equal(account.user.id,expectedOwner(settings,label));
  assert.equal(account.user.email,fixtureEmail(label));
  assert.equal(account.admin,false,"Fixture accounts must be non-admin");
  return token;
}
async function apiToken(token,action,data={},expected=200){
  const response=await fetch(settings.endpoint,{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(110000),
    headers:{"Content-Type":"application/json",apikey:settings.apiKey,
      Origin:settings.site.origin,...(token?{Authorization:"Bearer "+token}:{})},
    body:JSON.stringify({action,...data}),
  });
  if(response.status!==expected)throw Error(action+" returned HTTP "+response.status+"; expected "+expected);
  return await response.json();
}
async function api(device,action,data={},expected=200){
  // Refresh the genuine Firebase token from the browser before API probes.
  const token=await device.page.evaluate(async()=>{
    const app=await import("https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js");
    const auth=await import("https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js");
    const user=auth.getAuth(app.getApp("bytequest")).currentUser;
    if(!user)throw Error("Signed out");
    return user.getIdToken();
  });
  return apiToken(token,action,data,expected);
}
async function createDevice(label){
  const context=await guardedContext(browser,settings,{storageState:sessionState(settings,label)});
  const page=await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(new URL("index.html#map",settings.site).href,{waitUntil:"domcontentloaded"});
  await page.locator("#syncBadge.synced").waitFor({timeout:90000});
  await identity(page,label);
  return {context,page,label,owner:expectedOwner(settings,label)};
}
async function openProblem(device){
  const {page}=device;
  await page.goto(new URL("index.html?problem="+id+"#practice",settings.site).href,{waitUntil:"domcontentloaded"});
  await page.locator("#syncBadge.synced").waitFor({timeout:90000});
  // The public catalog may have been cached before this fixture was published.
  await page.evaluate(()=>{for(const key of Object.keys(localStorage))if(key.startsWith("bytequest.public-catalog."))localStorage.removeItem(key);});
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator("#syncBadge.synced").waitFor({timeout:90000});
  await page.locator("#codeEditor").waitFor();
  await page.waitForFunction(id=>document.querySelector("#problemSelect")?.value===id,id,{timeout:90000});
  await page.locator("#languageSelect").selectOption("java");
}
async function editProfile(device,label){
  const initial=await api(device,"self");
  assert.equal(initial.admin,false);
  assert.ok(!initial.profile||initial.profile.username.startsWith("e2e_"),"Refuse to edit a non-fixture profile");
  await device.page.goto(new URL("community.html#edit",settings.site).href,{waitUntil:"domcontentloaded"});
  await device.page.locator("#profileEditDialog[open]").waitFor({timeout:90000});
  await device.page.locator("#profileUsername").fill("e2e_"+label.toLowerCase()+"_"+fixture.replaceAll("-","").slice(-12));
  await device.page.locator("#profileName").fill("E2E learner "+label);
  await device.page.locator("#profileBio").fill("Synthetic staging test account");
  await device.page.locator("#profileDiscoverable").check();
  await device.page.locator("#profilePresence").check();
  await device.page.locator("#saveProfileButton").click();
  await device.page.locator("#profileEditDialog").waitFor({state:"hidden",timeout:90000});
  const result=await api(device,"self");
  assert.equal(result.profile.display_name,"E2E learner "+label);
  assert.equal(result.profile.discoverable,true);
  return result.profile;
}
function isActionResponse(response,action){
  try{return response.url()===settings.endpoint&&response.request().postDataJSON()?.action===action;}
  catch{return false;}
}

try{
  settings=await stagingSettings();
  assert.notEqual(expectedOwner(settings,"A"),expectedOwner(settings,"B"));
  assert.notEqual(fixtureEmail("A"),fixtureEmail("B"));
  browser=await playwright().chromium.launch({headless:true});
  let a,b,a2,pa,pb,revision,receipt,submissionBody;
  await step("Two genuine verified Google sessions and anonymous denial",async()=>{
    a=await createDevice("A");b=await createDevice("B");
    await apiToken(null,"progress",{},401);
    await apiToken("invalid-token","account",{},401);
    await api(a,"maintenance-admin-get",{admin:true},403);
    await api(b,"maintenance-admin-get",{admin:true},403);
    assert.equal((await api(a,"account",{owner_id:b.owner})).user.id,a.owner);
  });

  await step("Profile creation/editing through the browser",async()=>{
    pa=await editProfile(a,"A");pb=await editProfile(b,"B");
    assert.notEqual(pa.public_id,pb.public_id);
  });

  await step("Studio draft ownership, publication and hidden-suite privacy",async()=>{
    const draft=await api(a,"studio-save",{problem,published:false,position:999999,revision:0,hiddenTests});
    revision=draft.problem.revision;
    assert.ok(Number.isSafeInteger(revision));
    const own=await api(a,"studio-list");
    assert.ok(own.problems.some(p=>(p.id||p.content?.id)===id));
    const other=await api(b,"studio-list");
    assert.ok(!other.problems.some(p=>(p.id||p.content?.id)===id));
    const published=await api(a,"studio-save",{problem,published:true,position:999999,revision,hiddenTests});
    revision=published.problem.revision;
    assert.ok(Number.isSafeInteger(revision));
    const catalog=await fetch(settings.db.origin+"/rest/v1/bytequest_problems?select=id,content,revision&id=eq."+id,{
      headers:{apikey:settings.apiKey},redirect:"error",signal:AbortSignal.timeout(15000),
    });
    assert.equal(catalog.status,200);
    const rows=await catalog.json();assert.equal(rows.length,1);
    assert.equal(rows[0].revision,revision);
    assert.equal(rows[0].content.hiddenCount,hiddenTests.length);
    assert.ok(!rows[0].content.reference&&!JSON.stringify(rows).includes("E2E_PRIVATE_CASE"));
    await api(b,"reference-read",{problemId:id,revision},403);
    const board=await api(b,"submission-list",{problemId:id});
    assert.equal(board.unlocked,false);
  });

  await step("Browser editor drafts survive refresh, remain private, sync to another device",async()=>{
    await openProblem(a);await openProblem(b);
    const aDraft=source+" // device A "+fixture;
    const bDraft=source+" // device B "+fixture;
    await a.page.locator("#codeEditor").fill(aDraft);
    await b.page.locator("#codeEditor").fill(bDraft);
    await eventually(async()=>(await api(a,"progress")).payload.drafts[id]===aDraft);
    await eventually(async()=>(await api(b,"progress")).payload.drafts[id]===bDraft);
    await a.page.reload({waitUntil:"domcontentloaded"});
    await a.page.locator("#syncBadge.synced").waitFor({timeout:90000});
    await a.page.waitForFunction(value=>document.querySelector("#codeEditor")?.value===value,aDraft);
    assert.equal((await api(b,"progress",{owner_id:a.owner})).payload.drafts[id],bDraft);
    a2=await createDevice("A");
    await openProblem(a2);
    await a2.page.waitForFunction(value=>document.querySelector("#codeEditor")?.value===value,aDraft);
    assert.equal(await b.page.locator("#codeEditor").inputValue(),bDraft);
    await a2.page.setViewportSize({width:390,height:844});
    await a2.page.locator("#codeEditor").waitFor();
    assert.equal(await a2.page.locator("#codeEditor").inputValue(),aDraft);
    await a2.page.setViewportSize({width:1280,height:720});
  });

  await step("Offline draft recovery and cross-device reconciliation",async()=>{
    const offline=source+" // offline "+fixture;
    await a2.context.setOffline(true);
    await a2.page.locator("#codeEditor").fill(offline);
    const local=await a2.page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem("bytequest.user."+owner)||"{}").drafts?.[id],{owner:a2.owner,id});
    assert.equal(local,offline);
    await a2.context.setOffline(false);
    await eventually(async()=>(await api(a2,"progress")).payload.drafts[id]===offline,90000);
    await a.page.reload({waitUntil:"domcontentloaded"});
    await a.page.locator("#syncBadge.synced").waitFor({timeout:90000});
    await a.page.waitForFunction(value=>document.querySelector("#codeEditor")?.value===value,offline,{timeout:90000});
  });

  await step("Java Run passes public tests without recording verified acceptance",async()=>{
    await openProblem(b);
    await b.page.locator("#codeEditor").fill(source);
    const before=await api(b,"submission-history",{problemId:id});
    assert.equal((before.users||[]).length,0);
    await b.page.locator("#runBtn").click();
    await b.page.locator("#resultOutput .result-summary").waitFor({timeout:180000});
    assert.match(await b.page.locator("#resultOutput .result-summary").innerText(),/All cases passed/);
    assert.equal((await api(b,"submission-history",{problemId:id})).users.length,0);
    await api(b,"reference-read",{problemId:id,revision},403);
  });

  await step("Actual server wrong answer and stale revision do not record acceptance",async()=>{
    const data={problemId:id,revision,source:problem.starter,language:"java",nonce:randomUUID(),shared:false,scope:"complete"};
    await api(b,"submission-create",{...data,revision:revision+1},409);
    const wrong=await api(b,"submission-create",data);
    assert.equal(wrong.accepted,false);
    assert.equal(wrong.status,"wrong_answer");
    assert.equal((await api(b,"submission-history",{problemId:id})).users.length,0);
    await delay(5500); // Existing five-second account compiler quota.
  });

  await step("Full-suite Submit via browser, durable acceptance, idempotent retry and reference unlock",async()=>{
    await b.page.locator("#codeEditor").fill(source);
    await b.page.locator("#submitBtn").click();
    const pending=b.page.waitForResponse(r=>isActionResponse(r,"submission-create"),{timeout:120000});
    const dialog=b.page.locator(".submit-confirm[open]");
    await dialog.waitFor();
    const full=dialog.locator("[data-full-verify]");
    if(await full.count())await full.click();
    else await dialog.locator("button[type=submit]").click();
    const response=await pending;
    assert.equal(response.status(),200);
    submissionBody=response.request().postDataJSON();
    const verdict=await response.json();
    assert.equal(verdict.accepted,true);
    assert.equal(verdict.verificationScope,"complete");
    assert.equal(verdict.total,problem.tests.length+hiddenTests.length);
    assert.match(verdict.compiler,/^isolated-java-/,"Strict dedicated judge must be active in staging");
    receipt=verdict.submission.id;
    await eventually(async()=>(await api(b,"progress")).payload.solved[id]>0,90000);
    const history=await api(b,"submission-history",{problemId:id});
    assert.equal(history.users.filter(s=>s.id===receipt).length,1);
    const retry=await api(b,"submission-create",submissionBody);
    assert.equal(retry.submission.id,receipt);
    await api(b,"submission-create",{...submissionBody,source:source+" // changed"},409);
    assert.equal((await api(b,"submission-history",{problemId:id})).users.filter(s=>s.id===receipt).length,1);
    const ref=await api(b,"reference-read",{problemId:id,revision});
    assert.equal(ref.revision,revision);
    assert.equal(ref.reference,source);
    assert.equal((await api(b,"submission-list",{problemId:id})).unlocked,true);
  });

  await step("Real compiler error, runtime error, deadline and four-language verified submissions",async()=>{
    const common={problemId:id,revision,shared:false,scope:"complete"};
    const failures=[
      ["class Solution { int sum( }","compile_error"],
      ["class Solution { int sum(int a,int b){throw new RuntimeException();} }","runtime_error"],
      ["class Solution { int sum(int a,int b){while(true){} } }","time_limit_exceeded"],
    ];
    for(const [source,status] of failures){
      await delay(5500);
      const result=await api(b,"submission-create",{...common,language:"java",source,nonce:randomUUID()});
      assert.equal(result.accepted,false);
      assert.equal(result.status,status);
      assert.equal((await api(b,"submission-history",{problemId:id})).users.length,1);
    }
    const native={
      python:"def sum(a,b):\\n    return a+b\\n",
      c:"int sum(int a,int b){return a+b;}",
      cpp:"int sum(int a,int b){return a+b;}",
    };
    native.python=native.python.replaceAll("\\n","\n");
    for(const [language,source] of Object.entries(native)){
      await delay(5500);
      const result=await api(b,"submission-create",{...common,language,source,nonce:randomUUID()});
      assert.equal(result.accepted,true);
      assert.equal(result.verificationScope,"complete");
      assert.equal(result.total,3);
      assert.match(result.compiler,new RegExp("^isolated-"+language+"-"));
      await api(a,"submission-read",{id:result.submission.id},403);
    }
    assert.equal((await api(b,"submission-history",{problemId:id})).users.length,4);
  });

  await step("Profile refresh, calendar and leaderboard load after accepted solve",async()=>{
    await b.page.goto(new URL("community.html#me",settings.site).href,{waitUntil:"domcontentloaded"});
    await b.page.locator("#profilePanel:not([hidden]) .profile-title").waitFor({timeout:90000});
    assert.match(await b.page.locator(".profile-title").innerText(),/E2E learner B/);
    await b.page.getByText("Solving calendar",{exact:true}).waitFor();
    await b.page.getByText("Solving rhythm",{exact:true}).waitFor();
    const profile=await api(b,"profile",{target:pb.public_id});
    assert.ok(profile.stats.solved>=1);
    await b.page.goto(new URL("leaderboard.html",settings.site).href,{waitUntil:"domcontentloaded"});
    await b.page.locator("#leaderSignedIn:not([hidden])").waitFor({timeout:90000});
    const board=await api(b,"leaderboard",{scope:"global",period:"all",page:0});
    assert.ok(board&&typeof board==="object");
  });

  await step("Friend following, chat retries, read state and presence privacy",async()=>{
    await api(a,"follow",{target:pb.public_id,following:false});
    await api(b,"follow",{target:pa.public_id,following:false});
    await api(a,"follow",{target:pb.public_id,following:true});
    await api(b,"follow",{target:pa.public_id,following:true});
    const nonce=randomUUID(),body="Synthetic E2E "+fixture;
    const data={target:pb.public_id,nonce,body};
    const message=await api(a,"chat-send",data);
    assert.ok(message.message.id);
    const replay=await api(a,"chat-send",data);
    assert.equal(replay.message.id,message.message.id);
    const thread=await api(b,"chat-thread",{target:pa.public_id});
    const received=thread.messages.filter(m=>m.id===message.message.id);
    assert.equal(received.length,1);assert.equal(received[0].body,body);assert.equal(received[0].isOwn,false);
    await api(b,"chat-read",{target:pa.public_id,through:Number(message.message.id)});
    const updated=await api(a,"chat-thread",{target:pb.public_id});
    assert.ok(updated.messages.some(m=>m.id===message.message.id&&m.read===true));
    const own=await api(b,"self");
    const profile=own.profile;
    await api(b,"profile-save",{username:profile.username,display_name:profile.display_name,bio:profile.bio||"",avatar_url:"",discoverable:true,show_presence:false});
    assert.equal((await api(a,"profile-presence",{target:pb.public_id})).presence.visible,false);
    await api(b,"profile-save",{username:profile.username,display_name:profile.display_name,bio:profile.bio||"",avatar_url:"",discoverable:true,show_presence:true});
    const page=randomUUID();
    await api(b,"presence",{page,sequence:1,active:true,idleForMs:0});
    assert.equal((await api(a,"profile-presence",{target:pb.public_id})).presence.online,true);
    await api(b,"presence",{page,sequence:2,active:false,idleForMs:0});
    await api(b,"presence",{page,sequence:1,active:true,idleForMs:0});
    // Other open tabs may be active, so do not assert globally offline here.
    assert.equal((await api(b,"profile-presence",{target:pb.public_id})).presence.visible,true);
    const events=await api(b,"live-events-poll",{after:null});
    assert.ok(events&&typeof events==="object");
  });

  await step("Logout through the UI and second account isolation",async()=>{
    await a.page.goto(new URL("community.html#me",settings.site).href,{waitUntil:"domcontentloaded"});
    await a.page.locator("#profilePanel:not([hidden]) .profile-title").waitFor({timeout:90000});
    await a.page.locator("#profileMenuToggle").click();
    await a.page.locator("#communityAccount").click();
    await a.page.locator("#signedOut:not([hidden])").waitFor({timeout:90000});
    assert.equal((await api(b,"account")).user.id,b.owner);
    assert.ok((await api(b,"progress")).payload.solved[id]>0);
  });
  console.log("PASS: authenticated staging browser/API journey (two isolated accounts, real Firebase, database and dedicated judge).");
} catch {
  // Avoid logging assertions containing tokens, emails, response data or source.
  console.error("FAIL: "+currentStep+" (details intentionally redacted)");
  process.exitCode=1;
} finally {
  if(browser)await browser.close();
}
