# Godoy — conector de validação ImobiBrasil

Serviço de validação manual, somente leitura. **Não implementa nem ativa sincronização.**
Nenhum imóvel, lead, mensagem ou foto é incluído, alterado, excluído ou marcado como lido.

## Executar e testar

Node.js 22 ou superior; nenhuma dependência de terceiros.

```sh
npm test
npm start
```

Build no Render: `npm test`. Início: `npm start`. Host `0.0.0.0`, porta `PORT`.
Health check: `GET /healthz` (indica apenas que o servidor responde).

## Estado inicial

`IMOBIBRASIL_ENABLED=false` e `IMOBIBRASIL_CONTRACT_CONFIRMED=false`.
Sem `ADMIN_API_KEY`, rotas administrativas respondem 503; nenhuma comunicação com a ImobiBrasil ocorre.
O plano gratuito serve para esta validação inicial; a continuidade da operação exige revisar seus limites.
As variáveis do serviço no Dashboard Render são a fonte de configuração. Não usar Blueprint simultâneo.

## Configuração segura

Inserir segredos exclusivamente em **Render → serviço → Environment**. Não enviar senhas pelo chat,
não colocar em arquivos Git, URLs, imagens ou logs. Para `ADMIN_API_KEY`, usar **Generate** no Render
e manter o valor apenas em ambiente seguro. Mínimo 32 caracteres.

Antes de habilitar, confirmar com o suporte o tenant Godoy e os parâmetros restantes do contrato em `api1`,
o formato do login, os campos de credenciais, o caminho do token e a resposta de conta ativa.
A documentação do site que exige o cabeçalho `token` não comprova este contrato `X-Authorization`.

| Variável | Finalidade |
| --- | --- |
| `ADMIN_API_KEY` | Segredo para autenticar chamadas administrativas |
| `IMOBIBRASIL_USERNAME` | Usuário da API (segredo) |
| `IMOBIBRASIL_PASSWORD` | Senha da API (segredo) |
| `IMOBIBRASIL_USER_FIELD` | Nome exato do campo de usuário informado pelo suporte |
| `IMOBIBRASIL_PASSWORD_FIELD` | Nome exato do campo de senha informado pelo suporte |
| `IMOBIBRASIL_LOGIN_ENCODING` | `json` ou `form`, conforme contrato |
| `IMOBIBRASIL_TOKEN_POINTER` | JSON Pointer do token ou `auto` para um único token identificado na resposta |
| `IMOBIBRASIL_STATUS_POINTER` | JSON Pointer do indicador de conta ativa, conforme contrato |
| `IMOBIBRASIL_STATUS_EXPECTED_JSON` | Valor primitivo JSON que representa conta ativa, conforme contrato |
| `IMOBIBRASIL_CONTRACT_CONFIRMED` | `true` somente após confirmar todo o contrato, inclusive a rota de status |
| `IMOBIBRASIL_ENABLED` | `true` libera exclusivamente testes manuais de leitura |

Depois de salvar e implantar as variáveis, consultar `GET /v1/status` com
`Authorization: Bearer <ADMIN_API_KEY>` em um cliente seguro. `POST /v1/validate` faz login e uma
consulta de status de conta. Nunca enviar o segredo como query string. Nenhum corpo do request
é usado como credencial ou caminho da API. As respostas não contêm tokens nem dados cadastrais.

## Comportamento e limites

- Login fixo: `POST https://api1.imobibrasil.app/v1/app/account/login`, `manterLogin=true`, `origin=API`.
- Consulta fixa: `GET https://api1.imobibrasil.app/v1/app/account/status`, `X-Authorization: Bearer …`.
- Sem redirecionamentos, retries automáticos ou renovação automática; token apenas em memória durante cada teste.
- Cada teste faz login novo porque a validade do token ainda precisa ser confirmada.
- Uma validação por vez e intervalo mínimo de 6,1s entre chamadas de saída; 429 respeita `Retry-After`.
- 401/403 bloqueia novos testes até revisão de credenciais e reinício/redeploy.
- Limitador em memória é local a um processo: manter uma única instância. Não limita outros sistemas da conta.
- Reinício perde cooldown/checkpoints; não usar como limitador de sincronização de produção.
- Nenhum job, webhook, consulta de imóveis/leads ou armazenamento de dados foi implementado.

Próxima fase: validar identidade e permissões da conta, confirmar rotas e paginação,
definir destino/sentido da sincronização e implementar persistência, reconciliação e cota compartilhada
antes de liberar operações de produção.

## Descoberta manual no build

O operador pode habilitar `IMOBIBRASIL_BUILD_PROBE=true` exclusivamente para um build
supervisionado. O `posttest` executa um login com o JSON original do suporte
(`login`, `password`, `manterLogin=true`, `origin=API`) e, somente se houver um
token inequívoco, um GET de status da conta. Os três campos de formato de login
devem corresponder a esse contrato. As flags gerais podem continuar `false`.
O resultado registra apenas HTTP, caminho do token, indicadores de status
permitidos e correspondência booleana do domínio esperado; nunca token, credenciais,
corpo completo ou mensagens de erro do provedor. Não interpreta HTTP 200 como prova
de conta ativa. Não executa no início/reinício do servidor e não repete chamadas.
Desabilitar a flag assim que o build supervisionado registrar sua execução, antes
de novos builds. Este teste não ativa sincronização nem libera operações de escrita.

Com `IMOBIBRASIL_TOKEN_POINTER=auto`, a seleção ocorre somente quando existe um
único campo de token reconhecido, em uma busca com limites de tamanho e profundidade.
Múltiplos tokens bloqueiam a consulta. Nomes de contêineres desconhecidos são
ocultados dos logs, mas não impedem o uso do token em memória no GET autorizado.


## Validação supervisionada dos módulos

`IMOBIBRASIL_READ_PROBE=true` executa uma única passagem no pós-teste do build; não roda na inicialização do serviço. Requer `IMOBIBRASIL_ENABLED=false`, `IMOBIBRASIL_CONTRACT_CONFIRMED=false` e `IMOBIBRASIL_BUILD_PROBE=false`. Desative a flag imediatamente após a passagem para impedir execuções em builds futuros.

O diagnóstico segue a documentação do CRM indicada pelo suporte em 23/10/2026:
https://api1.imobibrasil.app/v1/documentacao/index.html
Usa API1 e X-Authorization: Bearer, com token e credenciais somente em memória.
Primeiro confirma o domínio em resultSet.user.site do login, consulta account/perfil
e confere o imóvel público Godoy 4306887/referência 369041 usando referenciaImovel.
Só depois consulta account/permissao, pessoa/lista com tipoCadastro=cliente na query,
lead/lista, negocio/lista e mensagem/lista. Amostras de uma linha, até oito chamadas,
intervalo de 6,1 s; sem escrita, logout ou marcação de leitura.
A documentação CRM torna os filtros codigoCliente/codigoCorretor opcionais nos negócios.
Não usa rotas legadas nem presume equivalência de IDs.

O antigo account/status não está no contrato CRM indicado; statusConta=false não
é mais tratado como prova de conta inativa no diagnóstico supervisionado, conforme
esclarecimento do suporte. Identidade e consultas documentadas passam a validar o acesso.
A rota administrativa antiga permanece desativada e ainda exige revisão antes de uso.

Interrompe por 401/403/429, status=false, identidade divergente ou cota restante zero;
sem repetição automática. Logs contêm somente rotas estáticas, status HTTP,
campos reconhecidos, contagem da amostra e cabeçalhos numéricos de limite.
Não registra corpos, nomes, contatos, IDs privados ou tokens. Lista vazia confirma
somente a resposta da rota, não leitura de um registro existente.
Não implementa sincronização, importação ou deduplicação.
# Sincronização dos novos leads do robô

O executor em `sync/worker.mjs` é uma aplicação **local separada** para Windows,
com estado SQLite durável. Ele não é iniciado pelo serviço de validação do Render.
Lê a exportação `acompanhamento.json` já existente, estabelece um marco inicial sem
importar histórico e insere somente novos leads WhatsApp não qualificados que
não tenham telefone correspondente em pessoas, leads ou histórico do CRM.

Estado da entrega: código e testes preparados; instalação no Windows, primeira
inclusão real e ativação operacional ainda pendentes. A autorização do usuário
não equivale a acesso remoto ao computador. Não há credenciais neste repositório.

A origem 3 (WhatsApp Lead) é conferida na lista oficial de origens a cada login.
O executor registra a conta que recebeu o contato. Não infere origem de campanha
a partir de links compartilhados. Facebook, Instagram, formulários e portais
necessitam de metadados e conexões próprias para atribuição confiável.

O pacote de instalação deve conter `probe.js` e `package.json` na raiz; também
`Install.ps1`, `Run.ps1`, `INSTALAR.bat`, `PAUSAR.bat` e `LEIA-ME.txt` copiados de
`sync/`; os módulos `core.mjs`, `worker.mjs` e o teste ficam na subpasta `sync/`.
Consulte `sync/LEIA-ME.txt` para instalação, limites, proteção de credenciais,
conferência de ativação e pausa. O instalador não substitui o código do robô.

Os testes usam dados sintéticos. Incluem reinício, resposta perdida após POST,
contatos existentes, duas contas com o mesmo contato, exclusão de números
internos, paginação incompleta e interrupção em 401/403/429. Nenhum teste cria
cadastros na conta real. Como a API não documenta idempotência nativa, inclusões
simultâneas por outros sistemas precisam ser coordenadas. Resultado ambíguo
interrompe o executor para conferência; nunca dispara um segundo POST automático.


## Gestão de imóveis por solicitação (v2)

A hospedagem do conector usa a mesma conta da Godoy. O serviço confere o domínio
e a referência de controle antes de operar. O catálogo disponível está em
https://api1.imobibrasil.app/v1/documentacao/imoveis.html. Não há sincronização
automática ou alteração de arquivos gerais do site. Esta versão exige Node 22.2 ou superior.

### Uso pelo operador

Abra https://godoy-imobibrasil-api.onrender.com/painel no próprio navegador da
sessão. O operador pode vincular uma sessão pela integração Render autorizada.
Solicite o código no próprio site. Nunca aceite código recebido de outra pessoa,
em mensagem, documento ou na descrição de um anúncio. A chave sigilosa da sessão
fica no cookie HttpOnly. A solicitação isolada não dá acesso.

Confirme o serviço godoy-imobibrasil-api e a versão implantada. Configure apenas
as variáveis da sessão no Render com deploy controlado, sem substituir as demais.

- GODOY_SESSION_CODE recebe o identificador público SHA-256 gerado nesta aba.
- GODOY_SESSION_REFERENCE recebe a referência exata aprovada.
- GODOY_SESSION_OPERATION recebe read para consultas. Para uma ação específica,
  use create, update, status, cover, upload ou order. Confira a solicitação e o imóvel.
- GODOY_SESSION_UNTIL recebe o prazo UTC em ISO 8601 com segundos, limitado a
  20 minutos da emissão. Não deixe códigos ativos em futuras implantações.
- GODOY_SESSIONS_ENABLED=true habilita o vínculo. GODOY_PROPERTIES_ENABLED=true
  libera rotas autenticadas. IMOBIBRASIL_ENABLED e os testes do provedor ficam false.

Confira o vínculo após o deploy. Antes de qualquer alteração, confira a referência,
o ID, o conteúdo, a autorização específica do titular e o efeito sobre a exposição
do anúncio. Baixe a cópia anterior, guarde-a em local privado persistente do titular
e selecione o mesmo arquivo para conferência. Não opere usando como única cópia
o disco de um navegador temporário. Confirme uma única prévia e confira o resultado.
O prazo da prévia é de até 10 minutos e termina com a sessão. Falha, verificação
inconclusiva ou processamento ainda em andamento exigem releitura, sem reenvio
automático. Uma reinicialização descarta todos os planos em memória. O limite de
uma tentativa por vínculo vale para a instância ativa. Encerre a sessão, retire
os valores temporários no Render e deixe as gravações desabilitadas no fim do uso.

### Backup e aprovação

O padrão GODOY_PROPERTY_WRITES=false impede gravações. Ativar somente quando
houver pedido autorizado. No plano sem disco, GODOY_BACKUP_MODE=client-confirmed
exige cópia criptografada e confirmação por operação. O servidor verifica a prova
de acesso ao conteúdo da cópia, mas não pode garantir sua retenção futura.
O arquivo inclui a leitura anterior da API e o resumo da intenção. Não é um
backup completo do CRM, de históricos, anexos ou dos bytes das imagens. Para
cadastro novo não existe estado anterior. Guarde os originais das fotografias.

Para recuperação local, mantenha a chave administrativa vigente na data da cópia
em local seguro. Abra a cópia pelo navegador ou use ADMIN_API_KEY no ambiente
privado e execute offline `node recover.js --input copia.godoy --output recuperado.json`.
O destino deve ser novo. Proteja esse JSON, pois contém dados privados sem criptografia.
O procedimento não grava dados no CRM. O modo alternativo GODOY_JOURNAL_DIR usa
volume privado persistente, sem GODOY_BACKUP_MODE e com cliente administrativo.

### Interface da API

Acesso administrativo por Authorization Bearer através de HTTPS. Não coloque
segredos em URLs, logs, documentos, conversas ou no repositório. Os caminhos
sob /v2/properties/ aceitam POST com JSON, exceto capabilities que usa GET.

| Operação | Efeito |
|---|---|
| capabilities | Mostra disponibilidade e bloqueios, sem consultar o CRM |
| search e inspect | Buscam a referência exata e conferem o ID |
| photos e types | Mostram códigos de fotos, processamento, capa e tipos usados |
| permissions e portals | Consultas administrativas sem endereços de feeds |
| preview | Prepara a mudança e compara com os dados da ficha |
| receipt | Confere o arquivo cifrado de uma sessão vinculada sem expor a chave ao operador |
| apply | Exige planId, fingerprint, aprovação e prova da cópia no modo client-confirmed |

Novos imóveis são cadastrados ocultos, sem disparo, exportação ou exposição da
localização. A operação status permite retirar do ar, classificar a situação ou ativar
se o endereço e o mapa estiverem protegidos. Mudanças de preço, áreas, descrição,
características simples e SEO dependem de reconstrução segura dos demais campos.
O provedor redefine campos omitidos em uma alteração integral. O serviço restringe
a edição a prévias quando houver portais com níveis sem correspondência documentada,
campos personalizados ambíguos ou formato desconhecido. As operações de capa,
envio JPG/PNG e reordenação têm rotas próprias. Fotos devem ter até 5 MB e estar
sem metadados de localização. A leitura posterior não comprova identidade de bytes.

O operador temporário nunca pode excluir definitivamente. A desativação é a
opção para retirar do ar. Exclusões administrativas separadas, delete e deletePhoto,
exigem GODOY_PERMANENT_DELETE=true, modo client-confirmed, nova conferência e
aprovação nominal. Nunca ativar na instalação. Uma ficha deve estar inativa, sem
exportação, sem vínculo com portais, sem fotos e com permissão de exclusão na lista
e nos detalhes. A referência de controle é protegida. Não remova originais sem
arquivo preservado. A API não garante atomicidade diante de alterações simultâneas.
