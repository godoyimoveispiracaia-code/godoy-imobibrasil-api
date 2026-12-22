import test from 'node:test';
import assert from 'node:assert/strict';
import {mapReplacement, verifyReplacement} from './property-mapping.js';

function fixture(){
 const parts='privativa total terreno construida terrenoFrente terrenoFundo terrenoDireita terrenoEsquerda'.split(' ');
 return {
  codigoCadastradoPor:3,notaQualidade:95,origemIntegracao:null,tags:[],observacoesImovel:'Anotação interna',valorObservacoes:'Sinal e parcelas',
  codigoImovel:72,codigoProprietario:55,codigoCorretor:13,codigoUsuarioAdicional:0,codigoCondominio:0,
  proprietario:{codigoProprietario:55,telefone:'contact-private'},corretor:{codigoCorretor:13},usuarioAdicional:null,
  referenciaImovel:'TESTE-1',tituloBreveImovel:'Terreno',linkSiteImovel:'https://example.org/terreno',
  finalidadeImovel:'Venda',tipoImovel:'Terreno',codigoTipoImovel:2,
  dormitorios:0,suites:0,banheiros:0,salas:0,garagem:0,acomodacoes:0,anoConstrucao:null,
  exibirEnderecoSite:{status:false,site:[],portais:[]},pavimento:null,nomeCondominio:null,
  mobiliado:false,descricaoImovel:'<p>A &amp; B</p>',pontosFortesImovel:null,outrasInformacoesImovel:null,
  destaqueInicial:true,destaquesSuperDestaqueInicial:false,valorEsperado:420000,valorMetro:10.3,valorIPTU:240,
  valorCondominio:0,valorSeguroIncendio:150.95,exibirImovel:true,tarjaImagemImovel:'Exclusivo',cadastradoEm:'2025-12-01',
  disponibilizarExportacao:false,exibirCorretor:true,emCondominio:false,exclusividade:true,autorizacao:false,
  averbada:false,escriturada:true,aceitaFinanciamento:false,comPlaca:false,permuta:true,origemCaptacao:null,
  valorTaxas:0,video:'https://example.org/video?v=1',videoOutraPlataforma:null,tourVirtual:null,
  disponibilidade:null,atualizadoEm:'2026-01-01',revisaoData:'2026-03-01',seoURL:'meu-terreno',seoTitulo:'Terreno',seoDescricao:null,
  dataInserido:'2025-12-01',dispararPeriodico:false,localChave:'Guardado',scriptsPersonalizados:null,
  empreendimento:{tratarComoEmpreendimento:false,unidade:null,nome:null,descricao:null,tipo:null,estagio:null,
   codigoEstagio:null,inicioPrevisao:null,previsaoEntrega:null,numeroTorre:null,torreUnica:false},
  endereco:{cidade:'Piracaia',estado:'SP',logradouro:null,bairro:'Centro',numero:null,complemento:null,cep:'01234000',
   zona:null,mapa:false,regiao:null,pontoReferencia:'Parque',latitude:null,longitude:null},
  area:Object.fromEntries(parts.map(k=>[k,{valor:null,tipo:null,codigoTipo:null}])),
  caracteristicas:[{codigoCaracteristica:3}],imagens:[{codigoImagem:7,destaque:true}],
  portais:{olx:null,canalpro:null},portaisPersonalizados:[{codigo:12}],camposAdicionais:[],
  permissoes:{permissaoEditar:true,permissaoExcluir:false}
 };
}
test('maps nested detail without mutating the source, sending private contacts or overwriting linked collections',()=>{
 const p=fixture(),original=structuredClone(p);
 const body=mapReplacement(p,{valorImovel:450000});
 assert.deepEqual(p,original);
 assert.equal(body.valorImovel,450000);
 assert.equal(body.codigoProprietario,55);
 assert.equal(body.codigoCorretor,13);
 assert.equal(body.descricaoImovel,p.descricaoImovel);
 assert.equal(body.tarjaImagem,p.tarjaImagemImovel);
 assert.equal(body.video,p.video);
 assert.equal(body.seoURL,p.seoURL);
 assert.equal(body.localChave,p.localChave);
 assert.equal(body.observacaoImovel,p.observacoesImovel);
 assert.equal(body.valorObservacao,p.valorObservacoes);
 assert.equal(body.revisaoData,p.revisaoData);
 assert.equal(body.valorSeguroIncendio,150.95);
 assert.equal(body.exibirEnderecoSite,'nao');
 assert.equal(body.mapa,'nao');
 assert.equal(body.cep,'01234000');
 assert.equal(body.tratarEmpreendimento,'nao');
 assert.equal(body.exibirCorretor,'sim');
 assert.equal(body.disponibilidade,0);
 assert.deepEqual(body.portais,[]);
 for(const k of ['valorEsperado','endereco','imagens','caracteristicas','portaisPersonalizados','proprietario','codigoImovel','linkSiteImovel','notaQualidade','codigoCadastradoPor','observacoesImovel','valorObservacoes'])assert.equal(Object.hasOwn(body,k),false);
 assert.doesNotMatch(JSON.stringify(body),/contact-private/);
});
test('preserves disabled listings, exact address privacy, dimensions and units',()=>{
 const p=fixture();
 p.exibirImovel=false;p.disponibilidade=4;
 p.area.terreno={valor:'2.012,45',tipo:'m²',codigoTipo:1};
 p.area.terrenoFrente={valor:'30,80',tipo:'m',codigoTipo:3};
 const shared={cep:false,logradouro:false,numero:false,complemento:false,zona:true,regiao:false,pontoReferencia:true,nomeCondominio:false};
 p.exibirEnderecoSite={status:'Personalizado',site:{...shared},portais:{...shared,zona:false}};
 const body=mapReplacement(p,{descricaoImovel:'Local amplo'});
 assert.equal(body.exibirImovel,'nao');
 assert.equal(body.disponibilidade,4);
 assert.equal(body.areaTerreno,2012.45);
 assert.equal(body.tipoAreaTerreno,1);
 assert.equal(body.terrenoFrente,30.8);
 assert.equal(body.tipoTerrenoFrente,3);
 assert.deepEqual(body.exibirEnderecoSitePersonalizado,shared);
 assert.equal(body.exibirEnderecoPortalPersonalizado.zona,false);
 delete p.exibirEnderecoSite.site.cep;
 assert.throws(()=>mapReplacement(p,{}));
});
test('rejects incomplete, ambiguous or newly added fields and never leaks received values',()=>{
 for(const mutate of [
  p=>{p.surprise='secret';},p=>{p.endereco.newField='secret';},p=>{delete p.exibirEnderecoSite;},
  p=>{p.endereco.mapa=null;},p=>{p.exibirEnderecoSite.site=['logradouro'];},
  p=>{p.portais.olx='simples';},p=>{p.camposAdicionais=[{valor:'secret'}];},p=>{p.disponibilidade=3;},
  p=>{p.tags=[10];},p=>{p.origemIntegracao='secret';},p=>{p.revisaoData='2026-02-29';},
  p=>{p.exibirImovel=false;},p=>{p.codigoProprietario=0;},p=>{p.codigoCorretor=14;},
  p=>{p.area.total={valor:'1.25',tipo:'m²',codigoTipo:1};},p=>{p.area.total.codigoTipo=3;},
  p=>{p.empreendimento.tipo='secret';},p=>{p.valorEsperado=10.01;},p=>{p.valorSeguroIncendio=10.015;},
  p=>{p.permissoes.permissaoEditar=false;},p=>{delete p.caracteristicas;},p=>{p.destaqueInicial=1;}
 ]){
  const p=fixture();mutate(p);
  assert.throws(()=>mapReplacement(p,{}),err=>err.status===409&&/^replacement_[a-z_]+$/.test(err.code)&&!err.message.includes('secret'));
 }
 for(const fields of [{areaTotal:1},{codigoCorretor:99},{seoURL:'private'},{portais:[]},{exibirImovel:'nao'},{valorImovel:undefined}]){
  assert.throws(()=>mapReplacement(fixture(),fields));
 }
});
test('readback checks approved edits and all protected associations, including photo cover and portal membership',()=>{
 const p=fixture(),edits={valorImovel:550000,areaTerreno:900,tipoAreaTerreno:1};
 const after=structuredClone(p);
 after.valorEsperado=edits.valorImovel;
 after.area.terreno={valor:'900,00',codigoTipo:1,tipo:'m²'};
 after.atualizadoEm='2026-01-02';
 assert.equal(verifyReplacement(p,edits,after),true);
 for(const mutate of [
  x=>{x.valorEsperado=1;},x=>{x.codigoImovel++;},x=>{x.proprietario.telefone='';},
  x=>{x.imagens[0].destaque=false;},x=>{x.portaisPersonalizados=[];},x=>{x.caracteristicas=[];},
  x=>{x.area.terreno.codigoTipo=3;},x=>{x.seoURL='changed';},x=>{x.exibirEnderecoSite.status=true;}
 ]){
  const bad=structuredClone(after);mutate(bad);
  assert.equal(verifyReplacement(p,edits,bad),false);
 }
 assert.equal(verifyReplacement(p,edits,null),false);
});
