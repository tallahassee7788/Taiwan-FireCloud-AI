// Read-only query against existing reviewed observation records. Never changes central D1.
import fs from 'node:fs';
const out=process.env.RUNNER_TEMP+'/v50-reviewed.json';
try{
 const {PROD_READ_TOKEN,CLOUDFLARE_ACCOUNT_ID,PROD_DB}=process.env;
 if(!PROD_READ_TOKEN||!CLOUDFLARE_ACCOUNT_ID||!PROD_DB)throw Error('read-credential-unavailable');
 const sql="SELECT observed_at,latitude,longitude,period,grade,payload,review_status FROM central_reports WHERE review_status='verified' ORDER BY observed_at DESC LIMIT 500";
 const r=await fetch('https://api.cloudflare.com/client/v4/accounts/'+CLOUDFLARE_ACCOUNT_ID+'/d1/database/'+PROD_DB+'/query',{method:'POST',headers:{Authorization:'Bearer '+PROD_READ_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({sql}),signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('read-http-'+r.status);
 const j=await r.json();if(!j.success||!Array.isArray(j.result?.[0]?.results))throw Error('read-invalid');
 const src=fs.readFileSync('backend/reports/worker.mjs','utf8');
 const {quality}=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {quality};').toString('base64'));
 const rows=j.result[0].results;
 const observations=rows.filter(row=>quality(row).reasons.every(x=>x==='trusted_forecast_join_missing')).map(r=>({verified:true,lat:r.latitude,lon:r.longitude,observedAt:Date.parse(r.observed_at),period:r.period,grade:r.grade}));
 fs.writeFileSync(out,JSON.stringify({observations,status:'read-only-reviewed',reviewed:rows.length}));
 console.log('Reviewed observation audit (counts only):',JSON.stringify({reviewed:rows.length,eligible:observations.length}));
}catch(e){fs.writeFileSync(out,JSON.stringify({observations:[],status:'blocked-observation-read',reason:String(e.message).slice(0,100)}));console.log('Reviewed observations unavailable; no fabricated samples.');}
