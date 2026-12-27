// Preview-only coordinator: no weather or satellite provider calls.
// Keep the real acquisition, persistent budget and shared concurrency in the existing collector.
import {liveMotion,extrapolateCloudMotion} from '../../backend/weather/preview_satellite_motion.mjs';
import {satelliteBudgetStatus} from '../../backend/weather/preview_satellite_budget.mjs';
const ROOT='https://api.github.com/repos/tallahassee7788/Taiwan-FireCloud-AI';
const WORKFLOW='v50_satellite_schedule.yml', BRANCH='test/v5.0-preview';
const M=60000;
const ACTIVE_STATES=['queued','in_progress','waiting','requested','pending'];
export function active(ms){
  const d=new Date(ms+8*3600000), m=d.getUTCHours()*60+d.getUTCMinutes();
  return m>=1230||m<=450||(m>=660&&m<=1080);
}
export async function tick(env,now=Date.now(),fetcher=fetch,{scheduledTime=now,trace=()=>{}}={}){
  if(!Number.isFinite(now)||!Number.isSafeInteger(scheduledTime)||scheduledTime>now)throw Error('Invalid tick time');
  if(!active(now)||!active(scheduledTime))return 'paused';
  if(!env.GITHUB_DISPATCH_TOKEN)throw Error('Missing GITHUB_DISPATCH_TOKEN');
  const headers={Authorization:'Bearer '+env.GITHUB_DISPATCH_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'FireCloud-preview-cron'};
  const base=ROOT+'/actions/workflows/'+WORKFLOW;
  async function read(url,raw=false){
    const r=await fetcher(url,{headers:raw?{...headers,Accept:'application/vnd.github.raw+json'}:headers,redirect:'error'});
    if(!r.ok)throw Error('GitHub read HTTP '+r.status);
    return r.json();
  }
  // Do not parse twenty large run objects on a free Worker. Query a one-row
  // page for every active status so an older queued job cannot be hidden.
  const query=base+'/runs?branch=main&per_page=1';
  trace('running-jobs');
  const reports=await Promise.all([read(query),...ACTIVE_STATES.map(s=>read(query+'&status='+s))]);
  for(const d of reports)if(!Array.isArray(d.workflow_runs)||!Number.isSafeInteger(d.total_count)||d.total_count<0||d.workflow_runs.length>1||(d.total_count>0&&!d.workflow_runs.length))throw Error('Invalid run response');
  const [latest,...busy]=reports;
  if(busy.some(d=>d.total_count>0)||latest.workflow_runs.some(x=>x.status!=='completed'))return 'busy';
  if(latest.workflow_runs.some(x=>{const t=Date.parse(x.created_at);if(!Number.isFinite(t))throw Error('Invalid run timestamp');return now-t<5*M;}))return 'recent-run';
  trace('preview-head');
  const gitref=await read(ROOT+'/git/ref/heads/'+BRANCH);
  const sha=gitref?.object?.sha;
  if(typeof sha!=='string'||! /^[a-f0-9]{40}$/.test(sha))throw Error('Invalid preview HEAD');
  // Raw contents avoid base64 decoding and byte-by-byte conversion on the Worker.
  async function snapshot(name){
    const d=await read(ROOT+'/contents/frontend/satellite/motion/'+name+'.json?ref='+sha,true);
    if(!d||typeof d!=='object'||Array.isArray(d)||'encoding' in d)throw Error('Invalid preview snapshot '+name);
    return d;
  }
  trace('budget');
  const b=await snapshot('request-budget');
  const cap=satelliteBudgetStatus(b,now);
  if(cap.providerBlocked)return 'provider-cooldown';
  if(cap.exhausted)return 'quota';
  const last=b.last_attempt_at==null?null:Date.parse(b.last_attempt_at);
  if(last!==null&&(!Number.isFinite(last)||last>now))throw Error('Invalid budget timestamp');
  if(last!==null&&now-last<(cap.limited?60:15)*M)return 'cooldown';
  trace('current-frame');
  const current=await snapshot('current');
  const observed=Date.parse(current.observation_at);
  // A stale raw image can never justify reusing live flow. Skip the large
  // vectors payload only in that case; the collector still independently gates all acquisitions.
  if(Number.isFinite(observed)&&observed<=now&&now-observed<30*M){
    trace('vectors');
    const v=await snapshot('vectors');
    const m=liveMotion(v,{now});
    const fresh=m.vectors.length>0&&current.verified===true&&current.time_quality==='embedded_confirmed'&&current.frame_sha256===v.current_frame_sha256&&observed===Date.parse(v.observation_at)&&now-Date.parse(v.available_at)<15*M&&m.vectors.every(x=>extrapolateCloudMotion(x,now+30*M,{now}).status==='motion-proxy');
    if(fresh)return 'fresh';
  }
  trace('dispatch');
  // One dispatch only; ambiguous failure is never retried within a tick.
  const r=await fetcher(base+'/dispatches',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({ref:'main',inputs:{cron_tick:String(scheduledTime)}}),redirect:'error'});
  if(r.status!==204)throw Error('GitHub dispatch HTTP '+r.status);
  return 'dispatched';
}
export default {
  async scheduled(event,env,ctx){
    const scheduledTime=event.scheduledTime;
    const startedAt=Date.now();
    let stage='start';
    console.log(JSON.stringify({kind:'preview-cron-start',scheduledTime,startedAt}));
    ctx.waitUntil(tick(env,startedAt,fetch,{scheduledTime,trace:s=>{stage=s;}}).then(result=>console.log(JSON.stringify({kind:'preview-cron-result',scheduledTime,startedAt,result,stage}))).catch(error=>{
      // Error message is constructed locally; never print response bodies or credentials.
      console.error(JSON.stringify({kind:'preview-cron-error',scheduledTime,startedAt,stage,errorType:error?.name||'Error',error: /^GitHub (read|dispatch) HTTP [0-9]{3}$/.test(error?.message||'')?error.message:'guard-or-runtime-error'}));
      throw error;
    }));
  },
  fetch(){return new Response('Not found',{status:404});}
};
