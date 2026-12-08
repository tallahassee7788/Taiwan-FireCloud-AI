// Deploy as a separate Cloudflare Worker; bind DB and REPORT_TOKEN.
export default {async fetch(req,env){
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'https://taiwan-firecloud-ai.asusm6nb.workers.dev','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'}});
 const url=new URL(req.url);
 if(url.pathname==='/admin/reports')return admin(req,env,reply,url);
 if(url.pathname!='/reports')return reply({error:'Not found'},404);
 if(req.method==='OPTIONS')return reply({});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 if(!env.DB||!env.REPORT_TOKEN||env.REPORT_TOKEN.length<32)return reply({error:'Not configured'},503);
 const supplied=req.headers.get('Authorization')||'';
 const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
 const a=await digest(supplied),b=await digest('Bearer '+env.REPORT_TOKEN);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
 if(diff)return reply({error:'Unauthorized'},401);
 try{
 const reader=req.body?.getReader();if(!reader)return reply({error:'Empty body'},400);
 let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();return reply({error:'Too large'},413);}parts.push(value);}
 const buf=new Uint8Array(size);let offset=0;for(const p of parts){buf.set(p,offset);offset+=p.length;}
 let x;try{x=JSON.parse(new TextDecoder().decode(buf));}catch{return reply({error:'Invalid JSON'},400);}
 if(!x||typeof x!=='object'||!Number.isFinite(x.latitude)||x.latitude<21.1||x.latitude>27.1||!Number.isFinite(x.longitude)||x.longitude<117.4||x.longitude>123||!['sunrise','sunset'].includes(x.period)||!Number.isInteger(x.grade)||x.grade<0||x.grade>5||typeof x.observed_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(x.observed_at))return reply({error:'Invalid observation'},400);
 const ms=Date.parse(x.observed_at);if(!Number.isFinite(ms)||ms>Date.now()||ms<Date.UTC(2000,0,1))return reply({error:'Invalid time'},400);
 const observed=new Date(ms).toISOString(),lat=Math.round(x.latitude*100000)/100000,lon=Math.round(x.longitude*100000)/100000;
 const key=JSON.stringify([observed,lat,lon,x.period]);
 const numeric=(obj,keys)=>Object.fromEntries(keys.filter(k=>Number.isFinite(obj?.[k])).map(k=>[k,obj[k]]));
 const payload=JSON.stringify({grade:x.grade,photo_color_features:numeric(x.photo_color_features,['warm_pct','red_pct','orange_pct','magenta_pct','color_index','sky_region_fraction','suggested_grade']),photo:numeric(x.photo,['iso','exposure','aperture','focal_length']),weather_features:numeric(x.weather_features?.values,['temperature_2m','relative_humidity_2m','precipitation','cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','wind_speed_10m','wind_direction_10m','surface_pressure']),weather_source:'client supplied; unverified',note:typeof x.note==='string'?x.note.slice(0,500):''});
 const now=new Date().toISOString(),day=now.slice(0,10);
 const result=await env.DB.prepare("INSERT INTO central_reports(report_key,submitted_at,observed_at,latitude,longitude,period,grade,payload,review_status) SELECT ?,?,?,?,?,?,?,?,'pending' WHERE (SELECT COUNT(*) FROM central_reports WHERE submitted_at>=?)<200 AND (SELECT COUNT(*) FROM central_reports)<20000 ON CONFLICT(report_key) DO NOTHING").bind(key,now,observed,lat,lon,x.period,x.grade,payload,day).run();
 if(result.meta.changes===1)return reply({status:'saved',review_status:'pending'});
 const old=await env.DB.prepare('SELECT report_key FROM central_reports WHERE report_key=?').bind(key).first();
 return old?reply({status:'duplicate'}):reply({error:'Storage or daily limit reached'},429);
 }catch{return reply({error:'Database unavailable'},503);}
}};

async function admin(req,env,reply,url){
 if(req.method==='OPTIONS')return reply({});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 if(!env.DB||!env.ADMIN_TOKEN||env.ADMIN_TOKEN.length<32||env.ADMIN_TOKEN===env.REPORT_TOKEN)return reply({error:'Admin not configured'},503);
 const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
 const a=await digest(req.headers.get('Authorization')||''),b=await digest('Bearer '+env.ADMIN_TOKEN);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];if(diff)return reply({error:'Unauthorized'},401);
 try{
 const action=url.searchParams.get('action'),month=url.searchParams.get('month')||'';
 if(action==='stats'){
 const rows=await env.DB.prepare("SELECT substr(datetime(observed_at,'+8 hours'),1,7) AS month,period,review_status,COUNT(*) AS count,AVG(grade) AS mean_grade FROM central_reports GROUP BY 1,2,3 ORDER BY 1 DESC,2,3").all();
 return reply({rows:rows.results});
 }
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return reply({error:'Invalid month'},400);
 const start=new Date(month+'-01T00:00:00+08:00'),end=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)-28800000);
 const range=[start.toISOString(),end.toISOString()];
 if(action==='quality_stats'||action==='training_export'){
 const cursor=url.searchParams.get('cursor')||'';if(cursor.length>200)return reply({error:'Invalid cursor'},400);
 const limit=action==='quality_stats'?2000:200;
 const q=await env.DB.prepare("SELECT report_key,observed_at,latitude,longitude,period,grade,payload,review_status FROM central_reports WHERE observed_at>=? AND observed_at<? AND report_key>? ORDER BY report_key LIMIT ?").bind(...range,cursor,limit+1).all();
 const page=q.results.slice(0,limit),next=q.results.length>limit?page.at(-1).report_key:null;
 if(action==='quality_stats'){if(next)return reply({error:'Monthly statistics limit exceeded'},429);return reply({rows:['sunrise','sunset'].map(period=>{const rows=page.filter(r=>r.period===period),eligible=rows.filter(r=>quality(r).eligible).length;return {month,period,total:rows.length,eligible,ineligible:rows.length-eligible}})});}
 const rows=page.filter(r=>quality(r).eligible).map(r=>{const f=JSON.parse(r.payload).forecast_match;return {observed_at:r.observed_at,latitude:r.latitude,longitude:r.longitude,period:r.period,grade:r.grade,forecast_fetched_at:f.fetched,forecast_valid_at:f.valid_at,lead_hours:f.lead_hours,archive_sha256:f.sha256,forecast_features:f.values};});
 return reply({rows,next,training_ready:rows.length>0});
 }
 if(action==='review'||action==='gps'||action==='weather'||action==='forecast'){
 const reader=req.body?.getReader();if(!reader)return reply({error:'Empty body'},400);
 let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();return reply({error:'Too large'},413);}parts.push(value);}
 const buf=new Uint8Array(size);let offset=0;for(const p of parts){buf.set(p,offset);offset+=p.length;}
 let x;try{x=JSON.parse(new TextDecoder().decode(buf));}catch{return reply({error:'Invalid JSON'},400);}
 if(action==='forecast')return await forecastMatch(env,reply,x,range);
 if(action==='weather')return await rematch(env,reply,x,range);
 if(action==='gps'){
 if(typeof x?.key!=='string'||x.key.length>200||!Number.isFinite(x.latitude)||!Number.isFinite(x.longitude)||x.latitude<21.1||x.latitude>27.1||x.longitude<117.4||x.longitude>123||!Number.isFinite(x.old_latitude)||!Number.isFinite(x.old_longitude)||!Number.isInteger(x.revision)||x.revision<0||x.revision>=20||!['pending','verified','rejected'].includes(x.previous)||typeof x.reason!=='string'||!x.reason.trim()||x.reason.length>300)return reply({error:'Invalid correction'},400);
 const lat=Math.round(x.latitude*100000)/100000,lon=Math.round(x.longitude*100000)/100000;
 if(lat===x.old_latitude&&lon===x.old_longitude)return reply({error:'No change'},400);
 const result=await env.DB.prepare("UPDATE central_reports SET latitude=?,longitude=?,review_status='pending',payload=json_set(json_remove(payload,'$.weather_features','$.historical_match','$.forecast_match'),'$.weather_source','invalidated by GPS correction','$.gps_original',json(COALESCE(json_extract(payload,'$.gps_original'),json_array(latitude,longitude))),'$.gps_history',json_insert(COALESCE(json_extract(payload,'$.gps_history'),'[]'),'$[#]',json_object('at',?,'reason',?,'from',json_array(latitude,longitude),'to',json_array(?,?),'previous_review',review_status,'previous_weather',json_extract(payload,'$.weather_features'),'previous_source',json_extract(payload,'$.weather_source')))) WHERE report_key=? AND latitude=? AND longitude=? AND review_status=? AND observed_at>=? AND observed_at<? AND COALESCE(json_array_length(payload,'$.gps_history'),0)=? AND COALESCE(json_array_length(payload,'$.gps_history'),0)<20 AND NOT EXISTS (SELECT 1 FROM central_reports other WHERE other.report_key<>central_reports.report_key AND other.observed_at=central_reports.observed_at AND other.period=central_reports.period AND other.latitude=? AND other.longitude=?)").bind(lat,lon,new Date().toISOString(),x.reason.trim(),lat,lon,x.key,x.old_latitude,x.old_longitude,x.previous,...range,x.revision,lat,lon).run();
 return result.meta.changes===1?reply({status:'updated',review_status:'pending'}):reply({error:'Conflict or correction limit'},409);
 }
 if(typeof x?.key!=='string'||x.key.length>200||!['pending','verified','rejected'].includes(x.status)||!['pending','verified','rejected'].includes(x.previous))return reply({error:'Invalid review'},400);
 const result=await env.DB.prepare('UPDATE central_reports SET review_status=? WHERE report_key=? AND review_status=? AND observed_at>=? AND observed_at<? AND COALESCE(json_array_length(payload,\'$.gps_history\'),0)=?').bind(x.status,x.key,x.previous,...range,Number.isInteger(x.revision)?x.revision:0).run();
 return result.meta.changes===1?reply({status:'updated'}):reply({error:'Record changed or missing'},409);
 }
 if(!['list','export'].includes(action))return reply({error:'Invalid action'},400);
 const cursor=url.searchParams.get('cursor')||'';if(cursor.length>200)return reply({error:'Invalid cursor'},400);
 const limit=action==='export'?200:50;
 const rows=await env.DB.prepare('SELECT report_key,observed_at,latitude,longitude,period,grade,payload,review_status FROM central_reports WHERE observed_at>=? AND observed_at<? AND report_key>? '+(action==='export'?"AND review_status='verified' ":"")+'ORDER BY report_key LIMIT ?').bind(...range,cursor,limit+1).all();
 const page=rows.results.slice(0,limit);return reply({rows:page.map(r=>({...r,quality:quality(r)})),next:rows.results.length>limit?page.at(-1).report_key:null,training_ready:false});
 }catch{return reply({error:'Database unavailable'},503);}
}

async function rematch(env,reply,x,range){
 if(typeof x?.key!=='string'||x.key.length>200||!Number.isInteger(x.revision))return reply({error:'Invalid sample'},400);
 const db=env.DB;
 const r=await db.prepare("SELECT * FROM central_reports WHERE report_key=? AND observed_at>=? AND observed_at<?").bind(x.key,...range).first();
 if(!r|| (JSON.parse(r.payload).gps_history?.length||0)!==x.revision)return reply({error:'Stale sample'},409);
 const ms=Date.parse(r.observed_at);if(!Number.isFinite(ms))return reply({error:'Invalid observation time'},400);const hour=new Date(Math.floor(ms/3600000)*3600000).toISOString().slice(0,13)+':00',day=hour.slice(0,10);
 if(!Number.isFinite(ms))return reply({error:'Invalid observation time'},400);
 if(Date.now()-ms<6*86400000)return reply({error:'Archive may not yet be available; retry after six days',retry_at:new Date(ms+6*86400000).toISOString()},409);
 const fields=['temperature_2m','relative_humidity_2m','precipitation','cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','wind_speed_10m','wind_direction_10m','surface_pressure'];
 const key='history-v1:'+JSON.stringify([r.latitude,r.longitude,hour]);
 await db.prepare("CREATE TABLE IF NOT EXISTS report_weather_cache (key TEXT PRIMARY KEY, payload TEXT NOT NULL, fetched_at TEXT NOT NULL)").run();
 let cached=await db.prepare("SELECT payload FROM report_weather_cache WHERE key=?").bind(key).first(), match;
 if(cached)match=JSON.parse(cached.payload);
 else{
 const today=new Date().toISOString().slice(0,10);
 const budget=await db.prepare("INSERT INTO app_config(key,value,updated_at) VALUES(?, '1', ?) ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1,updated_at=excluded.updated_at WHERE CAST(value AS INTEGER)<10").bind('history-budget:'+today,new Date().toISOString()).run();
 if(budget.meta.changes!==1)return reply({error:'Daily archive request limit'},429);
 const q=new URLSearchParams({latitude:r.latitude,longitude:r.longitude,start_date:day,end_date:day,hourly:fields.join(','),timezone:'GMT',wind_speed_unit:'ms'});
 const res=await fetch('https://archive-api.open-meteo.com/v1/archive?'+q,{signal:AbortSignal.timeout(15000)});
 if(!res.ok)return reply({error:'Archive HTTP '+res.status},503);
 const j=await res.json(),i=j.hourly?.time?.indexOf(hour);
 if(!Number.isInteger(i)||i<0||!fields.every(f=>Number.isFinite(j.hourly?.[f]?.[i])))return reply({error:'Incomplete archive data'},503);
 const values=Object.fromEntries(fields.map(f=>[f,j.hourly[f][i]]));
 if(['cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','relative_humidity_2m'].some(f=>values[f]<0||values[f]>100)||values.precipitation<0||values.wind_speed_10m<0)return reply({error:'Invalid archive values'},503);
 match={source:'Open-Meteo historical archive',kind:'reanalysis',hour,requested_latitude:r.latitude,requested_longitude:r.longitude,grid_latitude:j.latitude,grid_longitude:j.longitude,values,fetched_at:new Date().toISOString(),forecast_training_eligible:false};
 await db.prepare("INSERT OR IGNORE INTO report_weather_cache SELECT ?,?,? WHERE (SELECT COUNT(*) FROM report_weather_cache)<20000").bind(key,JSON.stringify(match),match.fetched_at).run();
 }
 const stations=await db.prepare("SELECT location_id,latitude,longitude,observed_at,payload_json FROM weather_snapshots WHERE provider='CWA' AND dataset_id='O-A0001-001' AND fetched_at>=? AND fetched_at<=? AND observed_at>=? AND observed_at<=? AND latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ? ORDER BY fetched_at LIMIT 1000").bind(new Date(ms-3600000).toISOString(),new Date(ms+7200000).toISOString(),new Date(ms-3600000).toISOString(),new Date(ms+3600000).toISOString(),r.latitude-.25,r.latitude+.25,r.longitude-.25,r.longitude+.25).all();
 const candidates=stations.results.map(s=>({...s,distance_km:111*Math.hypot(s.latitude-r.latitude,(s.longitude-r.longitude)*Math.cos(r.latitude*Math.PI/180)),offset_minutes:Math.abs(Date.parse(s.observed_at)-ms)/60000})).filter(s=>s.distance_km<=25&&s.offset_minutes<=60).sort((a,b)=>a.distance_km-b.distance_km||a.offset_minutes-b.offset_minutes);
 const s=candidates[0];let cwa={status:'unavailable'};
 if(s){const p=JSON.parse(s.payload_json);cwa={status:'comparison_only',station:s.location_id,distance_km:s.distance_km,offset_minutes:s.offset_minutes,observed_at:s.observed_at,temperature_c:p.temperature_c,humidity_pct:p.humidity_pct,temperature_difference:Number.isFinite(p.temperature_c)?match.values.temperature_2m-p.temperature_c:null,humidity_difference:Number.isFinite(p.humidity_pct)?match.values.relative_humidity_2m-p.humidity_pct:null};}
 const result=await db.prepare("UPDATE central_reports SET payload=json_set(payload,'$.historical_match',json(?)) WHERE report_key=? AND latitude=? AND longitude=? AND COALESCE(json_array_length(payload,'$.gps_history'),0)=?").bind(JSON.stringify({...match,cwa}),r.report_key,r.latitude,r.longitude,x.revision).run();
 return result.meta.changes===1?reply({status:'matched',historical_match:match,cwa,training_ready:false}):reply({error:'Sample changed'},409);
}

function quality(r){
 const reasons=[];let p={};try{p=JSON.parse(r.payload);if(!p||typeof p!=='object'||Array.isArray(p))throw Error();}catch{p={};reasons.push('invalid_payload');}
 const t=Date.parse(r.observed_at);
 if(!Number.isFinite(t)||t>Date.now()||t<Date.UTC(2000,0,1))reasons.push('invalid_time');
 if(!Number.isFinite(r.latitude)||!Number.isFinite(r.longitude)||r.latitude<21.1||r.latitude>27.1||r.longitude<117.4||r.longitude>123)reasons.push('invalid_gps');
 else if(r.latitude<21.8||r.latitude>25.4||r.longitude<119.3||r.longitude>122.1)reasons.push('gps_needs_confirmation');
 if(!['sunrise','sunset'].includes(r.period)||!Number.isInteger(r.grade)||r.grade<0||r.grade>5)reasons.push('invalid_label');
 if(r.review_status!=='verified')reasons.push('review_required');
 const h=p.historical_match,fields=['temperature_2m','relative_humidity_2m','precipitation','cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','wind_speed_10m','wind_direction_10m','surface_pressure'];
 const expected=Number.isFinite(t)?new Date(Math.floor(t/3600000)*3600000).toISOString().slice(0,13)+':00':null;
 const historical_complete=!!h&&h.kind==='reanalysis'&&h.requested_latitude===r.latitude&&h.requested_longitude===r.longitude&&h.hour===expected&&fields.every(f=>Number.isFinite(h.values?.[f]))&&['relative_humidity_2m','cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high'].every(f=>h.values[f]>=0&&h.values[f]<=100)&&h.values.precipitation>=0&&h.values.wind_speed_10m>=0;
 if(!historical_complete)reasons.push('historical_missing_or_invalid');
 const forecast=validForecast(r,p.forecast_match);
 if(!forecast)reasons.push('trusted_forecast_join_missing');
 return {eligible:reasons.every(x=>x==='historical_missing_or_invalid'),historical_complete,reasons:reasons.filter(x=>x!=='historical_missing_or_invalid'),forecast};
}

const forecastFields=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','precipitation','relative_humidity_2m','weather_code','temperature_2m','wind_speed_10m','precipitation_probability'];
function distance(a,b,c,d){return 111*Math.hypot(a-c,(b-d)*Math.cos(a*Math.PI/180));}
function validForecast(r,f){
 const t=Date.parse(r.observed_at),v=Date.parse(f?.valid_at);
 return !!f&&f.source==='server_archive_v1'&&f.latitude===r.latitude&&f.longitude===r.longitude&&Number.isFinite(f.fetched)&&f.fetched<=t-3600000&&f.fetched>=t-24*3600000&&Number.isFinite(v)&&v>=f.fetched&&Math.abs(v-t)<=1800000&&Number.isFinite(f.distance_km)&&f.distance_km>=0&&f.distance_km<=15&&/^[a-f0-9]{64}$/.test(f.sha256)&&forecastFields.every(k=>Number.isFinite(f.values?.[k]))&&['cloud_cover_low','cloud_cover_mid','cloud_cover_high','relative_humidity_2m','precipitation_probability'].every(k=>f.values[k]>=0&&f.values[k]<=100)&&['visibility','precipitation','wind_speed_10m'].every(k=>f.values[k]>=0);
}
function selectForecast(r,s,m){
 if(s.fetched!==m.fetched||!Array.isArray(s.points)||!Array.isArray(s.data)||s.points.length!==m.point_count||s.data.length!==s.points.length)return null;
 const t=Date.parse(r.observed_at);let best=null;
 for(let i=0;i<s.points.length;i++){const p=s.points[i],d=s.data[i];if(!Array.isArray(p)||!p.every(Number.isFinite)||!Number.isFinite(d?.latitude)||!Number.isFinite(d?.longitude))continue;const km=distance(r.latitude,r.longitude,d.latitude,d.longitude);if(km>15||distance(p[0],p[1],d.latitude,d.longitude)>20||d.utc_offset_seconds!==28800)continue;
 for(let k=0;k<(d.hourly?.time?.length||0);k++){const stamp=d.hourly.time[k];if(typeof stamp!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(stamp))continue;const v=Date.parse(stamp+'+08:00');if(!Number.isFinite(v))continue;const f={source:'server_archive_v1',latitude:r.latitude,longitude:r.longitude,fetched:m.fetched,valid_at:new Date(v).toISOString(),lead_hours:(v-m.fetched)/3600000,distance_km:km,sha256:m.sha256,values:Object.fromEntries(forecastFields.map(x=>[x,d.hourly[x]?.[k]]))};if(validForecast(r,f)&&(!best||Math.abs(v-t)<Math.abs(Date.parse(best.valid_at)-t)||Math.abs(v-t)===Math.abs(Date.parse(best.valid_at)-t)&&km<best.distance_km))best=f;}
 }return best;
}
async function forecastMatch(env,reply,x,range){
 if(typeof x?.key!=='string'||x.key.length>200||!Number.isInteger(x.revision))return reply({error:'Invalid sample'},400);
 const db=env.DB,r=await db.prepare('SELECT * FROM central_reports WHERE report_key=? AND observed_at>=? AND observed_at<?').bind(x.key,...range).first();
 if(!r||(JSON.parse(r.payload).gps_history?.length||0)!==x.revision)return reply({error:'Stale sample'},409);
 const t=Date.parse(r.observed_at);if(!Number.isFinite(t))return reply({error:'Invalid time'},400);
 const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('forecast_archive_manifest','forecast_archive_chunks')").all();
 if(tables.results.length!==2)return reply({error:'No trusted forecast archive'},409);
 const manifests=await db.prepare('SELECT * FROM forecast_archive_manifest WHERE fetched BETWEEN ? AND ? ORDER BY fetched DESC LIMIT 4').bind(t-86400000,t-3600000).all();
 if(!manifests.results.length)return reply({error:'No trusted forecast archive'},409);
 const day=new Date().toISOString().slice(0,10),budget=await db.prepare("INSERT INTO app_config(key,value,updated_at) VALUES(?, '1', ?) ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1,updated_at=excluded.updated_at WHERE CAST(value AS INTEGER)<20").bind('forecast-match-budget:'+day,new Date().toISOString()).run();
 if(budget.meta.changes!==1)return reply({error:'Daily forecast match limit'},429);
 for(const m of manifests.results){
 if(!Number.isInteger(m.chunks)||m.chunks<1||m.chunks>300||m.bytes>12000000||m.bytes<1)continue;
 const q=await db.prepare('SELECT part,payload FROM forecast_archive_chunks WHERE fetched=? ORDER BY part LIMIT 301').bind(m.fetched).all();
 if(q.results.length!==m.chunks||q.results.some((p,i)=>p.part!==i))continue;
 const raw=q.results.map(p=>p.payload).join(''),bytes=new TextEncoder().encode(raw);if(bytes.length!==m.bytes)continue;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');if(hash!==m.sha256)continue;
 const f=selectForecast(r,JSON.parse(raw),m);if(!f)continue;
 const result=await db.prepare("UPDATE central_reports SET payload=json_set(payload,'$.forecast_match',json(?)) WHERE report_key=? AND latitude=? AND longitude=? AND COALESCE(json_array_length(payload,'$.gps_history'),0)=?").bind(JSON.stringify(f),r.report_key,r.latitude,r.longitude,x.revision).run();
 return result.meta.changes===1?reply({status:'matched',forecast_match:f}):reply({error:'Sample changed'},409);
 }return reply({error:'No suitable forecast match'},409);
}
