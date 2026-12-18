import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fields,selectForecastAt,score,cloudScoreQuality} from '../backend/weather/preview_model.mjs';
import {solarPath} from '../backend/weather/preview_solar_path.mjs';
import {cachedSolarScreen,sharedCloudLookup} from '../backend/weather/preview_path_lookup.mjs';
import {previewSamples} from '../backend/weather/preview_samples.mjs';

export function replayDawnEvidence(evidence){
 const e=evidence.preEventBaselineReplay;
 assert(e&&e.rows.length===14&&e.sourceRecordCount===426);
 assert.equal(evidence.trainingEligible,false);
 const published=Date.parse(e.commitPublishedAt);
 assert(Number.isFinite(e.fetchedAt)&&Number.isFinite(published)&&e.fetchedAt<=published);
 const clamp=x=>Math.max(0,Math.min(1,x));
 const rows=e.rows.map(r=>{
  const target=Date.parse(r.sunrise+'+08:00');
  assert(published<target&&e.fetchedAt<target);
  assert.equal(r.trainingEligible,false);
  assert.equal(r.verifiedLocation,false);
  assert(r.hours.length===2&&r.hours.every(h=>fields.every(k=>Number.isFinite(h[k]))));
  const h=r.hours.reduce((a,b)=>Math.abs(Date.parse(a.time+'+08:00')-target)<=Math.abs(Date.parse(b.time+'+08:00')-target)?a:b);
  const cloud=1-Math.abs(clamp((h.cloud_cover_high+.65*h.cloud_cover_mid)/100)-.55)/.55;
  const baseline=Math.round(100*clamp(cloud)*Math.pow(1-h.cloud_cover_low/100,1.4)*(.35+.65*clamp(h.visibility/20000))*Math.exp(-h.precipitation)*(.8+.2*(1-h.relative_humidity_2m/100)));
  // Diagnostic only: with best-case transmission 1, check structural zero; no V5 forecast claim.
  const upperBound=score({low:h.cloud_cover_low,mid:h.cloud_cover_mid,high:h.cloud_cover_high,visibility:h.visibility,rain:h.precipitation,transmission:1});
  return {area:r.area,grid:r.grid,forecastHour:h.time,baseline,upperBound,scoreQuality:cloudScoreQuality(h)};
 });
 return {status:'real-baseline-replay-diagnostic',sourceCommit:e.sourceCommit,sourceFetchedAt:e.fetchedAt,approximateRegions:rows.length,uniqueGrids:new Set(rows.map(r=>r.grid.join(','))).size,zeroBaseline:rows.filter(r=>r.baseline===0).length,zeroV5FormulaUpperBound:rows.filter(r=>r.upperBound===0).length,rows,verifiedV5Forecast:false,trainingEligible:false,note:'Actual pre-event shared-cache data; approximate positive-only photo candidates. V5 formula sensitivity is not independent V5 forecast or verified accuracy.'};
}
const file=new URL('../preview/evidence/2026-12-16-dawn.json',import.meta.url);
const evidence=JSON.parse(fs.readFileSync(file,'utf8'));
export const dawnReplay=replayDawnEvidence(evidence);
assert.equal(dawnReplay.zeroBaseline,14);
assert.equal(dawnReplay.zeroV5FormulaUpperBound,14);
assert(dawnReplay.rows.every(r=>r.scoreQuality==='upper-cloud-zero-unresolved'));

// Separate synthetic regression of temporal contract; no live data claims.
const time='2026-12-16T06:30',hours=['2026-12-16T06:00','2026-12-16T07:00'];
const valid={hourly:{time:hours,...Object.fromEntries(fields.map(k=>[k,k==='cloud_cover_low'?[0,100]:k==='visibility'?[20000,20000]:[0,0]]))}};
const models={ecmwf_ifs:valid,gfs_seamless:valid};
const selected=selectForecastAt(models,time);
assert.equal(selected.values.cloud_cover_low,50);
assert.equal(selected.temporalMethod,'linear-hourly');
assert.equal(selectForecastAt(models,'2026-12-16T06:00').values.cloud_cover_low,0);
const gap={hourly:{...valid.hourly,cloud_cover_low:[0,null]}};
// Never reuse previous interval's precipitation when model/fusion changes at the ending hour.
assert.equal(selectForecastAt({ecmwf_ifs:gap,gfs_seamless:valid},time),null);
const rainy={hourly:{...valid.hourly,precipitation:[0,4]}};
const rainModels={ecmwf_ifs:rainy,gfs_seamless:rainy};
assert.equal(selectForecastAt(rainModels,time).values.precipitation,4);
assert.equal(selectForecastAt(rainModels,hours[0]).values.precipitation,0);
assert.equal(selectForecastAt(rainModels,'2026-12-16T07:10'),null);
assert.equal(selectForecastAt(models,'2026-12-16T05:30'),null);
const event={lat:24,lon:121,time,azimuth:90,elevation:0,transmission:1};
const route=solarPath(event.lat,event.lon,event.azimuth);
const now=Date.parse('2026-12-16T06:00+08:00');
const cache={fetchedAt:now-1000,records:[{lat:24,lon:121,models},...route.map(p=>({lat:p.lat,lon:p.lon,models:Object.fromEntries(Object.entries(models).map(([k,v])=>[k,{...v,latitude:p.lat,longitude:p.lon,utc_offset_seconds:28800}]))}))]};
const local=previewSamples(cache,[event],{now})[0],path=cachedSolarScreen(cache,event,{now});
assert.equal(local.forecastTime,path.forecastTime);
assert.equal(local.values.cloud_cover_low,50);
assert.equal(path.coverage,1);
assert.equal(path.transmission,.5);
assert(path.used.every(r=>r.temporalMethod==='linear-hourly'&&r.forecastTimeEnd===hours[1]));
const shared={fetched:now-1000,points:route.map(p=>[p.lat,p.lon]),data:route.map(p=>({...valid,latitude:p.lat,longitude:p.lon,utc_offset_seconds:28800}))};
const fallback=cachedSolarScreen({},event,{now,shared});
assert.equal(fallback.transmission,.5);
assert.equal(fallback.sharedCoverage,1);
assert(fallback.used.every(r=>r.temporalMethod==='linear-hourly'));
assert.equal(sharedCloudLookup(shared,route[0],hours[0],{now,nextHour:hours[1],fraction:.5}).values.cloud_cover_low,50);
assert.equal(cachedSolarScreen({fetchedAt:cache.fetchedAt,records:[]},event,{now}).transmission,null);
console.log('Twilight time alignment regression PASS (synthetic only); pre-event real baseline replay:',JSON.stringify(dawnReplay));

 // Prospective archive retention and matching regressions (synthetic data only).
import {pairArchived,EVIDENCE_RETENTION_DAYS,EVIDENCE_MAX_SNAPSHOTS} from '../backend/preview-worker/forecast-evidence.mjs';
import {encodeSnapshot} from '../backend/preview-worker/compression.mjs';
assert(EVIDENCE_RETENTION_DAYS>=10);
assert(EVIDENCE_MAX_SNAPSHOTS>=40);
const hist=[],obs=[];
for(let day=1;day<=12;day++){
 const time='2026-12-'+String(day).padStart(2,'0')+'T06:00';
 const observedAt=Date.parse(time+'+08:00'),fetchedAt=observedAt-3*3600000;
 const model={latitude:24,longitude:121,hourly:{time:[time],...Object.fromEntries(fields.map(k=>[k,[k==='visibility'?20000:10]]))}};
 const snapshot={fetchedAt,records:[{models:{ecmwf_ifs:model,gfs_seamless:model}}]};
 const c=await encodeSnapshot(JSON.stringify(snapshot));
 hist.push({fetched_at:fetchedAt,available_at:fetchedAt+1000,sha256:c.sha256,data:c.data,original_bytes:c.originalBytes,compressed_bytes:c.compressedBytes});
 obs.push({verified:true,lat:24,lon:121,observedAt,period:'sunrise',grade:day%6});
}
const future={...obs[11],observedAt:Date.parse('2026-12-16T06:00+08:00')};
let loads=0;
// The feature table is distinct from the bounded source archive; only archive reads count against the batch guard.
const durable=new Map();
const mock={prepare(sql){
 let args=[];
 const q={bind(...values){args=values;return q;},async all(){
  if(sql.startsWith('SELECT fetched_at'))return {results:hist.map(({fetched_at,available_at,sha256})=>({fetched_at,available_at,sha256}))};
  if(sql.startsWith('SELECT * FROM v50_reviewed_features'))return {results:args.map(k=>durable.get(k)).filter(Boolean)};
  if(sql.startsWith('SELECT id FROM v50_weather'))return {results:[{id:'current'}],meta:{size_after:100000}};
  assert(sql.startsWith('SELECT * FROM v50_forecast_evidence'));assert(args.length<=8);loads++;
  return {results:hist.filter(r=>args.includes(r.fetched_at))};
 },async run(){
  assert(sql.startsWith('INSERT INTO v50_reviewed_features'));
  for(const p of JSON.parse(args[1]))if(!durable.has(p.id))durable.set(p.id,{id:p.id,archive_sha256:p.archiveSha256,data:p.data,original_bytes:p.originalBytes,compressed_bytes:p.compressedBytes,sha256:p.sha256});
  return {meta:{changes:durable.size}};
 }};return q;
}};
const audit=await pairArchived(mock,[...obs,obs[0],future,{...obs[0],lat:24.5},{...obs[0],lat:24.1,verified:false}],Date.parse('2026-12-16T08:00+08:00'));
assert.equal(audit.pairs.length,12);assert.equal(loads,2);assert.equal(durable.size,12);assert.equal(audit.diagnostics.durableReviewedFeatures,12);assert.equal(audit.diagnostics.noProspectiveArchive,1);assert.equal(audit.diagnostics.noCompatibleGridHourOrBlend,1);assert.equal(audit.diagnostics.invalidOrUnverified,1);
assert.equal(new Set(audit.pairs.map(r=>new Date(r.observedAt).toISOString().slice(0,10))).size,12);
console.log('Prospective retention and bounded archive matching PASS (synthetic only)');

assert.equal(cloudScoreQuality({cloud_cover_low:20,cloud_cover_mid:null,cloud_cover_high:0}),'missing-model-data');
assert.equal(cloudScoreQuality({cloud_cover_low:20,cloud_cover_mid:0,cloud_cover_high:0}),'upper-cloud-zero-unresolved');
assert.equal(score({low:20,mid:null,high:0,transmission:1,visibility:20000,rain:0}),null);

// Native grid distance: requested location alone must never certify coverage.
const shifted={...cache,records:[{lat:route[0].lat,lon:route[0].lon,models:{ecmwf_ifs:{...valid,latitude:route[0].lat+0.4,longitude:route[0].lon,utc_offset_seconds:28800}}}]};
assert.equal(cachedSolarScreen(shifted,event,{now}).independentCoverage,0);
const one=route[0],split={...cache,records:[{lat:one.lat,lon:one.lon,models:{ecmwf_ifs:{...valid,latitude:one.lat,longitude:one.lon},gfs_seamless:{...valid,latitude:one.lat+0.4,longitude:one.lon}}}]};
assert(cachedSolarScreen(split,event,{now}).used.every(r=>r.fusion==='ecmwf-only'));
