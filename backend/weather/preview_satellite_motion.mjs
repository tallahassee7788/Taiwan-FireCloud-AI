// Motion vectors must be georeferenced east/north velocities in m/s.
export function extrapolateCloudMotion(vector,targetAt,{now=Date.now(),maxAgeMs=3600000,maxLeadMs=7200000}={}){
 const unknown=reason=>({status:'unknown',reason,lat:null,lon:null});
 if(!vector||![vector.lat,vector.lon,vector.eastMps,vector.northMps,vector.observedAt,vector.quality,targetAt,now].every(Number.isFinite))return unknown('missing-vector');
 if(Math.abs(vector.lat)>90||Math.abs(vector.lon)>180||vector.quality<.6||vector.quality>1||Math.hypot(vector.eastMps,vector.northMps)>100)return unknown('invalid-or-low-quality');
 if(vector.observedAt>now||now-vector.observedAt>maxAgeMs)return unknown('stale-vector');
 const lead=targetAt-vector.observedAt;
 if(lead<0||lead>maxLeadMs)return unknown('outside-motion-horizon');
 const rad=Math.PI/180,a=vector.lat*rad,b=vector.lon*rad,z=Math.atan2(vector.eastMps,vector.northMps),d=Math.hypot(vector.eastMps,vector.northMps)*lead/1000/6371000;
 const p=Math.asin(Math.sin(a)*Math.cos(d)+Math.cos(a)*Math.sin(d)*Math.cos(z));
 const q=b+Math.atan2(Math.sin(z)*Math.sin(d)*Math.cos(a),Math.cos(d)-Math.sin(a)*Math.sin(p));
 return {status:'motion-proxy',lat:p/rad,lon:((q/rad+540)%360)-180,leadMinutes:lead/60000,quality:vector.quality};
}

export function inRegionalMotionBounds({lat,lon}){
 return lat>=20&&lat<=29&&lon>=114&&lon<=127;
}

export function ingestMotionSnapshot(snapshot,{now=Date.now()}={}){
 const observedAt=Date.parse(snapshot?.observation_at);
 const empty=reason=>({status:'unknown',reason,vectors:[]});
 if(!Number.isFinite(observedAt)||observedAt>now||now-observedAt>3600000)return empty('stale-or-invalid-observation');
 if(snapshot.verified!==true)return empty('unverified-frame-time');
 const previous=Date.parse(snapshot.previous_observation_at);
 const interval=(observedAt-previous)/1000;
 if(!Number.isFinite(interval)||interval<60||interval>1800||Math.abs(interval-snapshot.interval_seconds)>1||!Number.isFinite(snapshot.interval_seconds))return empty('invalid-frame-interval');
 if(Object.hasOwn(snapshot,'available_at')){
  const available=Date.parse(snapshot.available_at);
  if(!Number.isFinite(available)||available<observedAt||available>now)return empty('invalid-frame-availability');
 }
 if(snapshot.forecast_eligible===false)return empty('collector-ineligible');
 if(!Array.isArray(snapshot.vectors))return empty('missing-vectors');
 const vectors=snapshot.vectors.slice(0,1000).filter(v=>v&&[v.lat,v.lon,v.speed_kmh,v.direction_deg,v.quality].every(Number.isFinite)&&inRegionalMotionBounds(v)&&v.speed_kmh>=1&&v.speed_kmh<=200&&v.direction_deg>=0&&v.direction_deg<360&&v.quality>=.6&&v.quality<=1).map(v=>({...v,observedAt,eastMps:v.speed_kmh/3.6*Math.sin(v.direction_deg*Math.PI/180),northMps:v.speed_kmh/3.6*Math.cos(v.direction_deg*Math.PI/180)}));
 return {status:vectors.length?'verified-motion-input':'unknown',reason:vectors.length?null:'no-eligible-vectors',vectors};
}

 // Historical features are strictly as-of the forecast issue time, never future frames.
export function historicalMotionFeatures(snapshots,{issuedAt,lat,lon,radiusKm=50}={}){
 if(![issuedAt,lat,lon,radiusKm].every(Number.isFinite)||radiusKm<=0||radiusKm>100||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('Invalid history query');
 const seen=new Set(), frames=[];
 for(const snapshot of Array.isArray(snapshots)?snapshots:[]){
 const t=Date.parse(snapshot?.observation_at);
 const available=Date.parse(snapshot?.available_at);
 if(!Number.isFinite(t)||!Number.isFinite(available)||available<t||available>issuedAt||t>issuedAt||issuedAt-t>86400000||seen.has(t))continue;
 const m=ingestMotionSnapshot(snapshot,{now:available});
 if(m.status!=='verified-motion-input')continue;
 seen.add(t);
 const rad=Math.PI/180;
 const vectors=m.vectors.filter(v=>12742*Math.asin(Math.sqrt(Math.min(1,Math.sin((v.lat-lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(v.lat*rad)*Math.sin((v.lon-lon)*rad/2)**2)))<=radiusKm);
 if(vectors.length)frames.push({t,e:vectors.reduce((s,v)=>s+v.eastMps,0)/vectors.length,n:vectors.reduce((s,v)=>s+v.northMps,0)/vectors.length});
 }
 return [10,30,60,180,360,720,1440].map(minutes=>{
 const f=frames.filter(v=>issuedAt-v.t<=minutes*60000);
 return {minutes,frameCount:f.length,eastMps:f.length?f.reduce((s,v)=>s+v.e,0)/f.length:null,northMps:f.length?f.reduce((s,v)=>s+v.n,0)/f.length:null,status:f.length>=2?'historical-motion-feature':'insufficient-history'};
 });
}

// Live preview only. Historical records use their original availability contract.
export function liveMotion(snapshot,{now=Date.now()}={}){
 const fail=reason=>({status:'unknown',reason,vectors:[]});
 const observed=Date.parse(snapshot?.observation_at);
 if(!Number.isFinite(observed))return fail('missing-observation-time');
 if(!Number.isFinite(now)||observed>now)return fail('future-observation');
 if(now-observed>3600000)return fail('expired-observation');
 if(snapshot.verified!==true||snapshot.time_quality!=='embedded_confirmed')return fail('unverified-frame-time');
 const a=snapshot.previous_frame_sha256,b=snapshot.current_frame_sha256;
 if(![a,b].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x))||a===b)return fail('invalid-frame-hashes');
 if(!Number.isFinite(Date.parse(snapshot.available_at)))return fail('invalid-frame-availability');
 if(snapshot.forecast_eligible!==true)return fail('collector-ineligible');
 return ingestMotionSnapshot(snapshot,{now});
}

export function motionWindow(now=Date.now()){
 const t=new Date(now+28800000),m=t.getUTCHours()*60+t.getUTCMinutes();
 if(m>450&&m<660)return '暫停擷取，11:00 開始下一時段';
 if(m>1080&&m<1230)return '暫停擷取，20:30 開始下一時段';
 return '擷取時段內，等待更新';
}
