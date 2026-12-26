// Preview-only watchdog: GitHub reads + at most one guarded dispatch per tick.
// Provider limits and the final acquisition window/concurrency remain enforced by the collector.
import {liveMotion,extrapolateCloudMotion} from '../../backend/weather/preview_satellite_motion.mjs';
const ROOT='https://api.github.com/repos/tallahassee7788/Taiwan-FireCloud-AI';
const WORKFLOW='v50_satellite_schedule.yml', BRANCH='test/v5.0-preview';
const M=60000;
export function active(ms){
  const d=new Date(ms+8*3600000), m=d.getUTCHours()*60+d.getUTCMinutes();
  return m>=1230||m<=450||(m>=660&&m<=1080);
}
export async function tick(env,now=Date.now(),fetcher=fetch){
  if(!Number.isFinite(now))throw Error('Invalid tick time');
  if(!active(now))return 'paused';
  if(!env.GITHUB_DISPATCH_TOKEN)throw Error('Missing GITHUB_DISPATCH_TOKEN');
  const headers={Authorization:'Bearer '+env.GITHUB_DISPATCH_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'FireCloud-preview-cron'};
  const base=ROOT+'/actions/workflows/'+WORKFLOW;
  async function read(url){
    const r=await fetcher(url,{headers,redirect:'error'});
    if(!r.ok)throw Error('GitHub read HTTP '+r.status);
    return r.json();
  }
  const data=await read(base+'/runs?branch=main&per_page=20');
  if(!Array.isArray(data.workflow_runs))throw Error('Invalid run response');
  if(data.workflow_runs.some(x=>x.status!=='completed'))return 'busy';
  // Brief publication/dispatch propagation guard, not a blanket 25-minute veto.
  if(data.workflow_runs.some(x=>{const t=Date.parse(x.created_at);if(!Number.isFinite(t)||t>now)throw Error('Invalid run timestamp');return now-t<5*M;}))return 'recent-run';
  const gitref=await read(ROOT+'/git/ref/heads/'+BRANCH);
  const sha=gitref?.object?.sha;
  if(typeof sha!=='string'||! /^[a-f0-9]{40}$/.test(sha))throw Error('Invalid preview HEAD');
  async function snapshot(name){
    const d=await read(ROOT+'/contents/frontend/satellite/motion/'+name+'.json?ref='+sha);
    if(d.encoding!=='base64'||typeof d.content!=='string')throw Error('Invalid preview snapshot '+name);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(d.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));
  }
  const b=await snapshot('request-budget');
  const today=new Date(now+8*3600000).toISOString().slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(b.day)||b.day>today||![b.metadata_requests,b.image_requests].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Invalid budget state');
  const sameDay=b.day===today;
  if(sameDay&&(b.metadata_requests+2>40||b.image_requests>=20))return 'quota';
  const last=b.last_attempt_at==null?null:Date.parse(b.last_attempt_at);
  if(last!==null&&(!Number.isFinite(last)||last>now))throw Error('Invalid budget timestamp');
  const limited=sameDay&&(b.metadata_requests>=32||b.image_requests>=16);
  if(last!==null&&now-last<(limited?60:15)*M)return 'cooldown';
  const v=await snapshot('vectors');
  const m=liveMotion(v,{now});
  const fresh=m.vectors.length>0&&m.vectors.every(x=>extrapolateCloudMotion(x,now+30*M,{now}).status==='motion-proxy')&&now-Date.parse(v.observation_at)<30*M&&now-Date.parse(v.available_at)<15*M;
  if(fresh)return 'fresh';
  // Do not retry ambiguous dispatch errors; the next tick checks GitHub again.
  const r=await fetcher(base+'/dispatches',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({ref:'main'}),redirect:'error'});
  if(r.status!==204)throw Error('GitHub dispatch HTTP '+r.status);
  return 'dispatched';
}
export default {
  async scheduled(event,env,ctx){
    ctx.waitUntil(tick(env).then(result=>console.log(JSON.stringify({scheduledTime:event.scheduledTime,result}))));
  },
  fetch(){return new Response('Not found',{status:404});}
};
