// Preview-only policy. Size must come from the isolated D1 control plane.
export const LIMITS=Object.freeze({warning:350_000_000,stop:390_000_000,hard:400_000_000});
export function storageDecision({databaseId,expectedPreviewId,productionId,sizeBytes,estimatedGrowthBytes=0,essential=false}={}){
 const deny=reason=>({allow:false,reason});
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 if(![databaseId,expectedPreviewId,productionId].every(uuid)||databaseId.toLowerCase()!==expectedPreviewId.toLowerCase()||databaseId.toLowerCase()===productionId.toLowerCase())return deny('isolation-unverified');
 if(!Number.isSafeInteger(sizeBytes)||sizeBytes<0||!Number.isSafeInteger(estimatedGrowthBytes)||estimatedGrowthBytes<0)return deny('capacity-unknown');
 const projected=sizeBytes+estimatedGrowthBytes;
 if(!Number.isSafeInteger(projected)||projected>=LIMITS.hard)return deny('hard-limit');
 if(projected>=LIMITS.stop&&!essential)return deny('nonessential-stop');
 return {allow:true,reason:projected>=LIMITS.warning?'warning':'normal',projected};
}
// This pure policy is not a database binding or a transactional quota guarantee.
