// Preview-only scheduler. No weather requests or database writes.
const ROOT = 'https://api.github.com/repos/tallahassee7788/Taiwan-FireCloud-AI';
const WORKFLOW = 'v50_satellite_schedule.yml';
export function active(ms) {
  const d = new Date(ms + 8*3600000);
  const m = d.getUTCHours()*60+d.getUTCMinutes();
  return m>=1230 || m<=450 || (m>=660 && m<=1080);
}
export async function tick(env, now=Date.now(), fetcher=fetch) {
  if (!active(now)) return 'paused';
  if (!env.GITHUB_DISPATCH_TOKEN) throw Error('Missing GITHUB_DISPATCH_TOKEN');
  const headers={Authorization:'Bearer '+env.GITHUB_DISPATCH_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'FireCloud-preview-cron'};
  const base=ROOT+'/actions/workflows/'+WORKFLOW;
  const r=await fetcher(base+'/runs?branch=main&per_page=20',{headers});
  if (!r.ok) throw Error('GitHub run lookup HTTP '+r.status);
  const data=await r.json();
  if (!Array.isArray(data.workflow_runs)) throw Error('Invalid run response');
  if (data.workflow_runs.some(x=>x.status!=='completed')) return 'busy';
  if (data.workflow_runs.some(x=>now-Date.parse(x.created_at)<25*60000)) return 'recent-run';
  const dispatch=await fetcher(base+'/dispatches',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({ref:'main'})});
  if (!dispatch.ok) throw Error('GitHub dispatch HTTP '+dispatch.status);
  return 'dispatched';
}
export default {
  async scheduled(event,env,ctx) {
    ctx.waitUntil(tick(env).then(result=>console.log(JSON.stringify({scheduledTime:event.scheduledTime,result}))));
  },
  fetch(){return new Response('Not found',{status:404});}
};
