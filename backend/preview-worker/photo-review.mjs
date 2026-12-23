import {decodeSnapshot} from './compression.mjs';
function learningDates(rows){
 const dates=new Map();
 for(const row of rows){
  const day=row.date??(Number.isFinite(row.observedAt)?new Date(row.observedAt+28800000).toISOString().slice(0,10):null);
  if(!/^\d{4}-\d\d-\d\d$/.test(day)||!['sunrise','sunset'].includes(row.period))continue;
  if(!dates.has(day))dates.set(day,{day,sunrise:0,sunset:0});
  dates.get(day)[row.period]++;
 }
 return [...dates.values()].sort((a,b)=>b.day.localeCompare(a.day));
}
import * as recovery from './review-recovery.mjs';
import {eligibleWeatherLocation,matchWeatherStates,pairArchived} from './forecast-evidence.mjs';
const origin='https://taiwan-firecloud-v50-preview.pages.dev';
const enc=new TextEncoder();
async function digest(s){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)));
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
const headers={'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store','Vary':'Origin',
 'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const reply=(body,status=200)=>Response.json(body,{headers,status});
const grade=g=>Number.isInteger(g)&&g>=0&&g<=5;
const key=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
async function input(req){
 const reader=req.body?.getReader();
 if(!reader)return null;
 let n=0,s='';
 const decoder=new TextDecoder();
 for(;;){
  const {value,done}=await reader.read();
  if(done)break;
  if((n+=value.length)>120000){await reader.cancel();return null}
  s+=decoder.decode(value,{stream:true});
 }
 return JSON.parse(s+decoder.decode());
}
function clean(row,now){
 if(!row||!key(row.id)||
 ![undefined,'','無霧','薄霧','濃霧','雲海','薄霧、濃霧','薄霧、雲海','濃霧、雲海','薄霧、濃霧、雲海'].includes(row.fog)||
 ![undefined,'','清楚','部分遮蔽','完全遮蔽'].includes(row.sky_visibility)||
 (row.sky_visibility==='完全遮蔽'?row.grade!==null:!grade(row.grade))||typeof row.observed_at!=='string'||
 !/^\d{4}-\d\d-\d\dT\d\d:\d\d\+08:00$/.test(row.observed_at)||
 !eligibleWeatherLocation({lat:row.latitude,lon:row.longitude,period:row.period,observedAt:Date.parse(row.observed_at)},now))return;
 const {id,observed_at,latitude,longitude,period,grade:g,note='',photo_color_features,photo,weather_features,v50_forecast_match}=row;
 if(typeof note!=='string'||note.length>500)return;
 const payload=JSON.stringify({id,observed_at,latitude,longitude,period,grade:g,note,fog:row.fog,sky_visibility:row.sky_visibility,photo_color_features,photo,weather_features,v50_forecast_match});
 if(enc.encode(payload).length>16000||/data:image|photo_thumbnail|base64,/i.test(payload))return;
 return payload;
}
function validThumb(img){
 if(img===null)return true;
 if(typeof img!=='string'||img.length>96000||!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(img))return false;
 try{return atob(img.slice(23)).endsWith('\xff\xd9')}catch{return false}
}
export async function reviewedInputs(db,source){
 if(!Array.isArray(source)||source.length>=500)return source;
 const {results}=await db.prepare('SELECT payload,final_grade FROM v50_photo_reviews WHERE reviewed_at IS NOT NULL ORDER BY reviewed_at DESC LIMIT ?').bind(500-source.length).all();
 return source.concat(results.map(r=>{
  const o=JSON.parse(r.payload);
  return {reviewId:o.id,lat:o.latitude,lon:o.longitude,observedAt:Date.parse(o.observed_at),period:o.period,verified:true,grade:r.final_grade};
 }).filter(o=>o.observedAt>=Date.UTC(2000,0,1)&&eligibleWeatherLocation(o,Date.now())&&grade(o.grade)));
}
// Reuse the existing hourly Worker invocation. Successful catch-up is once per
// Taiwan day, but an exception/capacity failure releases its lease for retry.
export async function catchUpReviewed(db,now=Date.now()){
 const owner=crypto.randomUUID(),id='reviewed-pair-catchup';
 const lock=await db.prepare("INSERT INTO v50_lock(id,expires_at,owner) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?").bind(id,now+3600000,owner,now).run();
 if(lock.meta.changes!==1)return {status:'already-checked-or-running',providerCalls:0};
 let complete=false;
 try{
  const result=await pairArchived(db,await reviewedInputs(db,[]),now,{recovery,externalRecovery:false});
  const report={status:result.diagnostics.capacityBlocked?'blocked-capacity':'checked',count:result.pairs.length,pendingDates:result.pendingDates,diagnostics:result.diagnostics,providerCalls:0};
  if(!result.diagnostics.capacityBlocked){
   const nextMidnight=(Math.floor((now+28800000)/86400000)+1)*86400000-28800000;
   const saved=await db.prepare("UPDATE v50_lock SET expires_at=? WHERE id=? AND owner=?").bind(nextMidnight,id,owner).run();
   complete=saved.meta.changes===1;
  }
  return report;
 }finally{if(!complete)await db.prepare("DELETE FROM v50_lock WHERE id=? AND owner=?").bind(id,owner).run();}
}
export async function photoReview(req,env){
 if(req.headers.get('Origin')!==origin)return new Response(null,{status:403});
 if(req.method==='OPTIONS')return new Response(null,{headers,status:204});
 if(req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/json'))return reply({},400);
 const db=env.V50_CACHE,now=Date.now();
 if(!db)return reply({},503);
 try{
  const action=new URL(req.url).searchParams.get('action');
  const auth=req.headers.get('Authorization')||'';
  if(!/^Bearer [!-~]{32,512}$/.test(auth))return reply({},401);
  if(action==='login'){
   let valid;
   try{valid=await authenticate(auth,env)}catch(err){
    const reason=['binding','service','response','timeout'].includes(err.message)?err.message:'connection';
    return reply({error:'auth-unavailable',reason},503)
   }
   if(!valid)return reply({},401);
   const session=crypto.randomUUID()+crypto.randomUUID();
   await db.batch([db.prepare('DELETE FROM v50_review_sessions WHERE expires<=?').bind(now),
    db.prepare('INSERT INTO v50_review_sessions VALUES(?,?)').bind(await digest('Bearer '+session),now+1800000)]);
   return reply({session});
  }
  const token=await digest(auth);
  if(!await db.prepare('SELECT 1 FROM v50_review_sessions WHERE digest=? AND expires>?').bind(token,now).first())return reply({},401);
  if(action==='logout'){
   await db.prepare('DELETE FROM v50_review_sessions WHERE digest=?').bind(token).run();
   return reply({ok:true});
  }
  const data=await input(req).catch(()=>null);
  if(!data)return reply({},400);
  if(['pair-count','pair-formal','pair-reviewed'].includes(action)){
   // Use only authenticated, server-reviewed labels. Ignore client grades and matches.
   const result=await pairArchived(db,await reviewedInputs(db,[]),now,{storedOnly:action==='pair-count',recovery,externalRecovery:action==='pair-reviewed'});
   // Authenticated summary only. Never send thumbnails, notes or weather payloads.
   const reviews=(await db.prepare(`SELECT id,json_extract(payload,'$.observed_at') AS observed,
    json_extract(payload,'$.latitude') AS lat,json_extract(payload,'$.longitude') AS lon,
    json_extract(payload,'$.period') AS period,final_grade AS grade,
    COALESCE(reviewed_at,json_extract(payload,'$.visibility_reviewed_at')) AS stamp
    FROM v50_photo_reviews WHERE COALESCE(reviewed_at,json_extract(payload,'$.visibility_reviewed_at')) IS NOT NULL
    ORDER BY stamp DESC,id LIMIT 500`).all()).results;
   let satelliteReplay=null;
   try{
    if(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='v50_satellite_replay_experiments'").first()){
     const row=await db.prepare('SELECT * FROM v50_satellite_replay_experiments ORDER BY created_at DESC LIMIT 1').first();
     if(row){
      const saved=JSON.parse(await decodeSnapshot(row));
      const r=saved.report;
      if(saved.policy==='H09-B13-v1'&&r.usable===saved.samples.length&&r.formalTrainingEligible===false&&r.operationalPromotion===false)
       satelliteReplay={...r,at:row.created_at,dates:learningDates(saved.samples)};
     }
    }
   }catch{/* A research outage must not block reviews. */}
   return reply({formalDates:learningDates(result.pairs),reviewedDates:learningDates(reviews.filter(r=>grade(r.grade)).map(r=>({...r,observedAt:Date.parse(r.observed)}))),pendingDates:result.pendingDates??null,satelliteReplay,reviews,replay:result.replay,count:result.pairs.length,blocked:result.diagnostics.capacityBlocked||0,conflicts:result.diagnostics.conflictingLabels});
  }
  if(action==='pair-batch'){
   if(!Array.isArray(data.rows)||!data.rows.length||data.rows.length>20)return reply({},400);
   const rows=data.rows.map(o=>({lat:o?.lat,lon:o?.lon,observedAt:o?.observedAt,period:o?.period}));
   const {states}=await matchWeatherStates(db,rows.filter(o=>eligibleWeatherLocation(o,now)),now);
   const found=new Map(states.map(s=>[s.o,s.best?{status:'matched',match:s.best}:{status:s.prior?'no-compatible-grid-or-hour':'no-pre-event-archive'}]));
   return reply({results:rows.map(o=>found.get(o)||{status:'invalid-observation'})});
  }
  if(action==='list'){
   const page=Number.isSafeInteger(data.page)&&data.page>=0&&data.page<100000?data.page:0;
   const reviewed=data.reviewed===true;
   const {results}=await db.prepare('SELECT id,payload,COALESCE(reviewed_at,json_extract(payload, \'$.visibility_reviewed_at\')) AS reviewed_at,final_grade,thumbnail FROM v50_photo_reviews WHERE COALESCE(reviewed_at,json_extract(payload, \'$.visibility_reviewed_at\')) IS '+(reviewed?'NOT ':'')+'NULL ORDER BY '+(reviewed?'reviewed_at DESC':'submitted_at')+',id LIMIT 6 OFFSET ?').bind(page*5).all();
   return reply({rows:results.slice(0,5),more:results.length>5});
  }
  if(action==='sync'){
   const payload=clean(data.row,now);
   if(!payload||!validThumb(data.thumbnail))return reply({},400);
   const id=data.row.id,thumbHash=await digest(data.thumbnail||'');
   await db.prepare('INSERT INTO v50_photo_reviews(id,payload,thumbnail,submitted_at,thumb_hash) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id,payload,data.thumbnail,now,thumbHash).run();
   const saved=await db.prepare('SELECT payload,reviewed_at,final_grade,thumb_hash FROM v50_photo_reviews WHERE id=?').bind(id).first();
   if(saved&&data.row.sky_visibility==='完全遮蔽'){
    const archived=JSON.parse(saved.payload);
    if(archived.visibility_reviewed_at){
     saved.reviewed_at=archived.visibility_reviewed_at;
     delete archived.visibility_reviewed_at;
     saved.payload=JSON.stringify(archived);
    }
   }
   if(!saved||saved.payload!==payload||saved.thumb_hash!==thumbHash)return reply({},409);
   return reply({reviewed_at:saved.reviewed_at,final_grade:saved.final_grade});
  }
  // Visibility-only records use a separate review timestamp. No grade enters reviewedInputs.
  if(action==='verify'&&key(data.id)&&data.grade===null&&data.removePhoto===true){
   const done=await db.prepare(`UPDATE v50_photo_reviews SET payload=json_set(payload,'$.visibility_reviewed_at',?),thumbnail=NULL
    WHERE id=? AND reviewed_at IS NULL AND json_extract(payload,'$.sky_visibility')='完全遮蔽'
    AND json_extract(payload,'$.visibility_reviewed_at') IS NULL RETURNING id`).bind(now,data.id).first();
   return done?reply({id:done.id,reviewed_at:now,final_grade:null}):reply({},409);
  }
  if(action==='verify'&&key(data.id)&&grade(data.grade)&&data.removePhoto===true){
   const done=await db.prepare('UPDATE v50_photo_reviews SET reviewed_at=?,final_grade=?,thumbnail=NULL WHERE id=? AND reviewed_at IS NULL AND json_extract(payload, \'$.sky_visibility\') IS NOT \'完全遮蔽\' RETURNING id,reviewed_at,final_grade').bind(now,data.grade,data.id).first();
   return done?reply(done):reply({},409);
  }
  return reply({},400);
 }catch{return reply({},503)}
}

// Reuse existing admin validation via its read-only statistics operation.
// Only forward to the fixed admin URL. Never return stats or store the credential.
async function authenticate(auth,env){
 if(!env.REPORTS_AUTH?.fetch)throw Error('binding');
 const signal=AbortSignal.timeout(8000);
 const response=await env.REPORTS_AUTH.fetch('https://taiwan-firecloud-reports.asusm6nb.workers.dev/admin/reports?action=stats',{
  method:'POST',headers:{Authorization:auth,'Content-Type':'application/json'},body:'{}',
  redirect:'manual',signal}).catch(err=>{throw signal.aborted?Error('timeout'):err});
 if(response.status===401)return false;
 if(response.status!==200)throw Error('service');
 const result=await response.json().catch(()=>null);
 if(!Array.isArray(result?.rows))throw Error('response');
 return true;
}
