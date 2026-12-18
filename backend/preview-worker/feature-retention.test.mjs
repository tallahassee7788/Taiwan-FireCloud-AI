import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import {encodeSnapshot} from './compression.mjs';
import {pairArchived,pairWeatherObservation,pairObservation} from './forecast-evidence.mjs';
import {syncCandidateFeatures} from './candidate-features.mjs';
import {dailyLearningAudit} from './learning-audit.mjs';
const t=Date.parse('2026-12-18T06:00:00+08:00'),H=3600000,now=t+H;
function setup(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 sql.exec("CREATE TABLE v50_observation_candidates(id TEXT PRIMARY KEY,event_id TEXT,observed_at INTEGER,latitude REAL,longitude REAL,metadata_status TEXT,payload TEXT,training_eligible INTEGER,updated_at INTEGER); INSERT INTO v50_weather VALUES('current','{}',0)");
 const db={prepare(q){let params=[];const stmt=sql.prepare(q);const handle={bind(...args){params=args;return handle},async all(){return {results:stmt.all(...params),meta:{size_after:1048576}}},async first(){return stmt.get(...params)??null},async run(){return {meta:stmt.run(...params)}}};return handle;}};
 return {sql,db};
}
function snapshot({stale=false}={}){
 const m={latitude:24,longitude:121,hourly:{time:['2026-12-18T06:00'],cloud_cover_low:[10],cloud_cover_mid:[40],cloud_cover_high:[50],visibility:[10000],precipitation:[0],relative_humidity_2m:[80]}};
 return {fetchedAt:t-3*H,records:[{models:{ecmwf_ifs:{...m,v50FetchedAt:t-3*H},gfs_seamless:{...m,v50FetchedAt:stale?t-10*H:t-3*H}}}]};
}
async function archive(sql,s=snapshot()){const c=await encodeSnapshot(JSON.stringify(s));sql.prepare('INSERT INTO v50_forecast_evidence VALUES(?,?,?,?,?,?)').run(s.fetchedAt,t-2*H,c.data,c.originalBytes,c.compressedBytes,c.sha256);return {snapshot:s,availableAt:t-2*H,sha256:c.sha256}}
const reviewed={lat:24,lon:121,observedAt:t,period:'sunrise',grade:4,verified:true};
test('weather-only candidate never becomes reviewed or accepts stale auxiliary model',async()=>{
 const {sql}=setup();const a=await archive(sql,snapshot({stale:true}));
 assert.equal(pairWeatherObservation([a],reviewed,now),null);
 const b={...a,snapshot:snapshot()};
 assert.equal(pairObservation([b],{...reviewed,verified:false},now),null);
 assert.equal(Object.hasOwn(pairWeatherObservation([b],reviewed,now),'grade'),false);
 assert.equal(pairWeatherObservation([{...b,availableAt:t-2000}],reviewed,now),null);
});
test('reviewed feature is immutable and recoverable from compressed D1 after archive eviction',async()=>{
 const {sql,db}=setup();await archive(sql);
 const x=await pairArchived(db,[reviewed,reviewed],now);assert.equal(x.pairs.length,1);assert.equal(x.diagnostics.durableReviewedFeatures,1);
 sql.exec('DELETE FROM v50_forecast_evidence');
 const y=await pairArchived(db,[reviewed],now);assert.deepEqual(y.pairs,x.pairs);
 const mismatch=await pairArchived(db,[{...reviewed,grade:2}],now);assert.equal(mismatch.pairs.length,0);assert.equal(mismatch.diagnostics.conflictingLabels,1);
 assert.equal((await pairArchived(db,[{...reviewed,verified:false}],now)).pairs.length,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM v50_reviewed_features').get().n,1);
});
test('unreviewed photo and fog context are compressed, deduped and retained separately',async()=>{
 const {sql,db}=setup();await archive(sql);
 for(const [id,label,lat] of [['weak','positive',24],['fog','fog-obscured',24.01]]){
  const o={id,lat,lon:121,observedAt:new Date(t).toISOString(),period:'sunrise',label,verified:false,trainingEligible:false};
  sql.prepare('INSERT INTO v50_observation_candidates VALUES(?,?,?,?,?,?,?,?,?)').run(id,'event',t,lat,121,'confirmed',JSON.stringify(o),0,now);
 }
 const x=await dailyLearningAudit(db,now,{force:true});assert.equal(x.candidatePairing.persisted,2);assert.equal(x.matchedResearch,1);assert.equal(x.fogWithArchivedWeather,1);assert.equal(x.formalTrainingEligible,0);assert.equal(x.durableCandidateFeatures,2);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM v50_reviewed_features').get().n,0);
 sql.exec('DELETE FROM v50_forecast_evidence');
 const y=await dailyLearningAudit(db,now+1000,{force:true});assert.equal(y.candidatePairing.persisted,0);assert.equal(y.durableCandidateFeatures,2);assert.equal(y.changed,false);
 assert.equal((await dailyLearningAudit(db,now+2000)).status,'already-checked-today');
});
