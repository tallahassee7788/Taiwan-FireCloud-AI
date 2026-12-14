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
