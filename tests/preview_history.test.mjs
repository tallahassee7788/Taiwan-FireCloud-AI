import test from 'node:test';
import assert from 'node:assert/strict';
import {historyWindow,readHistory} from '../backend/preview-worker/history.mjs';
import {encodeSnapshot} from '../backend/preview-worker/compression.mjs';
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
