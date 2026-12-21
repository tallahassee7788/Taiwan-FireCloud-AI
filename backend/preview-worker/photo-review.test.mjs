import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {photoReview,reviewedInputs} from './photo-review.mjs';
const sql=new DatabaseSync(':memory:');
sql.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
const db={prepare(q){const s=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},first(){return s.get(...args)},all(){return {results:s.all(...args)}},run(){return s.run(...args)}}},batch:a=>a.map(s=>s.run())};
const pass=crypto.randomUUID(),origin='https://taiwan-firecloud-v50-preview.pages.dev';
globalThis.fetch=async(url,o)=>{
 assert.equal(o.redirect,'manual');
 assert.equal(url,'https://taiwan-firecloud-reports.asusm6nb.workers.dev/admin/reports?action=stats');
 return Response.json({rows:[]},{status:o.headers.Authorization==='Bearer '+pass?200:401});
};
const send=(action,token,data={},from=origin)=>photoReview(new Request('https://example.test/weather/photo-review?action='+action,{method:'POST',headers:{Origin:from,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)}),{V50_CACHE:db,REPORTS_AUTH:{fetch:globalThis.fetch}});
const call=async(...args)=>{const r=await send(...args);assert.equal(r.status,200);return r.json()};
assert.equal((await send('login',pass,{},'https://other.test')).status,403);
assert.equal((await send('login',crypto.randomUUID())).status,401);
assert.equal((await send('list',pass)).status,401);
const service=globalThis.fetch;
for(const status of [302,503,200]){
 globalThis.fetch=async()=>Response.json({},{status});
 const failed=await send('login',pass);
 assert.equal(failed.status,503);
 assert.equal((await failed.json()).reason,status===200?'response':'service');
}
globalThis.fetch=service;
const mobile=(await call('login',pass)).session,pc=(await call('login',pass)).session;
const row={id:'a',observed_at:'2026-12-18T17:00+08:00',latitude:24,longitude:121,period:'sunset',grade:2,note:'雲',verified:true,photo_color_features:{color_index:33}};
const data={row,thumbnail:'data:image/jpeg;base64,/9j/2Q=='};
assert.equal((await send('sync',mobile,{row,thumbnail:'bad'})).status,400);
await call('sync',mobile,data);
assert.equal((await call('list',pc)).rows[0].thumbnail,data.thumbnail);
assert.equal((await reviewedInputs(db,[])).length,0);
const confirm={id:row.id,grade:3,removePhoto:true};
assert.equal((await send('verify',pc,{...confirm,removePhoto:false})).status,400);
await call('verify',pc,confirm);
assert.equal((await send('verify',mobile,confirm)).status,409);
assert.equal((await call('sync',mobile,data)).final_grade,3);
assert.equal((await call('list',mobile)).rows.length,0);
const saved=(await call('list',mobile,{reviewed:true})).rows[0];
assert.equal(saved.thumbnail,null);
assert.equal(JSON.parse(saved.payload).photo_color_features.color_index,33);
assert.equal((await reviewedInputs(db,[]))[0].grade,3);
const fog={...row,id:'fog',fog:'濃霧、雲海',sky_visibility:'完全遮蔽',grade:null};
assert.equal((await send('sync',pc,{...data,row:{...fog,grade:0}})).status,400);
assert.equal((await send('sync',pc,{...data,row:{...fog,fog:'無霧、雲海'}})).status,400);
await call('sync',pc,{...data,row:fog});
assert.equal(JSON.parse((await call('list',pc)).rows[0].payload).fog,'濃霧、雲海');
assert.equal((await send('verify',pc,{...confirm,id:'fog',grade:0})).status,409);
await call('verify',pc,{...confirm,id:'fog',grade:null});
assert((await call('sync',mobile,{...data,row:fog})).reviewed_at);
assert.equal((await call('list',pc)).rows.length,0);
const summary=await call('pair-count',pc);
assert(summary.reviews.some(r=>r.id==='fog'&&r.grade===null));
assert(summary.reviews.every(r=>!('thumbnail' in r)&&!('payload' in r)&&!('note' in r)));
const archived=(await call('list',mobile,{reviewed:true})).rows.find(x=>x.id==='fog');
assert.equal(archived.final_grade,null);
assert.equal(archived.thumbnail,null);
assert.equal((await reviewedInputs(db,[])).length,1);
{
 const {encodeSnapshot}=await import('./compression.mjs');
 const c=await encodeSnapshot(JSON.stringify({policy:'H09-B13-v1',report:{usable:1,formalTrainingEligible:false,operationalPromotion:false},samples:[{date:'2026-12-19',period:'sunrise',features:['PRIVATE']}],model:'PRIVATE'}));
 sql.exec('CREATE TABLE v50_satellite_replay_experiments(created_at,data,original_bytes,compressed_bytes,sha256)');
 sql.prepare('INSERT INTO v50_satellite_replay_experiments VALUES(?,?,?,?,?)').run(1,c.data,c.originalBytes,c.compressedBytes,c.sha256);
 const counts=await call('pair-count',mobile);
 assert.deepEqual(counts.satelliteReplay.dates,[{day:'2026-12-19',sunrise:1,sunset:0}]);
 assert(!JSON.stringify(counts).includes('PRIVATE'));
 sql.exec("UPDATE v50_satellite_replay_experiments SET sha256='corrupt'");
 assert.equal((await call('pair-count',pc)).satelliteReplay,null);
}
await call('logout',mobile);
assert.equal((await send('list',mobile)).status,401);
sql.exec('UPDATE v50_review_sessions SET expires=0');
assert.equal((await send('list',pc)).status,401);
console.log('Cross-device review regression passed');

 // Regression: archived weather without trustworthy publication time stays out of formal pairs.
{
 const {historicalWeather}=await import('./review-recovery.mjs');
 const {fields}=await import('../weather/preview_model.mjs');
 const o={lat:23,lon:120,observedAt:Date.parse('2026-12-16T06:00+08:00')};
 const point={latitude:23,longitude:120,utc_offset_seconds:28800,hourly:{time:['2026-12-16T06:00'],...Object.fromEntries(fields.map(k=>[k,[1]]))}};
 const row={ecmwf_ifs:point,gfs_seamless:point};
 assert.equal(historicalWeather(o,[row]).formalTrainingEligible,false);
 assert.equal(historicalWeather(o,[{ecmwf_ifs:point}]),null);
 assert.equal(historicalWeather({...o,lat:24},[row]),null);
 assert.equal(historicalWeather({...o,lat:23.2},[row,row]),null);
}
