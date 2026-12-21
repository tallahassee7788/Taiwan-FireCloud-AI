import {liveMotion,extrapolateCloudMotion} from './preview_satellite_motion.mjs';

// A preview build is an extra chance to recover a missed acquisition, not a timer.
// The collector remains authoritative for budget accounting and image integrity.
export function recoveryDecision(v,b,now){
 const tw=new Date(now+28800000),minute=tw.getUTCHours()*60+tw.getUTCMinutes();
 const active=minute>=1230||minute<=450||(minute>=660&&minute<=1080);
 const motion=liveMotion(v,{now});
 const valid=motion.vectors.filter(x=>extrapolateCloudMotion(x,now+1800000,{now}).status==='motion-proxy').length;
 const last=Date.parse(b.last_attempt_at);
 const today=b.day===tw.toISOString().slice(0,10);
 const capped=today&&(b.metadata_requests+2>40||b.image_requests>=20);
 const throttle=today&&(b.metadata_requests>=32||b.image_requests>=16);
 const recent=Number.isFinite(last)&&now-last<(throttle?3600000:1800000);
 const reason=!active?'outside-window':valid?'fresh':capped?'budget':recent?'cooldown':motion.reason||'no-projection';
 return {active,recent,valid,reason,observed:v.observation_at,recover:active&&!valid&&!recent&&!capped};
}
