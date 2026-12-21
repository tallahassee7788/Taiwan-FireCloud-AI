// Preview-only. Read reviewed replay rows through the same eligibility rules as pair-count.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {openDB} from './shadow-model-store.mjs';
import {reviewedInputs} from './photo-review.mjs';
import {pairArchived} from './forecast-evidence.mjs';
import {replay} from './review-recovery.mjs';
import {encodeSnapshot,decodeSnapshot} from './compression.mjs';
const root=process.env.RUNNER_TEMP+'/sat-replay/';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const db=await openDB();
const src=await reviewedInputs(db,[]);
let rows=[];
const result=await pairArchived(db,src,Date.now(),{storedOnly:true,recovery:{async replay(d,states,now){
 const r=await replay(d,states,now,false);
 assert.equal(r.status,'cached');
 rows=states.filter(s=>s.stored&&s.research&&r.ids.includes(s.o.reviewId)).map(({o,research})=>({
   key:hash([o.key,o.grade,o.reviewId]),observedAt:o.observedAt,lat:o.lat,lon:o.lon,period:o.period,grade:o.grade,
   comparisonWeather:research.fields
 })).sort((a,b)=>a.key.localeCompare(b.key));
 return r;
}}});
assert.equal(rows.length,result.replay.ids.length);
assert.equal(new Set(rows.map(x=>x.key)).size,rows.length);
const signature=hash(['H09-B13-v1',rows]);
const table='v50_satellite_replay_experiments';
if(process.argv[2]==='prepare'){
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 const previous={};let latest;
 if((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first())){
  const past=(await db.prepare('SELECT * FROM '+table+' ORDER BY created_at DESC LIMIT 4').all()).results;
  for(const row of past){
   const data=JSON.parse(await decodeSnapshot(row));
   if(data.policy!=='H09-B13-v1')continue;
   latest??=data.signature;
   for(const x of data.samples)previous[x.key]??=x;
  }
 }
 if(!rows.length||(latest===signature&&process.env.REPLAY_RETRY!=='true')){
  console.log('No new reviewed historical samples; no downloads');
  process.exit(0);
 }
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'run=true\n');
 fs.writeFileSync(root+'input.json',JSON.stringify({signature,rows,previous}),{mode:0o600});
 console.log('Reviewed historical research rows:',rows.length);
}else if(process.argv[2]==='save'){
 const out=JSON.parse(fs.readFileSync(root+'output.json'));
 const {report,samples}=out;
 assert(out.policy==='H09-B13-v1'&&out.signature===signature&&report.total===rows.length);
 assert(report.formalTrainingEligible===false&&report.operationalPromotion===false);
 assert(report.usable===samples.length&&new Set(samples.map(x=>x.key)).size===samples.length);
 for(const s of samples){
  const o=rows.find(r=>r.key===s.key);
  assert(o&&o.grade===s.grade&&s.availableAt<=o.observedAt-3600000&&s.features.every(Number.isFinite));
 }
 const capacity=(await db.prepare("SELECT id FROM v50_weather WHERE id='current'").all()).meta?.size_after;
 assert(capacity>0&&capacity<398000000);
 const c=await encodeSnapshot(JSON.stringify(out));
 assert(c.compressedBytes<800000);
 await db.prepare('CREATE TABLE IF NOT EXISTS '+table+' (id TEXT PRIMARY KEY,created_at INTEGER NOT NULL,summary TEXT NOT NULL,data TEXT NOT NULL,original_bytes INTEGER NOT NULL,compressed_bytes INTEGER NOT NULL,sha256 TEXT NOT NULL)').run();
 const id=hash(out);
 await db.prepare('INSERT INTO '+table+' VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id,Date.now(),JSON.stringify(report),c.data,c.originalBytes,c.compressedBytes,c.sha256).run();
 const saved=await db.prepare('SELECT * FROM '+table+' WHERE id=?').bind(id).first();
 assert.equal(hash(JSON.parse(await decodeSnapshot(saved))),id);
 console.log('SATELLITE_REPLAY_VERIFIED',JSON.stringify(report));
}else throw Error('Unknown command');
