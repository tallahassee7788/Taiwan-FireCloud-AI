// Exact existing CWA product and fixed endpoint, not called by offline tests.
const PRODUCT='O-B0033-003';
const IMAGE='https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/O-B0033-003.kmz';
const META='https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/O-B0033-003';
function one(xml,name){
 const re=new RegExp('<(?:[\\w.-]+:)?'+name+'(?:\\s[^<>]*)?>([^<>]+)</(?:[\\w.-]+:)?'+name+'\\s*>','g');
 const values=[...xml.matchAll(re)];
 if(values.length!==1)throw Error('ambiguous metadata '+name);
 return values[0][1].trim();
}
// Deliberately reject unfamiliar/ambiguous XML rather than infer a timestamp.
export function parseMetadata(xml){
 if(typeof xml!=='string'||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('invalid metadata XML');
 if(one(xml,'dataid')!==PRODUCT||one(xml,'ProductURL')!==IMAGE)throw Error('metadata identity');
 const scopes=[...xml.matchAll(/<(?:[\w.-]+:)?ObsTime(?:\s[^<>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?ObsTime\s*>/g)];
 if(scopes.length!==1)throw Error('ambiguous ObsTime');
 const t=one(scopes[0][1],'Datetime');
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(t)||!Number.isFinite(Date.parse(t)))throw Error('metadata timestamp');
 return t;
}
async function bounded(r,max){
 const declared=r.headers.get('Content-Length');
 if(declared!==null&&Number(declared)>max)throw Error('payload limit');
 if(!r.body)throw Error('missing response body');
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw Error('payload limit');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
 return bytes;
}
export function createCwaSource(key,fetcher=fetch){
 if(typeof key!=='string'||!key)throw Error('CWA key missing');
 async function read(url,max,metadata){
  const r=await fetcher(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(40000),headers:{'Cache-Control':'no-cache, max-age=0',Pragma:'no-cache'}});
  if(r.status!==200){await r.body?.cancel();return {status:r.status,retryAfter:r.headers.get('Retry-After')};}
  const bytes=await bounded(r,max);
  return {status:200,bytes:bytes.length,value:metadata?parseMetadata(new TextDecoder('utf-8',{fatal:true}).decode(bytes)):bytes};
 }
 const u=new URL(META);u.searchParams.set('Authorization',key);u.searchParams.set('format','XML');
 return {metadata:()=>read(u.toString(),1000000,true),image:()=>read(IMAGE,30000000,false)};
}
