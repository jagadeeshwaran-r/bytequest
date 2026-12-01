import assert from 'node:assert/strict';
import {submitSolution} from '../supabase/functions/bytequest-firebase/submissions.js';

const owner='verified-user';
const body={problemId:'two-sum',revision:4,language:'java',source:'class Solution {}',nonce:'11111111-1111-4111-8111-111111111111',shared:false};
const existing={id:'saved-acceptance',problem_id:body.problemId,problem_revision:4,language:body.language,source:body.source,benchmark_version:'bq-private-v1',shared:false};
let reads=0;
const db={
 existingSubmission:async(who,nonce)=>{assert.equal(who,owner);assert.equal(nonce,body.nonce);reads++;return existing;},
 privateProblem:async()=>assert.fail('Idempotent retries must not compile or fetch a new suite'),
 claimOnlineRun:async()=>assert.fail('Retries must not consume a new quota'),
 recordSubmission:async()=>assert.fail('Retries must not duplicate records')
};
const run=patch=>submitSolution({owner,body:{...body,...patch},db});
const replay=await run({});
assert.equal(replay.accepted,true);
assert.equal(replay.submission.id,existing.id);
for(const patch of [{revision:5},{revision:3},{source:'class Other {}'},{problemId:'valid-anagram'},{language:'python'},{scope:'public'}]){
 await assert.rejects(()=>run(patch),e=>e.status===409,'A reused nonce must not replay acceptance for a different attempt');
}
existing.benchmark_version='bq-public-only-v1';
assert.equal((await run({scope:'public'})).verificationScope,'public');
await assert.rejects(()=>run({scope:'public',revision:5}),e=>e.status===409);
assert.equal(reads,9);
console.log('PASS: submission retry identity, revision and scope binding.');
