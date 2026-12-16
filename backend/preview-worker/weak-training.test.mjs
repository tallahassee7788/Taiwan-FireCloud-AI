import assert from 'node:assert/strict';
import {stageSample} from './weak-training.mjs';
const o={id:'t',label:'point-negative',period:'sunset',observedAt:'2026-12-16T17:00:00+08:00',eventId:'e'};
const t=Date.parse(o.observedAt),r={id:'t',period:'sunset',observedAt:t,selected:{track:'C-shared-distant-context',distanceKm:17,leadMinutes:70,validAt:t,availableAt:t-70*60000,values:{cloud_cover_low:10,cloud_cover_mid:20,cloud_cover_high:30,visibility:10000,precipitation:0,relative_humidity_2m:80}}};
const s=stageSample(o,r);assert.equal(s.label,0);assert(s.weight>0&&s.weight<.25);assert.equal(s.group,'2026-12-16');assert.equal(s.formalTrainingApproved,false);assert.throws(()=>stageSample(o,{...r,selected:{...r.selected,availableAt:t+1000}}));assert.throws(()=>stageSample(o,{...r,selected:{...r.selected,distanceKm:21}}));console.log('Weak supervision candidate integrity and leakage guard PASS');
