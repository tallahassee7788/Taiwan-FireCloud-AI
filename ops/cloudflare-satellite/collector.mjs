// Staged migration kernel. Not registered with any live Worker or cron.
// A single preview-only Durable Object must own this state and finish a tick
// before the next begins. The verified KMZ decoder and optical-flow engine
// are explicit prerequisites; do not enable a second provider client.
import policy from '../../backend/weather/preview_satellite_budget.json' with {type:'json'};
import {satelliteBudgetStatus} from '../../backend/weather/preview_satellite_budget.mjs';
const MIN=60000, HOUR=60*MIN;
const dayAt=t=>new Date(t+8*HOUR).toISOString().slice(0,10);
const stamp=t=>new Date(t).toISOString();
const validStamp=x=>typeof x==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x));
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
export function active(t){
 const d=new Date(t+8*HOUR),m=d.getUTCHours()*60+d.getUTCMinutes();
 return m>=1230||m<=450||m>=660&&m<=1080;
}
function normalizedBudget(saved,now){
 if(!saved)throw Error('budget import required before cutover');
 satelliteBudgetStatus(saved,now);
 if(saved.last_attempt_at!=null&&(!validStamp(saved.last_attempt_at)||Date.parse(saved.last_attempt_at)>now))throw Error('invalid last attempt');
 if(saved.provider_cooldown_until!=null&&!validStamp(saved.provider_cooldown_until))throw Error('invalid provider cooldown');
 if(!Number.isSafeInteger(saved.duplicate_skips)||saved.duplicate_skips<0)throw Error('invalid duplicate count');
 if(saved.day!==dayAt(now))return {day:dayAt(now),metadata_requests:0,image_requests:0,duplicate_skips:0,payload_bytes:0,last_attempt_at:saved.last_attempt_at??null,provider_cooldown_until:saved.provider_cooldown_until??null};
 return {...saved,payload_bytes:satelliteBudgetStatus(saved,now).payloadBytes};
}
function retryAfter(value,now){
 if(typeof value!=='string'||!value.trim())return now+24*HOUR;
 const t=/^\d+$/.test(value)?now+Number(value)*1000:Date.parse(value);
 return Number.isFinite(t)?Math.max(now+HOUR,t):now+24*HOUR;
}
export function plan({budget,now,scheduledAt,enabled,engineReady}){
 if(!enabled||!engineReady)return 'migration-not-ready';
 if(!Number.isFinite(scheduledAt)||scheduledAt>now||now-scheduledAt>=30*MIN)return 'delayed-event';
 if(!active(now)||!active(scheduledAt))return 'paused';
 const b=normalizedBudget(budget,now),cap=satelliteBudgetStatus(b,now);
 if(cap.providerBlocked)return 'provider-cooldown';
 if(cap.exhausted)return 'quota';
 const last=b.last_attempt_at==null?null:Date.parse(b.last_attempt_at);
 if(last!==null&&now-last<(cap.limited?60:15)*MIN)return 'cooldown';
 return 'collect';
}
function trusted(f){return f?.verified===true&&f.time_quality==='embedded_confirmed'&&validStamp(f.observation_at)&&validStamp(f.available_at)&&Date.parse(f.available_at)>=Date.parse(f.observation_at)&&digest(f.sha256)&&digest(f.frame_sha256);}
export function choosePair(current,frames,now){
 if(!trusted(current)||Date.parse(current.available_at)>now)return null;
 return frames.filter(f=>trusted(f)&&Date.parse(f.available_at)<=now&&f.sha256!==current.sha256&&f.frame_sha256!==current.frame_sha256)
 .map(f=>({frame:f,seconds:(Date.parse(current.observation_at)-Date.parse(f.observation_at))/1000}))
 .filter(x=>x.seconds>=300&&x.seconds<=1800).sort((a,b)=>a.seconds-b.seconds)[0]??null;
}
// Adapter contract: exclusive tick lock, durable pre-request accounting,
// atomic publication of new frame + vectors + history. No GitHub calls.
// Engine must independently verify KML timestamp, normalized pixel hash
// and original KMZ hash; candidate selection is not optical-flow computation.
export async function collectTick({storage,source,engine,now=Date.now,scheduledAt,enabled=false}){
 const start=now(),engineReady=engine?.accepted===true&&typeof engine.decode==='function'&&typeof engine.motion==='function';
 if(!enabled||!engineReady)return {status:'migration-not-ready'};
 return storage.exclusive(async()=>{
  let budget=normalizedBudget(await storage.readBudget(),start);
  const decision=plan({budget,scheduledAt,now:start,enabled,engineReady});
  if(decision!=='collect')return {status:decision};
  // Claim scheduled slot; no retries on duplicate tick or ambiguous execution.
  if(!await storage.claim(scheduledAt))return {status:'duplicate-tick'};
  budget.last_attempt_at=stamp(start);await storage.saveBudget(budget);
  async function request(kind){
   const t=now();
   if(!active(t)||dayAt(t)!==budget.day)throw Error('window or accounting boundary');
   const cap=satelliteBudgetStatus(budget,t);
   if(cap.providerBlocked)throw Error('provider cooldown');
   const counter=kind+'_requests',reserve=policy[kind+'_reserve_bytes'];
   if(budget[counter]>=policy[kind+'_cap']||budget.payload_bytes+reserve>policy.daily_bytes_cap)throw Error('quota');
   budget[counter]++;budget.payload_bytes+=reserve;
   await storage.saveBudget(budget); // conservative reservation before network
   let r;
   try{r=await source[kind]();}catch{throw Error('provider connection failed');}
   if(r.status===429){budget.provider_cooldown_until=stamp(retryAfter(r.retryAfter,now()));await storage.saveBudget(budget);throw Error('provider 429');}
   if(r.status!==200)throw Error('provider HTTP '+r.status);
   if(!Number.isSafeInteger(r.bytes)||r.bytes<0||r.bytes>=reserve)throw Error('payload limit');
   budget.payload_bytes-=reserve-r.bytes;await storage.saveBudget(budget);
   return r.value;
  }
  function observation(v){
   if(!validStamp(v)||Date.parse(v)>now()+MIN||now()-Date.parse(v)>HOUR)throw Error('stale/untrusted metadata');
   return Date.parse(v);
  }
  try{
   const before=observation(await request('metadata'));
   const state=await storage.readState();
   const prior=state.current;
   if(prior&&Date.parse(prior.observation_at)===before&&trusted(prior)){
    // Durable adapter verifies stored payload hash before reporting complete.
    if(!await storage.isComplete(prior))throw Error('incomplete prior snapshot');
    budget.duplicate_skips++;await storage.saveBudget(budget);
    await storage.recordCheck({status:'duplicate-metadata',observation_at:stamp(before),checked_at:stamp(now())});
    return {status:'duplicate-metadata'};
   }
   if(prior&&Date.parse(prior.observation_at)>before)throw Error('nonmonotonic observation');
   const raw=await request('image');
   const decoded=await engine.decode(raw);
   const after=observation(await request('metadata'));
   if(!validStamp(decoded.embedded_at)||Date.parse(decoded.embedded_at)!==before||after!==before)throw Error('timestamp mismatch');
   if(!digest(decoded.sha256)||!digest(decoded.frame_sha256))throw Error('missing frame hash');
   if(prior&&(prior.sha256===decoded.sha256||prior.frame_sha256===decoded.frame_sha256))throw Error('unchanged frame');
   const current={observation_at:stamp(before),available_at:stamp(now()),verified:true,time_quality:'embedded_confirmed',sha256:decoded.sha256,frame_sha256:decoded.frame_sha256};
   if(now()-before>HOUR)throw Error('expired observation');
   const candidates=[...(state.frames??[]),...(prior?[prior]:[])];
   const pair=choosePair(current,candidates,now());
   let vectors=[],reason='waiting for eligible distinct frame pair';
   if(pair){
    // Must fail closed if persisted pixels cannot be independently verified.
    const previous=await storage.readVerifiedFrame(pair.frame);
    if(!previous)throw Error('previous frame integrity');
    vectors=await engine.motion(previous,decoded,pair.seconds);
    if(!Array.isArray(vectors)||vectors.some(v=>!Number.isFinite(v.lat)||v.lat<20||v.lat>29||!Number.isFinite(v.lon)||v.lon<114||v.lon>127||!Number.isFinite(v.speed_kmh)||v.speed_kmh<1||v.speed_kmh>200||!Number.isFinite(v.direction_deg)||v.direction_deg<0||v.direction_deg>=360||!Number.isFinite(v.quality)||v.quality<.6||v.quality>1))throw Error('invalid vectors');
    reason=vectors.length?'verified distinct frame pair with eligible motion vectors':'no valid vectors';
   }
   const available=now(),eligible=Boolean(pair&&vectors.length&&available-before<=HOUR);
   const result={observation_at:current.observation_at,available_at:stamp(available),current_frame_sha256:current.frame_sha256,verified:eligible,time_quality:eligible?'embedded_confirmed':null,forecast_eligible:eligible,vectors:eligible?vectors:[],reason:eligible?reason:pair&&vectors.length?'expired observation':reason,...(pair?{previous_observation_at:pair.frame.observation_at,previous_frame_sha256:pair.frame.frame_sha256,interval_seconds:pair.seconds}:{})};
   // One atomic adapter operation; publish true raw frame even without a pair.
   // This migration does not implement a weaker optical-flow algorithm.
   await storage.commitFrame({current,decoded,result,previous:pair?.frame??prior??null,checked_at:stamp(available)});
   return {status:eligible?'verified-motion':'frame-only',observation_at:current.observation_at,vectors:result.vectors.length};
  }catch(e){
   // Failed/partial download charges are retained. Never refresh old observations.
   await storage.recordCheck({status:'failed',reason:String(e.message).slice(0,120),checked_at:stamp(now())});
   return {status:'failed',reason:String(e.message).slice(0,120)};
  }
 });
}
