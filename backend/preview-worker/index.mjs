// Isolated preview worker foundation. No scheduled or public upstream requests.
import {collectPreview} from '../weather/preview_cache.mjs';
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(request.method!=='GET'||url.pathname!=='/health')return new Response('Not found',{status:404});
  if(!env.V50_CACHE)return Response.json({ready:false,reason:'Independent cache binding missing'},{status:503});
  const row=await env.V50_CACHE.prepare("SELECT payload FROM v50_weather WHERE id = ?").bind('current').first();
  const snapshot=row?JSON.parse(row.payload):null;
  return Response.json({ready:false,configured:true,records:snapshot?.records?.length||0,fetchedAt:snapshot?.fetchedAt||null,cooldownUntil:snapshot?.cooldownUntil||null,mode:'read-only foundation; refresh disabled'});
 }
};
// Internal integration entry point only; caller must supply verified prior cooldown,
// a bounded point list, and an independently enforced quota/locking policy.
export async function refreshCandidate(points,previous,options={}){
 if(!previous||!Array.isArray(previous.records)||!Number.isFinite(previous.cooldownUntil))throw Error('Verified prior cooldown state required');
 return collectPreview(points,{...options,previous});
}
