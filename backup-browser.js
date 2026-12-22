// No network or browser storage. Same Web Crypto implementation in Node and browser.
const tenant='godoyimoveispiracaia.com.br';
const encode=s=>new TextEncoder().encode(s);
function decode(s){
 if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('invalid_backup');
 const raw=atob(s.replaceAll('-','+').replaceAll('_','/'));
 if(btoa(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')!==s)throw Error('invalid_backup');
 return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
export async function openBackup(backup,key){
 try{
  if(typeof key!=='string'||key.length<32||typeof backup!=='string'||backup.length>4500000)throw Error();
  const parts=backup.split('.');
  if(parts.length!==3||parts[0]!=='GODOY2')throw Error();
  const iv=decode(parts[1]),bytes=decode(parts[2]);
  if(iv.length!==12||bytes.length<17)throw Error();
  const ctx=encode(tenant+'/backup/v2');
  const master=await crypto.subtle.importKey('raw',encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const derived=await crypto.subtle.sign('HMAC',master,ctx);
  const aes=await crypto.subtle.importKey('raw',derived,'AES-GCM',false,['decrypt']);
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:ctx,tagLength:128},aes,bytes);
  const result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
  if(result?.tenant!==tenant||result.version!==2||!/^[a-f0-9]{48}$/.test(result.planId)||
    !/^[a-f0-9]{64}$/.test(result.fingerprint)||!/^[a-f0-9]{64}$/.test(result.proof)||
    !Object.hasOwn(result,'original')||!result.summary)throw Error();
  return result;
 }catch{throw Error('invalid_backup_or_key');}
}
export async function proofFor(backup,key,planId,fingerprint){
 const data=await openBackup(backup,key);
 if(data.planId!==planId||data.fingerprint!==fingerprint)throw Error('backup_mismatch');
 return data.proof;
}
