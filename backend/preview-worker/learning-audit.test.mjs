import test from 'node:test';
import assert from 'node:assert/strict';
import {auditSamples} from './learning-audit.mjs';
import {fields} from '../weather/preview_model.mjs';
function row(i,day=16,label=i%2?'positive':'point-negative'){
 const observedAt='2026-12-'+day+'T06:18:'+String(i).padStart(2,'0')+'+08:00';
 const o={id:'o'+day+'-'+i,period:'sunrise',label,observedAt,lat:24,lon:121};
 const r={id:o.id,event_id:'e'+day,observed_at:Date.parse(observedAt),latitude:24,longitude:121,payload:JSON.stringify(o)};
 const h={id:o.id,payload:JSON.stringify({...o,status:'historical-research-paired',source:'historical-forecast-api',formalTrainingEligible:false,fields:Object.fromEntries(fields.map(k=>[k,10])),maxDistanceKm:10,gridCount:2,spatialWeight:.9})};
 return {r,h};
}
test('38 images on one day are not 38 independent events; duplicate and fog excluded',()=>{
 const a=Array.from({length:38},(_,i)=>row(i));
 const fog=row(45,18,'fog-obscured'),dup={...a[0].r,id:'duplicate',payload:JSON.stringify({...JSON.parse(a[0].r.payload),id:'duplicate'})};
 const x=auditSamples([...a.map(a=>a.r),fog.r,dup],[...a.map(a=>a.h),fog.h],[]);
 assert.equal(x.matchedResearch,38);assert.equal(x.independentDates,1);assert.equal(x.groupedValidationFeasible,false);assert.equal(x.rejected.fogObscuredUnlabelled,1);assert.equal(x.rejected.duplicate,1);assert.equal(x.formalTrainingEligible,0);
});
test('grouped dates and both labels permit eligibility review, not promotion',()=>{
 const a=[16,17,18].flatMap(d=>Array.from({length:10},(_,i)=>row(i,d)));
 const x=auditSamples(a.map(a=>a.r),a.map(a=>a.h),[]);
 assert.equal(x.matchedResearch,30);assert.equal(x.independentDates,3);assert.equal(x.groupedValidationFeasible,true);assert.match(x.researchLightGBMEligibility,/blocked-research-only/);assert.equal(x.operationalPromotion,false);
});
test('reject nonfinite or out-of-distance historical pair',()=>{
 const a=row(1);const h={...a.h,payload:JSON.stringify({...JSON.parse(a.h.payload),maxDistanceKm:50})};
 assert.equal(auditSamples([a.r],[h],[]).matchedResearch,0);
});
