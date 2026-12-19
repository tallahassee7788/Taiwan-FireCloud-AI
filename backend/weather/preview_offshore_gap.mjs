import {cachedSolarScreen} from './preview_path_lookup.mjs';
import {collectPreview} from './preview_cache.mjs';
export function planOffshoreGaps(snapshot,shared,events,now=Date.now()){
 const gaps=events.flatMap(event=>cachedSolarScreen(snapshot,event,{now}).missing); // Shared fallback must not conceal independent coverage gaps.
 return [...new Map(gaps.map(p=>[p.lat.toFixed(4)+','+p.lon.toFixed(4),[Number(p.lat.toFixed(4)),Number(p.lon.toFixed(4))]])).values()];
}
export async function supplementOffshore(snapshot,shared,events,{now=Date.now(),previous=null,reserve,fetcher=fetch}={}){
 const fresh=[snapshot,previous].filter(v=>Number.isFinite(v?.fetchedAt)&&v.fetchedAt<=now&&now-v.fetchedAt<=43200000&&Array.isArray(v.records));
 const existing=fresh.length?{fetchedAt:Math.min(...fresh.map(v=>v.fetchedAt)),records:fresh.flatMap(v=>v.records)}:null;
 const points=planOffshoreGaps(existing,shared,events,now);
 if(!points.length)return {status:'no-gaps',points,providerCalls:0};
 if(points.length>80||points.some(([lat,lon])=>lat<15||lat>32||lon<110||lon>135))return {status:'blocked-point-budget',points,providerCalls:0};
 if(previous?.cooldownUntil>now||previous?.lastAttemptAt>now-21600000)return {status:'cooldown-or-not-due',points,providerCalls:0};
 if(typeof reserve!=='function'||!await reserve(points.length*4))return {status:'blocked-quota',points,providerCalls:0};
 const supplemental=await collectPreview(points,{now,previous,fetcher});
 const combined={fetchedAt:Math.min(now,...[snapshot,supplemental].filter(x=>Number.isFinite(x?.fetchedAt)&&x.fetchedAt<=now&&now-x.fetchedAt<=43200000).map(x=>x.fetchedAt)),records:[...(snapshot?.fetchedAt<=now&&now-snapshot.fetchedAt<=43200000?snapshot.records:[]),...(supplemental.fetchedAt<=now&&now-supplemental.fetchedAt<=43200000?supplemental.records:[])]};
 const paths=events.map(event=>cachedSolarScreen(combined,event,{now}));
 return {status:paths.every(p=>p.independentCoverage===1&&Number.isFinite(p.transmission))?'sample-coverage-pass':'blocked-incomplete-coverage',points,supplemental,paths,providerCalls:supplemental.requests??0};
}
