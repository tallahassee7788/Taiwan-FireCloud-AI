import {selectForecast,selectBlendedForecast,score} from './preview_model.mjs';
export function shootingCurve(models,eventTime,transmission){
 const center=Date.parse(eventTime+'+08:00');
 if(!Number.isFinite(center)||!Number.isFinite(transmission)||transmission<0||transmission>1)return {rows:[],best:null};
 const rows=[];
 for(let offset=-60;offset<=60;offset+=15){
 const t=center+offset*60000;
 const hour=new Date(Math.round(t/3600000)*3600000+28800000).toISOString().slice(0,16);
 const calc=m=>{const v=m?.values;return v?score({low:v.cloud_cover_low,mid:v.cloud_cover_mid,high:v.cloud_cover_high,visibility:v.visibility,rain:v.precipitation,transmission}):null;};
 const primary=calc(selectForecast({ecmwf_ifs:models?.ecmwf_ifs},hour));
 const fallback=calc(selectForecast({gfs_seamless:models?.gfs_seamless},hour));
 const selected=selectBlendedForecast(models,hour);
 const value=calc(selected);
 rows.push({offset,time:new Date(t+28800000).toISOString().slice(0,16),forecastHour:hour,score:value,model:primary!==null?'ecmwf_ifs':fallback!==null?'gfs_seamless':null,fusion:selected?.fusion??null,modelDifference:primary!==null&&fallback!==null?Math.abs(primary-fallback):null});
 }
 const eligible=rows.filter(r=>Number.isFinite(r.score)).sort((a,b)=>b.score-a.score||Math.abs(a.offset)-Math.abs(b.offset));
 return {rows,best:eligible[0]??null,resolution:'hourly-nearest',confidence:'uncalibrated-model-agreement-only'};
}
