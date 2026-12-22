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


## Operações de imóveis (v2) — implantação protegida

A API oficial de 22/12/2026 documenta listagem, detalhe, inserção, atualização integral,
status dedicado e fotos. Consulte https://api1.imobibrasil.app/v1/documentacao/imoveis.html.
A autenticação usa o mesmo domínio fixo API1, com conferência da identidade Godoy
no login e no imóvel conhecido. Nenhum token ou registro privado é registrado em logs.

A nova interface administrativa usa o mesmo segredo já configurado no Render,
em Authorization Bearer, exclusivamente via HTTPS. Não enviar segredos em chat,
URLs, repositórios, logs ou documentos. Rotas sem credencial recusam acesso.
Não há CORS ou rota de exclusão. Rotas são POST JSON, exceto capabilities (GET).

| Rota | Propósito |
|---|---|
| /v2/properties/capabilities | Estado da integração, sem consultar CRM |
| /v2/properties/search | Busca por referência exata; paginação incompleta bloqueia |
| /v2/properties/inspect | Verifica ID e referência; devolve resumo restrito e hash, não ficha privada |
| /v2/properties/permissions | Confirma acesso à consulta de permissões |
| /v2/properties/portals | Consulta portais padrão habilitados e quantidade de feeds personalizados ativos, sem URLs de feeds |
| /v2/properties/preview | Prévia para create, status, cover ou update |
| /v2/properties/apply | Execução explicitamente aprovada de create/status/cover, se liberada |
 
Exemplo fictício de prévia (nenhuma gravação): {"operation":"create","fields":
{"referenciaImovel":"SYNTHETIC-ONLY","finalidadeImovel":"venda","codigoTipoImovel":1,
"cidade":"Piracaia","estado":"SP","valorImovel":500000,"descricaoImovel":"Exemplo fictício"}}
Novos cadastros nascem ocultos, sem exportação, destaque, disparo, localização exata
ou publicação em portais. O operador revisa a ficha separadamente. Campos privados e
conteúdo de script são excluídos da entrada. Não criar dados fictícios no CRM.
Para alterações e status, são obrigatórios ID e referência, e permissão expressa de edição
no detalhe. As prévias expiram em 10 minutos, são vinculadas ao conteúdo e são de uso único.
A gravação exige a aprovação concreta (planId, fingerprint e confirm "APROVO A OPERACAO").
É feita uma nova leitura e comparação do snapshot antes de qualquer gravação.
O diário de auditoria AES-256-GCM registra a ficha original e resultado exclusivamente
em volume privado e persistente, antes e depois da gravação; sem gravação se falhar
a cópia inicial. Um resultado incerto nunca é repetido automaticamente. O serviço
não fornece sincronização automática nem exclusão. O código não pode garantir
atomicidade entre uma leitura e a API externa sob mudanças concorrentes.

Configuração:
- GODOY_PROPERTIES_ENABLED=true libera leitura/preview autenticados. Manter
  IMOBIBRASIL_ENABLED=false e probes antigos desativados.
- GODOY_PROPERTY_WRITES=false (padrão): bloqueia qualquer gravação, mesmo com autenticação.
- GODOY_JOURNAL_DIR: exige diretório real absoluto em disco persistente privado cujo
  provisionamento foi comprovado; não utilizar diretório efêmero do plano gratuito.
  A chave administrativa deve permanecer disponível para recuperação dos backups.
  Não habilitar escrita sem armazenamento durável, revisão das permissões e teste em homologação.
- GODOY_PROPERTY_SCHEMA_PROBE=true faz apenas leitura supervisionada do detalhe de
  um imóvel conhecido no pós-teste de build. Opcionalmente GODOY_PROPERTY_PROBE_ID e GODOY_PROPERTY_PROBE_REFERENCE selecionam um imóvel cujo ID e referência já são conhecidos, sem gravar. Também informa catálogo habilitado de portais e a quantidade dos feeds ativos, sem URLs. Emite somente tipos e nomes de campos
  estáticos, sem valores privados. Salvar false após iniciar o diagnóstico para impedir
  repetição em futuros builds. Não é chamado ao iniciar o serviço.
- Alteração geral (preço, descrição, áreas, SEO, portais) está em modo PREVIEW ONLY:
  o endpoint de alteração integral redefine campos omitidos. Não liberar alteração
  geral sem converter a estrutura do detalhe para o payload completo, validar cada campo,
  garantir leitura e preservação dos vínculos/privacidade e testar em homologação.
  As operações de status e capa têm endpoints próprios e não fazem alteração integral.

Este serviço não altera o layout dos websites. Os portais existentes precisam de
integração própria, verificação de exportação e sincronização, a ser feita separadamente.
