import {test} from 'node:test';
import assert from 'node:assert/strict';
import {active,tick} from './index.mjs';
const t=s=>Date.parse('2026-12-26T'+s+'+08:00');
const now=t('06:35:00');
const known={day:'2026-12-26',metadata_requests:7,image_requests:2,payload_bytes:10000000,last_attempt_at:new Date(t('05:48:13')).toISOString()};
const v={observation_at:new Date(t('05:30:00')).toISOString(),previous_observation_at:new Date(t('05:10:00')).toISOString(),interval_seconds:1200,available_at:new Date(t('05:48:16')).toISOString(),verified:true,time_quality:'embedded_confirmed',forecast_eligible:true,current_frame_sha256:'a'.repeat(64),previous_frame_sha256:'b'.repeat(64),vectors:[{lat:24,lon:121,speed_kmh:20,direction_deg:90,quality:.9}]};
function harness({budget=known,vectors=v,current=null,runs=[{status:'completed',created_at:new Date(t('05:59:00')).toISOString()}],activeRuns={},response=204,failRead=false,invalidCount=false}={}){
 const calls=[];
 const raw=current??{observation_at:vectors.observation_at,verified:true,time_quality:'embedded_confirmed',frame_sha256:vectors.current_frame_sha256};
 const fetcher=async(url,opts)=>{
  calls.push({url,method:opts.method||'GET',accept:opts.headers.Accept,body:opts.body});
  assert.ok(url.startsWith('https://api.github.com/repos/tallahassee7788/Taiwan-FireCloud-AI/'));
  if(url.endsWith('/dispatches')){const b=JSON.parse(opts.body);assert.equal(b.ref,'main');assert.match(b.inputs.cron_tick,/^[0-9]{13}$/);return {ok:response===204,status:response};}
  if(failRead)return {ok:false,status:403};
  let body;
  if(url.includes('/runs?')){
   const q=new URL(url).searchParams;
   assert.equal(q.get('per_page'),'1');
   const status=q.get('status');
   const list=status?(activeRuns[status]??runs.filter(x=>x.status===status)):runs;
   body={total_count:invalidCount?-1:list.length,workflow_runs:list.slice(0,1)};
  }else if(url.includes('/git/ref/'))body={object:{sha:'c'.repeat(40)}};
  else{
   assert.equal(opts.headers.Accept,'application/vnd.github.raw+json');
   assert.match(url,/ref=c{40}$/);
   body=url.includes('request-budget')?budget:url.includes('/current.json')?raw:vectors;
  }
  return {ok:true,json:async()=>body};
 };
 return {calls,run:(at=now,scheduledTime=at)=>tick({GITHUB_DISPATCH_TOKEN:'fake-test-only'},at,fetcher,{scheduledTime})};
}
test('Taiwan windows and midnight remain unchanged',()=>{for(const [s,b] of [['07:30:00',true],['07:31:00',false],['10:59:00',false],['11:00:00',true],['18:00:00',true],['18:01:00',false],['20:29:00',false],['20:30:00',true],['00:00:00',true]])assert.equal(active(t(s)),b);});
test('actual 05:10/05:30 pair at 06:35: recover despite earlier successful run',async()=>{const h=harness();assert.equal(await h.run(),'dispatched');assert.equal(h.calls.filter(c=>c.method==='POST').length,1);});
test('05:59 fresh pair is reused',async()=>{const h=harness({runs:[]});assert.equal(await h.run(t('05:59:00')),'cooldown');const h2=harness({runs:[],budget:{...known,last_attempt_at:new Date(t('05:40:00')).toISOString()}});assert.equal(await h2.run(t('05:59:00')),'fresh');assert.equal(h2.calls.filter(c=>c.method==='POST').length,0);});
test('outside-window, in-progress, recently enqueued, quota and near cap all skip',async()=>{for(const [config,at,expected] of [[{},t('08:00:00'),'paused'],[{runs:[{status:'queued'}]},now,'busy'],[{runs:[{status:'completed',created_at:new Date(now-60000).toISOString()}]},now,'recent-run'],[{budget:{...known,image_requests:60}},now,'quota'],[{budget:{...known,metadata_requests:119}},now,'quota'],[{budget:{...known,metadata_requests:96}},now,'cooldown'],[{budget:{...known,last_attempt_at:new Date(now-60000).toISOString()}},now,'cooldown']]){const h=harness(config);assert.equal(await h.run(at),expected);assert.equal(h.calls.filter(c=>c.method==='POST').length,0);}});
test('failed run 10 min earlier does not suppress stale recovery',async()=>{const h=harness({runs:[{status:'completed',conclusion:'failure',created_at:new Date(now-600000).toISOString()}]});assert.equal(await h.run(),'dispatched');});
test('malformed budget and GitHub 403 fail closed',async()=>{for(const config of [{budget:{...known,image_requests:-1}},{failRead:true},{budget:{...known,last_attempt_at:'invalid'}}]){const h=harness(config);await assert.rejects(h.run());assert.equal(h.calls.filter(c=>c.method==='POST').length,0);}});
test('dispatch failure is not retried and no provider called',async()=>{const h=harness({response:503});await assert.rejects(h.run(),/503/);assert.equal(h.calls.filter(c=>c.method==='POST').length,1);});

test('payload cap, persistent 429 cooldown, and conservative legacy migration',async()=>{
 for(const [patch,expected] of [[{payload_bytes:780000000},'quota'],[{provider_cooldown_until:new Date(now+60000).toISOString()},'provider-cooldown'],[{day:'2026-12-25',provider_cooldown_until:new Date(now+60000).toISOString()},'provider-cooldown']]){
  const h=harness({budget:{...known,...patch}});assert.equal(await h.run(),expected);assert.equal(h.calls.filter(c=>c.method==='POST').length,0);
 }
 const legacy={...known,image_requests:26};delete legacy.payload_bytes;
 assert.equal(await harness({budget:legacy}).run(),'quota');
});

test('older active jobs cannot hide behind a newer completed run',async()=>{
 for(const status of ['queued','in_progress','waiting','requested','pending']){
  const h=harness({activeRuns:{[status]:[{status}]}});
  assert.equal(await h.run(),'busy');
  assert.equal(h.calls.filter(c=>c.method==='POST').length,0);
 }
});
test('stale raw frame avoids large vectors and sends only one correlated dispatch',async()=>{
 const h=harness();
 assert.equal(await h.run(),'dispatched');
 assert.equal(h.calls.filter(c=>c.url.includes('/vectors.json')).length,0);
 const post=h.calls.filter(c=>c.method==='POST');
 assert.equal(post.length,1);
 assert.equal(JSON.parse(post[0].body).inputs.cron_tick,String(now));
});
test('fresh raw and verified flow must agree before reuse',async()=>{
 const at=t('05:59:00'),budget={...known,last_attempt_at:new Date(t('05:40:00')).toISOString()};
 const current={observation_at:v.observation_at,verified:true,time_quality:'embedded_confirmed',frame_sha256:'f'.repeat(64)};
 const h=harness({runs:[],budget,current});
 assert.equal(await h.run(at),'dispatched');
 assert.ok(h.calls.some(c=>c.url.includes('/vectors.json')));
});
test('late tick outside original or actual window never dispatches',async()=>{
 for(const [actual,scheduled] of [['11:05:00','10:35:00'],['07:35:00','07:05:00']]){
  const h=harness();assert.equal(await h.run(t(actual),t(scheduled)),'paused');assert.equal(h.calls.length,0);
 }
});
test('invalid run count fails closed and future run time is treated as recent',async()=>{
 const h=harness({invalidCount:true});await assert.rejects(h.run(),/Invalid run response/);assert.equal(h.calls.filter(c=>c.method==='POST').length,0);
 const h2=harness({runs:[{status:'completed',created_at:new Date(now+1000).toISOString()}]});assert.equal(await h2.run(),'recent-run');
});

test('missing or future current frame does not permanently block guarded recovery',async()=>{
 for(const current of [{},{observation_at:new Date(now+60000).toISOString()}]){
  const h=harness({current});
  assert.equal(await h.run(),'dispatched');
  assert.equal(h.calls.filter(c=>c.url.includes('/vectors.json')).length,0);
 }
});
