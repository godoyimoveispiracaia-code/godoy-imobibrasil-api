import test from 'node:test';
import assert from 'node:assert/strict';
import {runPropertyProbe} from './property-schema-probe.js';
test('read-only media check verifies unique identity and photo counts without exposing data',async()=>{
 const env={GODOY_PROPERTY_SCHEMA_PROBE:'true',GODOY_VERIFY_MEDIA:'true'};
 const item={codigoImovel:4306887,referenciaImovel:'369041',permissoes:{permissaoEditar:true,permissaoExcluir:false}};
 const client={connect:async()=>{},detail:async()=>item,search:async()=>[item],photos:async()=>[
  {codigoImagem:1,processamento:true,destaque:true,url:'private'},{codigoImagem:2,processamento:false,destaque:false}
 ]};
 const result=await runPropertyProbe(env,client);
 assert.equal(result.writes,0);assert.equal(result.statusPreview,true);
 assert.equal(result.photoCount,2);assert.equal(result.readyCount,1);assert.equal(result.covers,1);
 assert.doesNotMatch(JSON.stringify(result),/private|369041|4306887/);
 assert.equal((await runPropertyProbe({...env,GODOY_PROPERTY_WRITES:'true'},client)).error,'unsafe_probe_configuration');
 assert.equal((await runPropertyProbe(env,{...client,search:async()=>[item,item]})).error,'reference_not_unique');
});
