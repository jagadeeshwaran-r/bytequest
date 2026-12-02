/**
 * Submission validation and orchestration for the authenticated service API.
 * Client-provided scope is validated before selecting a judge; only accepted
 * server results are recorded here. Browser-only practice is a separate flow.
 * @module submissions
 */
import {requiresJavaStructures} from './domain/java-structures.js';
import {HttpError} from './handler.js';
/**
 * Validate the wire contract and normalize optional explanation fields.
 * The returned sharing flag respects legacy public-only client privacy.
 * @param {object} body - Submission payload from the authenticated API.
 * @returns {object} Normalized submission fields.
 * @throws {HttpError} If the contract is invalid.
 */
export function validateSubmission(body){
 if(typeof body.problemId!=='string'||!/^[a-z][a-z0-9-]{1,63}$/.test(body.problemId)||!['java','python','c','cpp'].includes(body.language)||typeof body.source!=='string'||!body.source.trim()||body.source.length>60000||!Number.isSafeInteger(body.revision)||body.revision<1)throw new HttpError(400,'Choose a current problem, language and solution under 60 KB.');
 if(typeof body.nonce!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.nonce)||typeof body.shared!=='boolean')throw new HttpError(400,'Confirm your submission and sharing preference.');
 if(!['complete','public'].includes(body.scope??'complete'))throw new HttpError(400,'Choose a valid verification scope.');
 if(body.showcase!==undefined&&typeof body.showcase!=='boolean')throw new HttpError(400,'Choose a valid public-showcase setting.');
 if(body.scope==='public'&&body.language!=='java')throw new HttpError(400,'Public-only verification currently supports Java.');
 // Compatibility: old cached clients explicitly promised a private public-only
 // submission. Publish ONLY when the new confirmation UI sends both flags.
 // Future public-showcase clients default both to true.
 const publishPublic=body.scope==='public'&&body.showcase===true&&body.shared===true;
 const data={problemId:body.problemId,language:body.language,source:body.source,
  revision:body.revision,nonce:body.nonce,
  shared:body.scope==='public'?publishPublic:body.shared,scope:body.scope??'complete'};
 for(const [key,max] of [['approach',5000],['timeComplexity',80],['spaceComplexity',80]]){if(typeof (body[key]??'')!=='string'||(body[key]||'').length>max)throw new HttpError(400,'Keep your explanation and complexity notes within their limits.');data[key]=(body[key]||'').trim();}return data;
}
/**
 * Verify a solution against its requested problem revision and allowed suite.
 * An existing acceptance can be replayed only for the same attempt identity.
 * @param {object} options - Trusted owner, request body and server dependencies.
 * @returns {Promise<object>} Submission verdict and verification metadata.
 * @throws {HttpError} On invalid input, stale revision or conflicting retry.
 */
export async function submitSolution({owner,body,db,benchmarkJudge,privateJudge,isolatedJudge,allowExternalHiddenJudge=false}){
 const data=validateSubmission(body),existing=await db.existingSubmission(owner,data.nonce);
 if(existing){
  const wasPublicOnly=existing.benchmark_version==='bq-public-only-v1';
  if(existing.problem_id!==data.problemId||existing.problem_revision!==data.revision||existing.source!==data.source||
     existing.language!==data.language||wasPublicOnly!==(data.scope==='public'))
    throw new HttpError(409,'This retry does not match the original submission, problem revision or verification scope.');
  return{accepted:true,status:'accepted',submission:publicOwn(existing),
    verificationScope:wasPublicOnly?'public':'complete',
    message:wasPublicOnly?'Your public-test acceptance is already saved. Hidden tests were not checked.':'Your accepted submission is already saved.'};
 }
 const row=await db.privateProblem(data.problemId);if(!row)throw new HttpError(404,'Problem not found.');if(row.revision!==data.revision)throw new HttpError(409,'This problem changed. Reload it before submitting.');
 if(requiresJavaStructures(row.content)&&data.language!=='java')throw new HttpError(400,'Linked-list and tree problems currently support Java submissions only.');
 const hasHidden=(row.hidden||[]).length>0||Number(row.content.hiddenCount)>0;
 // This explicit option verifies *published public cases only* on the server.
 // It cannot assert hidden-suite acceptance or earn a private-suite benchmark.
 const publicOnly=data.scope==='public';
 if(!isolatedJudge&&hasHidden&&!publicOnly&&!privateJudge?.ready&&!allowExternalHiddenJudge)throw new HttpError(503,'This problem requires a configured private Java judge. Hidden cases remain private by default.');
 if(hasHidden&&data.language!=='java'&&!isolatedJudge)throw new HttpError(400,'Private test submissions currently support Java only.');
 if(hasHidden&&!publicOnly&&!row.hidden?.length)throw new HttpError(503,'The private suite is unavailable. No acceptance was recorded.');
 if(isolatedJudge&&!isolatedJudge.ready)throw new HttpError(503,'The isolated judge is not configured. No verified submission was recorded.');
 if(isolatedJudge&&hasHidden&&!publicOnly&&Number(row.content.hiddenCount||0)>0&&Number(row.content.hiddenCount)!==row.hidden.length)throw new HttpError(503,'The private suite is incomplete. No acceptance was recorded.');
 if(!await db.claimOnlineRun(owner))throw new HttpError(429,'Wait 5 seconds between submissions. Online execution allows up to 60 runs per hour.');
 let result;
 if(isolatedJudge){
  const cases=publicOnly?row.content.tests:[...row.content.tests,...(row.hidden||[])];
  const verdict=await isolatedJudge.run(data.source,row.content,cases,data.language);
  if(!verdict.accepted)return {...verdict,verificationScope:publicOnly?'public':'complete'};
  if(verdict.status!=='accepted'||verdict.total!==cases.length||verdict.passed!==cases.length||!cases.length)
   throw new HttpError(503,'The isolated judge returned an incomplete verdict.');
  result={...verdict,benchmarkVersion:publicOnly?'bq-public-only-v1':verdict.benchmarkVersion,
    message:publicOnly?'All published public cases passed in the isolated judge. Hidden cases were not checked.':verdict.message};
 }else if(publicOnly){
  const verdict=await benchmarkJudge.run(data.source,row.content,row.content.tests,'java',{publicCasesOnly:true});
  if(!verdict.accepted)return {...verdict,verificationScope:'public'};
  result={...verdict,verificationScope:'public',
    message:'All '+row.content.tests.length+' published public cases passed on the server.'+
      (hasHidden?' Private hidden cases were NOT checked.':' No hidden cases were required.')+
      (data.shared?' Your accepted solution is published on the public-test community showcase.':
        ' Your accepted solution was saved privately using an earlier client. Publish it from My submissions.'),
    // Never mix public-only records from hidden problems into full-judge rankings.
    benchmarkVersion:'bq-public-only-v1'};
 }else if(hasHidden&&privateJudge?.ready){
  const verdict=await privateJudge.run(data.source,row.content,[...row.content.tests,...row.hidden]);
  if(!verdict.accepted)return{...verdict,status:['compile_error','runtime_error','time_limit_exceeded','wrong_answer','unavailable'].includes(verdict.status)?verdict.status:'wrong_answer'};
  result={accepted:true,status:'accepted',runtimeMs:verdict.runtimeMs??null,memoryBytes:verdict.memoryBytes??null,memoryMetric:'process_peak_rss',compiler:'trusted-private-java',benchmarkVersion:'bq-private-v1',total:row.content.tests.length+row.hidden.length,message:verdict.message};
 }else if(hasHidden&&allowExternalHiddenJudge){
  // Hosted compiler fallback: the full suite runs ONLY on the server, not in the
  // browser. Hidden inputs are transmitted to Wandbox, the existing compiler
  // provider; do not expose diagnostics, outputs, expected values, or failures.
  const verdict=await benchmarkJudge.run(data.source,row.content,[...row.content.tests,...row.hidden],'java');
  if(!verdict.accepted){
   // Do not ever forward private cases, actual output, or remote diagnostics.
   const status=['unavailable','compile_error','runtime_error','time_limit_exceeded','wrong_answer'].includes(verdict.status)?verdict.status:'unavailable';
   return{accepted:false,status,message:status==='unavailable'?'The server-side Java judge is temporarily unavailable. Retry shortly.':status==='compile_error'?'Java could not compile in the hosted judge. Check your code using Run.':status==='runtime_error'?'The private suite stopped on a runtime error.':status==='time_limit_exceeded'?'The private suite exceeded the execution time limit.':'The submission did not pass every test. Recheck edge cases.'};
  }
  result={accepted:true,status:'accepted',runtimeMs:verdict.runtimeMs??null,memoryBytes:verdict.memoryBytes??null,memoryMetric:verdict.memoryMetric||'process_peak_rss',compiler:verdict.compiler,benchmarkVersion:verdict.benchmarkVersion,total:row.content.tests.length+row.hidden.length,message:'All server-side tests passed.'};
 }else result=await benchmarkJudge.run(data.source,row.content,row.content.tests,data.language,{publicCasesOnly:!hasHidden&&data.language==='java'});
 if(!result.accepted)return result;
 // Public-runner results can be showcased but NEVER enter the full-suite
 // benchmark. The public board partitions by Java provider.
 const alternate=result.compiler==='judge0-java-17';
 if(alternate)result.message=String(result.message||'All published public tests passed.')+
  ' Executed on the alternate JDK 17 judge; rankings compare only this provider and cannot confirm hidden tests.';
 const submission=await db.recordSubmission(owner,{...data,runtimeMs:result.runtimeMs,memoryBytes:result.memoryBytes,memoryMetric:result.memoryMetric,compiler:result.compiler,benchmarkVersion:result.benchmarkVersion,suiteKind:hasHidden&&!publicOnly?'private':'public',testCount:result.total});
 return{...result,submission,verificationScope:publicOnly?'public':'complete'};
}
function publicOwn(s){return{id:s.id,language:s.language,runtime_ms:s.runtime_ms,memory_bytes:s.memory_bytes,compiler:s.compiler,shared:s.shared,created_at:s.created_at};}
