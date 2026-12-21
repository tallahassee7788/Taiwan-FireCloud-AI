import {satelliteMetadata} from '../backend/preview-worker/satellite-metadata.mjs';
import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
test('bounded authenticated fixed-product fallback',async()=>{
 const now=Date.now(),key='local-test-credential',env={CWA_API_KEY:key,V50_CWA_ENABLED:'true'};
 const sig=createHmac('sha256',key).update('v50:O-B0033-003:'+now).digest('hex');
 const req=new Request('https://example.org',{method:'POST',headers:{'X-Observed-Request':String(now),'X-Collector-Signature':sig}});
 let calls=0;
 const fetcher=async(url,options)=>{calls++;assert.equal(url.hostname,'opendata.cwa.gov.tw');assert.equal(options.redirect,'error');return new Response('<dataid>O-B0033-003</dataid>')};
 for(const [e,t] of [[{},now],[env,now+60001],[{...env,CWA_API_KEY:'wrong'},now]])assert.equal((await satelliteMetadata(req,e,fetcher,t)).status,404);
 assert.equal(calls,0);
 assert.equal((await satelliteMetadata(req,env,fetcher,now)).status,200);
 assert.equal(calls,1);
 assert.equal((await satelliteMetadata(req,env,async()=>new Response(null,{status:429}),now)).status,429);
 assert.equal((await satelliteMetadata(req,env,async()=>new Response('O-B0033-003 '+key),now)).status,502);
});
