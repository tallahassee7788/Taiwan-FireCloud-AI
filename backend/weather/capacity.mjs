// Measured daily snapshots, no synthetic baseline and no deletion.
export function estimateCapacity(rows,now){
 const valid=v=>Number.isFinite(v)&&v>=0;
 function metric(key,limit){
  const a=rows.filter(r=>valid(r[key])&&Number.isFinite(r.sampled)&&r.sampled<=now).sort((a,b)=>a.sampled-b.sampled);
  const last=a.at(-1),first=a[0],span=last&&first?(last.sampled-first.sampled)/86400000:0;
  const value=last?.[key]??null,remaining=value===null?null:Math.max(0,limit-value);
  const growth=span>=1?(last[key]-first[key])/span:null;
  const days=remaining===0?0:growth>0?remaining/growth:null;
  return {bytes:value,limit,remaining_bytes:remaining,growth_bytes_per_day:growth,remaining_days:days,sample_count:a.length,span_days:span,warning:value===null?'unknown':value>=limit?'limit':value>=limit*.9?'critical':value>=limit*.75?'warning':days!==null&&days<=7?'warning':'normal'};
 }
 return {database:metric('database_bytes',350000000),archive:metric('archive_bytes',100000000),window_days:14};
}
export async function capacitySnapshot(query,now,dbBytes,archiveBytes){
 await query('CREATE TABLE IF NOT EXISTS capacity_daily (day TEXT PRIMARY KEY,sampled INTEGER NOT NULL,database_bytes INTEGER NOT NULL,archive_bytes INTEGER NOT NULL)');
 if(!Number.isFinite(dbBytes)||dbBytes<0||!Number.isFinite(archiveBytes)||archiveBytes<0)throw Error('Invalid measured capacity');
 const day=new Date(now).toISOString().slice(0,10);
 await query('INSERT INTO capacity_daily(day,sampled,database_bytes,archive_bytes) VALUES(?,?,?,?) ON CONFLICT(day) DO UPDATE SET sampled=excluded.sampled,database_bytes=excluded.database_bytes,archive_bytes=excluded.archive_bytes WHERE excluded.sampled>=capacity_daily.sampled',[day,now,dbBytes,archiveBytes]);
 const rows=await query('SELECT sampled,database_bytes,archive_bytes FROM capacity_daily WHERE sampled>=? AND sampled<=? ORDER BY sampled DESC LIMIT 15',[now-14*86400000,now]);
 return estimateCapacity(rows,now);
}
