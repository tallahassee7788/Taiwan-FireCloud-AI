import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{active,tick} from './index.mjs';
const t=s=>Date.parse('2026-12-28T'+s+'+08:00');
function harness(status=204){
 const calls=[],stages=[];
 const fetcher=async(url,opts)=>{
  calls.push({url,...opts});
  assert.equal(url,'https://api.github.com/repos/tallahassee7788/Taiwan-FireCloud-AI/actions/workflows/v50_satellite_schedule.yml/dispatches');
  assert.equal(opts.method,'POST');
  // Simulate the deployed Workers compatibility gate before any network call.
  if(opts.redirect==='error')throw new TypeError('Invalid redirect value');
  assert.equal(opts.redirect,'manual');
  assert.equal(opts.headers['X-GitHub-Api-Version'],'2022-11-28');
  assert.equal(opts.headers.Authorization,'Bearer fake-test-only');
  return {status};
 };
 return {calls,stages,run:(at=t('11:05:00'),scheduledTime=at,env={GITHUB_DISPATCH_TOKEN:'fake-test-only'})=>tick(env,at,fetcher,{scheduledTime,trace:s=>stages.push(s)})};
}
test('Taiwan windows and midnight unchanged',()=>{
 for(const [s,b] of [['07:30:00',true],['07:31:00',false],['10:59:00',false],['11:00:00',true],['18:00:00',true],['18:01:00',false],['20:29:00',false],['20:30:00',true],['00:00:00',true]])assert.equal(active(t(s)),b);
});
test('all 36 active cron ticks make exactly one correlated POST, others zero',async()=>{
 let count=0;
 for(let hour=0;hour<24;hour++)for(const minute of [5,35]){
  const at=t(String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0')+':00'),h=harness();
  const result=await h.run(at);
  assert.equal(result,active(at)?'dispatched':'paused');
  assert.equal(h.calls.length,active(at)?1:0);
  if(h.calls.length){count++;assert.deepEqual(JSON.parse(h.calls[0].body),{ref:'main',inputs:{cron_tick:String(at)}});assert.deepEqual(h.stages,['dispatch']);}
 }
 assert.equal(count,36);
});
test('late tick preserves original correlation and respects both windows',async()=>{
 const h=harness();assert.equal(await h.run(t('11:09:00'),t('11:05:00')),'dispatched');
 assert.equal(JSON.parse(h.calls[0].body).inputs.cron_tick,String(t('11:05:00')));
 for(const [actual,scheduled] of [['11:05:00','10:35:00'],['07:35:00','07:05:00']]){
  const h=harness();assert.equal(await h.run(t(actual),t(scheduled)),'paused');assert.equal(h.calls.length,0);
 }
});
test('no token or invalid future time fails before network',async()=>{
 for(const [at,scheduled,env] of [[t('11:05:00'),t('11:05:00'),{}],[t('11:05:00'),t('11:35:00'),{GITHUB_DISPATCH_TOKEN:'fake-test-only'}],[NaN,t('11:05:00'),{}]]){
  const h=harness();await assert.rejects(h.run(at,scheduled,env));assert.equal(h.calls.length,0);
 }
});
test('HTTP failures are surfaced and never retried',async()=>{
 for(const status of [301,302,303,307,308,401,403,404,422,429,500,503]){
  const h=harness(status);await assert.rejects(h.run(),new RegExp('GitHub dispatch HTTP '+status));assert.equal(h.calls.length,1);
 }
});
test('ambiguous network failure is not retried',async()=>{
 let calls=0;await assert.rejects(tick({GITHUB_DISPATCH_TOKEN:'fake'},t('11:05:00'),async()=>{calls++;throw Error('network');}),/network/);assert.equal(calls,1);
});
test('public HTTP route never dispatches',async()=>{assert.equal(worker.fetch().status,404);});

test('actual Cloudflare second-30 events correlate to the scheduled minute without changing requests',async()=>{
 for(const [actual,slot] of [['11:05:30','11:05:00'],['03:35:30','03:35:00'],['20:35:30','20:35:00']]){
  const h=harness();assert.equal(await h.run(t(actual)+900,t(actual)),'dispatched');
  assert.equal(h.calls.length,1);assert.equal(JSON.parse(h.calls[0].body).inputs.cron_tick,String(t(slot)));
 }
 const h=harness();await assert.rejects(h.run(t('11:06:30')), /Invalid scheduled slot/);assert.equal(h.calls.length,0);
});
