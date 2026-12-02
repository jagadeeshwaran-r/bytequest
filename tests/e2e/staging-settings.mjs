/**
 * Shared guard for authenticated staging-only browser tests.
 * No service-role key or production identity is accepted.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { cloudConfig as productionDb } from "../../dist/config.js";
import { firebaseConfig as productionAuth } from "../../dist/firebase-config.js";

const productionSite = "https://jagadeeshwaran-r.github.io";
const required = name => {
  const value=process.env[name];
  if(!value)throw Error("Missing staging setting: "+name);
  return value;
};
export async function stagingSettings() {
  assert.equal(process.env.E2E_ALLOW_MUTATIONS,"staging-only","Explicit staging-only consent required");
  const site=new URL(required("E2E_STAGE_SITE"));
  const db=new URL(required("E2E_STAGE_SUPABASE_URL"));
  const firebaseProject=required("E2E_STAGE_FIREBASE_PROJECT");
  const firebaseKey=required("E2E_STAGE_FIREBASE_KEY");
  const apiKey=required("E2E_STAGE_PUBLISHABLE_KEY");
  for(const url of [site,db]){
    assert.equal(url.protocol,"https:");
    assert.ok(!url.username&&!url.password&&!url.search&&!url.hash);
  }
  assert.notEqual(site.origin,productionSite);
  assert.notEqual(db.origin,new URL(productionDb.url).origin);
  assert.match(db.hostname,/^[a-z]{20}\.supabase\.co$/);
  assert.equal(db.pathname,"/");
  assert.match(apiKey,/^sb_publishable_[A-Za-z0-9_-]+$/);
  assert.notEqual(apiKey,productionDb.publishableKey);
  assert.match(firebaseProject,/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
  assert.notEqual(firebaseProject,productionAuth.projectId);
  assert.notEqual(firebaseKey,productionAuth.apiKey);
  if(!site.pathname.endsWith("/"))site.pathname+="/";
  const endpoint=db.origin+"/functions/v1/bytequest-firebase";
  async function text(path){
    const r=await fetch(new URL(path,site),{redirect:"error",signal:AbortSignal.timeout(15000)});
    assert.ok(r.ok,"Staging frontend preflight failed");
    return await r.text();
  }
  const [cloud,auth]=await Promise.all([text("config.js"),text("firebase-config.js")]);
  assert.ok(cloud.includes(db.origin)&&cloud.includes(apiKey),"Staging frontend database configuration mismatch");
  assert.ok(auth.includes(firebaseProject)&&auth.includes(firebaseKey),"Staging frontend Firebase configuration mismatch");
  assert.ok(!cloud.includes(productionDb.url)&&!auth.includes(productionAuth.projectId)&&!auth.includes(productionAuth.apiKey),"Production configuration present in staging frontend");
  const response=await fetch(endpoint+"/health",{redirect:"error",headers:{apikey:apiKey,Origin:site.origin},signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200,"Staging API health failed");
  const health=await response.json();
  assert.equal(health.projectId,firebaseProject,"Staging API is not bound to staging Firebase");
  assert.equal(response.headers.get("access-control-allow-origin"),site.origin);
  return {site,db,endpoint,apiKey,firebaseProject,firebaseKey};
}

export function playwright() {
  const root=required("E2E_PLAYWRIGHT_ROOT");
  const require=createRequire(resolve(root,"package.json"));
  return require("playwright");
}

/** Prevent accidental production database/Firebase requests and service-worker bypass. */
export async function guardedContext(browser,settings,options={}) {
  const context=await browser.newContext({serviceWorkers:"block",...options});
  await context.route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===productionSite||
       (url.hostname.endsWith(".supabase.co")&&url.origin!==settings.db.origin)||
       url.hostname===productionAuth.authDomain||
       url.href.includes(productionAuth.projectId)||
       url.href.includes(productionAuth.apiKey)||
       (req.postData()||"").includes(productionAuth.apiKey)){
      await route.abort("blockedbyclient");return;
    }
    await route.continue();
  });
  return context;
}

/** Only consume credentials captured from a real, signed-in staging browser. */
export function sessionState(settings,label) {
  const state=JSON.parse(Buffer.from(required("E2E_AUTH_"+label),"base64").toString("utf8"));
  assert.ok(Array.isArray(state.origins));
  const origins=state.origins.filter(o=>o.origin===settings.site.origin);
  assert.equal(origins.length,1,"Expected one staging origin in saved auth state");
  // Strip application drafts/cache; retain Firebase SDK's local persistence.
  return {cookies:[],origins:origins.map(o=>({...o,
    localStorage:(o.localStorage||[]).filter(item=>item.name.startsWith("firebase:")),
    indexedDB:(o.indexedDB||[]).filter(db=>db.name==="firebaseLocalStorageDb"),
  }))};
}

export function expectedOwner(settings,label) {
  const uid=required("E2E_UID_"+label);
  assert.match(uid,/^[A-Za-z0-9_-]{1,128}$/);
  return "firebase:"+settings.firebaseProject+":"+uid;
}
export const fixtureEmail=label=>required("E2E_EMAIL_"+label);
