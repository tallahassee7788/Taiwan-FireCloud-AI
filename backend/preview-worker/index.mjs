// Isolated preview worker foundation. No scheduled or public upstream requests.
import {collectPreview} from '../weather/preview_cache.mjs';
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(request.method==='POST'&&url.pathname==='/internal/refresh'){
   if(!env.V50_REFRESH_TOKEN||request.headers.get('Authorization')!=='Bearer '+env.V50_REFRESH_TOKEN)return new Response('Not found',{status:404});
   if(env.V50_REFRESH_ENABLED!=='true')return Response.json({status:'disabled'},{status:503});
   const body=await request.json();
   const points=body.points;
   if(!Array.isArray(points)||!points.length||points.length>80||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<15||p[0]>32||p[1]<110||p[1]>135))return Response.json({error:'Invalid bounded points'},{status:400});
   return Response.json(await refreshLocked(env,points));
  }
  if(request.method!=='GET'||!['/health','/weather/v50.json'].includes(url.pathname))return new Response('Not found',{status:404});
  if(!env.V50_CACHE)return Response.json({ready:false,reason:'Independent cache binding missing'},{status:503});
  const row=await env.V50_CACHE.prepare("SELECT payload FROM v50_weather WHERE id = ?").bind('current').first();
  const snapshot=row?JSON.parse(row.payload):null;
  if(url.pathname==='/weather/v50.json')return snapshot?Response.json(snapshot,{headers:{'Access-Control-Allow-Origin':'https://taiwan-firecloud-v50-preview.pages.dev','Cache-Control':'no-store'}}):Response.json({error:'Snapshot unavailable'},{status:503});
  return Response.json({ready:false,configured:true,records:snapshot?.records?.length||0,fetchedAt:snapshot?.fetchedAt||null,cooldownUntil:snapshot?.cooldownUntil||null,mode:'read-only foundation; refresh disabled'});
 }
};
// Internal integration entry point only; caller must supply verified prior cooldown,
// a bounded point list, and an independently enforced quota/locking policy.
export async function refreshCandidate(points,previous,options={}){
 if(!previous||!Array.isArray(previous.records)||!Number.isFinite(previous.cooldownUntil))throw Error('Verified prior cooldown state required');
 return collectPreview(points,{...options,previous});
}

 // Private refresh orchestration. Never exposed as a public HTTP endpoint.
 export async function refreshLocked(env,points,now=Date.now()){
 const db=env.V50_CACHE;
 if(!db||env.V50_REFRESH_ENABLED!=='true')throw Error('Preview refresh disabled');
 const owner=crypto.randomUUID();
 const lock=await db.prepare("INSERT INTO v50_lock(id,expires_at,owner) VALUES('refresh',?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?").bind(now+3600000,owner,now).run();
 if(lock.meta.changes!==1)return {status:'locked'};
 try{
 const row=await db.prepare("SELECT payload FROM v50_weather WHERE id='current'").first();
 if(!row)throw Error('Prior snapshot must be migrated before refresh');
 const previous=JSON.parse(row.payload);
 if(!Number.isFinite(previous.cooldownUntil)||!Array.isArray(previous.records))throw Error('Invalid prior snapshot');
 if(previous.cooldownUntil>now)return {status:'cooldown',until:previous.cooldownUntil};
 if(previous.lastAttemptAt>now-21600000)return {status:'not-due'};
 // Conservative internal reservation: both models, every point, double weight.
 // This is an internal estimate, not provider-reported usage.
 if(!Array.isArray(points)||!points.length||points.length>80)throw Error('Point budget exceeded');
 const reserve=points.length*4;
 const day=new Date(now).toISOString().slice(0,10);
 const q=await db.prepare("INSERT INTO v50_quota(day,reserved) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET reserved=reserved+excluded.reserved WHERE reserved+excluded.reserved<=3000").bind(day,reserve).run();
 if(q.meta.changes!==1)return {status:'quota'};
 const snapshot=await refreshCandidate(points,previous,{now});
 const payload=JSON.stringify(snapshot);
 if(new TextEncoder().encode(payload).length>1500000)throw Error('Snapshot exceeds safe row budget');
 const write=await db.prepare("UPDATE v50_weather SET payload=?,updated_at=? WHERE id='current' AND EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?)").bind(payload,Date.now(),owner).run();
 if(write.meta.changes!==1)throw Error('Refresh lock lost');
 return {status:'stored',records:snapshot.records.length,cooldownUntil:snapshot.cooldownUntil};
 }finally{await db.prepare("DELETE FROM v50_lock WHERE id='refresh' AND owner=?").bind(owner).run();}
 }
