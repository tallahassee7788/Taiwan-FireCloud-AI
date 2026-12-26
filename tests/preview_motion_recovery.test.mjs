import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveryDecision} from '../backend/weather/preview_motion_recovery.mjs';
const now=Date.parse('2026-12-21T16:00:00+08:00');
const budget={day:'2026-12-21',metadata_requests:8,image_requests:4,payload_bytes:10000000};
const at=minutes=>new Date(now-minutes*60000).toISOString();
test('only recover missing motion inside Taiwan collection windows',()=>{
 for(const h of ['07:31','09:58','10:59','18:01','20:29'])assert.equal(recoveryDecision({},budget,Date.parse('2026-12-21T'+h+':00+08:00')).recover,false);
 for(const h of ['07:30','11:00','16:00','18:00','20:30','00:00'])assert.equal(recoveryDecision({},budget,Date.parse('2026-12-21T'+h+':00+08:00')).recover,true);
});
test('respect cooldown, daily limits and reset',()=>{
 for(const [b,reason] of [[{last_attempt_at:at(29)},'cooldown'],[{image_requests:48,last_attempt_at:at(45)},'cooldown'],[{image_requests:60},'budget'],[{metadata_requests:119},'budget']]){
  const d=recoveryDecision({},{...budget,...b},now);assert.equal(d.reason,reason);assert.equal(d.recover,false);
 }
 assert(recoveryDecision({},{...budget,day:'2026-12-20',image_requests:60},now).recover);
});
test('leave fresh motion alone and reject stale, identical or future data',()=>{
 const v={verified:true,time_quality:'embedded_confirmed',forecast_eligible:true,observation_at:at(30),previous_observation_at:at(40),interval_seconds:600,available_at:at(15),previous_frame_sha256:'a'.repeat(64),current_frame_sha256:'b'.repeat(64),vectors:[{lat:23,lon:120,speed_kmh:20,direction_deg:90,quality:.9}]};
 assert.equal(recoveryDecision(v,budget,now).reason,'fresh');
 for(const patch of [{observation_at:at(61)},{available_at:at(-1)},{vectors:[]},{verified:false},{current_frame_sha256:v.previous_frame_sha256}])assert(recoveryDecision({...v,...patch},budget,now).recover);
});
