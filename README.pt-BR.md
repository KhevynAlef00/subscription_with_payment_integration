# Assinatura de Planilhas: API

[![CI](https://github.com/KhevynAlef00/subscription_with_payment_integration/actions/workflows/ci.yml/badge.svg)](https://github.com/KhevynAlef00/subscription_with_payment_integration/actions/workflows/ci.yml)

[English](README.md) · **Português**

Backend da plataforma de assinatura de planilhas Excel (alimentação, treinos e hábitos), com pagamento recorrente pelo Stripe (modo de teste).

O foco do projeto não é o caminho feliz do pagamento, e sim **continuar correto quando algo dá errado**: aviso falso, aviso repetido, avisos fora de ordem, Stripe fora do ar. Cada um desses casos tem uma decisão escrita numa RFC e um teste automatizado que prova o comportamento.

**Stack:** Node.js + TypeScript + Express 5 + Prisma ORM 7 (PostgreSQL) + BullMQ (Redis) + Zod · testes com `node --test` (106 testes) · lint com Oxlint

Autor: Khevyn Alef

## O que dá errado numa integração de pagamento, e como este projeto trata

| # | Problema | O que pode dar errado | Solução | Teste que prova |
|---|---|---|---|---|
| P1 | Confirmação independente do navegador | O cliente paga e fecha a aba antes de voltar ao site; ou alguém abre `/checkout/success` direto, sem pagar | Só o webhook do Stripe libera o acesso; a página de sucesso só mostra uma mensagem | `AC-019`, `AC-022` |
| P2 | Autenticidade do aviso | Qualquer pessoa manda um POST falso para `/webhooks/stripe` | A assinatura do Stripe é conferida sobre o corpo bruto da requisição; aviso inválido recebe `400` e nada é gravado | `AC-020` |
| P3 | Idempotência | O Stripe manda o mesmo aviso duas vezes, inclusive ao mesmo tempo, e a assinatura é estendida duas vezes | Caixa de entrada `stripe_events` com o ID do evento como chave primária + efeitos que gravam o estado, nunca somam | `AC-023`, `AC-024`, `AC-025` |
| P4 | Eventos fora de ordem | Um `updated (active)` atrasado chega depois do `deleted` e reativa uma assinatura cancelada | O aviso é tratado só como sinal: a API busca no Stripe o estado **atual** da assinatura e grava esse estado | `AC-026`, `AC-027` |
| P5 | Falhas de integração | Pagamento recusado, Stripe fora do ar, erro no meio do processamento | Uma transação só (nada fica gravado pela metade), evento `FAILED` com o motivo, `500` para o Stripe reenviar e `npm run events:reprocess` | `AC-028`, `AC-032`, `AC-033` |

Os testes estão em [webhook.routes.test.ts](src/routes/webhook.routes.test.ts), [checkout.routes.test.ts](src/routes/checkout.routes.test.ts) e [reprocess-events.test.ts](test/reprocess-events.test.ts). O título de cada um começa com o código do critério (`@spec:AC-0xx`) da [spec de pagamentos](.spec/features/pagamentos/spec.md).

## Como um aviso do Stripe é processado

```mermaid
sequenceDiagram
    autonumber
    actor Cliente
    participant API
    participant Stripe
    participant DB as PostgreSQL

    Cliente->>API: POST /payments/checkout-session
    API->>Stripe: cria a Checkout Session
    API-->>Cliente: url da página de pagamento
    Cliente->>Stripe: paga na página do Stripe
    Stripe->>API: POST /webhooks/stripe (aviso assinado)
    API->>API: confere a assinatura (P2)
    Note right of API: inválida: 400 e nada é gravado
    API->>DB: grava o aviso em stripe_events, se ainda não existir (P3)
    Note right of API: já processado: 200, sem efeito de novo
    API->>Stripe: busca o estado atual da assinatura (P4)
    API->>DB: numa transação: evento PROCESSED + upsert da assinatura (P5)
    API-->>Stripe: 200 (ou 500 e o Stripe reenvia)
    Cliente->>API: GET /spreadsheets/:id/download
    API->>DB: calcula o acesso na hora, a partir da assinatura
```

O processamento fica numa função separada, `processStripeEvent(eventId)`, em [webhook.service.ts](src/services/webhook.service.ts). A rota e o comando de reprocessamento chamam a mesma função.

## Decisões de design

Cada decisão foi registrada numa RFC, com as opções comparadas e o motivo da escolha:

| Decisão | Escolha | Onde está |
|---|---|---|
| Stack | Node.js + TypeScript + Express 5 + Prisma 7, no lugar de Fastify, NestJS, Go, ASP.NET e Spring | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md), Parte 1 |
| Arquitetura | Monólito modular em camadas (CMSR), no lugar de Clean Architecture completa ou microsserviços | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md), Parte 2 |
| Login | E-mail e senha com sessão em cookie, feitos à mão; Google e 2FA ficam como evolução | [RFC-002](docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md) |
| Checkout | Página de pagamento hospedada pelo Stripe (Stripe Checkout) | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Parte 1 |
| Webhooks | Processados na própria requisição (W1), com a função isolada para poder ir para uma fila (W2) depois | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Parte 2 |
| Idempotência | Deduplicação pelo ID do evento + efeitos que gravam estado (I3) | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Parte 3 |
| Ordem dos eventos | Buscar o estado atual no Stripe (O2), no lugar de comparar datas dos eventos | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Parte 4 |
| Acesso | Calculado na hora a partir da assinatura; `past_due` não dá acesso | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Parte 5 |
| Testes | Postgres de verdade + Stripe falso em memória, sem chave real nem rede; `node --test` no lugar de Vitest | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Parte 6 |
| Lint | Oxlint no lugar do ESLint: o `typescript-eslint` ainda não funciona com o TypeScript 7, e o Oxlint roda as regras que olham os tipos no compilador do TypeScript 7 | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md), Follow-up |

### Documentação do projeto

| Tipo | Documento | Assunto |
|---|---|---|
| PRD | [PRD-000](docs/prds/000-projeto-acompanhado-video-luidpadre.md) | Referência do projeto: o quê, por quê e para quem |
| PRD | [PRD-001](docs/prds/001-definicoes-iniciais-produto.md) | Definições iniciais do produto |
| PRD | [PRD-002](docs/prds/002-fluxo-cadastro-cliente-v2.md) | Cadastro do cliente |
| RFC | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md) | Stack e arquitetura |
| RFC | [RFC-002](docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md) | Cadastro e login (v1: e-mail e senha) |
| RFC | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md) | Integração com o Stripe |
| TDD | [TDD-002](docs/tdd/TDD-002-cadastro-login.md) | Implementação do cadastro e login |
| TDD | [TDD-003](docs/tdd/TDD-003-pagamentos-assinaturas.md) | Implementação de pagamentos e assinaturas |
| Spec | [cadastro-login](.spec/features/cadastro-login/spec.md) | Critérios de aceite e tarefas do cadastro e login |
| Spec | [pagamentos](.spec/features/pagamentos/spec.md) | Critérios de aceite e tarefas dos pagamentos e assinaturas |

PRDs, RFCs, TDDs e specs estão em português.

## Como rodar

```bash
npm install                 # também gera o Prisma Client
cp .env.example .env        # se ainda não existir
npm run prisma:migrate      # cria as tabelas no banco de desenvolvimento
npm run dev                 # http://localhost:3333/health
```

### Documentação da API

Com a API rodando, abra **http://localhost:3333/docs**. É uma página do Swagger UI com todas as rotas, o corpo de cada requisição, as respostas e os erros. O "Try it out" manda requisições de verdade: faça o login com `POST /auth/login` na própria página e o cookie de sessão passa a valer nas rotas protegidas.

O arquivo-fonte é o [docs/openapi.yaml](docs/openapi.yaml) (OpenAPI 3.1, em inglês). O mesmo documento em JSON fica em `/docs/openapi.json`, que o Postman importa (*Import* → colar a URL).

Só é preciso deixar o **Docker aberto**. `npm run dev`, `npm test` e `npm run prisma:migrate` sobem o PostgreSQL e o Redis sozinhos (`npm run db:up`), esperam os dois ficarem prontos e geram o Prisma Client de novo. Se o Docker estiver fechado, o erro é `Cannot connect to the Docker daemon`: abra o Docker e rode o comando de novo.

| Script | O que faz |
|---|---|
| `npm run dev` | Sobe o banco, gera o Prisma Client e sobe a API com reload automático |
| `npm run db:up` | Sobe PostgreSQL e Redis e espera os dois ficarem prontos |
| `npm run build` / `npm start` | Compila para `dist/` e roda a versão compilada |
| `npm run typecheck` | Checa os tipos sem gerar arquivos |
| `npm run lint` | Roda o Oxlint com as regras do `.oxlintrc.json`, inclusive as que olham os tipos, como Promise sem `await` |
| `npm run prisma:migrate` | Cria e aplica migrations a partir de `prisma/schema.prisma` e gera o Prisma Client |
| `npm run prisma:generate` | Gera o Prisma Client de novo (os scripts acima já fazem isso) |
| `npm run db:seed` | Cadastra as planilhas de exemplo de `assets/spreadsheets` (pode rodar de novo sem duplicar) |
| `npm run stripe:seed` | Cria os planos no Stripe (modo de teste) e grava na tabela `plans` (pode rodar de novo sem duplicar) |
| `npm run events:reprocess` | Tenta de novo os avisos do Stripe que falharam (ver [Pagamentos](#pagamentos-e-assinaturas)) |
| `npm test` | Roda todos os testes contra o banco de teste (ver [Testes](#testes)) |

## Arquitetura: CMSR (monólito modular em camadas)

O código é organizado em **C**ontroller, **M**odel, **S**ervice, **R**epository e **S**chemas, com uma pasta por camada ([TDD-002 §5.1](docs/tdd/TDD-002-cadastro-login.md#51-componentes)). Cada arquivo leva o nome do assunto (`users`, `catalog`, `payments`, `subscriptions`, `downloads`) e da camada: `users.service.ts`. Os nomes de pastas, arquivos e funções são simples e autoexplicativos, porque o projeto tem fins de aprendizado.

```
prisma/schema.prisma         # Model: as tabelas do banco (o Prisma gera os tipos)
src/
  app.ts                     # createApp(): monta a aplicação (usado pelo server.ts e pelos testes)
  server.ts                  # Abre a porta HTTP
  routes/                    # <assunto>.routes.ts: liga cada URL a um método do controller (+ testes de rota)
  controllers/               # <assunto>.controller.ts: valida a entrada com o schema, chama o service, responde
  services/                  # <assunto>.service.ts: regras de negócio, sem Express nem Prisma
  repositories/              # <assunto>.repository.ts: única camada que acessa o banco, atrás de uma interface
  schemas/                   # <assunto>.schema.ts: validação de entrada com Zod
  shared/
    auth/                    # Senhas (Argon2id), sessões, cookie, requireAuth e limite de tentativas
    config/env.ts            # Variáveis de ambiente validadas
    database/prisma.ts       # Prisma Client
    queue/connection.ts      # Conexão Redis para o BullMQ
    errors/ http/            # AppError e error handler global
  workers/                   # Processos separados para trabalho pesado (gerar .xlsx). Webhooks são processados na requisição (RFC-003)
assets/spreadsheets/         # As planilhas .xlsx que o assinante baixa
scripts/                     # stripe-seed.ts e reprocess-events.ts (comandos npm run)
test/
  helpers/                   # cleanDatabase, createUserAndLogin, assinatura de webhooks de teste
  fakes/                     # Stripe falso, em memória (os testes nunca usam a rede)
  fixtures/stripe/           # Eventos reais do Stripe, sem dados pessoais
```

Regras:
- A dependência vai sempre **controller → service → repository**. O service recebe o repository pela interface.
- Um módulo não acessa o repository de outro; ele usa o service do outro módulo.
- Integrações externas (pagamento, storage, e-mail) ficam atrás de interfaces em `shared/`.
- Trabalho pesado de CPU nunca roda dentro da requisição: vai para a fila e é processado em `src/workers`.

## Cadastro e login

Autenticação com e-mail e senha e sessão em cookie ([RFC-002](docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md), [TDD-002](docs/tdd/TDD-002-cadastro-login.md)).

| Método e rota | Precisa de login? | Corpo | Sucesso | Erros |
|---|---|---|---|---|
| `POST /auth/register` | Não | `{ name, email, password }` | `201 { id, name, email }` | `422` dados inválidos, `409` e-mail já cadastrado, `429` |
| `POST /auth/login` | Não | `{ email, password }` | `200 { id, name, email }` + cookie `sid` | `422`, `401` e-mail ou senha inválidos, `429` |
| `POST /auth/logout` | Não | — | `204` e o cookie é apagado | — |
| `GET /users/me` | Sim | — | `200 { id, name, email }` | `401` |

Regras de validação: nome com 1 a 100 caracteres; e-mail válido, salvo sem espaços e em minúsculas; senha com 8 a 64 caracteres. Erros de validação vêm assim:

```json
{ "message": "Dados inválidos", "issues": [{ "field": "email", "message": "E-mail inválido" }] }
```

Testando com `curl` (o `-c` guarda o cookie e o `-b` envia o cookie de volta):

```bash
curl -X POST http://localhost:3333/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Ana","email":"ana@exemplo.com","password":"senhaforte123"}'

curl -X POST http://localhost:3333/auth/login -H "Content-Type: application/json" -c cookies.txt \
  -d '{"email":"ana@exemplo.com","password":"senhaforte123"}'

curl http://localhost:3333/users/me -b cookies.txt

curl -X POST http://localhost:3333/auth/logout -b cookies.txt
```

Segurança, em resumo: a senha é guardada como hash Argon2id; o banco guarda só o hash SHA-256 do token de sessão; o cookie é `HttpOnly` e `SameSite=Lax`; a sessão vale 30 dias; senha errada e e-mail inexistente recebem a mesma resposta.

## Pagamentos e assinaturas

O cliente escolhe um plano, paga na página do próprio Stripe (modo de **teste**: nenhum dinheiro de verdade) e só então pode baixar as planilhas ([RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), [TDD-003](docs/tdd/TDD-003-pagamentos-assinaturas.md)).

A regra principal: **quem libera o acesso é o aviso (webhook) do Stripe, nunca o navegador do cliente.** A API guarda cada aviso numa "caixa de entrada" (tabela `stripe_events`) e, para cada um, pergunta ao Stripe como a assinatura está **agora**. Por isso o resultado fica certo mesmo com aviso falso, repetido, fora de ordem ou com o Stripe fora do ar.

| Método e rota | Precisa de login? | Sucesso | Erros |
|---|---|---|---|
| `GET /plans` | Não | `200 [{ id, name, interval, amount, currency }]` | — |
| `POST /payments/checkout-session` | Sim | corpo `{ planId }` → `201 { url }` (link da página de pagamento) | `401`, `404` plano, `409` já assina, `422`, `502` Stripe |
| `GET /checkout/success` e `/checkout/cancel` | Não | `200 { message }` (só mensagem, não libera acesso) | — |
| `POST /webhooks/stripe` | Assinatura do Stripe | `200 { received: true }` | `400` assinatura inválida, `500` falha (o Stripe reenvia) |
| `GET /subscriptions/me` | Sim | `200 { status, plan, currentPeriodEnd, cancelAtPeriodEnd, hasAccess }`, ou `{ status: null, hasAccess: false }` | `401` |
| `POST /subscriptions/me/cancel` | Sim | `202 { message, accessUntil }` | `401`, `404` sem assinatura ativa, `502` |
| `GET /spreadsheets` | Sim | `200 [{ id, name }]` | `401` |
| `GET /spreadsheets/:id/download` | Sim | `200` arquivo `.xlsx` | `401`, `403` sem acesso, `404` |

Quem tem acesso: assinatura `active` (ou `trialing`). `past_due` (pagamento atrasado) **não** tem acesso, sem período de graça. Quem cancelou continua com acesso até o fim do período que já pagou.

### Demonstração com a Stripe CLI

Pré-requisitos: uma conta no Stripe (o modo de teste é grátis) e a [Stripe CLI](https://docs.stripe.com/stripe-cli) instalada (`brew install stripe/stripe-cli/stripe`).

**1. Configurar e preparar o banco** (uma vez)

```bash
stripe login                       # liga a CLI à sua conta de teste
cp .env.example .env               # e troque STRIPE_SECRET_KEY pela sua chave sk_test_...
npm run prisma:migrate             # cria as tabelas
npm run db:seed                    # cadastra as planilhas de exemplo
npm run stripe:seed                # cria os planos no Stripe e na tabela plans
```

**2. Receber os avisos do Stripe** (num segundo terminal, deixe aberto)

```bash
stripe listen --all-snapshot --forward-to localhost:3333/webhooks/stripe
```

O `--all-snapshot` pede todos os avisos clássicos do Stripe (os que trazem o objeto inteiro, como `customer.subscription.updated`). Na Stripe CLI 1.56, sem ele a ponte não encaminhava esses avisos para a API.

Ele mostra um segredo `whsec_...`. Coloque esse valor em `STRIPE_WEBHOOK_SECRET` no `.env` e só depois suba a API (`npm run dev`, no primeiro terminal).

**3. Assinar**

```bash
# cadastro e login (o cookie fica em cookies.txt)
curl -X POST http://localhost:3333/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Ana","email":"ana@exemplo.com","password":"senhaforte123"}'
curl -X POST http://localhost:3333/auth/login -H "Content-Type: application/json" -c cookies.txt \
  -d '{"email":"ana@exemplo.com","password":"senhaforte123"}'

curl http://localhost:3333/plans                                     # copie o "id" de um plano
curl -X POST http://localhost:3333/payments/checkout-session -b cookies.txt \
  -H "Content-Type: application/json" -d '{"planId":"<id do plano>"}'  # devolve a "url"
```

Abra a `url` no navegador e pague com o cartão de teste `4242 4242 4242 4242`, qualquer data futura e qualquer CVC. No terminal do `stripe listen`, os avisos chegam com `200`.

**4. Conferir o acesso e baixar**

```bash
curl http://localhost:3333/subscriptions/me -b cookies.txt         # "hasAccess": true
curl http://localhost:3333/spreadsheets -b cookies.txt             # copie o "id" de uma planilha
curl http://localhost:3333/spreadsheets/<id>/download -b cookies.txt -o planilha.xlsx
```

**5. Aviso repetido** (o Stripe às vezes manda o mesmo aviso duas vezes)

Com o `stripe listen` ainda aberto (é ele que entrega o aviso reenviado à API):

```bash
stripe events resend <evt_... que aparece no stripe listen>
```

O log da API mostra `webhook.duplicado`: o aviso foi aceito (`200`) e não teve efeito de novo.

**6. Cancelar**

```bash
curl -X POST http://localhost:3333/subscriptions/me/cancel -b cookies.txt   # 202, "o acesso vale até ..."
curl http://localhost:3333/subscriptions/me -b cookies.txt                  # "cancelAtPeriodEnd": true e ainda "hasAccess": true
```

O pedido só avisa o Stripe; o `cancelAtPeriodEnd` muda quando o aviso `customer.subscription.updated` chega. Para não esperar o fim do período, encerre a assinatura na hora com `stripe subscriptions cancel <sub_...>`: chega o `customer.subscription.deleted`, e o `/subscriptions/me` passa a mostrar `"hasAccess": false`; o download volta a dar `403`.

**Cartões de teste para os casos de erro**

| Cartão | O que acontece |
|---|---|
| `4242 4242 4242 4242` | Pagamento aprovado |
| `4000 0000 0000 0002` | Recusado já na página de pagamento: nenhuma assinatura é criada e o acesso não é liberado |
| `4000 0000 0000 0341` | O cartão é guardado, mas as cobranças falham. Serve para ver o `past_due` numa renovação, avançando o tempo com um [test clock](https://docs.stripe.com/billing/testing/test-clocks) do Stripe |

### Quando um aviso falha

Se der erro ao processar um aviso (por exemplo, o Stripe fora do ar), nada fica gravado pela metade: a API responde `500`, o Stripe tenta de novo mais tarde, e o evento fica `FAILED` com o motivo em `lastError`. Para ver os que falharam:

```sql
SELECT id, type, status, attempts, "lastError" FROM stripe_events WHERE status = 'FAILED';
```

No modo de teste o Stripe reenvia poucas vezes. Para tentar de novo na hora, rode `npm run events:reprocess`: ele reprocessa os `FAILED` e os `RECEIVED` com mais de 5 minutos e pode rodar quantas vezes você quiser.

## Testes

```bash
npm test   # com o Docker aberto; o banco sobe sozinho
```

- Os testes usam um banco separado, o `assinatura_planilhas_test`, configurado no `.env.test`. O `npm test` cria esse banco na primeira vez e aplica as migrations antes de rodar (script `pretest`). O banco de desenvolvimento nunca é tocado.
- Antes de cada teste, `cleanDatabase()` apaga os dados das tabelas. Por segurança, ela se recusa a rodar em banco cujo nome não termine em `_test`.
- Os arquivos rodam um de cada vez (`--test-concurrency=1`), porque compartilham o banco.
- O título de cada teste de critério começa com `@spec:AC-xxx`, ligando o teste ao critério da [spec](.spec/features/cadastro-login/spec.md). Para registrar as provas: `node .claude/skills/onp-spec-driven/scripts/onp-spec.mjs verify cadastro-login` (ou `verify pagamentos`).
- Nenhum teste fala com o Stripe de verdade: eles usam um Stripe falso em memória (`test/fakes`) e assinam os avisos com o segredo de teste do `.env.test`, conferido pelo verificador de verdade.

### Lint e CI

O `npm run lint` roda o [Oxlint](https://oxc.rs/docs/guide/usage/linter) com as regras `correctness` (código errado ou inútil) e as regras que olham os tipos, como a `no-floating-promises`. Qualquer aviso reprova o lint. Configuração: [.oxlintrc.json](.oxlintrc.json).

Por que não o ESLint: o projeto usa o TypeScript 7, que não traz mais a API do compilador em JavaScript, e o `typescript-eslint` depende dessa API. O Oxlint lê o mesmo formato de configuração do ESLint, então voltar é simples quando o `typescript-eslint` suportar o TypeScript 7.

O [CI](.github/workflows/ci.yml) roda a cada push na `main` e a cada pull request: `npm ci` → `typecheck` → `lint` → `npm test`. O lint vem antes dos testes porque leva segundos.

## Limitações conhecidas

- **O download das planilhas é um placeholder.** Num produto real com mensalidade, liberar o download não faz sentido: o cliente pagaria um mês, baixaria tudo e cancelaria. Como o projeto é de estudo e o foco é a integração de pagamentos ([PRD-000](docs/prds/000-projeto-acompanhado-video-luidpadre.md)), o download foi mantido por ser o jeito mais simples de ter algo a proteger e de testar o ciclo de uma assinatura mensal: o cliente paga e usa durante o período; a Stripe renova a cobrança a cada mês; se a renovação falhar ou ele cancelar, as funções pagas são bloqueadas, e só voltam com um novo pagamento. No produto real, o cliente usaria as planilhas dentro do site, registrando treinos, dieta e hábitos, e o valor da assinatura estaria nesse uso contínuo e no histórico guardado. O login continuaria funcionando sem assinatura, para que ele possa ver a situação e renovar; só as funções pagas ficariam bloqueadas. A troca não mexe nos pagamentos: a regra de quem tem acesso fica num lugar só ([access-policy.ts](src/services/access-policy.ts)).
- **O cadastro revela se um e-mail já existe** (resposta `409`). Sem envio de e-mail, não há como responder de forma genérica. Vai ser resolvido junto com a verificação de e-mail (TDD-002 §5.4).
- **O limite de tentativas fica na memória do processo:** zera quando a API reinicia e não funciona com mais de uma instância. Com várias instâncias, o contador teria de ir para o Redis.
- **Ainda não existem:** verificação de e-mail, "esqueci a senha", troca de senha, login com Google e 2FA (RFC-002).
- **Sessões vencidas não são apagadas do banco**, só ignoradas.
- **Dois avisos diferentes da mesma assinatura ao mesmo tempo** podem buscar o estado no Stripe em momentos diferentes e gravar o mais velho por último. Com um processo só e o volume de uma demonstração, é improvável. A correção seria uma trava por assinatura (`SELECT ... FOR UPDATE`) ou comparar o `lastSyncedAt` (TDD-003 §5.6, decisão O3 não adotada).
- **A tabela `stripe_events` guarda o aviso inteiro**, que traz e-mail e nome do cliente. Em modo de teste é aceitável; em produção, precisaria de uma regra para apagar depois de um tempo.
- **Os avisos do Stripe são processados na própria requisição** (decisão W1 da RFC-003): se o Stripe demorar a responder, o webhook também demora. A evolução prevista é uma fila com worker (W2); o processamento já está numa função separada, então a mudança é só em quem chama a função.
- **Só o modo de teste do Stripe:** a aplicação se recusa a iniciar com uma chave que não comece com `sk_test_`. Não há dinheiro real nem nota fiscal.
- **Ainda não existem:** troca de plano, período grátis, cupons, reembolso, portal do cliente e front-end (TDD-003 §4).
