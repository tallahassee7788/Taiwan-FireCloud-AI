import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectTick,plan,choosePair} from './collector.mjs';
import {createCwaSource,parseMetadata} from './source.mjs';
const t=s=>Date.parse('2026-12-26T'+s+'+08:00'),now=t('17:35:00'),iso=x=>new Date(x).toISOString();
const base={day:'2026-12-26',metadata_requests:31,image_requests:11,duplicate_skips:7,payload_bytes:175503899,last_attempt_at:iso(t('16:49:39'))};
const frame=(time,hash)=>({observation_at:iso(t(time)),available_at:iso(t('17:00:00')),verified:true,time_quality:'embedded_confirmed',sha256:hash.repeat(64),frame_sha256:(hash==='a'?'c':'d').repeat(64)});
const prior=frame('16:50:00','a');
const valid={lat:24,lon:121,speed_kmh:20,direction_deg:90,quality:.8};
function harness({budget=base,previous=prior,observed='17:20:00',after=observed,code=200,motion=[valid],ready=true,decodeHash='b',extraFrames=[]}={}){
 let b=structuredClone(budget),state={current:previous,frames:extraFrames},claims=new Set(),calls=[],checks=[],commits=[],locked=false;
 const storage={exclusive:async(fn)=>{if(locked)return {status:'busy'};locked=true;try{return await fn()}finally{locked=false}},readBudget:async()=>structuredClone(b),saveBudget:async x=>{b=structuredClone(x)},claim:async x=>{if(claims.has(x))return false;claims.add(x);return true},readState:async()=>state,isComplete:async()=>true,readVerifiedFrame:async f=>f,recordCheck:async x=>checks.push(x),commitFrame:async x=>{commits.push(x);state={current:x.current,frames:[...state.frames,state.current].filter(Boolean)}}};
 const source={metadata:async()=>{calls.push('metadata');assert(b.metadata_requests>=base.metadata_requests+1||b.day!==base.day);return code===429?{status:429,retryAfter:'60'}:{status:200,bytes:1000,value:iso(t(calls.length===1?observed:after))}},image:async()=>{calls.push('image');assert(b.image_requests>=base.image_requests+1);return {status:200,bytes:6000000,value:new Uint8Array([1])}}};
 const engine={accepted:ready,decode:async()=>({embedded_at:iso(t(observed)),sha256:decodeHash.repeat(64),frame_sha256:(decodeHash==='a'?'c':'e').repeat(64)}),motion:async()=>motion};
 return {run:opts=>collectTick({storage,source,engine,now:()=>now,scheduledAt:now,enabled:true,...opts}),calls,checks,commits,budget:()=>b};
}
test('17:35 historical budget would permit autonomous collection',()=>assert.equal(plan({budget:base,now,scheduledAt:now,enabled:true,engineReady:true}),'collect'));
test('never starts without verified engine or explicit cutover',async()=>{let h=harness({ready:false});assert.equal((await h.run()).status,'migration-not-ready');assert.deepEqual(h.calls,[]);h=harness();assert.equal((await h.run({enabled:false})).status,'migration-not-ready');});
test('keeps window, cooldown, hard limit, 80% throttle, delayed-event and cross-day provider block',()=>{
 for(const [b,n,s,expected] of [[base,t('18:30:00'),t('18:30:00'),'paused'],[{...base,last_attempt_at:iso(now-14*60000)},now,now,'cooldown'],[{...base,metadata_requests:119},now,now,'quota'],[{...base,metadata_requests:96},now,now,'cooldown'],[base,now,now-30*60000,'delayed-event'],[{...base,day:'2026-12-25',provider_cooldown_until:iso(now+60000)},now,now,'provider-cooldown']])assert.equal(plan({budget:b,now:n,scheduledAt:s,enabled:true,engineReady:true}),expected);
});
test('actual charges are pre-reserved then settled; valid pair publishes once',async()=>{const h=harness();let r=await h.run();assert.equal(r.status,'verified-motion');assert.deepEqual(h.calls,['metadata','image','metadata']);assert.equal(h.commits[0].result.interval_seconds,1800);assert.equal(h.budget().payload_bytes,base.payload_bytes+6002000);assert.equal(h.budget().metadata_requests,33);assert.equal(h.budget().image_requests,12);assert.equal(h.commits.length,1);assert.equal((await h.run()).status,'cooldown');});
test('new raw frame without eligible pairing still publishes; no invented vectors',async()=>{const h=harness({previous:frame('16:40:00','a')});assert.equal((await h.run()).status,'frame-only');assert.equal(h.commits[0].result.vectors.length,0);assert.equal(h.commits[0].current.verified,true);});
test('same metadata does not download image',async()=>{const h=harness({observed:'16:50:00'});assert.equal((await h.run()).status,'duplicate-metadata');assert.deepEqual(h.calls,['metadata']);assert.equal(h.budget().duplicate_skips,8);});
test('bracket mismatch and duplicate hash never publish',async()=>{for(const config of [{after:'17:30:00'},{decodeHash:'a'}]){const h=harness(config);assert.equal((await h.run()).status,'failed');assert.equal(h.commits.length,0);}});
test('429 reserves failed request, honors minimum cooldown with no extra downloads',async()=>{const h=harness({code:429});assert.equal((await h.run()).status,'failed');assert.equal(h.budget().payload_bytes,base.payload_bytes+1000001);assert.equal(h.budget().provider_cooldown_until,iso(now+3600000));assert.deepEqual(h.calls,['metadata']);});
test('rejects nonfinite and out-of-range output before publication',async()=>{const h=harness({motion:[{...valid,quality:Infinity}]});assert.equal((await h.run()).status,'failed');assert.equal(h.commits.length,0);});
test('choosePair rejects future availability, matching hashes, and >30min',()=>{const c={...frame('17:20:00','b'),available_at:iso(now)};assert.equal(choosePair(c,[{...prior,available_at:iso(now+1)},frame('16:40:00','a'),{...prior,frame_sha256:c.frame_sha256}],now),null);});
const xml='<Root><dataid>O-B0033-003</dataid><ProductURL>https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/O-B0033-003.kmz</ProductURL><ObsTime><Datetime>2026-12-26T17:20:00+08:00</Datetime></ObsTime></Root>';
test('fixed metadata identity, no ambiguous timestamps, DTD or missing timezone',()=>{assert.equal(parseMetadata(xml),'2026-12-26T17:20:00+08:00');for(const s of [xml.replace('O-B0033-003','wrong'),xml.replace('+08:00',''),xml.replace('</ObsTime>','<Datetime>2026-12-26T17:30:00+08:00</Datetime></ObsTime>'),'<!DOCTYPE root>'+xml])assert.throws(()=>parseMetadata(s));});
test('source only uses fixed URLs; bounded payload and 429 propagation via mocked fetch',async()=>{const calls=[];const src=createCwaSource('test-only',async(url,opts)=>{calls.push({url,opts});return calls.length===1?new Response(xml):new Response(null,{status:429,headers:{'Retry-After':'3600'}})});assert.equal((await src.metadata()).value,'2026-12-26T17:20:00+08:00');assert.equal((await src.image()).retryAfter,'3600');assert.equal(new URL(calls[0].url).pathname,'/fileapi/v1/opendataapi/O-B0033-003');assert.equal(calls[1].url,'https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/O-B0033-003.kmz');assert(calls.every(x=>x.opts.redirect==='error'));const big=createCwaSource('test-only',async()=>new Response('x',{headers:{'Content-Length':'1000001'}}));await assert.rejects(big.metadata(),/payload limit/);});

import {durableStorage} from './storage.mjs';
test('isolated atomic storage commits raw plus result, validates normalized pixels, and pins PNG by hash',async()=>{
 const map=new Map();const db={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>map.set(k,structuredClone(v)),delete:async k=>map.delete(k),transaction:async fn=>{const old=new Map(map);try{return await fn(db)}catch(e){map.clear();for(const [k,v] of old)map.set(k,v);throw e}}};
 const store=durableStorage(db);
 const pixels=new Uint8Array(650*450);pixels[25]=13;
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))].map(x=>x.toString(16).padStart(2,'0')).join('');
 const png=new Uint8Array(24);png.set([137,80,78,71]);
 const current={...frame('17:20:00','b'),available_at:iso(now),frame_sha256:hash};
 const result={observation_at:current.observation_at,available_at:iso(now),current_frame_sha256:hash,forecast_eligible:false,vectors:[]};
 await store.commitFrame({current,decoded:{pixels,png},result,previous:null,checked_at:iso(now)});
 assert.equal((await store.readView()).current.frame_sha256,hash);
 assert.equal(await store.isComplete(current),true);
 assert.deepEqual(await store.readPng(hash),png);
 assert.equal((await store.readVerifiedFrame(current)).pixels[25],13);
 await assert.rejects(store.commitFrame({current,decoded:{pixels:new Uint8Array(650*450),png},result,previous:null,checked_at:iso(now)}),/integrity/);
 assert.equal((await store.readView()).current.frame_sha256,hash);
 assert.equal(await store.claim(now),true);assert.equal(await store.claim(now),false);
});
