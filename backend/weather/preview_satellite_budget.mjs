import policy from './preview_satellite_budget.json' with {type:'json'};
// This is preview satellite payload accounting, not an authoritative shared CWA quota.
export function satelliteBudgetStatus(b,now){
 const day=new Date(now+28800000).toISOString().slice(0,10);
 if(!b||!/^\d{4}-\d{2}-\d{2}$/.test(b.day)||b.day>day)throw Error('Invalid budget day');
 const same=b.day===day;
 const count=x=>{if(!Number.isSafeInteger(x)||x<0)throw Error('Invalid budget counter');return x;};
 const m=same?count(b.metadata_requests):0,i=same?count(b.image_requests):0;
 const n=same?count(Object.hasOwn(b,'payload_bytes')?b.payload_bytes:(m*policy.metadata_reserve_bytes+i*policy.image_reserve_bytes)):0;
 const until=b.provider_cooldown_until==null?null:Date.parse(b.provider_cooldown_until);
 if(until!==null&&!Number.isFinite(until))throw Error('Invalid provider cooldown');
 return {exhausted:m+2>policy.metadata_cap||i>=policy.image_cap||n+2*policy.metadata_reserve_bytes+policy.image_reserve_bytes>policy.daily_bytes_cap,
 limited:m>=policy.metadata_cap*policy.throttle_fraction||i>=policy.image_cap*policy.throttle_fraction||n>=policy.daily_bytes_cap*policy.throttle_fraction,
 providerBlocked:until!==null&&until>now,payloadBytes:n};
}
