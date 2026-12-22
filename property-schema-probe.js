import { pathToFileURL } from 'node:url';
import { createPropertyClient } from './property-operations.js';
// One read-only diagnostic. Only static schema names and type labels
// are emitted; dynamic nested keys and private values are never logged.
const allowed=new Set(('codigoImovel referenciaImovel tituloBreveImovel linkSiteImovel cadastradoEm atualizadoEm dataInserido revisaoData finalidadeImovel finalidade codigoTipoImovel tipoImovel tipo codigoTipo codigo codigoProprietario codigoCorretor codigoUsuarioAdicional codigoBairro codigoCondominio corretor proprietario usuarioAdicional condominio endereco localizacao cidade estado bairro logradouro numero cep complemento zona regiao pontoReferencia longitude latitude mapa nomeCondominio exibirEnderecoSite status site portais exibirEnderecoSitePersonalizado exibirEnderecoPortalPersonalizado caracteristicas imagens camposAdicionais portaisPersonalizados area privativa total terreno construida terrenoFrente terrenoFundo terrenoEsquerda terrenoDireita valor codigoTipo tipo comodos dormitorios suites banheiros salas garagem acomodacoes pavimento numeroAndar textos descricao descricaoImovel observacoes observacao observacaoImovel pontosFortes pontosFortesImovel outrasInformacoes outrasInformacoesImovel destaqueInicial destaquesSuperDestaqueInicial exibirImovel disponibilidade statusImovel disponibilizarExportacao exibirCorretor emCondominio exclusividade autorizacao averbada escriturada aceitaFinanciamento comPlaca permuta mobiliado dispararPeriodico valores valorEsperado valorImovel valorIPTU valorCondominio valorSeguroIncendio valorObservacao valorTaxas valorMetro midia marketing video videoOutraPlataforma tourVirtual tarjaImagem tarjaImagemImovel scriptsPersonalizados seo seoURL seoTitulo seoDescricao empreendimento unidade torreUnica tratarComoEmpreendimento numeroTorre nome descricao tipo estagio codigoEstagio inicioPrevisao previsaoEntrega anoConstrucao localChave origemCaptacao permissoes permissaoEditar permissaoExcluir codigoImagem destaque processamento').split(' '));
function shape(o,depth=0){
 if(o===null)return 'null';
 if(Array.isArray(o))return 'array';
 if(typeof o!=='object')return typeof o;
 if(depth>2)return 'object';
 const keys=Object.keys(o);return {fields:Object.fromEntries(keys.filter(k=>allowed.has(k)&&!['proprietario','corretor','usuarioAdicional','localChave','scriptsPersonalizados'].includes(k)).map(k=>[k,shape(o[k],depth+1)])),otherCount:keys.filter(k=>!allowed.has(k)).length};
}
export async function runPropertyProbe(env=process.env,client=createPropertyClient({env})){
 if(env.GODOY_PROPERTY_SCHEMA_PROBE!=='true')return {skipped:true};
 if(env.GODOY_PROPERTY_WRITES==='true'||env.IMOBIBRASIL_READ_PROBE==='true'||env.IMOBIBRASIL_BUILD_PROBE==='true')return {error:'unsafe_probe_configuration'};
 try{
  await client.connect();
  if(env.GODOY_STRUCTURE_CHECK==='true'){
   const structure=[];
   for(const [id,ref] of [[4306887,'369041'],[4435653,'369063']]){
    const p=await client.detail(id);
    if(String(p.referenciaImovel)!==ref)throw Object.assign(new Error(),{code:'identity_mismatch'});
    const kind=v=>v===null?'null':Array.isArray(v)?v.length?'array':'empty_list':typeof v==='object'?Object.keys(v).length?'object':'empty_object':v===''?'empty_text':typeof v;
    const extra=Object.keys(p).filter(k=>!allowed.has(k)&&/^[a-z][a-zA-Z]{2,55}$/.test(k));
    const fields=Object.fromEntries([...extra,'localChave','scriptsPersonalizados','corretor','proprietario','usuarioAdicional','camposAdicionais','disponibilidade','portaisPersonalizados'].map(k=>[k,kind(p[k])]));
    structure.push({fields,revision:/^\d{4}-\d{2}-\d{2}$/.test(p.revisaoData)?'iso':/^\d{2}\/\d{2}\/\d{4}$/.test(p.revisaoData)?'br':'other',standardPurpose:['venda','locacao','temporada'].includes(String(p.finalidadeImovel).toLowerCase()),site:kind(p.exibirEnderecoSite?.site),portals:kind(p.exibirEnderecoSite?.portais),portalTypes:[...new Set(Object.values(p.portais??{}).map(kind))],edit:p.permissoes?.permissaoEditar===true});
   }
   return {event:'property_schema_probe',structure,writes:0};
  }
  const requestedId=env.GODOY_PROPERTY_PROBE_ID?Number(env.GODOY_PROPERTY_PROBE_ID):4306887;
  const requestedReference=env.GODOY_PROPERTY_PROBE_REFERENCE||'369041';
  if(!Number.isSafeInteger(requestedId)||requestedId<1||!/^[-\w .]{1,50}$/.test(requestedReference))return {event:'property_schema_probe',error:'invalid_probe_identity',writes:0};
  const property=await client.detail(requestedId);
  if(String(property.referenciaImovel)!==requestedReference)return {event:'property_schema_probe',error:'reference_mismatch',writes:0};
  let portalInventory;
  try{portalInventory=await client.portalInventory();}catch{portalInventory={error:'portal_inventory_not_verified'};}
  return {event:'property_schema_probe',identityVerified:true,portalInventory,
   permissionEdit:property.permissoes?.permissaoEditar===true,
   fieldShape:shape(property),writes:0};
 }catch(e){return {event:'property_schema_probe',error:typeof e.code==='string'&&/^[a-z][a-z0-9_]+$/.test(e.code)?e.code:'probe_failed',writes:0};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href&&process.env.GODOY_PROPERTY_SCHEMA_PROBE==='true'){
 console.log(JSON.stringify({event:'property_schema_probe_started'}));
 console.log(JSON.stringify(await runPropertyProbe()));
}
