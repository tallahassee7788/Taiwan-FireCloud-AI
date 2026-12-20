// Offline only. Pass a directory of local Mapzen Skadi .hgt.gz files.
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {dailyPaths} from './preview_daily_paths.mjs';
import {solarPath} from './preview_solar_path.mjs';
import {terrainGate} from './preview_terrain_shadow.mjs';

const tiles=new Map(), hashes={};
for(const name of ['N21E120','N21E121','N22E120','N22E121','N23E120','N23E121','N24E120','N24E121','N25E121','N23E119','N24E118','N26E119','N26E120','N25E122','N24E122']){
 const raw=readFileSync(process.argv[2]+'/'+name+'.hgt.gz');
 const tile=gunzipSync(raw,{maxOutputLength:3601*3601*2});
 if(tile.length!==3601*3601*2)throw Error(name);
 hashes[name]=createHash('sha256').update(raw).digest('hex');
 tiles.set(name,tile);
}
function ground({lat,lon}){
 const y=Math.floor(lat),x=Math.floor(lon),tile=tiles.get('N'+y+'E'+x);
 if(!tile)return null;
 const u=(lon-x)*3600,v=(y+1-lat)*3600;
 const a=Math.min(3599,Math.floor(u)),b=Math.min(3599,Math.floor(v));
 const sample=(i,j)=>tile.readInt16BE(2*(3601*j+i));
 const z=[sample(a,b),sample(a+1,b),sample(a,b+1),sample(a+1,b+1)];
 if(z.some(h=>h< -12000||h>9000))return null;
 const f=u-a,g=v-b;
 return Math.max(0,(1-g)*((1-f)*z[0]+f*z[1])+g*((1-f)*z[2]+f*z[3]));
}
const km=Array.from({length:400},(_,i)=>(i+1)/40);
const rows={};
for(const p of dailyPaths(Date.UTC(2026,11,20))){
 const base=ground(p);
 if(base===null)continue;
 const data=Buffer.alloc(122*6);
 for(let i=0;i<122;i++){
  const az=i<61?60+i:240+i-61;
  const profile=solarPath(p.lat,p.lon,az,km).map(q=>({...q,ground:ground(q)}));
  for(const [k,h] of [base+2,3000,8000].entries()){
   const g=terrainGate(profile,h,0);
   data.writeInt16LE(g.missing||base>=h?-32768:Math.round(g.angle*100),6*i+2*k);
  }
 }
 rows[p.lat+','+p.lon]=[Number(base.toFixed(3)),gzipSync(data,{level:9}).toString('base64')];
}
writeFileSync(new URL('./near_horizon.json',import.meta.url),JSON.stringify({source:'Mapzen Terrain Tiles / Skadi, 2026-12-20',hashes,rows},null,1)+'\n');
