import test from 'node:test';
import assert from 'node:assert/strict';
import {createPropertyOperations} from './property-operations.js';
import {proofFor,openBackup} from './backup-browser.js';
const key='synthetic-admin-credentials-in-memory-only';
const env={GODOY_PROPERTY_WRITES:'true',GODOY_PROPERTIES_ENABLED:'true',ADMIN_API_KEY:key,GODOY_BACKUP_MODE:'client-confirmed'};
const ident={id:82,reference:'DEMO'};
const status={...ident,operation:'status',fields:{exibirImovel:'nao',disponibilidade:3}};
const session={code:'a'.repeat(64),expires:Date.now()+600000,reference:'DEMO',operation:'status'};
const ask=p=>({planId:p.planId,fingerprint:p.fingerprint,confirm:'APROVO A OPERACAO'});
async function approve(p){return {...ask(p),proof:await proofFor(p.backup,key,p.planId,p.fingerprint)};}
function fixture(){
 let calls=0;
 const item={codigoImovel:82,referenciaImovel:'DEMO',exibirImovel:true,disponibilidade:null,
  permissoes:{permissaoEditar:true,permissaoExcluir:true},proprietario:{nome:'private-demo'},
  imagens:[],portais:{olx:null},disponibilizarExportacao:false,portaisPersonalizados:[],endereco:{mapa:false},exibirEnderecoSite:{status:false}};
 const photos=[{codigoImagem:4,destaque:true,processamento:true,url:'omitted'},{codigoImagem:5,destaque:false,processamento:true}];
 const client={photos:async()=>structuredClone(photos),detail:async()=>structuredClone(item),search:async()=>[structuredClone(item)],
  status:async(id,f)=>{calls++;item.disponibilidade=f.disponibilidade;item.exibirImovel=f.exibirImovel==='sim';},
  image:async(op)=>{calls++;if(op==='order')photos.reverse();else photos.push({codigoImagem:6,destaque:false,processamento:true});},
  remove:async()=>{calls++;client.search=async()=>[];return true;}};
 return {client,item,photos,calls:()=>calls};
}
test('only a valid backup for the exact plan unlocks a single attempt',async()=>{
 const f=fixture(),m=createPropertyOperations({env,client:f.client});
 const a=await m.dispatch('preview',status),b=await m.dispatch('preview',status);
 assert.doesNotMatch(JSON.stringify(a),/private-demo/);
 const saved=await openBackup(a.backup,key);
 assert.equal(saved.original.proprietario.nome,'private-demo');
 await assert.rejects(openBackup(a.backup,key+'2'));
 await assert.rejects(openBackup(a.backup.slice(0,-4)+'bbbb',key));
 await assert.rejects(proofFor(a.backup,key,b.planId,b.fingerprint));
 await assert.rejects(m.dispatch('apply',ask(a)),/verified_backup/);
 await assert.rejects(m.dispatch('apply',{...ask(a),proof:(await approve(b)).proof}),/verified_backup/);
 assert.equal(f.calls(),0);
 const body=await approve(a);
 const result=await m.dispatch('apply',body);
 assert.equal(result.verified,true);
 await assert.rejects(m.dispatch('apply',body),/expired/);
 await assert.rejects(m.dispatch('apply',await approve(b)),/changed_since_preview/);
 assert.equal(f.calls(),1);
});
test('scoped session cannot reuse another plan or change target and is consumed on attempt',async()=>{
 const f=fixture(),m=createPropertyOperations({env,client:f.client});
 const a=await m.dispatch('preview',status,session);
 const receipt={planId:a.planId,fingerprint:a.fingerprint,backup:a.backup};
 for(const wrong of [null,{...session,code:'b'.repeat(64)},{...session,reference:'OTHER'},{...session,operation:'cover'}]){
  await assert.rejects(m.dispatch('receipt',receipt,wrong));
  await assert.rejects(m.dispatch('apply',await approve(a),wrong));
 }
 await assert.rejects(m.dispatch('receipt',{...receipt,backup:a.backup+'!'},session));
 const {proof}=await m.dispatch('receipt',receipt,session);
 assert.equal((await m.dispatch('apply',{...ask(a),proof},session)).verified,true);
 await assert.rejects(m.dispatch('preview',status,session),/used/);
 assert.equal(f.calls(),1);
});
test('expiry during re-read, disabled probes and concurrent requests fail closed',async()=>{
 let time=0;const f=fixture(),m=createPropertyOperations({env,client:f.client,now:()=>time});
 const p=await m.dispatch('preview',status);
 f.client.detail=async()=>{time+=601000;return f.item;};
 await assert.rejects(m.dispatch('apply',await approve(p)),/expired/);
 assert.equal(f.calls(),0);
 const other=createPropertyOperations({env:{...env,GODOY_PROPERTY_SCHEMA_PROBE:'true'},client:f.client});
 await assert.rejects(other.dispatch('preview',status),/disabled/);
 const one=m.dispatch('inspect',ident);
 await assert.rejects(m.dispatch('inspect',ident),/busy/);await one;
});
test('ambiguous result returns manual review without retry',async()=>{
 let tries=0;const f=fixture();f.client.status=async()=>{tries++;throw Error('unknown');};
 const m=createPropertyOperations({env,client:f.client});
 const p=await m.dispatch('preview',status),body=await approve(p);
 const result=await m.dispatch('apply',body);
 assert.equal(result.requiresManualReview,true);assert.equal(result.verified,false);
 await assert.rejects(m.dispatch('apply',body));assert.equal(tries,1);
});
test('image order and upload read back new sequence without exposing bytes or URLs',async()=>{
 const f=fixture(),m=createPropertyOperations({env,client:f.client});
 assert.doesNotMatch(JSON.stringify(await m.dispatch('photos',ident)),/omitted/);
 for(const [operation,fields] of [['order',{imageIds:[5,4]}],['upload',{mime:'image/png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVQI12P4z8AAAAMBAQAY3Y2wAAAAAElFTkSuQmCC'}]]){
  const p=await m.dispatch('preview',{...ident,operation,fields});
  assert.doesNotMatch(JSON.stringify(p),/iVBORw0KGgoAAA|omitted/);
  assert.equal((await m.dispatch('apply',await approve(p))).verified,true);
 }
 assert.equal(f.calls(),2);
});
test('delete is separate, forbidden in operator sessions, blocked by default and requires exact confirmation',async()=>{
 const f=fixture(),m=createPropertyOperations({env,client:f.client});
 const request={operation:'delete',...ident};
 await assert.rejects(m.dispatch('preview',request,session),/scope/);
 await assert.rejects(m.dispatch('preview',request),/inactive/);
 f.item.exibirImovel=false;f.photos.length=0;
 const locked=await m.dispatch('preview',request);
 assert.equal(locked.writeAvailable,false);assert.equal(f.calls(),0);
 const admin=createPropertyOperations({env:{...env,GODOY_PERMANENT_DELETE:'true'},client:f.client});
 const a=await admin.dispatch('preview',request),body=await approve(a);
 await assert.rejects(admin.dispatch('apply',body),/permanent_approval/);
 assert.equal(f.calls(),0);
 assert.equal((await admin.dispatch('apply',{...body,confirm:'EXCLUIR DEFINITIVAMENTE IMOVEL 82 REF DEMO'})).verified,true);
 assert.equal(f.calls(),1);
});
