import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fields} from '../backend/weather/preview_model.mjs';
import {previewSamples,previewDisplayLayers} from '../backend/weather/preview_samples.mjs';

const now=Date.parse('2026-12-26T09:30:00+08:00');
const time='2026-12-26T17:00';
const events=Array.from({length:74},(_,i)=>({lat:22+i/100,lon:121,time}));
const values={cloud_cover_low:0,cloud_cover_mid:55,cloud_cover_high:65,visibility:20000,precipitation:0,relative_humidity_2m:55};
const row={v50FetchedAt:now,hourly:{time:[time],...Object.fromEntries(fields.map(k=>[k,[values[k]]]))}};
const cache={fetchedAt:now,records:events.map(({lat,lon})=>({lat,lon,models:{ecmwf_ifs:row,gfs_seamless:row}}))};
const sampleOptions={now,maxAgeMs:12*3600000};
const complete=(transmission=.5)=>({tiers:{core300:{independentCoverage:1,transmission}}});
const baseline=previewSamples(cache,events.map(e=>({...e,transmission:1})),sampleOptions);
test('74 local scores remain available without optical module',()=>{
 const {results,tx}=previewDisplayLayers(cache,events,{sampleOptions});
 assert.deepEqual(results.map(x=>x.score),baseline.map(x=>x.score));
 assert.equal(results.filter(x=>Number.isFinite(x.score)).length,74);
 assert(tx.every(x=>x.kind==='local-weather-only'&&x.value===null));
 assert.equal(previewSamples(cache,events,sampleOptions).filter(x=>Number.isFinite(x.score)).length,0,'formal API still rejects unknown transmission');
});
test('complete path only: errors, incomplete and out-of-range paths never erase local score or count as validated',()=>{
 const {results,tx,paths}=previewDisplayLayers(cache,events,{sampleOptions,screenPath:e=>{
  const i=events.findIndex(p=>p.lat===e.lat);
  if(i===0)return complete();
  if(i===1)throw Error('injected path failure');
  if(i===2)return {tiers:{core300:{independentCoverage:.99,transmission:.2}}};
  if(i===3)return complete(1.01);
  return null;
 }});
 assert.equal(tx.filter(x=>x.kind==='300km').length,1);
 assert.equal(results[0].score,previewSamples(cache,[{...events[0],transmission:.5}],sampleOptions)[0].score);
 assert.deepEqual(results.slice(1).map(x=>x.score),baseline.slice(1).map(x=>x.score));
 assert.equal(paths[1],null);
});
test('all valid corrections retain formal results; display never revives stale cache or models',()=>{
 const all=previewDisplayLayers(cache,events,{sampleOptions,screenPath:()=>complete()});
 assert.equal(all.tx.filter(x=>x.kind==='300km').length,74);
 assert.deepEqual(all.results,previewSamples(cache,events.map(e=>({...e,transmission:.5})),sampleOptions));
 const stale=previewDisplayLayers(cache,events,{sampleOptions:{...sampleOptions,now:now+13*3600000},screenPath:()=>complete()});
 assert(stale.results.every(x=>x.score===null));
 assert(stale.tx.every(x=>x.kind!=='300km'));
 const oldRow={...row,v50FetchedAt:now-13*3600000};
 const mixed={...cache,records:[{...cache.records[0],models:{ecmwf_ifs:oldRow,gfs_seamless:oldRow}},...cache.records.slice(1)]};
 const r=previewDisplayLayers(mixed,events,{sampleOptions,screenPath:()=>complete()});
 assert.equal(r.results[0].score,null);
 assert.equal(r.tx[0].kind,'local-weather-only');
 assert.equal(r.tx.filter(x=>x.kind==='300km').length,73);
});
