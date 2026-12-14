import {test} from 'node:test';
import assert from 'node:assert/strict';
import {storageDecision as decide} from '../backend/weather/preview_storage_guard.mjs';
const id='11111111-1111-4111-8111-111111111111',prod='22222222-2222-4222-8222-222222222222';
const base={databaseId:id,expectedPreviewId:id,productionId:prod,sizeBytes:0};
test('isolation fails closed',()=>{for(const x of [{productionId:id},{productionId:null},{databaseId:prod},{expectedPreviewId:null}])assert.equal(decide({...base,...x}).allow,false);});
test('capacity boundaries',()=>{for(const [sizeBytes,reason,allow] of [[349999999,'normal',true],[350000000,'warning',true],[390000000,'nonessential-stop',false],[400000000,'hard-limit',false]]){const d=decide({...base,sizeBytes});assert.equal(d.reason,reason);assert.equal(d.allow,allow);}});
test('growth and essential writes',()=>{assert.equal(decide({...base,sizeBytes:390000000,essential:true}).allow,true);assert.equal(decide({...base,sizeBytes:399999999,estimatedGrowthBytes:1,essential:true}).allow,false);});
test('unknown capacity',()=>{for(const sizeBytes of [null,undefined,NaN,-1,1.5])assert.equal(decide({...base,sizeBytes}).allow,false);});
