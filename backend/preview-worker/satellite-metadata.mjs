// One fixed CWA product. Only a signed collector retry may use this path.
export async function satelliteMetadata(req,env,fetcher=fetch,now=Date.now()){
 const deny=()=>new Response(null,{status:404});
 const stamp=req.headers.get('X-Observed-Request')||'',sig=req.headers.get('X-Collector-Signature')||'';
 if(req.method!=='POST'||!env.CWA_API_KEY||env.V50_CWA_ENABLED!=='true'||!/^\d{13}$/.test(stamp)||Math.abs(now-Number(stamp))>60000||!/^[a-f0-9]{64}$/.test(sig))return deny();
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(env.CWA_API_KEY),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const signature=Uint8Array.from(sig.match(/../g),v=>parseInt(v,16));
 if(!await crypto.subtle.verify('HMAC',key,signature,enc.encode('v50:O-B0033-003:'+stamp)))return deny();
 const url=new URL('https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/O-B0033-003');
 url.searchParams.set('Authorization',env.CWA_API_KEY);url.searchParams.set('format','XML');
 try{
  const r=await fetcher(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!r.ok)return new Response(null,{status:r.status===429?429:502});
  const reader=r.body.getReader(),decoder=new TextDecoder();
  let size=0,xml='';
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.length;if(size>1000000){await reader.cancel();throw Error();}
   xml+=decoder.decode(value,{stream:true});
  }
  xml+=decoder.decode();
  if(!xml.includes('O-B0033-003')||xml.includes(env.CWA_API_KEY)||xml.includes(encodeURIComponent(env.CWA_API_KEY)))throw Error();
  return new Response(xml,{headers:{'Content-Type':'application/xml','Cache-Control':'no-store'}});
 }catch{return new Response(null,{status:502})}
}
