// A single bounded, losslessly compressed copy of the current independent snapshot.
const enc=new TextEncoder();
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const gzip=async bytes=>new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const gunzip=async bytes=>new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}
export async function encodeSnapshot(payload){
 const raw=enc.encode(payload);if(raw.length>1500000)throw Error('Snapshot exceeds safe row budget');
 const compressed=await gzip(raw),data=base64(compressed);
 if(data.length>1500000)throw Error('Compressed row exceeds safe row budget');
 return {data,originalBytes:raw.length,compressedBytes:compressed.length,sha256:await sha(raw)};
}
export async function decodeSnapshot(row){
 const compressed=typeof row.data==='string'?Uint8Array.from(atob(row.data),c=>c.charCodeAt(0)):row.data instanceof ArrayBuffer?new Uint8Array(row.data):ArrayBuffer.isView(row.data)?new Uint8Array(row.data.buffer,row.data.byteOffset,row.data.byteLength):Array.isArray(row.data)?Uint8Array.from(row.data):null;
 if(!compressed)throw Error('Unsupported compressed snapshot encoding');
 if(compressed.length!==row.compressed_bytes)throw Error('Compressed byte count mismatch');
 const raw=await gunzip(compressed);
 if(raw.length!==row.original_bytes||await sha(raw)!==row.sha256)throw Error('Compressed snapshot integrity mismatch');
 return new TextDecoder('utf-8',{fatal:true}).decode(raw);
}
export async function storeCompressedSnapshot(db,payload,owner){
 const capacity=await db.prepare("SELECT id FROM v50_weather WHERE id='current'").all();
 const bytes=capacity.meta?.size_after;
 if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>=398000000)return {status:'blocked-storage-capacity',bytes:bytes??null};
 const c=await encodeSnapshot(payload);
 const write=await db.prepare("INSERT INTO v50_weather_compressed(id,data,original_bytes,compressed_bytes,sha256,updated_at) SELECT 'current',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,original_bytes=excluded.original_bytes,compressed_bytes=excluded.compressed_bytes,sha256=excluded.sha256,updated_at=excluded.updated_at WHERE v50_weather_compressed.sha256<>excluded.sha256").bind(c.data,c.originalBytes,c.compressedBytes,c.sha256,Date.now(),owner).run();
 const row=await db.prepare("SELECT data,original_bytes,compressed_bytes,sha256 FROM v50_weather_compressed WHERE id='current'").first();
 if(!row||await decodeSnapshot(row)!==payload)throw Error('D1 compressed round-trip mismatch');
 return {status:'verified-storage-roundtrip-pass',originalBytes:c.originalBytes,compressedBytes:c.compressedBytes,storedTextBytes:c.data.length,sha256:c.sha256,dbBytes:write.meta?.size_after??null,mode:'bounded-compressed-copy; JSON remains authoritative'};
}
