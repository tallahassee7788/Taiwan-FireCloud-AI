// Preview-only SQLite Durable Object storage adapter. No D1 access.
// Instantiate once per Durable Object instance. No public mutation endpoint.
const HOUR=3600000, RETAIN=24*HOUR, KEY='satellite:view';
const sha=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
const frameKey=f=>'satellite:pixels:'+f.frame_sha256;
const pngKey=f=>'satellite:png:'+f.frame_sha256;
const valid=bytes=>bytes instanceof Uint8Array&&bytes.byteLength===650*450;
const validPng=bytes=>bytes instanceof Uint8Array&&bytes.byteLength>=24&&bytes.byteLength<2000000&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71;
const empty=()=>({current:null,previous:null,result:null,frames:[],history:[]});
export function durableStorage(storage){
 let locked=false;
 return {
  async exclusive(fn){if(locked)return {status:'busy'};locked=true;try{return await fn()}finally{locked=false}},
  readBudget:()=>storage.get('satellite:budget'),
  saveBudget:b=>storage.put('satellite:budget',b),
  async claim(at){return storage.transaction(async tx=>{const last=await tx.get('satellite:last-slot');if(last!==undefined&&at<=last)return false;await tx.put('satellite:last-slot',at);return true;});},
  async readState(){return await storage.get(KEY)??empty();},
  async recordCheck(check){await storage.put('satellite:last-check',check);},
  async isComplete(frame){const view=await storage.get(KEY);const pixels=await storage.get(frameKey(frame));const png=await storage.get(pngKey(frame));return Boolean(view?.current?.frame_sha256===frame.frame_sha256&&view.result?.current_frame_sha256===frame.frame_sha256&&valid(pixels)&&validPng(png)&&await sha(pixels)===frame.frame_sha256);},
  async readVerifiedFrame(frame){const pixels=await storage.get(frameKey(frame));return valid(pixels)&&await sha(pixels)===frame.frame_sha256?{...frame,pixels}:null;},
  async commitFrame({current,decoded,result,previous,checked_at}){
   const pixels=decoded.pixels,png=decoded.png;
   if(!valid(pixels)||await sha(pixels)!==current.frame_sha256||!validPng(png))throw Error('decoded image integrity');
   if(result.current_frame_sha256!==current.frame_sha256||result.observation_at!==current.observation_at)throw Error('inconsistent publication');
   const at=Date.parse(checked_at);
   if(!Number.isFinite(at))throw Error('invalid publication time');
   await storage.transaction(async tx=>{
    const old=await tx.get(KEY)??empty();
    if(old.current&&Date.parse(old.current.observation_at)>=Date.parse(current.observation_at))throw Error('nonmonotonic publication');
    const retained=[...old.frames,current].filter(f=>{const age=at-Date.parse(f.observation_at);return age>=0&&age<=RETAIN;}).slice(-144);
    // Store each vector snapshot separately to keep individual values bounded.
    // The manifest has only metadata and immutable lookup keys.
    const resultKey='satellite:vectors:'+current.frame_sha256;
    const entry={observation_at:result.observation_at,available_at:result.available_at,current_frame_sha256:result.current_frame_sha256,previous_frame_sha256:result.previous_frame_sha256??null,forecast_eligible:result.forecast_eligible,resultKey};
    const entries=[...old.history,entry].filter(f=>{const age=at-Date.parse(f.observation_at);return age>=0&&age<=RETAIN;}).slice(-144);
    await tx.put(frameKey(current),pixels);
    await tx.put(pngKey(current),png);
    await tx.put(resultKey,result);
    await tx.put(KEY,{current,previous,result,frames:retained,history:entries});
    await tx.put('satellite:last-check',{status:result.forecast_eligible?'verified-motion':'frame-only',observation_at:current.observation_at,checked_at});
    // Only this new isolated cache expires its own old entries. No repository
    // history, photos or any existing AI data are touched.
    const hashes=new Set(retained.map(f=>f.frame_sha256));
    if(previous)hashes.add(previous.frame_sha256);
    for(const f of old.frames)if(!hashes.has(f.frame_sha256)){await tx.delete(frameKey(f));await tx.delete(pngKey(f));await tx.delete('satellite:vectors:'+f.frame_sha256);}
    // Previous may have been kept beyond frame retention by the last view.
    if(old.previous&&!hashes.has(old.previous.frame_sha256)){await tx.delete(frameKey(old.previous));await tx.delete(pngKey(old.previous));await tx.delete('satellite:vectors:'+old.previous.frame_sha256);}
   });
  },
  // Readers can fetch one atomic view. A versioned PNG request is immutable;
  // it cannot be confused with an updated current.json.
  async readView(){const view=await storage.get(KEY);return view?{...view,lastCheck:await storage.get('satellite:last-check')}:null;},
  async readPng(hash){if(!/^[a-f0-9]{64}$/.test(hash))return null;return await storage.get('satellite:png:'+hash)??null;}
 };
}
