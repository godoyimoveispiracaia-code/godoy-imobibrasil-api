import test from 'node:test';
import assert from 'node:assert/strict';
import { createPropertyOperations, createPropertyClient, prepareCreate } from './property-operations.js';
const env={GODOY_PROPERTIES_ENABLED:'true',ADMIN_API_KEY:'synthetic-key-for-property-tests-1234567'};
const fields={referenciaImovel:'GODOY-SYNTHETIC-1',finalidadeImovel:'venda',codigoTipoImovel:1,cidade:'Piracaia',estado:'SP',valorImovel:150000,descricaoImovel:'Terreno ficticio para teste.'};
const base={codigoImovel:101,referenciaImovel:'TESTE-1',exibirImovel:true,disponibilidade:0,permissoes:{permissaoEditar:true},proprietario:{telefone:'secret-private-owner'},observacoes:'private'};
function mock(){let data=structuredClone(base), writes=0;return {
 search:async()=>[],detail:async()=>structuredClone(data),permission:async()=>({}),photos:async()=>[{codigoImagem:2,processamento:true,destaque:true}],
 create:async()=>{writes++;return {codigoImovel:102};},status:async(_id,p)=>{writes++;data.exibirImovel=p.exibirImovel==='sim';data.disponibilidade=p.disponibilidade;return true;},
 cover:async()=>{writes++;},set:v=>{data=structuredClone(v);},writes:()=>writes};}
const approval=p=>({planId:p.planId,fingerprint:p.fingerprint,confirm:'APROVO A OPERACAO'});
test('creation always unpublished and no exports; rejects unapproved fields and private contact',()=>{
 const p=prepareCreate(fields);assert.equal(p.exibirImovel,'nao');assert.equal(p.disponibilizarExportacao,'nao');assert.deepEqual(p.portais,[]);
 assert.throws(()=>prepareCreate({...fields,exibirImovel:'sim'}));assert.throws(()=>prepareCreate({...fields,descricaoImovel:'Contato dono@example.com'}));
 assert.throws(()=>prepareCreate({...fields,areaTerreno:1000}));assert.throws(()=>prepareCreate({...fields,codigoProprietario:44}));
});
test('preview create is a dry run and apply locked by default',async()=>{
 const c=mock(),m=createPropertyOperations({env,client:c});
 const p=await m.dispatch('preview',{operation:'create',fields});assert.equal(p.summary.willPublish,false);
 await assert.rejects(m.dispatch('apply',approval(p)),/writes_disabled/);assert.equal(c.writes(),0);
});
test('full replacement edit preview never creates a writable plan; no private fields disclosed',async()=>{
 const c=mock(),m=createPropertyOperations({env:{...env,GODOY_PROPERTY_WRITES:'true',GODOY_JOURNAL_DIR:'/test'},client:c});
 const p=await m.dispatch('preview',{operation:'update',id:101,reference:'TESTE-1',fields:{valorImovel:123456}});
 assert.equal(p.writeAvailable,false);assert.equal(p.planId,undefined);assert.doesNotMatch(JSON.stringify(p),/private|telefone/);assert.equal(c.writes(),0);
});
test('permission denied or wrong reference blocks preview',async()=>{
 const c=mock(),m=createPropertyOperations({env,client:c});
 await assert.rejects(m.dispatch('preview',{operation:'status',id:101,reference:'OTHER',fields:{exibirImovel:'nao',disponibilidade:3}}),/reference_mismatch/);
 c.set({...base,permissoes:{permissaoEditar:false}});
 await assert.rejects(m.dispatch('preview',{operation:'status',id:101,reference:'TESTE-1',fields:{exibirImovel:'nao',disponibilidade:3}}),/permission/);
});
test('approved bounded status requires durable backup, fresh snapshot and readback; replay denied',async()=>{
 const c=mock(),events=[],m=createPropertyOperations({env:{...env,GODOY_PROPERTY_WRITES:'true',GODOY_JOURNAL_DIR:'/test'},client:c,journal:async(_d,name,data)=>events.push({name,data})});
 const p=await m.dispatch('preview',{operation:'status',id:101,reference:'TESTE-1',fields:{exibirImovel:'nao',disponibilidade:3}});
 await assert.rejects(m.dispatch('apply',{...approval(p),confirm:'no'}),/approval_required/);
 const result=await m.dispatch('apply',approval(p));assert.equal(result.verified,true);assert.equal(c.writes(),1);assert.equal(events.length,2);assert.equal(events[0].data.original.observacoes,'private');
 await assert.rejects(m.dispatch('apply',approval(p)),/not_found/);assert.equal(c.writes(),1);
});
test('conflicting edits and journal failure prevent writes',async()=>{
 let c=mock(),m=createPropertyOperations({env:{...env,GODOY_PROPERTY_WRITES:'true',GODOY_JOURNAL_DIR:'/test'},client:c,journal:async()=>{throw Error('disk');}});
 let p=await m.dispatch('preview',{operation:'status',id:101,reference:'TESTE-1',fields:{exibirImovel:'nao',disponibilidade:3}});
 c.set({...base,observacoes:'new external edit'});
 await assert.rejects(m.dispatch('apply',approval(p)),/changed_since_preview/);
 p=await m.dispatch('preview',{operation:'status',id:101,reference:'TESTE-1',fields:{exibirImovel:'nao',disponibilidade:3}});
 await assert.rejects(m.dispatch('apply',approval(p)),/disk/);assert.equal(c.writes(),0);
});
test('deduplicates references during preview, requires approved matching photo ID',async()=>{
 const c=mock(),m=createPropertyOperations({env,client:{...c,search:async()=>[{referenciaImovel:fields.referenciaImovel}]}});
 await assert.rejects(m.dispatch('preview',{operation:'create',fields}),/duplicate_reference/);
 await assert.rejects(m.dispatch('preview',{operation:'cover',id:101,reference:'TESTE-1',imageId:3}),/photo_not_ready/);
});
test('tenant identity, anchor, rate spacing and list projection',async()=>{
 const calls=[],time={n:0};const c=createPropertyClient({env:{IMOBIBRASIL_USERNAME:'test',IMOBIBRASIL_PASSWORD:'test'},now:()=>time.n,sleep:async ms=>{time.n+=ms;},fetcher:async(url,opts)=>{
  calls.push({url,method:opts.method,t:time.n});
  if(url.endsWith('/account/login'))return Response.json({status:true,resultSet:{token:'test-token',user:{site:'https://www.godoyimoveispiracaia.com.br'}}});
  if(url.endsWith('/account/perfil'))return Response.json({status:true,resultSet:{}});
  if(url.includes('369041'))return Response.json({status:true,resultSet:{data:[{codigoImovel:4306887,referenciaImovel:'369041'}]}});
  return Response.json({status:true,resultSet:{total_pages:1,total_items:1,data:[{codigoImovel:101,referenciaImovel:'TESTE-1'}]}});
 }});
 assert.equal((await c.search('TESTE-1')).length,1);assert.equal(calls.length,4);
 assert.ok(calls.every(v=>v.url.startsWith('https://api1.imobibrasil.app/v1/app/')));
 assert.ok(calls.slice(1).every((v,i)=>v.t-calls[i].t>=6100));assert.ok(calls.slice(1).every(v=>v.method==='GET'));
});
test('wrong tenant never reaches CRM',async()=>{
 let count=0;const c=createPropertyClient({env:{IMOBIBRASIL_USERNAME:'test',IMOBIBRASIL_PASSWORD:'test'},fetcher:async()=>{count++;return Response.json({status:true,resultSet:{token:'test-token',user:{site:'https://other.example'}}});}});
 await assert.rejects(c.connect(),/identity_unverified/);assert.equal(count,1);
});

test('update preview shows current known values but redacts contacts and never enables replacement write',async()=>{
 const c=mock();c.set({...base,valorEsperado:200000,descricaoImovel:'Terreno. Contato dono@example.com',area:{terreno:{valor:'2.000,50',codigoTipo:1}}});
 const m=createPropertyOperations({env,client:c});
 const p=await m.dispatch('preview',{operation:'update',id:101,reference:'TESTE-1',fields:{valorImovel:210000,descricaoImovel:'Terreno com vista',areaTerreno:2500,tipoAreaTerreno:1}});
 assert.equal(p.changes.find(x=>x.field==='valorImovel').before,200000);
 assert.equal(p.changes.find(x=>x.field==='areaTerreno').before,2000.5);
 assert.doesNotMatch(JSON.stringify(p),/dono@example/);assert.equal(p.writeAvailable,false);
});
test('portal inventory returns only known slugs and counts, never feed links',async()=>{
 let c=createPropertyOperations({env,client:{portalInventory:async()=>({enabledStandard:['olx'],customActiveCount:2,includesAllPossiblePortals:false})}});
 assert.deepEqual(await c.dispatch('portals',{}),{enabledStandard:['olx'],customActiveCount:2,includesAllPossiblePortals:false});
});
