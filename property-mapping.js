import { isDeepStrictEqual } from 'node:util';

// imovel/alterar is a full replacement. Never spread a GET response into POST.
// Unknown or ambiguous data must stop the operation before a writable preview.
// Keep error identifiers independent of private field names and values.
function requireSafe(ok,code='replacement_shape_unverified'){
 if(!ok)throw Object.assign(new Error(code),{code,status:409});
}
const plain=v=>v!==null&&typeof v==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const own=(o,k)=>Object.hasOwn(o,k);
const integer=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const words=s=>s.split(' ');
function shape(obj,required,optional=[]){
 requireSafe(plain(obj)&&required.every(k=>own(obj,k))&&Object.keys(obj).every(k=>required.includes(k)||optional.includes(k)));
}
function flag(v){
 requireSafe(typeof v==='boolean','replacement_flag_unverified');
 return v?'sim':'nao';
}
function text(v,max){
 requireSafe(typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v),'replacement_text_unverified');
 return v;
}
function copyText(src,out,limits,aliases={}){
 for(const [k,max] of Object.entries(limits)){
  if(own(src,k)&&src[k]!==null)out[aliases[k]??k]=text(src[k],max);
 }
}
const counts=words('dormitorios suites banheiros salas garagem acomodacoes');
const flags=words('mobiliado destaqueInicial destaquesSuperDestaqueInicial exibirImovel disponibilizarExportacao exibirCorretor emCondominio exclusividade autorizacao averbada escriturada aceitaFinanciamento comPlaca permuta dispararPeriodico');
const ids=words('codigoProprietario codigoCorretor codigoUsuarioAdicional codigoCondominio');
const contacts=words('proprietario corretor usuarioAdicional');
const amounts=words('valorEsperado valorIPTU valorCondominio valorTaxas valorMetro valorSeguroIncendio');
const texts={referenciaImovel:50,pavimento:50,nomeCondominio:150,descricaoImovel:3000,pontosFortesImovel:1500,
 outrasInformacoesImovel:1500,tarjaImagemImovel:40,origemCaptacao:60,video:120,videoOutraPlataforma:350,
 tourVirtual:200,seoURL:70,seoTitulo:60,seoDescricao:160};
const privateTexts={localChave:200,scriptsPersonalizados:1500,observacoesImovel:1500,valorObservacoes:200};
const detailKeys=[...counts,...flags,...ids,...amounts,...Object.keys(texts),...Object.keys(privateTexts),
 ...words('codigoCadastradoPor notaQualidade origemIntegracao tags'),
 ...words('codigoImovel finalidadeImovel codigoTipoImovel anoConstrucao exibirEnderecoSite disponibilidade revisaoData empreendimento endereco area caracteristicas imagens portais portaisPersonalizados camposAdicionais permissoes')];
const optionalKeys=[...contacts,
 ...words('tituloBreveImovel linkSiteImovel cadastradoEm atualizadoEm dataInserido tipoImovel numeroAndar codigoBairro')];
const areaKeys=words('privativa total terreno construida terrenoFrente terrenoFundo terrenoDireita terrenoEsquerda');
const areaFields=['Privativa','Total','Terreno','Construida'];
const editable=[...counts,...words('valorImovel valorIPTU valorCondominio descricaoImovel pontosFortesImovel seoTitulo seoDescricao mobiliado permuta aceitaFinanciamento emCondominio'),
 ...areaFields.flatMap(s=>['area'+s,'tipoArea'+s])];

function mapArea(area,out){
 shape(area,areaKeys);
 for(const k of areaKeys){
  const part=area[k];
  shape(part,['valor','tipo','codigoTipo']);
  if(part.valor===null&&part.codigoTipo===null&&part.tipo===null)continue;
  const length=k.startsWith('terreno')&&k!=='terreno';
  const suffix=k[0].toUpperCase()+k.slice(1);
  let n=part.valor;
  if(typeof n==='string'){
   requireSafe(/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(n),'replacement_area_unverified');
   n=Number(n.replaceAll('.','').replace(',','.'));
  }
  requireSafe(Number.isFinite(n)&&n>=0&&n<=1e9&&typeof part.tipo==='string'&&
   (length?[3,4,5,6,7,8,9,11,12].includes(part.codigoTipo):integer(part.codigoTipo,1,9)),'replacement_area_unverified');
  out[length?k:'area'+suffix]=n;
  out[length?'tipo'+suffix:'tipoArea'+suffix]=part.codigoTipo;
 }
}
const addressLimits={cidade:200,estado:2,logradouro:200,bairro:200,complemento:150,cep:10,zona:100,regiao:100,pontoReferencia:200};
function mapAddress(p,out){
 const a=p.endereco;
 shape(a,[...Object.keys(addressLimits),...words('numero mapa latitude longitude')],['codigoBairro']);
 copyText(a,out,addressLimits);
 requireSafe(out.cidade?.trim()&&/^[A-Z]{2}$/.test(out.estado??''),'replacement_address_unverified');
 if(a.numero!==null){
  requireSafe(integer(a.numero)||typeof a.numero==='string','replacement_address_unverified');
  out.numero=text(String(a.numero),15);
 }
 const id=p.codigoBairro??a.codigoBairro;
 if(id!=null&&id!==0){
  requireSafe(integer(id,1)&&[p.codigoBairro,a.codigoBairro].every(v=>v==null||v===id),'replacement_address_unverified');
  out.codigoBairro=id;
 }
 out.mapa=flag(a.mapa);
 if(a.latitude!==null||a.longitude!==null){
  for(const [k,limit] of [['latitude',90],['longitude',180]]){
   const v=a[k];
   requireSafe((Number.isFinite(v)||typeof v==='string'&&/^-?\d+(?:\.\d+)?$/.test(v))&&Math.abs(Number(v))<=limit,'replacement_address_unverified');
   out[k]=v;
  }
 }
 const vis=p.exibirEnderecoSite;
 shape(vis,['status','site','portais']);
 if(typeof vis.status==='boolean'){
  requireSafe([vis.site,vis.portais].every(v=>Array.isArray(v)&&!v.length),'replacement_privacy_unverified');
  out.exibirEnderecoSite=flag(vis.status);
 }else{
  requireSafe(typeof vis.status==='string'&&vis.status.toLowerCase()==='personalizado','replacement_privacy_unverified');
  out.exibirEnderecoSite='personalizado';
  const keys=words('cep logradouro numero complemento zona regiao pontoReferencia nomeCondominio');
  for(const [src,dst] of [['site','exibirEnderecoSitePersonalizado'],['portais','exibirEnderecoPortalPersonalizado']]){
   shape(vis[src],keys);
   requireSafe(keys.every(k=>typeof vis[src][k]==='boolean'),'replacement_privacy_unverified');
   out[dst]={...vis[src]};
  }
 }
}
function mapDevelopment(e,out){
 shape(e,words('tratarComoEmpreendimento unidade nome descricao tipo estagio codigoEstagio inicioPrevisao previsaoEntrega numeroTorre torreUnica'));
 requireSafe(e.tipo===null,'replacement_development_unverified');
 out.tratarEmpreendimento=flag(e.tratarComoEmpreendimento);
 out.torreUnica=flag(e.torreUnica);
 copyText(e,out,{unidade:20,nome:255,descricao:255,inicioPrevisao:150,previsaoEntrega:150},
  {nome:'nomeEmpreendimento',descricao:'descricaoEmpreendimento',inicioPrevisao:'inicioPrevisaoEmpreendimento',previsaoEntrega:'entregaPrevisaoEmpreendimento'});
 if(e.numeroTorre!==null){
  requireSafe(integer(e.numeroTorre),'replacement_development_unverified');
  out.numeroTorre=e.numeroTorre;
 }
 if(e.codigoEstagio!==null||e.estagio!==null){
  requireSafe(integer(e.codigoEstagio,1,11),'replacement_development_unverified');
  out.estagioEmpreendimento=e.codigoEstagio;
 }
}

function basePayload(p){
 shape(p,detailKeys,optionalKeys);
 requireSafe(integer(p.codigoImovel,1)&&p.permissoes?.permissaoEditar===true,'replacement_identity_unverified');
 requireSafe([p.imagens,p.caracteristicas,p.portaisPersonalizados].every(Array.isArray));
 // Omitted caracteristicas and portaisPersonalizados retain existing links by contract.
 // Standard links are tiered on GET. Never infer POST tags from these labels.
 requireSafe(plain(p.portais)&&Object.keys(p.portais).length>0&&Object.values(p.portais).every(v=>v===null),'replacement_portal_links_unverified');
 requireSafe([p.camposAdicionais,p.tags].every(v=>Array.isArray(v)&&!v.length)&&p.origemIntegracao===null,'replacement_custom_fields_unverified');
 requireSafe(integer(p.codigoCadastradoPor)&&Number.isFinite(p.notaQualidade),'replacement_metadata_unverified');
 const out={portais:[]};
 const purpose=text(p.finalidadeImovel,20).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 requireSafe(['venda','locacao','temporada'].includes(purpose)&&integer(p.codigoTipoImovel,1),'replacement_identity_unverified');
 out.finalidadeImovel=purpose;
 out.codigoTipoImovel=p.codigoTipoImovel;
 // Detail uses plural labels, while the replacement contract uses singular keys.
 copyText(p,out,{...texts,...privateTexts},{tarjaImagemImovel:'tarjaImagem',observacoesImovel:'observacaoImovel',valorObservacoes:'valorObservacao'});
 requireSafe(out.referenciaImovel?.trim(),'replacement_identity_unverified');
 for(const key of ids){
  const n=p[key];
  if(n===null||n===0)continue;
  requireSafe(integer(n,1),'replacement_assignment_unverified');
  out[key]=n;
 }
 for(const k of contacts){
  const v=p[k];
  if(v==null||Array.isArray(v)&&!v.length)continue;
  const key='codigo'+k[0].toUpperCase()+k.slice(1);
  requireSafe(plain(v)&&out[key]!==undefined&&(!own(v,key)||v[key]===out[key]),'replacement_assignment_unverified');
 }
 for(const key of flags)out[key]=flag(p[key]);
 const state=p.disponibilidade;
 requireSafe(p.exibirImovel?(state===null||state===0):integer(state,1,6),'replacement_availability_unverified');
 out.disponibilidade=state??0;
 for(const key of [...counts,'numeroAndar']){
  if(key==='numeroAndar'&&p[key]==null)continue;
  requireSafe(integer(p[key]),'replacement_count_unverified');
  out[key]=p[key];
 }
 for(const key of amounts){
  const n=p[key];
  requireSafe(key==='valorSeguroIncendio'?Number.isFinite(n)&&n>=0&&n<=9999999.99&&Number(n.toFixed(2))===n:
   key==='valorMetro'?Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER:integer(n),'replacement_amount_unverified');
  out[key==='valorEsperado'?'valorImovel':key]=n;
 }
 if(p.anoConstrucao!==null){
  requireSafe((integer(p.anoConstrucao)||typeof p.anoConstrucao==='string')&&/^\d{4}$/.test(p.anoConstrucao),'replacement_year_unverified');
  out.anoConstrucao=String(p.anoConstrucao);
 }
 if(p.revisaoData!==null){
  const date=text(p.revisaoData,10);
  requireSafe(/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date,'replacement_date_unverified');
  out.revisaoData=date;
 }
 mapArea(p.area,out);
 mapAddress(p,out);
 mapDevelopment(p.empreendimento,out);
 return out;
}

// The caller validates individual edits (including screening public text) before mapping.
// Limit which fields can override the preserved snapshot even if called independently.
export function mapReplacement(record,fields){
 shape(fields,[],editable);
 for(const s of areaFields)requireSafe(own(fields,'area'+s)===own(fields,'tipoArea'+s),'replacement_area_unverified');
 requireSafe(Object.values(fields).every(v=>typeof v==='string'||Number.isFinite(v)),'replacement_edit_unverified');
 return {...basePayload(record),...fields};
}
export function verifyReplacement(before,fields,after){
 try{
  const expected=mapReplacement(before,fields);
  if(!isDeepStrictEqual(expected,basePayload(after)))return false;
  const protectedFields=[...contacts,...ids,...words('codigoImovel codigoCadastradoPor origemIntegracao tags imagens caracteristicas portais portaisPersonalizados camposAdicionais permissoes linkSiteImovel cadastradoEm dataInserido endereco exibirEnderecoSite empreendimento')];
  return protectedFields.every(key=>isDeepStrictEqual(before[key],after[key]));
 }catch{return false;}
}
