/**
 * Low-volume public performance observation. No authenticated traffic, judge
 * calls, concurrency or mutations. Measurements describe this runner only;
 * HTTP timings are not browser Core Web Vitals or a load test.
 */
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { cloudConfig } from "../dist/config.js";

const site = "https://jagadeeshwaran-r.github.io/bytequest/";
const api = cloudConfig.url + "/functions/v1/bytequest-firebase";
const targets = [
  ["Problems HTML", site + "index.html", {}],
  ["Profile HTML", site + "community.html", {}],
  ["Leaderboard HTML", site + "leaderboard.html", {}],
  ["Account API health", api + "/health", { apikey: cloudConfig.publishableKey }],
  ["Public maintenance status", api + "/maintenance", { apikey: cloudConfig.publishableKey }],
  ["Published catalog", cloudConfig.url + "/rest/v1/bytequest_problems?select=id,content,position,revision&published=eq.true&order=position.asc,id.asc&limit=1000", { apikey: cloudConfig.publishableKey }],
];
const percentile = (sorted,p) => sorted[Math.max(0,Math.ceil(sorted.length*p)-1)];
const report = [];
for (const [name,url,headers] of targets) {
  const samples = [];
  let failed = 0;
  for (let i=0;i<5;i++) {
    const started=performance.now();
    try {
      const res=await fetch(url,{headers,redirect:"error",signal:AbortSignal.timeout(15000)});
      const headerMs=performance.now()-started;
      if(!res.ok){await res.body?.cancel();throw Error("HTTP "+res.status);}
      const body=await res.arrayBuffer();
      samples.push({headerMs:Math.round(headerMs),totalMs:Math.round(performance.now()-started),decodedBytes:body.byteLength});
    } catch {failed++;}
    await delay(250);
  }
  const times=samples.map(s=>s.totalMs).sort((a,b)=>a-b);
  const headersTimes=samples.map(s=>s.headerMs).sort((a,b)=>a-b);
  report.push({name,samples:samples.length,failed,
    p50Ms:times.length?percentile(times,.5):null,
    maxMs:times.at(-1)??null,
    medianHeaderMs:headersTimes.length?percentile(headersTimes,.5):null,
    decodedBytes:samples.at(-1)?.decodedBytes??null});
}
console.log(JSON.stringify({at:new Date().toISOString(),runner:process.platform,
  note:"Five sequential requests per target. Connection reuse and runner location affect measurements. Not p95 or load-test evidence.",report},null,2));
if(report.some(r=>r.failed))process.exitCode=1;
