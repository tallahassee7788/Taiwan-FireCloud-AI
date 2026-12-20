import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dailyPaths} from '../backend/weather/preview_daily_paths.mjs';
import {nearHorizon,beam,terrainGate,screen,cloudAt,decodeTerrain,terrainAudit} from '../backend/weather/preview_terrain_shadow.mjs';

const ridge=[{distanceM:16000,ground:1637}];
assert.equal(terrainGate(ridge,38,1).state,'blocked');
assert.equal(terrainGate(ridge,3000,1).state,'clear-at-samples');
assert.equal(terrainGate([{distanceM:50000,ground:null}],8000,0).state,'unknown');
assert.equal(terrainGate([{distanceM:1000,ground:0}],3000,-4).state,'earth-shadow');
assert(beam(500000,6000,-2)<9000&&beam(500000,0,0)>16000);
const cell=cloud=>({cloud}),sample=(km,cloud)=>({distanceM:km*1000,cell:cell(cloud)});
assert.equal(screen([sample(300,[100,0,0])],0,0,300).value,1);
assert.equal(screen([sample(300,[0,100,0])],0,0,300).value,0);
assert.equal(screen([sample(300,[0,0,100])],8000,0,300).value,0);
assert.equal(screen([{distanceM:300000}],3000,0,300).value,null);
const cloudy=[100,100,100],clear=[0,0,0];
assert(screen([sample(50,cloudy),sample(300,clear)],3000,0,300).value<
       screen([sample(50,clear),sample(300,cloudy)],3000,0,300).value);
const xy={lat:24,lon:121};
const grid=[[-1,-1],[1,-1],[-1,1],[1,1]].map(([i,j],k)=>({lat:24+i*.1,lon:121+j*.1,model:'ecmwf_ifs',at:0,cloud:[k*20,40,70]}));
assert.equal(cloudAt(xy,grid).method,'bilinear');
assert(Math.abs(cloudAt(xy,grid).cloud[0]-30)<1e-6);
assert.equal(cloudAt(xy,grid.slice(1)).method,'nearest');
assert.equal(cloudAt(xy,[{...grid[0],at:1},...grid.slice(1)]).method,'nearest');
assert.equal(cloudAt(xy,[{...grid[0],model:'gfs_seamless'}]).model,'gfs_seamless');
assert.equal(cloudAt({...xy,lat:25},grid),null);
const dem=JSON.parse(readFileSync(new URL('../frontend/terrain/dem.json',import.meta.url)));
assert.throws(()=>decodeTerrain({...dem,sha256:'invalid'}),/integrity/);
assert.equal(decodeTerrain(dem)({lat:0,lon:0}),null);
const now=Date.parse('2026-12-20T16:48+08:00');
const events=dailyPaths(now);
const report=terrainAudit(events,null,dem,now);
assert.equal(report.total,74);
assert(report.rows.every(r=>r.alt<0&&r.alt> -1));
assert(report.summary.every(r=>r.comparable300===0&&r.comparableExtended===0));
assert(report.summary[1].ridgeAboveOneCloudClear>0);
assert(events.every(p=>p.elevation===0));
console.log('V5.1 offline geometry, cloud layers, missing data and interpolation PASS');
const table=JSON.parse(readFileSync(new URL('../backend/weather/near_horizon.json',import.meta.url)));
assert.equal(report.near10km.available,74);
assert.equal(report.plan250,null);
assert.equal(nearHorizon(table,events[0],180,0),null);
assert.equal(nearHorizon({rows:{}},events[0],110,0),null);
for(const e of events)for(let d=60;d<=120;d++)for(const az of [d,d+180]){
 const q=nearHorizon(table,e,az,0);
 assert.equal(q.az,az);
 assert(Number.isFinite(q.gates[0].angle));
 assert(Number.isFinite(q.gates[2].angle));
 assert(q.gates[2].angle<q.gates[0].angle);
 assert.equal(nearHorizon(table,e,az,q.gates[0].angle).gates[0].state,'unknown');
}
const morning=terrainAudit(dailyPaths(now+6*3600000),null,dem,now+6*3600000);
assert.equal(morning.near10km.available,74);
console.log('Near terrain 74 sites x 122 bearings PASS');
const emptyCache=n=>({records:Array.from({length:n},()=>({models:{}})),fetchedAt:now});
for(const size of [103,160]){
 const {plan250}=terrainAudit(events,emptyCache(size),dem,now);
 assert.equal(plan250.slots,160-size);
 assert.equal(plan250.missing,74);
 assert(plan250.primary+plan250.extra<=plan250.slots);
 assert.equal(plan250.providerCalls,0);
}
