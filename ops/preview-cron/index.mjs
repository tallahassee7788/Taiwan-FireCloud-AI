// Preview-only alarm. All acquisition decisions and persistent budget checks
// remain in the existing serialized GitHub collector; never call providers here.
const ROOT='https://api.github.com/repos/tallahassee7788/Taiwan-FireCloud-AI';
const WORKFLOW='v50_satellite_schedule.yml';
export function active(ms){
  const d=new Date(ms+8*3600000), m=d.getUTCHours()*60+d.getUTCMinutes();
  return m>=1230||m<=450||(m>=660&&m<=1080);
}
export async function tick(env,now=Date.now(),fetcher=fetch,{scheduledTime=now,trace=()=>{}}={}){
  if(!Number.isFinite(now)||!Number.isSafeInteger(scheduledTime)||scheduledTime>now)throw Error('Invalid tick time');
  if(!active(now)||!active(scheduledTime))return 'paused';
  if(!env.GITHUB_DISPATCH_TOKEN)throw Error('Missing GITHUB_DISPATCH_TOKEN');
  const headers={Authorization:'Bearer '+env.GITHUB_DISPATCH_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'FireCloud-preview-cron'};
  // Cloudflare reports the scheduled minute at second 30 in production.
  // Preserve raw scheduledTime in the Worker log; use the minute identity for GitHub audit.
  const cronTick=Math.floor(scheduledTime/60000)*60000;
  if(![5,35].includes(new Date(cronTick).getUTCMinutes()))throw Error('Invalid scheduled slot');
  trace('dispatch');
  // Exactly one POST. No preflight reads, JSON decoding or retries. The existing
  // collect job shares concurrency with the schedule and workflow_run fallbacks.
  // Workers compatibility date 2026-12-01 predates fetch_redirect_error.
  // Manual mode never forwards the credential; any 3xx fails the 204 check.
  const r=await fetcher(ROOT+'/actions/workflows/'+WORKFLOW+'/dispatches',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({ref:'main',inputs:{cron_tick:String(cronTick)}}),redirect:'manual'});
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
      console.error(JSON.stringify({kind:'preview-cron-error',scheduledTime,startedAt,stage,errorType:error?.name||'Error',error: /^GitHub dispatch HTTP [0-9]{3}$/.test(error?.message||'')?error.message:'guard-or-runtime-error'}));
      throw error;
    }));
  },
  fetch(){return new Response('Not found',{status:404});}
};
