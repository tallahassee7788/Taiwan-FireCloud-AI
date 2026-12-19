import test from 'node:test';
import assert from 'node:assert/strict';
import {historyWindow,readHistory} from '../backend/preview-worker/history.mjs';
import {encodeSnapshot} from '../backend/preview-worker/compression.mjs';
import worker from '../backend/preview-worker/index.mjs';
const now=Date.parse('2026-12-18T11:00+08:00'),date='2026-12-17',fetchedAt=Date.parse('2026-12-17T12:00+08:00');
const fields=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','precipitation','relative_humidity_2m'];
const row=(day=date)=>({hourly:{time:[day+'T17:00',day+'T18:00'],...Object.fromEntries(fields.map((f,i)=>[f,[10,20]]))}});
const snap=(day=date)=>({fetchedAt,records:[{lat:24,lon:121,models:{ecmwf_ifs:row(day)}}]});
async function archived(snapshot,availableAt=fetchedAt+1000){
 const c=await encodeSnapshot(JSON.stringify(snapshot));
 return {fetched_at:snapshot.fetchedAt,available_at:availableAt,data:c.data,original_bytes:c.originalBytes,compressed_bytes:c.compressedBytes,sha256:c.sha256};
}
function db(rows,current=null){
 return {prepare(sql){assert.match(sql,/^SELECT /);return {bind(){return this},async all(){return {results:rows}},async first(){return sql.includes('v50_forecast_evidence')?rows[0]:current?{payload:JSON.stringify(current)}:null}}}};
}
test('past date uses Taiwan calendar and excludes today, future and invalid dates',()=>{
 assert.ok(historyWindow(date,'sunset',now));
 for(const day of ['2026-12-18','2026-12-19','2026-11-01','2026-02-30'])assert.equal(historyWindow(day,'sunset',now),null);
 assert.equal(historyWindow(date,'noon',now),null);
});
test('read-only archive replays yesterday beyond live cutoff with provenance',async()=>{
 const r=await readHistory(db([await archived(snap())]),date,'sunset',now);
 assert.equal(r.status,'historical-review');assert.equal(r.providerCalls,0);assert.equal(r.matchedRecords,1);assert.equal(r.date,date);assert.equal(r.provenance,'archived-before-event-window');
});
test('wrong date, unavailable or corrupt archive stays unavailable; retained cache is distinct',async()=>{
 const corrupt=await archived(snap());corrupt.data='bad';
 for(const d of [db([]),db([await archived(snap('2026-12-16'))]),db([corrupt])])assert.equal((await readHistory(d,date,'sunset',now)).status,'no-compatible-history');
 const r=await readHistory(db([],snap()),date,'sunset',now);assert.equal(r.provenance,'retained-cache-historical-review');assert.equal(r.providerCalls,0);
});
test('archive after event is not prospective evidence',async()=>{
 const r=await readHistory(db([await archived(snap(),Date.parse(date+'T20:00+08:00'))]),date,'sunset',now);
 assert.equal(r.provenance,'archived-historical-review');
});

test('a submitted observation is matched read-only against pre-event V5 evidence',async()=>{
 const localDate=new Date(Date.now()-86400000+28800000).toISOString().slice(0,10);
 const observedAt=Date.parse(localDate+'T18:00+08:00');
 const model={...row(localDate),latitude:24,longitude:121};
 const snapshot={fetchedAt:observedAt-5*3600000,records:[{lat:24,lon:121,models:{ecmwf_ifs:model,gfs_seamless:model}}]};
 const valid=await archived(snapshot,observedAt-4*3600000);
 const late=await archived(snapshot,observedAt);
 const wrong=await archived({...snapshot,records:[{...snapshot.records[0],models:{ecmwf_ifs:model}}]},observedAt-4*3600000);
 const origin='https://taiwan-firecloud-v50-preview.pages.dev';
 const observation={lat:24,lon:121,period:'sunset',observedAt,verified:true,grade:5};
 const request=(body=JSON.stringify(observation),source=origin)=>new Request('https://preview.invalid/weather/observation-match',{method:'POST',headers:{Origin:source},body});
 const response=await worker.fetch(request(),{V50_CACHE:db([valid])});
 assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);
 const result=await response.json();
 assert.equal(result.status,'matched');
 assert.equal(result.providerCalls,0);
 assert.equal(result.match.archiveSha256,valid.sha256);
 assert.equal(result.match.fusion,'ecmwf80-gfs20');
 assert.equal(Object.hasOwn(result.match,'grade'),false);
 assert.equal((await (await worker.fetch(request(),{V50_CACHE:db([late])})).json()).status,'no-pre-event-archive');
 assert.equal((await (await worker.fetch(request(),{V50_CACHE:db([wrong])})).json()).status,'no-compatible-grid-or-hour');
 assert.equal((await worker.fetch(request('{}'),{})).status,400);
 assert.equal((await worker.fetch(request(' '.repeat(513)),{})).status,413);
 assert.equal((await worker.fetch(request('{}','https://other.invalid'),{})).status,404);
});
