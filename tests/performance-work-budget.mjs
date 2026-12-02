/**
 * Deterministic work-count regressions. These measure eliminated operations,
 * not real-device latency, throughput or production Core Web Vitals.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFrameTask, createCatalogSnapshot } from "../dist/render-budget.js";
import { certificateResolver } from "../supabase/functions/bytequest-firebase/auth.js";

const callbacks=new Map();
let handle=0,renders=0;
const frame=createFrameTask(()=>renders++,{
  request:callback=>{callbacks.set(++handle,callback);return handle;},
  cancel:id=>callbacks.delete(id),
});
for(let i=0;i<30;i++)frame.schedule();
assert.equal(callbacks.size,1);
assert.equal(renders,0);
const [id,callback]=[...callbacks][0];
callbacks.delete(id);callback();
assert.equal(renders,1,"30 visual events in one frame need only one redraw");
frame.schedule();
const stale=[...callbacks.values()][0];
frame.flush();
assert.equal(renders,2,"Explicit screen changes still render synchronously");
assert.equal(callbacks.size,0);
stale();
assert.equal(renders,2,"A cancelled callback cannot redraw the new screen");
frame.schedule();frame.schedule();
assert.equal(callbacks.size,1);
frame.flush();
assert.equal(renders,3);
console.log("WORK BUDGET: 30 visual events -> 1 render callback (96.7% fewer scheduled renders in synthetic burst)");

const catalog=createCatalogSnapshot();
const rows=[{id:"fixture",revision:1,tests:[{args:[1],expected:1}]}];
const first=catalog.prepare(rows);
assert.equal(first.changed,true);
assert.equal(catalog.prepare(rows).changed,true,"Failed application must not mark catalog current");
catalog.commit(first.signature);
for(let i=0;i<10;i++)assert.equal(catalog.prepare(structuredClone(rows)).changed,false);
assert.equal(catalog.prepare([{...rows[0],revision:2}]).changed,true);
assert.equal(catalog.prepare([{...rows[0],tests:[{args:[1],expected:2}]}]).changed,true);
const another={id:"other",revision:1};
catalog.commit(catalog.prepare([...rows,another]).signature);
assert.equal(catalog.prepare([another,...rows]).changed,true,"Ordering matters");
console.log("WORK BUDGET: 10 identical catalog revalidations -> 0 full catalog rebuilds");

let now=100000,fetches=0,imports=0,certs={current:"certificate-A"};
let failImport=false;
const resolve=certificateResolver(async()=>{
  fetches++;
  return new Response(JSON.stringify(certs),{headers:{"cache-control":"max-age=60"}});
},{
  clock:()=>now,
  importKey:async(cert,alg)=>{
    imports++;
    assert.equal(alg,"RS256");
    if(failImport)throw Error("invalid public certificate");
    return {cert};
  },
});
const header={alg:"RS256",kid:"current"};
const keys=await Promise.all(Array.from({length:50},()=>resolve(header)));
assert.equal(fetches,1);
assert.equal(imports,1);
assert.ok(keys.every(k=>k.cert==="certificate-A"));
await assert.rejects(()=>resolve({alg:"HS256",kid:"current"}));
await assert.rejects(()=>resolve({alg:"RS256",kid:"constructor"}));
assert.equal(imports,1);
console.log("WORK BUDGET: 50 same-key verification lookups -> 1 certificate fetch and 1 key import");
now+=60001;certs={current:"certificate-B",rotated:"certificate-C"};
assert.equal((await resolve(header)).cert,"certificate-B");
assert.equal(imports,2);
assert.equal(fetches,2);
assert.equal((await resolve({alg:"RS256",kid:"rotated"})).cert,"certificate-C");
assert.equal(imports,3);
now+=60001;certs={replacement:"certificate-D"};
await assert.rejects(()=>resolve(header),/Unknown token signing key/);
failImport=true;
await assert.rejects(()=>resolve({alg:"RS256",kid:"replacement"}),/invalid public certificate/);
failImport=false;
assert.equal((await resolve({alg:"RS256",kid:"replacement"})).cert,"certificate-D","Failed import must not be cached");

const app=readFileSync("dist/app.js","utf8");
assert.ok(app.includes('touch("drafts",draftId());persist();editorFrame.schedule()'),
  "Durable draft saving must remain synchronous");
assert.ok(app.includes('if($("mapView").hidden)return;'));
assert.ok(app.includes("appliedCatalog.commit(snapshot.signature)"));
assert.ok(app.includes("const next=await cloud.publicCatalog({force});"));
assert.ok(app.indexOf("if(!snapshot.changed)")<app.indexOf("problems.splice(0,problems.length,...next)"));
assert.ok(app.includes("function updateEditor(){editorFrame.flush();}"));
console.log("PASS: rendering budget, catalog equality/rotation, public key import deduplication and synchronous draft saving.");
