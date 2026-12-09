import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {createHash,webcrypto} from 'node:crypto';
const app=fs.readFileSync('frontend/app.js','utf8');
const dem=JSON.parse(fs.readFileSync('frontend/terrain/dem.json','utf8'));
const raw=gunzipSync(Buffer.from(dem.payload,'base64'));
assert.equal(raw.length,dem.width*dem.height*2);
assert.equal(createHash('sha256').update(raw).digest('hex'),dem.sha256);
console.log('DEM_REAL_HASH',dem.width,dem.height,dem.sha256);
function section(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i);return s.slice(i,j);}
let requests=0,corrupt=false;
const ctx=vm.createContext({fetch:async()=>{requests++;return {ok:true,json:async()=>({...dem,sha256:corrupt?'bad':dem.sha256})}},AbortSignal,Blob,Response,DecompressionStream,crypto:webcrypto,atob});
vm.runInContext('let lightDem=null,demLoading=null;'+section(app,'function irDestination(','function irSolarAz(')+section(app,'function lightRayHeight(','function lightLowAt(')+section(app,'async function ensureLightDem(','// Shared DEM loader ends here.'),ctx);
const [a,b]=await Promise.all([ctx.ensureLightDem(),ctx.ensureLightDem()]);
assert(a&&a===b);assert.equal(requests,1);assert.equal(await ctx.ensureLightDem(),a);
assert.equal(ctx.lightDemAt(a,0,0),null);
assert.equal(ctx.lightTerrain(null,24,121,{alt:5,az:90},3000).state,'unknown');
assert.equal(ctx.lightTerrain(a,24,121,{alt:-20,az:90},3000).state,'earth_shadow');
const clear=ctx.lightTerrain(a,24,121,{alt:15,az:90},8000);assert.equal(clear.state,'sampled_clear');assert.equal(clear.count,300);
const edge=ctx.lightTerrain(a,24,127,{alt:15,az:90},8000);assert.equal(edge.state,'unknown');
const ridge={...a,elevation:Array(a.width*a.height).fill(4000)};
assert.equal(ctx.lightTerrain(ridge,24,121,{alt:0,az:90},100).state,'blocked');
vm.runInContext('lightDem=null',ctx);corrupt=true;assert.equal(await ctx.ensureLightDem(),null);corrupt=false;assert(await ctx.ensureLightDem());
console.log('DEM_LOADER_AND_TERRAIN_PASS',clear.state,edge.state,'synthetic ridge negative control');
const sat=JSON.parse(fs.readFileSync('frontend/satellite/motion/validation.json'));
assert.equal(sat.forecast_weight,0);assert(sat.samples.length>=3);
for(const s of sat.samples){assert.equal((Date.parse(s.target)-Date.parse(s.origin))/1000,s.seconds);assert(s.pixels>=100);assert(Math.abs(s.skill-(1-s.advection_mae/s.persistence_mae))<1e-8);}
console.log('SATELLITE_ARCHIVED_METRICS_PASS',sat.samples.length,'not a fresh image replay');
const cache=fs.readFileSync('backend/weather/shared_cache.mjs','utf8');
let clock=100000, waits=[],calls=[];
const pc=vm.createContext({Date:{now:()=>clock},Math,AbortSignal,setTimeout:(f,n)=>{waits.push(n);clock+=n;f()},fetch:async u=>{calls.push(clock);return {status:429}}});
vm.runInContext(section(cache,'let nextRequest=0;','const estimatedCost='),pc);
await pc.pacedForecast('test',24);await pc.pacedForecast('test',24);assert.equal(calls[1]-calls[0],3200);assert.equal(waits[0],3200);
const branch=section(cache,'if(r.status===429){','  if(!r.ok)');
const rateHelper=section(cache,'async function recordRateLimit(','const estimatedCost=');
const comparisonBranch=section(cache,'if(r.status===429){await recordRateLimit(r);throw Error(\'rate_limit\');}','     if(!r.ok)');
for(const [header,expected] of [['28800',7200000],['60',0],[null,0],[new Date(100000+28800000).toUTCString(),7200000],['999999999',86400000]]){
 for(const [code,error] of [[branch,/429/],[comparisonBranch,/rate_limit/]]){
  let updated,published,writes=0;const now=100000;
  const c=vm.createContext({r:{status:429,headers:{get:k=>{assert.equal(k,'Retry-After');return header}}},Math,Number,Date:{now:()=>now,parse:Date.parse},query:async(sql,p)=>{assert.equal(p[1],'forecast-cache-attempt');updated=Number(p[0]);writes++},publishCooldown:n=>{published=n}});
  vm.runInContext(rateHelper,c);
  await assert.rejects(vm.runInContext('(async()=>{'+code+'})()',c),error);
  assert.equal(writes,1);assert.equal(updated,now+expected);assert.equal(published,updated);
 }
}
console.log('API_PACING_429_SIMULATED_PASS',waits,'no live quota consumed');
