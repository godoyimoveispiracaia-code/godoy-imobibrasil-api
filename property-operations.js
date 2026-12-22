import { createHash, createHmac, randomBytes, createCipheriv, timingSafeEqual } from 'node:crypto';
import { open, stat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { extractToken } from './probe.js';

const BASE='https://api1.imobibrasil.app/v1/app/';
const GODoy='godoyimoveispiracaia.com.br';
const ANCHOR='imovel/lista?page=1&per_page=1&referenciaImovel=369041';
const LIMIT=1024*1024;
const ID=v=>Number.isSafeInteger(v)&&v>0;
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const plain=v=>obj(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const fail=(code,status=400)=>Object.assign(new Error(code),{code,status});
const own=(o,k)=>Object.hasOwn(o??{},k);
function canonical(v){
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 return JSON.stringify(v);
}
const digest=v=>createHash('sha256').update(canonical(v)).digest('hex');
const safeEq=(a,b)=>typeof a==='string'&&typeof b==='string'&&/^[0-9a-f]{64}$/.test(a)&&/^[0-9a-f]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function checkKeys(data, keys){
 if(!plain(data)||Object.keys(data).some(k=>!keys.includes(k)))throw fail('invalid_fields');
}
function str(v,min,max){return typeof v==='string'&&v.trim().length>=min&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v);}
const fieldRules={
 finalidadeImovel:v=>['venda','locacao','temporada'].includes(v),
 codigoTipoImovel:ID,
 referenciaImovel:v=>str(v,1,50)&&/^[\w .-]+$/u.test(v),
 cidade:v=>str(v,1,200), estado:v=>v==='SP',
 codigoBairro:ID, codigoCondominio:ID,
 // Public descriptions only. Do not accept private notes, contact fields, exact addresses or scripts.
 descricaoImovel:v=>str(v,1,3000)&&!/[<>]/.test(v),
 pontosFortesImovel:v=>str(v,1,1500)&&!/[<>]/.test(v),
 seoTitulo:v=>str(v,1,60)&&!/[<>]/.test(v),
 seoDescricao:v=>str(v,1,155)&&!/[<>]/.test(v),
 valorImovel:v=>Number.isSafeInteger(v)&&v>0&&v<=1000000000,
 valorIPTU:v=>Number.isSafeInteger(v)&&v>=0,
 valorCondominio:v=>Number.isSafeInteger(v)&&v>=0,
 ...Object.fromEntries(['areaPrivativa','areaTotal','areaTerreno','areaConstruida'].map(k=>[k,v=>Number.isFinite(v)&&v>=0&&v<=1e9])),
 ...Object.fromEntries(['tipoAreaPrivativa','tipoAreaTotal','tipoAreaTerreno','tipoAreaConstruida'].map(k=>[k,v=>Number.isInteger(v)&&v>=1&&v<=9])),
 ...Object.fromEntries(['dormitorios','suites','banheiros','salas','garagem','acomodacoes'].map(k=>[k,v=>Number.isInteger(v)&&v>=0&&v<=100])),
 ...Object.fromEntries(['mobiliado','permuta','aceitaFinanciamento','emCondominio'].map(k=>[k,v=>['sim','nao'].includes(v)])),
 caracteristicas:v=>Array.isArray(v)&&v.length<=200&&v.every(ID)&&new Set(v).size===v.length
};
function validateFields(fields,required=[]){
 checkKeys(fields,Object.keys(fieldRules));
 for(const [k,v] of Object.entries(fields))if(!fieldRules[k](v))throw fail('invalid_property_field');
 for(const k of required)if(!own(fields,k))throw fail('missing_required_field');
 // Do not accept unit ambiguity.
 for(const suffix of ['Privativa','Total','Terreno','Construida']) {
  if(own(fields,'area'+suffix)!==own(fields,'tipoArea'+suffix))throw fail('area_requires_unit');
 }
 // Obvious contact data is not allowed in public text; operator must review all text.
 for(const k of ['descricaoImovel','pontosFortesImovel','seoTitulo','seoDescricao'])if(fields[k]&&/(?:[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|(?:\+?55\s*)?\(?\d{2}\)?\s*\d{4,5}[-\s]\d{4})/i.test(fields[k]))throw fail('potential_private_contact');
}
export function prepareCreate(fields){
 validateFields(fields,['referenciaImovel','finalidadeImovel','codigoTipoImovel','cidade','estado','valorImovel','descricaoImovel']);
 // Never publish a new record, export, feature, display precise address or start marketing from this operation.
 return {...fields,exibirImovel:'nao',disponibilidade:1,disponibilizarExportacao:'nao',exibirEnderecoSite:'nao',mapa:'nao',
  destaqueInicial:'nao',destaquesSuperDestaqueInicial:'nao',dispararPeriodico:'nao',exibirCorretor:'nao',portais:[],portaisPersonalizados:[]};
}
export function validateStatus(fields){
 checkKeys(fields,['exibirImovel','disponibilidade']);
 if(!['sim','nao'].includes(fields.exibirImovel)||!Number.isInteger(fields.disponibilidade)||
  (fields.exibirImovel==='sim'?fields.disponibilidade!==0:fields.disponibilidade<1||fields.disponibilidade>6))throw fail('invalid_status');
 return {...fields};
}
function tenant(login){
 const site=login?.resultSet?.user?.site;
 if(typeof site!=='string')return false;
 try{let u=new URL(/^https?:\/\//i.test(site)?site:'https://'+site);return !u.username&&!u.password&&['https:','http:'].includes(u.protocol)&&u.hostname.toLowerCase().replace(/^www\./,'')===GODoy;}catch{return false;}
}
async function boundedJSON(response){
 if(!response.headers.get('content-type')?.toLowerCase().includes('application/json')){await response.body?.cancel();throw fail('upstream_invalid_json',502);}
 const reader=response.body.getReader(), chunks=[];let n=0;
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>LIMIT){await reader.cancel();throw fail('upstream_response_too_large',502);}chunks.push(value);}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail('upstream_invalid_json',502);}
}
export function createPropertyClient({env=process.env,fetcher=fetch,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 let next=0, blocked=false, token=null, expires=0;
 // All calls through hard-coded paths below. No arbitrary URL/host, redirects or token output.
 async function call(route,method='GET',body){
  if(blocked)throw fail('upstream_access_blocked',503);
  if(next-now()>30000)throw fail('upstream_cooldown',429);
  await sleep(Math.max(0,next-now()));next=now()+6100;
  const headers={Accept:'application/json'};if(route!=='account/login')headers['X-Authorization']='Bearer '+token;
  if(body!==undefined)headers['Content-Type']='application/json';
  let response;
  try{response=await fetcher(BASE+route,{method,headers,redirect:'error',signal:AbortSignal.timeout(15000),...(body===undefined?{}:{body:JSON.stringify(body)})});}
  catch{throw fail('upstream_network_unknown',502);}
  if([401,403].includes(response.status)){token=null;blocked=true;}
  if(response.status===429){const h=response.headers.get('retry-after');const s=h&&/^\d+$/.test(h)?Number(h):60;next=Math.max(next,now()+Math.max(60,s)*1000);}
  if(response.headers.get('X-RateLimit-Remaining')==='0')next=Math.max(next,now()+60000);
  if(!response.ok){await response.body?.cancel();throw fail('upstream_http_'+response.status,response.status===429?429:502);}
  const data=await boundedJSON(response);
  if(data?.status!==true)throw fail('upstream_rejected',502);
  return data;
 }
 async function connect(){
  if(token&&now()<expires)return;
  if(!env.IMOBIBRASIL_USERNAME||!env.IMOBIBRASIL_PASSWORD)throw fail('credentials_not_configured',503);
  const login=await call('account/login','POST',{login:env.IMOBIBRASIL_USERNAME,password:env.IMOBIBRASIL_PASSWORD,manterLogin:true,origin:'API'});
  const candidate=extractToken(login);
  if(typeof candidate!=='string'||!candidate||candidate.length>16384||/[\r\n]/.test(candidate)||!tenant(login)){blocked=true;throw fail('tenant_identity_unverified',503);}
  token=candidate;
  try{
   await call('account/perfil');
   const r=await call(ANCHOR);
   if(!list(r).some(p=>Number(p.codigoImovel)===4306887&&String(p.referenciaImovel)==='369041')){blocked=true;throw fail('tenant_anchor_unverified',503);}
   // Fresh authentication per session, short local validity even if upstream gives longer token.
   expires=now()+15*60*1000;
  }catch(e){token=null;throw e;}
 }
 function list(r){const d=r?.resultSet?.data;if(!Array.isArray(d))throw fail('unexpected_list_shape',502);return d;}
 async function search(ref){await connect();if(!fieldRules.referenciaImovel(ref))throw fail('invalid_reference');const r=await call('imovel/lista?page=1&per_page=100&referenciaImovel='+encodeURIComponent(ref));const rows=list(r);if(!Number.isSafeInteger(Number(r.resultSet.total_pages))||Number(r.resultSet.total_pages)<0||Number(r.resultSet.total_pages)>1||!Number.isSafeInteger(Number(r.resultSet.total_items))||Number(r.resultSet.total_items)!==rows.length||rows.length>100)throw fail('reference_search_not_exhaustive',409);return rows.filter(p=>String(p.referenciaImovel)===ref);}
 async function detail(id){if(!ID(id))throw fail('invalid_property_id');await connect();const r=await call('imovel/dados/'+id+'?html=true');const p=r.resultSet;if(!plain(p)||Number(p.codigoImovel)!==id)throw fail('property_identity_unverified',502);return p;}
 async function permission(){await connect();return (await call('account/permissao')).resultSet;}
 async function portalInventory(){
  await connect();
  const standard=(await call('portais/cliente/lista')).resultSet;
  const custom=(await call('portais/personalizados/lista')).resultSet;
  if(!plain(standard)||!Array.isArray(custom))throw fail('unexpected_portal_shape',502);
  const known=['canalpro','imovelweb','123i','olx','chavesnamao','spimovel','casamineira','dreamcasa','olhomagico','oruloexclusividades','lopes','buskaza','attria','softcom','crecisp'];
  return {enabledStandard:known.filter(k=>own(standard,k)),customActiveCount:custom.length,unknownStandardCount:Object.keys(standard).filter(k=>!known.includes(k)).length,includesAllPossiblePortals:false};
 }
 async function create(payload){await connect();return (await call('imovel/inserir','POST',payload)).resultSet;}
 async function status(id,payload){if(!ID(id))throw fail('invalid_property_id');await connect();return (await call('imovel/alterar/'+id+'/status','POST',validateStatus(payload))).resultSet;}
 async function photos(id){if(!ID(id))throw fail('invalid_property_id');await connect();return (await call('imovel/'+id+'/imagem/lista')).resultSet;}
 async function cover(id,image){if(!ID(id)||!ID(image))throw fail('invalid_id');await connect();return (await call('imovel/'+id+'/imagem/destacar/'+image,'POST')).resultSet;}
 return {connect,search,detail,permission,portalInventory,create,status,photos,cover};
}
const publicSummary=p=>({codigoImovel:Number(p.codigoImovel),referenciaImovel:String(p.referenciaImovel??''),tituloBreveImovel:typeof p.tituloBreveImovel==='string'?p.tituloBreveImovel.slice(0,300):undefined,
 valorEsperado:Number.isFinite(p.valorEsperado)?p.valorEsperado:undefined,exibirImovel:typeof p.exibirImovel==='boolean'?p.exibirImovel:undefined,
 permissaoEditar:p.permissoes?.permissaoEditar===true});
const areaParts={Privativa:'privativa',Total:'total',Terreno:'terreno',Construida:'construida'};
function currentField(p,k){
 if(k==='valorImovel')return p.valorEsperado;
 if(['cidade','estado'].includes(k))return p.endereco?.[k]??p[k];
 if(k==='codigoBairro')return p.codigoBairro??p.endereco?.codigoBairro;
 for(const [suffix,part] of Object.entries(areaParts)){
  if(k==='area'+suffix){
   const v=p.area?.[part]?.valor;
   if(v===null)return null;
   if(typeof v==='string'&&/^-?\d+(?:\.\d{3})*(?:,\d+)?$/.test(v))return Number(v.replace(/\./g,'').replace(',','.'));
   return typeof v==='number'?v:undefined;
  }
  if(k==='tipoArea'+suffix)return p.area?.[part]?.codigoTipo;
 }
 if(k==='caracteristicas')return Array.isArray(p.caracteristicas)?p.caracteristicas.map(v=>v.codigoCaracteristica):undefined;
 if(['mobiliado','permuta','aceitaFinanciamento','emCondominio'].includes(k)&&typeof p[k]==='boolean')return p[k]?'sim':'nao';
 return p[k];
}
function safePublicValue(v){
 if(typeof v!=='string')return v===undefined?null:v;
 // Text in ficha can contain historic private contacts. Do not return it in logs;
 // the authenticated preview masks obvious contact patterns before showing it.
 return v.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[contato omitido]')
 .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g,'[documento omitido]')
 .replace(/(?:\+?55\s*)?\(?\d{2}\)?\s*\d{4,5}[-\s]\d{4}/g,'[contato omitido]');
}
export function previewChanges(p,changes){
 return Object.entries(changes).map(([field,after])=>({field,before:field==='caracteristicas'?null:safePublicValue(currentField(p,field)),beforeKnown:currentField(p,field)!==undefined,after:safePublicValue(after)}));
}
function photoList(x){
 if(Array.isArray(x))return x;
 if(Array.isArray(x?.data))return x.data;
 throw fail('unexpected_photo_shape',502);
}
function seal(data,key){
 const iv=randomBytes(12),derived=createHmac('sha256',key).update('godoy-property-journal-v1').digest();
 const cipher=createCipheriv('aes-256-gcm',derived,iv), enc=Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final()]);
 return [iv,cipher.getAuthTag(),enc].map(b=>b.toString('base64url')).join('.');
}
async function writeJournal(dir,name,data,key){
 if(!path.isAbsolute(dir)||!/^[-\w]+$/.test(name))throw fail('durable_journal_required',503);
 const st=await stat(dir);if(!st.isDirectory()||await realpath(dir)!==dir)throw fail('durable_journal_required',503);
 const f=await open(path.join(dir,name+'.enc'),'wx',0o600);
 try{await f.writeFile(seal(data,key));await f.sync();}finally{await f.close();}
 const d=await open(dir,'r');try{await d.sync();}finally{await d.close();}
}
export function createPropertyOperations({env=process.env,client=createPropertyClient({env}),now=Date.now,journal=writeJournal}={}){
 const plans=new Map();let busy=false;
 const enabled=()=>env.GODOY_PROPERTIES_ENABLED==='true'&&env.IMOBIBRASIL_ENABLED!=='true'&&env.IMOBIBRASIL_READ_PROBE!=='true'&&env.IMOBIBRASIL_BUILD_PROBE!=='true';
 const writeEnabled=()=>enabled()&&env.GODOY_PROPERTY_WRITES==='true'&&!!env.GODOY_JOURNAL_DIR&&env.ADMIN_API_KEY?.length>=32;
 const prune=()=>{for(const [id,p] of plans)if(p.expires<=now())plans.delete(id);};
 async function exclusive(fn){if(busy)throw fail('operation_busy',429);busy=true;try{return await fn();}finally{busy=false;}}
 const checkReady=()=>{if(!enabled())throw fail('property_operations_disabled',503);};
 async function preview(body){
  checkReady();checkKeys(body,['operation','id','reference','fields','imageId']);
  const op=body.operation;let snapshot=null,payload,summary,ref;
  if(op==='create'){
   payload=prepareCreate(body.fields);ref=payload.referenciaImovel;
   if((await client.search(ref)).length!==0)throw fail('duplicate_reference',409);
   summary={operation:op,reference:ref,fields:payload,willPublish:false};
  }else if(['status','cover','update'].includes(op)){
   if(!ID(body.id)||!fieldRules.referenciaImovel(body.reference))throw fail('invalid_property_identity');
   snapshot=await client.detail(body.id);ref=body.reference;
   if(String(snapshot.referenciaImovel)!==ref)throw fail('property_reference_mismatch',409);
   if(snapshot.permissoes?.permissaoEditar!==true)throw fail('editing_permission_not_confirmed',403);
   if(op==='status'){
    payload=validateStatus(body.fields);
    summary={operation:op,id:body.id,reference:ref,changes:payload};
   }else if(op==='cover'){
    if(!ID(body.imageId))throw fail('invalid_image_id');
    const photos=photoList(await client.photos(body.id));
    if(!photos.some(p=>Number(p.codigoImagem)===body.imageId&&p.processamento===true))throw fail('photo_not_ready_or_not_owned',409);
    payload={imageId:body.imageId};snapshot={property:snapshot,photos};summary={operation:op,id:body.id,reference:ref,changes:payload};
   }else{
    // Full replacement contract is documented, but the nested response -> complete
    // insert mapping must be verified with the tenant before ANY write. Preview only.
    validateFields(body.fields);
    if(Object.keys(body.fields).length===0)throw fail('no_changes');
    return {operation:op,id:body.id,reference:ref,changes:previewChanges(snapshot,body.fields),writeAvailable:false,
     reason:'full_replacement_mapping_requires_validation',snapshotHash:digest(snapshot)};
   }
  }else throw fail('unsupported_operation');
  prune();if(plans.size>=20)throw fail('too_many_pending_previews',429);
  const planId=randomBytes(24).toString('hex'),expires=now()+10*60*1000;
  const plan={op,id:body.id,ref,payload,snapshotHash:snapshot===null?null:digest(snapshot),expires};
  const fingerprint=digest(plan);
  plans.set(planId,{...plan,fingerprint});
  return {planId,fingerprint,expiresAt:new Date(expires).toISOString(),writeAvailable:writeEnabled(),summary,
   requiresExplicitApproval:true,requiresDurableEncryptedJournal:true};
 }
 async function apply(body){
  checkReady();if(!writeEnabled())throw fail('writes_disabled_or_no_durable_journal',503);
  checkKeys(body,['planId','fingerprint','confirm']);
  if(body.confirm!=='APROVO A OPERACAO'||typeof body.planId!=='string'||!/^\w{48}$/.test(body.planId))throw fail('explicit_approval_required');
  prune();const p=plans.get(body.planId);
  if(!p||!safeEq(body.fingerprint,p.fingerprint))throw fail('approval_not_found_or_expired',409);
  // Consume before any attempt. Never automatically retry ambiguous upstream writes.
  plans.delete(body.planId);let current=null;
  if(p.op==='create'){
   if((await client.search(p.ref)).length!==0)throw fail('duplicate_reference',409);
  }else{
   current=await client.detail(p.id);
   if(current.permissoes?.permissaoEditar!==true||String(current.referenciaImovel)!==p.ref)throw fail('identity_or_permission_changed',409);
   if(p.op==='cover')current={property:current,photos:photoList(await client.photos(p.id))};
   if(digest(current)!==p.snapshotHash)throw fail('property_changed_since_preview',409);
  }
  const journalData={phase:'before',plan:p,original:current};
  await journal(env.GODOY_JOURNAL_DIR,body.planId+'-before',journalData,env.ADMIN_API_KEY);
  let outcome,verified=false,id=p.id;
  try{
   if(p.op==='create'){
    const result=await client.create(p.payload);id=Number(result?.codigoImovel);
    if(!ID(id))throw fail('write_result_unknown',502);
    const record=await client.detail(id);
    verified=String(record.referenciaImovel)===p.ref&&record.exibirImovel===false
      &&record.disponibilizarExportacao===false&&record.destaqueInicial===false
      &&Object.entries(p.payload).filter(([k])=>own(fieldRules,k)&&k!=='caracteristicas').every(([k,v])=>canonical(currentField(record,k))===canonical(v))
      &&(p.payload.caracteristicas===undefined||canonical(currentField(record,'caracteristicas')?.slice().sort())===canonical(p.payload.caracteristicas.slice().sort()));
   }else if(p.op==='status'){
    await client.status(id,p.payload);
    const record=await client.detail(id);
    verified=String(record.referenciaImovel)===p.ref&&record.exibirImovel===(p.payload.exibirImovel==='sim')&&Number(record.disponibilidade)===p.payload.disponibilidade;
   }else if(p.op==='cover'){
    await client.cover(id,p.payload.imageId);
    const list=photoList(await client.photos(id));verified=list.filter(x=>x.destaque===true).length===1&&list.some(x=>Number(x.codigoImagem)===p.payload.imageId&&x.destaque===true);
   }
   outcome={operation:p.op,id,reference:p.ref,verified,requiresManualReview:!verified};
  }catch{outcome={operation:p.op,id:ID(id)?id:null,reference:p.ref,verified:false,requiresManualReview:true,reason:'write_outcome_unknown_do_not_retry'};}
  // If final journal cannot be saved, never report success.
  try{await journal(env.GODOY_JOURNAL_DIR,body.planId+'-after',{phase:'after',outcome},env.ADMIN_API_KEY);}
  catch{throw fail('journal_outcome_not_saved_do_not_retry',503);}
  return outcome;
 }
 async function dispatch(route,body){
  if(route==='capabilities')return {enabled:enabled(),writesEnabled:writeEnabled(),automaticSync:false,detailRead:true,portalInventory:true,createDraft:true,status:true,cover:true,fullEdit:'preview_only',deletion:false,requiresDurableEncryptedJournal:true};
  checkReady();
  return exclusive(async()=>{
   if(route==='search'){checkKeys(body,['reference']);return {properties:(await client.search(body.reference)).map(publicSummary)};}
   if(route==='inspect'){checkKeys(body,['id','reference']);const p=await client.detail(body.id);if(String(p.referenciaImovel)!==body.reference)throw fail('property_reference_mismatch',409);return {property:publicSummary(p),snapshotHash:digest(p)};}
   if(route==='portals'){checkKeys(body,[]);return client.portalInventory();}
   if(route==='permissions'){checkKeys(body,[]);const raw=await client.permission();return {readAccepted:true,hasPermissionObject:obj(raw)};}
   if(route==='preview')return preview(body);
   if(route==='apply')return apply(body);
   throw fail('unknown_operation',404);
  });
 }
 return {dispatch};
}
export async function readInput(req){
 if(!String(req.headers['content-type']??'').toLowerCase().startsWith('application/json'))throw fail('json_required',415);
 const chunks=[];let n=0;for await(const b of req){n+=b.length;if(n>65536){throw fail('body_too_large',413);}chunks.push(b);}
 try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!plain(value))throw Error();return value;}catch{throw fail('invalid_json');}
}
