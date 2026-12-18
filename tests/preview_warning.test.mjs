import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluatePreviewWarning,dedupePreviewWarning} from '../backend/weather/preview_warning.mjs';
const now=Date.parse('2026-12-18T12:00+08:00'),H=3600000;
const p={lat:24,lon:121,event:'2026-12-18T17:10',s:78,model:'ecmwf_ifs',fusion:'ecmwf80-gfs20',screenKind:'800km',independentPathCoverage:1};
const base={date:'2026-12-18',period:'sunset',source:'independent',fetchedAt:now-H,candidates:[p],now};
test('current high index included with input support, acquisition age and exact selected event',()=>{
 const r=evaluatePreviewWarning(base);assert.equal(r.status,'warning');assert.equal(r.score,78);assert.equal(r.confidence,'higher-input-support');assert.equal(r.ageMinutes,60);assert.equal(r.key,'2026-12-18|sunset');
 const fallback=evaluatePreviewWarning({...base,candidates:[{...p,model:'gfs_seamless',fusion:'gfs-fallback',independentPathCoverage:.8}]});assert.equal(fallback.confidence,'limited-input-support');
});
test('expired, historical, wrong target, partial path and stale per-model inputs cannot trigger a warning',()=>{
 for(const q of [{source:'historical-independent'},{source:'retained-independent'},{fetchedAt:now-7*H},{candidates:[{...p,screenKind:'shared-300km-proxy'}]},{candidates:[{...p,event:'2026-12-17T17:10'}]},{candidates:[{...p,event:'2026-12-18T06:00'}]},{modelFetchedAt:{ecmwf_ifs:now-7*H}}])assert.notEqual(evaluatePreviewWarning({...base,...q}).status,'warning');
 assert.equal(evaluatePreviewWarning({...base,candidates:[{...p,s:59}]}).status,'below-threshold');
});
test('identical or minor updates are deduplicated; significant change replaces one event state',()=>{
 const a=evaluatePreviewWarning(base),first=dedupePreviewWarning(a,{},now);assert.equal(first.announce,true);
 const again=dedupePreviewWarning(a,first.state,now+H);assert.equal(again.announce,false);
 assert.equal(dedupePreviewWarning({...a,score:79},again.state,now+H).announce,false);
 const next=dedupePreviewWarning({...a,score:85,severity:'high'},again.state,now+H);assert.equal(next.announce,true);assert.equal(Object.keys(next.state).length,1);
 assert.equal(dedupePreviewWarning(a,next.state,now+10*24*H).announce,true);
});
