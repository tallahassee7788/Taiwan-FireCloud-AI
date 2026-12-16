// Weak-supervision staging only. A user's camera frame is not a verified event-wide label.
export const TRAINING_POLICY='v50-weak-supervision-v1';
export const FEATURE_KEYS=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','precipitation','relative_humidity_2m'];
const WEIGHT={'B-independent-dual':1,'B-independent-ecmwf':0.8,'B-shared-context':0.55,'C-shared-distant-context':0.25};
export function stageSample(o,r){
 if(!o||!r||o.id!==r.id||!r.selected||!Object.hasOwn(WEIGHT,r.selected.track))throw Error('Unmatched research observation');
 if(!['positive','point-negative'].includes(o.label)||!['sunrise','sunset'].includes(o.period??r.period))throw Error('Missing candidate label or period');
 const d=r.selected.distanceKm,lead=r.selected.leadMinutes;
 if(!Number.isFinite(d)||d<0||d>20||!Number.isFinite(lead)||lead<30||r.selected.validAt-r.selected.availableAt<30*60000||r.observedAt-r.selected.availableAt<30*60000)throw Error('Research provenance fails guard');
 const features=Object.fromEntries(FEATURE_KEYS.map(k=>[k,r.selected.values?.[k]]));
 if(!FEATURE_KEYS.every(k=>Number.isFinite(features[k])&&features[k]>=0)||['cloud_cover_low','cloud_cover_mid','cloud_cover_high','relative_humidity_2m'].some(k=>features[k]>100))throw Error('Missing weather feature');
 const y=o.label==='positive'?1:0;
 // Heuristic quality weights, not measured confidence. Point-negative labels describe a frame only.
 const weight=WEIGHT[r.selected.track]*(1-d/40)*(y?1:0.65);
 const date= new Date(Date.parse(o.observedAt)+28800000).toISOString().slice(0,10);
 return {id:o.id,policy:TRAINING_POLICY,group:date,eventId:o.eventId,period:o.period??r.period,label:y,labelStatus:'weak-visual-observation',labelScope:'captured-frame-only',weight,track:r.selected.track,distanceKm:d,leadMinutes:lead,features,formalTrainingApproved:false,formalValidationEligible:false,source:{archiveSha256:r.selected.archiveSha256??null,sourceCommit:r.selected.sourceCommit??null,validAt:r.selected.validAt,availableAt:r.selected.availableAt},note:'Research-only fit; no operational promotion. Same date must not be split across training and evaluation.'};
}
