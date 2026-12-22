import { proofFor, openBackup } from './backup-browser.js';

const $ = id => document.getElementById(id);
const phrase = 'APROVO A OPERACAO';
const actions = { create:'Cadastrar imóvel oculto', update:'Editar dados', status:'Alterar visibilidade e situação',
  cover:'Escolher capa', order:'Reordenar fotos', upload:'Enviar foto' };
const statuses = ['Ativo', 'Inativo disponível', 'Alugado', 'Vendido', 'Reservado', 'Desistência', 'Outros'];
const units = ['m²', 'km²', 'hectares'];
const labels = {
  referenciaImovel:'Referência', finalidadeImovel:'Finalidade', codigoTipoImovel:'Código do tipo no CRM',
  cidade:'Cidade', estado:'UF', codigoBairro:'Código do bairro', codigoCondominio:'Código do condomínio',
  valorImovel:'Preço', valorIPTU:'IPTU', valorCondominio:'Condomínio',
  descricaoImovel:'Descrição pública', pontosFortesImovel:'Pontos fortes', seoTitulo:'Título para busca', seoDescricao:'Descrição para busca',
  dormitorios:'Dormitórios', suites:'Suítes', banheiros:'Banheiros', salas:'Salas', garagem:'Vagas', acomodacoes:'Acomodações',
  mobiliado:'Mobiliado', permuta:'Aceita permuta', aceitaFinanciamento:'Aceita financiamento', emCondominio:'Em condomínio',
  exibirImovel:'Exibir no site', disponibilidade:'Situação', imageId:'Código da capa', imageIds:'Nova ordem',
  previousImageIds:'Ordem atual', mime:'Formato', bytes:'Tamanho em bytes', sha256:'Identificador SHA-256'
};
const areas = { Privativa:'privativa', Construida:'construída', Terreno:'do terreno', Total:'total' };
for (const [k,v] of Object.entries(areas)) {
  labels['area'+k] = 'Área '+v;
  labels['tipoArea'+k] = 'Unidade da área '+v;
}
const messages = {
  pairing_pending:'O vínculo ainda não foi autorizado no Render ou já expirou. Confira o código antes de tentar novamente.',
  pairing_expired:'O prazo do vínculo expirou. Cancele e solicite outro código.',
  pairing_scope:'A referência ou a operação não corresponde ao vínculo autorizado.',
  pairing_invalid:'O servidor não confirmou um vínculo válido. Cancele e confira a autorização no Render.',
  pairing_logout:'A sessão local foi encerrada. Não foi possível confirmar a saída no servidor. Limpe os cookies deste site antes de compartilhar o dispositivo.',
  unauthorized:'A chave não foi aceita. Verifique a chave administrativa da integração.',
  property_operations_disabled:'A integração de imóveis está desativada no servidor.',
  duplicate_reference:'A referência já existe. Consulte o cadastro antes de continuar.',
  property_changed_since_preview:'A ficha mudou desde a prévia. Confira novamente no CRM.',
  approval_not_found_or_expired:'A prévia expirou ou já foi usada.',
  operation_busy:'Outra consulta está em andamento. Aguarde um momento.',
  verify_address_privacy_first:'Confira no CRM se o endereço e a localização no mapa estão ocultos antes de publicar.',
  too_many_pending_previews:'Há várias prévias abertas. Aguarde o vencimento antes de gerar outra.',
  invalid_reference:'Use uma referência com letras sem acentos, números, espaços, ponto, hífen ou sublinhado.',
  invalid_property_field:'Confira os limites dos campos e remova HTML ou símbolos de marcação.',
  area_requires_unit:'Preencha a área e a unidade correspondente juntas.',
  no_changes:'Preencha pelo menos um campo para revisar.',
  potential_private_contact:'Remova telefones, documentos e e-mails dos textos públicos.',
  photo_not_ready:'Há fotos em processamento. Aguarde e consulte as fotos novamente.',
  image_order_unchanged:'Mude a ordem de pelo menos uma foto.',
  invalid_image_content:'Use um JPEG ou PNG válido, sem entrelaçamento no PNG e com até 40 megapixels.',
  image_metadata_or_extension_not_allowed:'Exporte a imagem sem metadados, incluindo localização e EXIF.',
  editing_permission_not_confirmed:'O CRM não confirmou a permissão para editar este imóvel.',
  upstream_http_429:'Limite temporário de consultas. Aguarde pelo menos um minuto.',
  backup_invalid:'O arquivo não corresponde à cópia desta prévia ou não foi possível abri-lo.',
  recovery_failed:'Confira o arquivo .godoy e a chave usada para salvá-lo.',
  invalid_file:'Escolha uma imagem JPEG ou PNG com até 5 MB.',
  network:'A conexão foi interrompida ou a resposta foi inválida.',
  expired:'Esta prévia expirou. Volte para preparar uma nova.',
  https:'Abra o painel em uma conexão HTTPS segura.'
};
const currency = new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});
const formatDate = date => new Date(date).toLocaleString('pt-BR');
const error = code => Object.assign(new Error(), { code });
const safeCode = code => typeof code === 'string' && /^[a-z][a-z0-9_]{1,80}$/.test(code) ? code : 'network';
function element(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}
function button(text, fn) {
  const b = element('button',text,'secondary');
  b.type = 'button';
  b.onclick = fn;
  return b;
}
function show(id) {
  for (const section of $('surface').children) section.hidden = section.id !== id;
  window.scrollTo(0,0);
}
function notice(text = '', kind = '') {
  $('notice').className = kind;
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

let key = '', selected = null, photos = null, plan = null, proof = '', receipt = null, pending = null;
let expiryTimer;
let pairing = null, paired = null;
const photoAccess = () => !paired || ['read','cover','order','upload'].includes(paired.operation);
const validReference = value => typeof value==='string' && /^[A-Za-z0-9 ._-]{1,50}$/.test(value) && value.trim()===value && !!value;
function inScope(action, body) {
  if (!paired) return true;
  const {operation,reference} = paired;
  switch (action) {
    case 'search': case 'inspect': return operation!=='create' && body.reference===reference;
    case 'types': return operation==='create';
    case 'photos': return photoAccess() && body.reference===reference;
    case 'preview':
      return operation!=='read' && body.operation===operation &&
        (operation==='create' ? body.fields?.referenciaImovel : body.reference)===reference;
    case 'receipt': case 'apply':
      return paired.writes && operation!=='read' && !!paired.planId &&
        paired.planId===body.planId && paired.fingerprint===body.fingerprint;
    default: return false;
  }
}
async function run(label, fn) {
  if (pending) return;
  const task = new AbortController();
  pending = task;
  $('surface').inert = true;
  $('surface').setAttribute('aria-busy','true');
  notice(label,'busy');
  try {
    await fn(task.signal);
    if (pending === task && $('notice').className === 'busy') notice();
  } catch (e) {
    if (pending !== task) return;
    const code = safeCode(e?.code);
    notice(Object.hasOwn(messages,code) ? messages[code] : 'Não foi possível concluir a solicitação ('+code+').','error');
  } finally {
    if (pending === task) {
      pending = null;
      $('surface').inert = false;
      $('surface').removeAttribute('aria-busy');
    }
  }
}
function submit(id, label, handler) {
  $(id).onsubmit = e => { e.preventDefault(); run(label,handler); };
}
async function request(path, body, cookies) {
  if (!window.isSecureContext) throw error('https');
  const signal = pending.signal;
  const headers = { Accept:'application/json' };
  if (!cookies) {
    if (!key) throw error('unauthorized');
    headers.Authorization = 'Bearer '+key;
  }
  if (body!==undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch('/v2/'+path, {
    method:body===undefined ? 'GET' : 'POST', mode:'same-origin', credentials:cookies?'same-origin':'omit',
    cache:'no-store', redirect:'error', referrerPolicy:cookies?'same-origin':'no-referrer', signal, headers, body:JSON.stringify(body)
  });
  signal.throwIfAborted();
  if (cookies && res.status===401) throw error('pairing_pending');
  const data = await res.json();
  signal.throwIfAborted();
  if (!res.ok && !(path==='properties/apply' && data?.requiresManualReview===true)) throw error(safeCode(data?.error));
  return data;
}
async function api(action, body) {
  if (!inScope(action,body)) throw error('pairing_scope');
  const data = await request('properties/'+action,body,!!paired);
  if (paired && ((action==='search' && !data.properties.every(p=>p.referenciaImovel===paired.reference)) ||
      (action==='inspect' && (data.property.referenciaImovel!==paired.reference || data.property.codigoImovel!==body.id)) ||
      (action==='preview' && ((data.summary??data).reference!==paired.reference ||
        (data.summary??data).operation!==paired.operation)))) throw error('pairing_scope');
  return data;
}
function showPairing(visible) {
  $('owner').hidden = $('recover').hidden = visible;
  $('pairPending').hidden = !visible;
  $('pairCode').textContent = visible ? pairing.code : '';
  $('pairExpiry').textContent = visible ? 'Confira até '+formatDate(pairing.expires)+'.' : '';
}
$('pair').onclick = () => run('Solicitando vínculo temporário…',async () => {
  key = '';
  $('loginForm').reset();
  $('recoverForm').reset();
  $('recover').open = false;
  const {code,expiresAt} = await request('session/request',{},true);
  const expires = Date.parse(expiresAt);
  if (typeof code!=='string' || !/^[a-f0-9]{64}$/i.test(code) || typeof expiresAt!=='string' || !(expires>Date.now()))
    throw error('pairing_invalid');
  pairing = {code,expires};
  showPairing(true);
});
$('checkPair').onclick = () => run('Conferindo a autorização no Render…',async () => {
  if (!pairing || Date.now()>=pairing.expires) throw error('pairing_expired');
  const caps = await request('properties/capabilities',undefined,true);
  const {sessionReference:reference,sessionOperation:operation} = caps;
  if (caps.paired!==true || caps.enabled!==true || typeof caps.writesEnabled!=='boolean' || !validReference(reference) ||
      typeof operation!=='string' || !(operation==='read' || Object.hasOwn(actions,operation))) throw error('pairing_invalid');
  paired = {reference,operation,writes:caps.writesEnabled && operation!=='read'};
  pairing = null;
  showPairing(false);
  $('access').textContent = 'Sessão temporária';
  $('exit').hidden = false;
  tab(operation==='create');
});
async function logoutPair() {
  const res = await fetch('/v2/session/logout',{
    method:'POST', mode:'same-origin', credentials:'same-origin', cache:'no-store',
    redirect:'error', referrerPolicy:'same-origin', keepalive:true,
    headers:{Accept:'application/json','Content-Type':'application/json'},body:'{}'
  });
  if (!res.ok) throw error('pairing_logout');
}
function save(name, data, type='application/json') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
submit('loginForm','Verificando acesso ao painel…', async () => {
  if (pairing || paired) throw error('pairing_scope');
  key = $('key').value;
  $('loginForm').reset();
  try {
    const caps = await api('capabilities');
    if (caps.enabled !== true) throw error('property_operations_disabled');
    $('access').textContent = caps.writesEnabled === true ? 'Aprovação manual' : 'Consulta e prévia';
    $('exit').hidden = false;
    $('recoverForm').reset();
    $('recover').open = false;
    tab(false);
  } catch (e) { key = ''; throw e; }
});
submit('recoverForm','Abrindo cópia neste dispositivo…', async signal => {
  const file = $('recoverFile').files[0], pass = $('recoverKey').value;
  $('recoverForm').reset();
  try {
    if (!file || file.size > 4_500_000) throw error('recovery_failed');
    const { proof: ignoredProof, ...original } = await openBackup(await file.text(), pass);
    signal.throwIfAborted();
    save('godoy-privado.json',JSON.stringify(original,null,2));
    notice('Download solicitado. Proteja o JSON, que contém dados sem criptografia.');
  } catch { throw error('recovery_failed'); }
});

function clearSelected() {
  selected = photos = null;
  $('fields').replaceChildren();
  $('photos').replaceChildren();
  $('identity').replaceChildren();
  $('selection').hidden = $('editor').hidden = true;
  $('mode').value = '';
}
function tab(create) {
  if (paired) create = paired.operation==='create';
  clearSelected();
  $('search').reset();
  $('results').replaceChildren();
  $('lookup').hidden = create;
  $('scope').hidden = !paired;
  $('scope').textContent = paired ? 'Ref. '+paired.reference+' · '+(actions[paired.operation]||'Somente consulta')+
    (paired.operation!=='read' && !paired.writes ? ' · Somente prévia' : '') : '';
  $('ref').readOnly = !!paired;
  if (paired) $('ref').value = paired.reference;
  $('findTab').hidden = !!paired && create;
  $('createTab').hidden = !!paired && !create;
  $('loadPhotos').hidden = !photoAccess();
  $('ownerBackup').hidden = !!paired;
  $('pairBackup').hidden = !paired;
  for (const opt of $('mode').children) {
    opt.hidden = opt.disabled = !!paired && !!opt.value && opt.value!==paired.operation;
  }
  $('findTab').setAttribute('aria-pressed',String(!create));
  $('createTab').setAttribute('aria-pressed',String(create));
  if (create) editFields(true);
  show('workspace');
  notice();
}
$('findTab').onclick = () => tab(false);
$('createTab').onclick = () => tab(true);
$('ref').oninput = () => { clearSelected(); $('results').replaceChildren(); };
function caption(p) {
  const name = p.tituloBreveImovel || 'Imóvel';
  const price = Number.isFinite(p.valorEsperado) ? currency.format(p.valorEsperado) : 'Preço não informado';
  const status = p.exibirImovel === true ? 'Visível' : p.exibirImovel === false ? 'Oculto' : 'Visibilidade a confirmar';
  const box = element('div');
  box.append(element('h3',name),element('p','Ref. '+p.referenciaImovel+' · ID '+p.codigoImovel+' · '+status),element('strong',price));
  return box;
}
submit('search','Consultando a ImobiBrasil. Pode levar alguns segundos…',async () => {
  clearSelected();
  $('results').replaceChildren();
  const reference = $('ref').value.trim();
  const {properties} = await api('search',{reference});
  if (!properties.length) return notice('Nenhum imóvel com essa referência exata.');
  for (const p of properties) {
    const row = element('div',undefined,'result');
    const identity = {id:p.codigoImovel,reference};
    row.append(caption(p),button('Conferir ficha',() => run('Conferindo ficha e permissões…',async () => {
      clearSelected();
      const {property} = await api('inspect',identity);
      selected = identity;
      $('results').replaceChildren();
      $('identity').append(caption(property));
      $('actionLabel').hidden = property.permissaoEditar !== true || paired?.operation==='read';
      if ($('actionLabel').hidden) $('identity').append(element('p','Esta ficha está disponível somente para consulta.'));
      $('selection').hidden = false;
    })));
    $('results').append(row);
  }
});
function field(parent, name, type, opts = {}) {
  const label = element('label', (opts.label || labels[name]) + (opts.required ? ' *' : ''));
  const input = element(type === 'select' || type === 'textarea' ? type : 'input');
  if (input.tagName === 'INPUT') input.type = type;
  if (type === 'select') {
    input.add(new Option(opts.blank || 'Selecione…',''));
    for (const [id,title] of opts.values) input.add(new Option(title,id));
  }
  if (type === 'number') {
    input.min = opts.min ?? 0;
    input.max = opts.max ?? 1_000_000_000;
    input.step = opts.step || 1;
    input.inputMode = opts.step ? 'decimal' : 'numeric';
  }
  if (opts.maxLength) input.maxLength = opts.maxLength;
  input.required = !!opts.required;
  input.name = name;
  label.append(input);
  parent.append(label);
  return input;
}
function group(title) {
  const group = element('div',undefined,'group');
  const grid = element('div',undefined,'grid');
  group.append(element('h3',title),grid);
  $('fields').append(group);
  return grid;
}
function editFields(create) {
  const root = $('fields');
  root.replaceChildren(element('h2',actions[create ? 'create' : 'update']),element('p',create ?
    'Os campos com * são obrigatórios. O cadastro começa oculto, sem exportação para portais.' :
    'Preencha apenas os campos que vão mudar. Campos em branco ficam de fora da solicitação.'));
  if (create) {
    const basics = group('Identificação');
    const reference = field(basics,'referenciaImovel','text',{required:true,maxLength:50});
    if (paired) { reference.value = paired.reference; reference.readOnly = true; }
    field(basics,'finalidadeImovel','select',{required:true,values:[['venda','Venda'],['locacao','Locação'],['temporada','Temporada']]});
    const type = field(basics,'codigoTipoImovel','number',{required:true,min:1});
    const types = button('Buscar tipos no CRM', () => run('Consultando os tipos de imóvel…',async () => {
      const {types:list} = await api('types',{});
      if (!list.length) return notice('Nenhum tipo encontrado. Informe o código do CRM.');
      types.remove();
      const select = field(basics,'','select',{label:'Escolher tipo',values:list.map(t => [t.codigoTipoImovel,t.descricaoTipoImovel+' · '+t.codigoTipoImovel])});
      select.onchange = () => { type.value = select.value; };
      type.oninput = () => { select.value = type.value; };
      select.value = type.value;
    }));
    basics.append(types);
    field(basics,'cidade','text',{required:true,maxLength:200});
    const state = field(basics,'estado','text',{required:true});
    state.value = 'SP'; state.readOnly = true;
    for (const k of ['codigoBairro','codigoCondominio']) field(basics,k,'number',{min:1});
  }
  const values = group('Valores em reais inteiros');
  for (const k of ['valorImovel','valorIPTU','valorCondominio']) field(values,k,'number',{required:create && k==='valorImovel',min:k==='valorImovel'?1:0});
  const copy = group('Texto do anúncio').parentElement;
  copy.lastElementChild.remove();
  copy.append(element('p','Não inclua endereço exato, contatos, documentos ou dados particulares.'));
  for (const [k,maxLength] of [['descricaoImovel',3000],['pontosFortesImovel',1500],['seoTitulo',60],['seoDescricao',155]])
    field(copy,k,k==='seoTitulo'?'text':'textarea',{maxLength,required:create && k==='descricaoImovel'});
  const counts = group('Ambientes');
  for (const k of ['dormitorios','suites','banheiros','salas','garagem','acomodacoes']) field(counts,k,'number',{max:100});
  const flags = group('Outras condições');
  for (const k of ['mobiliado','permuta','aceitaFinanciamento','emCondominio'])
    field(flags,k,'select',{values:[['sim','Sim'],['nao','Não']]});
  const grid = group('Medidas');
  for (const k of Object.keys(areas)) {
    const pair = element('div',undefined,'field');
    const area = field(pair,'area'+k,'number',{step:0.01});
    const unit = field(pair,'tipoArea'+k,'select',{values:Array.from({length:9},(_,i)=>[i+1,units[i]||'Código CRM '+(i+1)])});
    area.oninput = () => { unit.required = area.value !== ''; };
    unit.onchange = () => { area.required = unit.value !== ''; };
    grid.append(pair);
  }
  $('editor').hidden = false;
}

function listPhotos() {
  const root = $('photos');
  root.replaceChildren();
  if (!photos.length) return root.append(element('p','Nenhuma foto cadastrada.'));
  photos.forEach((photo,i) => {
    const row = element('div',undefined,'photo');
    row.append(element('span',(i+1)+'. Foto '+photo.codigoImagem+(photo.destaque?' · Capa':'')+(photo.processamento===true?'':' · Em processamento')));
    if ($('mode').value === 'order') {
      for (const dir of [-1,1]) {
        const to = i + dir;
        const move = button(dir<0?'↑':'↓',() => {
          [photos[i],photos[to]] = [photos[to],photos[i]];
          listPhotos();
          $('photos').children[to].children[dir<0?1:2].focus();
        });
        move.disabled = to<0 || to>=photos.length;
        move.setAttribute('aria-label',(dir<0?'Subir':'Descer')+' foto '+photo.codigoImagem);
        row.append(move);
      }
    }
    root.append(row);
  });
}
function loadPhotos() {
  return run('Consultando fotos pelo código do imóvel…', async () => {
    const op = $('mode').value;
    const data = await api('photos',selected);
    photos = data.photos;
    listPhotos();
    if (!['order','cover'].includes(op)) return;
    $('fields').replaceChildren(element('h2',actions[op]));
    $('editor').hidden = true;
    if (op==='cover') {
      const available = photos.filter(p => p.processamento===true && !p.destaque);
      if (!available.length) return notice('Não há outra foto pronta para usar como capa.');
      field($('fields'),'imageId','select',{required:true,values:available.map(p=>[p.codigoImagem,'Foto '+p.codigoImagem])});
    } else {
      if (photos.length<2 || photos.some(p=>p.processamento!==true)) return notice('A ordenação exige ao menos duas fotos, todas processadas.');
      $('fields').append(element('p','Use as setas acima para alterar a ordem das fotos. A capa atual será mantida.'));
    }
    $('editor').hidden = false;
  });
}
$('loadPhotos').onclick = loadPhotos;
$('mode').onchange = () => {
  const op = $('mode').value, root = $('fields');
  $('photos').replaceChildren();
  $('editor').hidden = true;
  root.replaceChildren();
  notice();
  if (!op) return;
  if (op === 'update') return editFields(false);
  if (op === 'order' || op === 'cover') return loadPhotos();
  root.append(element('h2',actions[op]));
  if (op === 'upload') {
    const file = field(root,'image','file',{required:true,label:'Foto JPEG ou PNG de até 5 MB'});
    file.accept = 'image/jpeg,image/png';
    root.append(element('p','Remova os metadados, inclusive a localização. Confira se a imagem pode ser divulgada. O processamento no CRM pode levar alguns minutos.'));
  } else {
    field(root,'disponibilidade','select',{required:true,values:statuses.map((s,i) => [i,i+' · '+s+(i===0?' · Exibir no site':' · Ocultar do site')])});
  }
  $('editor').hidden = false;
};
async function buildRequest() {
  const operation = selected ? $('mode').value : 'create';
  const data = new FormData($('editor'));
  const fields = {};
  if (operation==='cover') return { operation,...selected,imageId:Number(data.get('imageId')) };
  if (operation==='order') fields.imageIds = photos.map(p=>Number(p.codigoImagem));
  else if (operation==='upload') {
    const f = data.get('image');
    if (!f?.size || f.size>5_000_000 || !['image/jpeg','image/png'].includes(f.type)) throw error('invalid_file');
    const bytes = new Uint8Array(await f.arrayBuffer());
    let str = '';
    for (let i = 0; i<bytes.length; i+=8192) str += String.fromCharCode(...bytes.subarray(i,i+8192));
    fields.base64 = btoa(str);
    fields.mime = f.type;
  } else if (operation==='status') {
    fields.disponibilidade = Number(data.get('disponibilidade'));
    fields.exibirImovel = fields.disponibilidade===0?'sim':'nao';
  } else {
    for (const input of $('editor').elements) {
      if (!input.name || !input.value.trim()) continue;
      fields[input.name] = input.type==='number' || input.name.startsWith('tipoArea') ? Number(input.value) : input.value.trim();
    }
    if (!Object.keys(fields).length) throw error('no_changes');
  }
  return { operation,...selected,fields };
}

function display(fieldName, value) {
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'number') {
    if (fieldName==='disponibilidade') return value+' · '+(statuses[value] || 'Conferir no CRM');
    if (fieldName.startsWith('valor')) return currency.format(value);
    if (fieldName.startsWith('tipoArea')) return units[value-1] || 'Código CRM '+value;
    return String(value);
  }
  if (Array.isArray(value) && value.every(Number.isSafeInteger)) return value.join(' → ');
  if (typeof value !== 'string') return 'Não informado';
  if (value==='nao') return 'Não';
  if (value==='sim') return 'Sim';
  if (value==='locacao') return 'Locação';
  return value;
}
function showSummary(summary) {
  const {operation,reference,id} = summary;
  $('title').textContent = actions[operation];
  $('target').textContent = 'Ref. '+reference+(id?' · ID '+id:'')+(operation==='create'?' · Oculto e sem exportação para portais':'');
  const diff = $('diff');
  diff.replaceChildren();
  const changes = summary.changes ?? summary.fields ?? {};
  const entries = Array.isArray(changes) ? changes : Object.entries(changes).map(([field,after])=>({field,after}));
  for (const {field,after,before,beforeKnown} of entries) {
    if (!Object.hasOwn(labels,field)) continue;
    const row = element('div',undefined,'change');
    row.append(element('dt',labels[field]));
    if (Object.hasOwn(summary.before??{},field)) row.append(element('dd','Atual · '+display(field,summary.before[field]),'before'));
    if (operation==='update') row.append(element('dd','Atual · '+(beforeKnown?display(field,before):'Conferir no CRM'),'before'));
    row.append(element('dd',(operation==='update'||summary.before?'Novo · ':'')+display(field,after)));
    diff.append(row);
  }
  return diff.children.length>0;
}
function clearProof() {
  proof = '';
  $('confirm').value = '';
  $('confirm').disabled = $('apply').disabled = true;
}
function clearPlan() {
  clearTimeout(expiryTimer);
  plan = null;
  if (paired) { delete paired.planId; delete paired.fingerprint; }
  clearProof();
  $('approval').reset();
  $('saved').disabled = true;
  $('approve').hidden = true;
  for (const id of ['title','target','diff','policy']) $(id).replaceChildren();
}
function expire() {
  clearProof();
  plan = null;
  $('approve').hidden = true;
  $('approval').reset();
  $('policy').textContent = messages.expired;
}
submit('editor','Preparando a prévia. Nenhuma alteração será gravada…',async signal => {
  const request = await buildRequest();
  signal.throwIfAborted();
  const data = await api('preview',request);
  clearPlan();
  const summary = data.summary ?? data;
  const shown = showSummary(summary);
  const expires = Date.parse(data.expiresAt);
  const matching = summary.operation===request.operation && summary.reference===(request.reference??request.fields?.referenciaImovel) && summary.id===request.id;
  if (shown && matching && (!paired || paired.writes) && data.writeAvailable===true && data.planId && data.fingerprint &&
      typeof data.backup==='string' && data.backup.length && expires>Date.now()) {
    plan = {operation:summary.operation,reference:summary.reference,id:summary.id,expires,planId:data.planId,fingerprint:data.fingerprint,backup:data.backup};
    if (paired) { paired.planId = plan.planId; paired.fingerprint = plan.fingerprint; }
    expiryTimer = setTimeout(expire,expires-Date.now());
    $('approve').hidden = false;
    $('policy').textContent = 'Válida até '+formatDate(expires)+'. Revise a autorização do proprietário e a visibilidade no site e nos portais antes de confirmar.';
  } else {
    $('policy').textContent = data.reason?.startsWith('replacement_') || data.reason==='full_replacement_mapping_requires_validation' ?
      'Somente prévia. A integração ainda não consegue garantir a preservação completa desta ficha.' :
      'Somente prévia. A gravação está indisponível para esta operação.';
  }
  show('review');
});
$('cancel').onclick = () => { clearPlan(); notice(); show('workspace'); };
$('download').onclick = () => {
  if (!plan || Date.now()>=plan.expires) return expire();
  clearProof();
  $('saved').value = '';
  save('godoy-'+plan.planId+'.godoy',plan.backup,'application/octet-stream');
  $('saved').disabled = false;
  notice('Selecione o arquivo salvo para confirmar a integridade da cópia.');
};
$('saved').onchange = () => {
  clearProof();
  const file = $('saved').files[0], current = plan;
  if (!current || !file) return;
  run(paired?'Conferindo arquivo e validando a cópia criptografada no servidor…':'Verificando a cópia criptografada neste dispositivo…',async signal => {
    try {
      const expected = new TextEncoder().encode(current.backup);
      if (file.size !== expected.length) throw error('backup_invalid');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!bytes.every((v,i)=>v===expected[i])) throw error('backup_invalid');
      signal.throwIfAborted();
      if (current!==plan || Date.now()>=current.expires) return expire();
      const {planId,fingerprint,backup} = current;
      const value = paired ? (await api('receipt',{planId,fingerprint,backup})).proof :
        await proofFor(backup,key,planId,fingerprint);
      signal.throwIfAborted();
      if (current!==plan || Date.now()>=current.expires) return expire();
      if (typeof value!=='string' || !value) throw error('backup_invalid');
      proof = value;
      $('confirm').disabled = false;
      notice('Cópia verificada. Digite a frase para liberar a confirmação.');
    } catch { if (!signal.aborted) $('saved').value = ''; throw error('backup_invalid'); }
  });
};
$('confirm').oninput = () => {
  $('apply').disabled = !plan || !proof || $('confirm').value !== phrase || Date.now()>=plan.expires;
};
submit('approval','Gravando e conferindo no CRM. Mantenha esta página aberta…',async signal => {
  if (!plan || Date.now()>=plan.expires) return expire();
  if (!proof || $('confirm').value !== phrase || $('apply').disabled) throw error('backup_invalid');
  const {planId,fingerprint,operation,id,reference} = plan;
  const payload = {planId,fingerprint,proof,confirm:phrase};
  const saveRequest = api('apply',payload);
  clearPlan();
  clearSelected();
  let result;
  try { result = await saveRequest; }
  catch (e) { result = {reason:safeCode(e?.code)}; }
  signal.throwIfAborted();
  const verified = result?.verified===true && result.requiresManualReview!==true && result.operation===operation &&
    result.reference===reference && Number.isSafeInteger(result.id) && (id===undefined || result.id===id);
  const code = id ?? (Number.isSafeInteger(result?.id)?result.id:null);
  receipt = {planId,fingerprint,operation,reference,id:code,at:new Date().toISOString(),verified,requiresManualReview:!verified};
  if (!verified) receipt.reason = result?.reason ? safeCode(result.reason) : 'manual_review';
  $('resultTitle').textContent = verified?'Gravação conferida':'Confira o resultado no CRM';
  $('resultInfo').textContent = actions[operation]+' · Ref. '+reference+(code?' · ID '+code:'')+' · '+formatDate(receipt.at);
  $('nextStep').className = verified?'note':'note error';
  $('nextStep').textContent = verified?'Confirmação recebida após nova consulta ao CRM. Guarde o comprovante com a cópia criptografada.':
    'Não foi possível confirmar a gravação. Não repita a operação. Verifique a ficha na ImobiBrasil e guarde o comprovante.'+
    (operation==='upload'?' A foto pode estar em processamento.':'');
  $('again').hidden = !!paired;
  show('outcome');
});
$('receipt').onclick = () => { if (receipt) save('comprovante-'+receipt.planId+'.json',JSON.stringify(receipt,null,2)); };
function clearReceipt() {
  receipt = null;
  for (const id of ['resultTitle','resultInfo','nextStep']) $(id).replaceChildren();
}
$('again').onclick = () => { clearReceipt(); tab(false); };
function exit() {
  const logout = !!(paired || pairing);
  paired = pairing = null;
  showPairing(false);
  pending?.abort();
  pending = null;
  key = '';
  $('surface').inert = false;
  $('surface').removeAttribute('aria-busy');
  $('exit').hidden = true;
  $('access').textContent = 'Área privada';
  clearPlan();
  clearReceipt();
  tab(false);
  for (const form of document.forms) form.reset();
  $('recover').open = false;
  show('login');
  if (logout) run('Encerrando sessão temporária…',async () => {
    try { await logoutPair(); } catch { throw error('pairing_logout'); }
  });
}
$('cancelPair').onclick = exit;
$('exit').onclick = exit;
window.addEventListener('pagehide',exit);
