# TDD-003: Pagamentos, assinaturas e liberação de acesso com Stripe

> módulos: `payments`, `subscriptions`, `catalog`, `downloads`, `shared/payments`
> status: revisado: pronto para implementar (após o TDD-002)

**Documentos vinculados:** [PRD-000](../prds/000-projeto-acompanhado-video-luidpadre.md) (requisitos: §2.2 problemas, §2.4 cenários, §5 critérios de sucesso) · [RFC-001](../rfc/RFC-001-stack-e-arquitetura.md) · [RFC-002](../rfc/RFC-002-cadastro-autenticacao-autorizacao.md) · [RFC-003](../rfc/RFC-003-integracao-pagamentos-stripe.md) (decisões K1, W1, I3, O2, A1, T3) · [TDD-002](TDD-002-cadastro-login.md) (usuário, sessão, `requireAuth`, infraestrutura de testes)

---

## 1. Identificação e responsáveis

| Campo | Valor |
|---|---|
| Autor | Khevyn Alef |
| Responsável técnico | Khevyn Alef |
| Revisores | Khevyn Alef |
| Data | 2026-12-13 |
| Versão | 1.0 |
| Estado | Revisado |

## 2. Contexto e sistema atual

Depois do TDD-002, o sistema tem usuários, sessões em cookie, `requireAuth`, `createApp(deps)` e testes de integração com banco real. Não existe nada de pagamento: os módulos `payments`, `subscriptions`, `catalog` e `downloads` estão vazios.

A RFC-003 decidiu:

| Tema | Decisão |
|---|---|
| Checkout | K1: Stripe Checkout hospedado |
| Webhooks | W1: processados na requisição, com caixa de entrada `stripe_events` |
| Idempotência | I3: deduplicação por ID + efeitos que gravam estado |
| Ordem dos eventos | O2: buscar o estado atual da assinatura no Stripe |
| Acesso | A1: calculado na hora; `past_due` não dá acesso |
| Testes | T3: Stripe falso + Postgres real, com `node --test` |

## 3. Problema e motivação

É o núcleo do projeto (PRD-000 §1.3): **a integração tem de continuar correta quando algo falha**. Cada problema do PRD vira um mecanismo concreto:

| Problema (PRD-000 §2.2) | Mecanismo neste TDD | Seção |
|---|---|---|
| P1: confirmação independente do navegador | Acesso só muda por webhook; `/checkout/success` só lê | §5.4, §5.7 |
| P2: autenticidade do aviso | `constructEvent` com o corpo bruto e o segredo do webhook | §5.5 |
| P3: idempotência | `stripe_events` + `UPDATE` condicional + *upsert* de estado | §5.6 |
| P4: eventos fora de ordem | Evento é só um sinal; o estado vem de `subscriptions.retrieve` | §5.6 |
| P5: falhas de integração | Transação; evento `FAILED` + `500`; comando de reprocessamento | §5.6, §5.9 |

## 4. Escopo e não objetivos

**Entregas:**
- Planos: `GET /plans` e *seed* dos preços no Stripe.
- Checkout: `POST /payments/checkout-session`, `GET /checkout/success` e `GET /checkout/cancel`.
- Webhook: `POST /webhooks/stripe`.
- Assinatura do usuário: `GET /subscriptions/me` e `POST /subscriptions/me/cancel`.
- Prova de acesso: `GET /spreadsheets` e `GET /spreadsheets/:id/download`.
- Comando `npm run events:reprocess`.
- Testes da matriz da RFC-003 e demonstração com a Stripe CLI no README.

**Não objetivos:** upgrade ou downgrade de plano, trial, cupons, reembolso, faturas para o cliente, portal do cliente do Stripe, front-end, modo *live*, geração de `.xlsx` personalizada (worker da RFC-001) e worker de webhooks (W2, evolução).

**Critérios de aceite:**

| ID | Critério | Origem |
|---|---|---|
| AC-PAY-01 | Usuário logado cria a sessão de checkout de um plano ativo e recebe a `url` do Stripe | §2.1 |
| AC-PAY-02 | Plano inexistente ou inativo → `404`; sem login → `401` | §5.2 |
| AC-PAY-03 | Usuário que já tem acesso não cria outro checkout → `409` | RFC-003 K1, regra 2 |
| AC-PAY-04 | O primeiro checkout cria e grava o `Customer`; o segundo reutiliza o mesmo | RFC-003 K1, regra 1 |
| AC-PAY-05 | Visitar `/checkout/success` sem webhook **não** libera acesso | P1, §5.1 |
| AC-WH-01 | Webhook sem assinatura ou com assinatura inválida → `400`, nada gravado | P2 |
| AC-WH-02 | `checkout.session.completed` válido → assinatura `active`, usuário com acesso | Pagamento aprovado |
| AC-WH-03 | O mesmo evento entregue duas vezes → um único efeito; a segunda resposta é `200` | P3, webhook duplicado |
| AC-WH-04 | O mesmo evento entregue duas vezes **em paralelo** → um único efeito, nenhum `500` | P3 |
| AC-WH-05 | Dois eventos diferentes da mesma renovação → `currentPeriodEnd` correto, sem extensão dupla | P3 (I2) |
| AC-WH-06 | `subscription.updated` (active) chegando depois de `subscription.deleted` → continua `canceled` | P4 |
| AC-WH-07 | Evento de assinatura chegando antes de `checkout.session.completed` → assinatura criada e ligada ao usuário certo | P4 |
| AC-WH-08 | `invoice.payment_failed` com assinatura `past_due` → acesso negado; volta quando o status voltar a `active` | Pagamento recusado |
| AC-WH-09 | Cancelamento: `cancel_at_period_end` mantém o acesso; `deleted` remove | Assinatura cancelada |
| AC-WH-10 | Stripe fora do ar durante o processamento → `500`, evento `FAILED`, nenhum dado gravado pela metade; o reprocessamento corrige | P5 |
| AC-WH-11 | Tipo de evento não tratado → `200`, evento `IGNORED` | P5 |
| AC-SUB-01 | `POST /subscriptions/me/cancel` pede `cancel_at_period_end` ao Stripe e **não** altera o banco | RFC-003 Parte 5 |
| AC-SUB-02 | `GET /subscriptions/me` mostra status, plano, fim do período e `hasAccess` | §5.1 |
| AC-DL-01 | Download com acesso → `200` com o arquivo; sem acesso → `403`; sem login → `401` | §2.1 (acesso liberado) |
| AC-ENV-01 | A aplicação não inicia se `STRIPE_SECRET_KEY` não começar com `sk_test_` | RFC-003 Premissa 1 |

## 5. Solução e arquitetura

### 5.1 Componentes

```
src/
  shared/payments/
    payment-gateway.ts        # interface PaymentGateway + tipo SubscriptionSnapshot
    stripe-gateway.ts         # implementação real com o SDK `stripe` (única que importa o SDK, além do verificador)
    stripe-webhook-verifier.ts# constructEvent(rawBody, signature) com STRIPE_WEBHOOK_SECRET
    stripe-mappers.ts         # funções puras: objeto Stripe → SubscriptionSnapshot; evento → subscriptionId
  routes/
    catalog.routes.ts         # GET /plans (público)
    payments.routes.ts        # POST /payments/checkout-session (auth), GET /checkout/success|cancel
    webhook.routes.ts         # POST /webhooks/stripe (express.raw, registrado ANTES do express.json)
    subscriptions.routes.ts   # GET /subscriptions/me, POST /subscriptions/me/cancel (auth)
    downloads.routes.ts       # GET /spreadsheets, GET /spreadsheets/:id/download (auth)
  services/
    checkout.service.ts       # regras do checkout
    webhook.service.ts        # receive(rawBody, signature) e processStripeEvent(eventId)
    subscriptions.service.ts  # hasAccess, getMine, cancelMine, syncFromSnapshot
    access-policy.ts          # hasAccess(subscription) puro
  repositories/
    stripe-events.repository.ts
    subscriptions.repository.ts
scripts/
  stripe-seed.ts              # cria produto e preços no Stripe (modo de teste) e grava em plans
  reprocess-events.ts         # reprocessa eventos FAILED/RECEIVED antigos
assets/spreadsheets/          # 1 ou 2 planilhas de exemplo (.xlsx) para a demonstração
```

**Estilo CMSR:** a árvore acima mostra as peças principais. Cada assunto segue o estilo CMSR definido no [TDD-002 §5.1](TDD-002-cadastro-login.md#51-componentes), com pastas por camada: além de rotas, service e repository, tem um `controllers/<assunto>.controller.ts` e, quando recebe dados, um `schemas/<assunto>.schema.ts` com a validação Zod (ex.: `planId` do checkout). Os nomes finais de cada arquivo ficam na spec de cada parte.

**Interface do gateway** (o que o domínio conhece; o SDK fica escondido):

```ts
interface SubscriptionSnapshot {
  id: string;                    // sub_...
  customerId: string;            // cus_...
  userId: string | null;         // metadata.userId
  status: SubscriptionStatus;    // espelho dos status do Stripe
  priceId: string;               // price_...
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
}

interface PaymentGateway {
  createCustomer(input: { userId: string; email: string; name: string }, idempotencyKey: string): Promise<{ customerId: string }>;
  createCheckoutSession(input: { customerId: string; priceId: string; userId: string }, idempotencyKey: string): Promise<{ id: string; url: string }>;
  retrieveSubscription(subscriptionId: string): Promise<SubscriptionSnapshot>;
  cancelAtPeriodEnd(subscriptionId: string): Promise<void>;
}
```

- A verificação de assinatura **não** fica no gateway. Os testes usam o verificador **real**, com um segredo de teste, e o gateway **falso**. Assim, a verificação (P2) também é testada de verdade.
- O SDK é criado com `apiVersion` **fixada** numa constante em `stripe-gateway.ts`.

### 5.2 Contratos da API

| Método e rota | Auth | Entrada | Sucesso | Erros |
|---|---|---|---|---|
| `GET /plans` | pública | n/a | `200 [{ id, name, interval, amount, currency }]` | n/a |
| `POST /payments/checkout-session` | `requireAuth` | `{ planId }` (Zod: uuid) | `201 { url }` | `401`, `404`, `409`, `422`, `502` (falha no Stripe) |
| `GET /checkout/success?session_id=` | pública | n/a | `200 { message: "Pagamento em processamento. O acesso é liberado quando o Stripe confirmar." }` | n/a |
| `GET /checkout/cancel` | pública | n/a | `200 { message: "Pagamento cancelado." }` | n/a |
| `POST /webhooks/stripe` | assinatura Stripe | corpo bruto + `Stripe-Signature` | `200 { received: true }` | `400` assinatura, `500` falha de processamento |
| `GET /subscriptions/me` | `requireAuth` | n/a | `200 { status, plan, currentPeriodEnd, cancelAtPeriodEnd, hasAccess }`, ou `200 { status: null, hasAccess: false }` | `401` |
| `POST /subscriptions/me/cancel` | `requireAuth` | n/a | `202 { message: "Cancelamento solicitado; o acesso vale até <data>." }` | `401`, `404` sem assinatura ativa, `502` |
| `GET /spreadsheets` | `requireAuth` | n/a | `200 [{ id, name }]` | `401` |
| `GET /spreadsheets/:id/download` | `requireAuth` | n/a | `200` arquivo `.xlsx` | `401`, `403` sem acesso, `404` |

`success_url` e `cancel_url` apontam para `APP_URL/checkout/success?session_id={CHECKOUT_SESSION_ID}` e `APP_URL/checkout/cancel`. Não há front-end: as páginas são respostas JSON simples.

### 5.3 Modelo de dados (Prisma)

```prisma
enum SubscriptionStatus {
  incomplete
  incomplete_expired
  trialing
  active
  past_due
  canceled
  unpaid
  paused
}

enum StripeEventStatus {
  RECEIVED    // gravado, ainda não processado com sucesso
  PROCESSED
  FAILED
  IGNORED     // tipo não tratado
}

model User {
  // ...campos do TDD-002
  stripeCustomerId String?       @unique
  subscriptions    Subscription[]
}

model Plan {
  id            String  @id @default(uuid())
  name          String
  stripePriceId String  @unique
  interval      String  // "month" | "year"
  amount        Int     // centavos
  currency      String  // "brl"
  active        Boolean @default(true)
  subscriptions Subscription[]
  @@map("plans")
}

model Subscription {
  id                   String             @id @default(uuid())
  stripeSubscriptionId String             @unique
  userId               String
  user                 User               @relation(fields: [userId], references: [id])
  planId               String
  plan                 Plan               @relation(fields: [planId], references: [id])
  status               SubscriptionStatus
  currentPeriodEnd     DateTime
  cancelAtPeriodEnd    Boolean
  lastSyncedAt         DateTime
  createdAt            DateTime           @default(now())
  updatedAt            DateTime           @updatedAt
  @@index([userId])
  @@map("subscriptions")
}

model StripeEvent {
  id          String            @id   // evt_...
  type        String
  status      StripeEventStatus
  attempts    Int               @default(0)
  lastError   String?
  payload     Json
  receivedAt  DateTime          @default(now())
  processedAt DateTime?
  @@index([status])
  @@map("stripe_events")
}

model Spreadsheet {
  id       String @id @default(uuid())
  name     String
  filePath String // relativo a assets/spreadsheets
  @@map("spreadsheets")
}
```

**Diferença em relação ao esboço da RFC-003:** foi acrescentado o status `RECEIVED`. Ele é necessário para separar "gravado, mas o processamento ainda não terminou" de `FAILED`; o comando de reprocessamento usa os dois.

Um usuário pode ter várias linhas em `subscriptions` ao longo do tempo (assinou, cancelou, assinou de novo). A assinatura "atual" é a de `createdAt` mais recente que dá acesso; se nenhuma der acesso, é a mais recente.

### 5.4 Fluxo de checkout (K1)

```
Cliente ──POST /payments/checkout-session──► API
API: plano ativo? (404) · usuário já tem acesso? (409)
API: stripeCustomerId? se não: createCustomer(idem "customer:<userId>") e grava em users
API: createCheckoutSession(price, customer, client_reference_id = userId,
                           subscription_data.metadata.userId = userId,
                           idem "checkout:<userId>:<planId>:<janela de 10 min>")
API ──201 { url }──► Cliente ──► página do Stripe ──► paga
Stripe ──redireciona──► /checkout/success (só mensagem; NÃO libera acesso)
Stripe ──webhook──► /webhooks/stripe (é isto que libera o acesso, §5.6)
```

- **Chave de idempotência por janela de 10 minutos:** um duplo clique ou um *retry* de rede devolve a **mesma** sessão. Depois de 10 minutos, um novo pedido cria outra. O Stripe guarda chaves por 24 h, e uma chave fixa por usuário e plano devolveria a mesma sessão já expirada.
- `subscription_data.metadata.userId` grava o `userId` na **própria assinatura**. É isso que permite ligar um evento de assinatura ao usuário mesmo que ele chegue antes do `checkout.session.completed` (AC-WH-07).
- Falha de rede ou erro do Stripe → `AppError("Não foi possível iniciar o pagamento", 502)`.

### 5.5 Recebimento do webhook (W1, P2)

Em `createApp`, a ordem importa:

```ts
app.use("/webhooks/stripe", express.raw({ type: "application/json" }), webhookRoutes); // antes
app.use(express.json());                                                                  // depois
```

`webhook.service.receive(rawBody, signature)`:
1. `verifier.constructEvent(rawBody, signature)`. Se lançar (assinatura ausente, inválida ou fora da tolerância de 5 min) → `400`, log `webhook.signature_invalid`, **nada gravado** (AC-WH-01).
2. `stripeEvents.createIfAbsent({ id, type, payload, status })`, com `status = IGNORED` para tipos não tratados e `RECEIVED` para os demais. Usa `createMany({ skipDuplicates: true })`: um evento repetido não falha aqui.
3. Tipo não tratado → `200` (AC-WH-11).
4. `await processStripeEvent(event.id)` → `200`; em erro → `500`.

**Tipos tratados:** `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.

### 5.6 `processStripeEvent(eventId)`: idempotência (I3) e ordem (O2)

Função isolada do HTTP: recebe só o ID, lê o payload do banco e pode ser chamada pela rota, pelo comando de reprocessamento ou, no futuro, por um worker (W2).

```
1. ev = stripeEvents.findById(eventId)
   se ev.status ∈ {PROCESSED, IGNORED} → retorna "duplicado" (AC-WH-03)

2. subId = extractSubscriptionId(ev.payload)                  [função pura, testada]
   - checkout.session.completed      → session.subscription  (ignora se mode ≠ "subscription")
   - customer.subscription.*         → object.id
   - invoice.paid / payment_failed   → id da assinatura da fatura (campo depende da versão da API, ver §15)

3. snapshot = gateway.retrieveSubscription(subId)             [O2: estado ATUAL, fora da transação]

4. transação:
   a. n = UPDATE stripe_events SET status = PROCESSED, processedAt = now(), attempts = attempts + 1
          WHERE id = eventId AND status IN (RECEIVED, FAILED)
      se n = 0 → outro processo já processou → sai sem efeito (AC-WH-04)
   b. userId = snapshot.userId ?? users.findByStripeCustomerId(snapshot.customerId)?.id
      se nenhum → erro "assinatura sem usuário" (→ FAILED)
   c. plan = plans.findByStripePriceId(snapshot.priceId); se nenhum → erro (→ FAILED)
   d. subscriptions.upsert por stripeSubscriptionId com
      { userId, planId, status, currentPeriodEnd, cancelAtPeriodEnd, lastSyncedAt = now() }   [I2: grava estado, nunca soma]

5. erro em 3 ou 4 → a transação é desfeita;
   UPDATE stripe_events SET status = FAILED, attempts + 1, lastError = mensagem resumida
   → relança (a rota responde 500 e o Stripe reenvia)
```

Por que isso resolve cada caso:

- **Duplicado em sequência (AC-WH-03):** a segunda entrega encontra `PROCESSED` no passo 1.
- **Duplicado em paralelo (AC-WH-04):** os dois chegam ao passo 4a. O `UPDATE` trava a linha, e o segundo espera o primeiro terminar. No `READ COMMITTED` do Postgres, o segundo reavalia o `WHERE`, encontra `PROCESSED`, recebe `n = 0` e sai.
- **Eventos diferentes do mesmo fato (AC-WH-05):** os dois gravam o mesmo retrato. Gravar duas vezes o mesmo estado não muda nada.
- **Fora de ordem (AC-WH-06, 07):** o conteúdo do evento nunca é usado como estado; vale o que o Stripe diz **agora**.
- **Falha (AC-WH-10):** a chamada ao Stripe fica fora da transação, para não segurar a transação durante a rede. Qualquer erro deixa o banco como estava, exceto o registro do erro.

**Limitação conhecida (O3 não adotada):** dois eventos **diferentes** da mesma assinatura processados ao mesmo tempo podem buscar retratos em momentos diferentes e gravar o mais velho por último. Com um único processo e volume de demonstração, é improvável. A correção seria uma trava por assinatura (`SELECT ... FOR UPDATE`) ou a comparação de `lastSyncedAt`.

### 5.7 Regra de acesso (A1)

```ts
// access-policy.ts: função pura
const ACCESS_STATUSES = new Set(["active", "trialing"]);
export function hasAccess(sub: { status: SubscriptionStatus } | null): boolean {
  return sub !== null && ACCESS_STATUSES.has(sub.status);
}
```

- `active` com `cancelAtPeriodEnd = true` continua com acesso: o Stripe só muda para `canceled` no fim do período.
- `past_due` → sem acesso (RFC-003, decidido em 2026-12-13).
- A regra **não** olha `currentPeriodEnd`: o status do Stripe é a fonte da verdade. Comparar datas criaria uma janela falsa de "sem acesso" entre o fim do período e a chegada do `invoice.paid` da renovação.
- `subscriptionsService.userHasAccess(userId)` é usada pelo checkout (AC-PAY-03) e pelo download (AC-DL-01). Nenhum outro módulo decide acesso.

### 5.8 Cancelamento

`POST /subscriptions/me/cancel`:
1. Busca a assinatura atual do usuário que dá acesso; se não houver → `404`.
2. `gateway.cancelAtPeriodEnd(stripeSubscriptionId)`.
3. Responde `202`.

O banco **não** muda aqui. O `customer.subscription.updated` (com `cancel_at_period_end = true`) atualiza o retrato, e no fim do período o `customer.subscription.deleted` muda o status para `canceled`. É o mesmo princípio do P1.

### 5.9 Reprocessamento (P5)

`npm run events:reprocess` (`scripts/reprocess-events.ts`) busca eventos com `status = FAILED`, ou `RECEIVED` com `receivedAt` há mais de 5 minutos, em ordem de `receivedAt`. Para cada um, chama `processStripeEvent(id)` e imprime o resultado. Existe porque o modo de teste do Stripe reenvia poucas vezes (RFC-003, Premissa 5).

### 5.10 Configuração (`env.ts`)

| Variável | Regra Zod | `.env.example` | `.env.test` |
|---|---|---|---|
| `STRIPE_SECRET_KEY` | começa com `sk_test_` (AC-ENV-01) | `sk_test_troque_aqui` | `sk_test_fake` |
| `STRIPE_WEBHOOK_SECRET` | começa com `whsec_` | `whsec_troque_aqui` | `whsec_test_secret` |
| `APP_URL` | URL | `http://localhost:3333` | `http://localhost:3333` |

## 6. Riscos e mitigação

| Risco | Evidência / hipótese | Probabilidade | Impacto | Mitigação | Responsável |
|---|---|---|---|---|---|
| Campos de período e de assinatura da fatura em lugares diferentes do esperado | Versões recentes da API moveram `current_period_end` para os itens e o vínculo fatura→assinatura para `parent` | Alta | Alto (mapeamento errado = acesso errado) | Fixar `apiVersion`; mapeadores puros com testes usando payloads reais capturados com `stripe listen` (etapa 0) | Khevyn Alef |
| `express.json()` consumir o corpo antes do webhook | Erro clássico; a assinatura sempre falharia | Média | Alto | Ordem fixa em `createApp`; teste de integração AC-WH-02 usa a assinatura real | Khevyn Alef |
| O gateway falso divergir do Stripe real | O falso é escrito por nós | Média | Médio | Demonstração manual com Stripe CLI antes de cada marco; *fixtures* a partir de eventos reais | Khevyn Alef |
| Corrida entre eventos diferentes da mesma assinatura | §5.6, O3 não adotada | Baixa | Médio | Declarado no README; caminho de correção documentado | Khevyn Alef |
| Esgotar os reenvios do Stripe no modo de teste | RFC-003, Premissa 5 | Média | Médio | `events:reprocess` | Khevyn Alef |

## 7. Plano de implementação

Pré-requisito: o TDD-002 concluído (`requireAuth`, `createApp(deps)` e a infraestrutura de testes).

| # | Etapa | Entrega verificável | Commit sugerido |
|---|---|---|---|
| 0 | Conta Stripe de teste, Stripe CLI, `stripe listen`; capturar 1 evento real de cada tipo tratado; confirmar os campos da versão da API (RFC-003, Action Items 6 e 7) | Payloads salvos em `test/fixtures/stripe/` (sem dados sensíveis) | `test: fixtures de eventos reais do Stripe` |
| 1 | Models `Plan`, `Subscription`, `StripeEvent`, `Spreadsheet` + `stripeCustomerId` + migration; variáveis de ambiente | AC-ENV-01 | `feat(payments): modelo de dados de planos, assinaturas e eventos` |
| 2 | `PaymentGateway`, `stripe-gateway`, gateway falso, mapeadores puros | Testes unitários dos mapeadores com as *fixtures* | `feat(payments): gateway do Stripe atrás de interface` |
| 3 | `stripe-seed` + `GET /plans` | Planos listados após o *seed* | `feat(catalog): planos sincronizados com o Stripe` |
| 4 | Checkout | AC-PAY-01 a 05 | `feat(payments): checkout com Stripe Checkout` |
| 5 | Rota do webhook + verificação | AC-WH-01, 11 | `feat(payments): webhook com verificação de assinatura` |
| 6 | `processStripeEvent`: caixa de entrada + idempotência | AC-WH-02 a 05 | `feat(payments): processamento idempotente de eventos` |
| 7 | Retrato atual (O2) + casos de ordem | AC-WH-06, 07 | `feat(subscriptions): estado sincronizado com o Stripe` |
| 8 | `hasAccess`, `/subscriptions/me`, downloads | AC-SUB-02, AC-DL-01, AC-WH-08 | `feat(subscriptions): regra de acesso e download` |
| 9 | Cancelamento | AC-SUB-01, AC-WH-09 | `feat(subscriptions): cancelamento ao fim do período` |
| 10 | Falhas + reprocessamento | AC-WH-10 | `feat(payments): falhas e reprocessamento de eventos` |
| 11 | README: demonstração com a Stripe CLI, cartões de teste, limitações | Roteiro executado do zero numa pasta limpa | `docs: demonstração do fluxo de pagamento` |
| 12 | CI no GitHub Actions (quando o repositório for publicado) | Workflow verde | `ci: testes no GitHub Actions` |

**Nova dependência:** `stripe`. A etapa 6 depende da 5, e a 7 da 6. As etapas 3 e 4 podem ser feitas em paralelo com a 5.

## 8. Segurança e privacidade

| Tema | Tratamento |
|---|---|
| Autenticidade (P2) | `constructEvent` com corpo **bruto**, segredo `whsec_` e tolerância de 5 min contra *replay*; nada é gravado antes da verificação |
| Dados de cartão | Nunca passam pela API: o Stripe Checkout coleta. Guardamos só IDs (`cus_`, `sub_`, `price_`) |
| Segredos | Só em `.env` (ignorado pelo Git); `.env.example` e `.env.test` têm valores falsos; `env.ts` recusa chave que não seja de teste |
| Autorização | Checkout, assinatura e download exigem `requireAuth`. Toda consulta filtra pelo `userId` da sessão, nunca por um ID vindo da URL (exceto o ID da planilha, que é catálogo, e o acesso é checado pelo usuário) |
| Entrada | `planId` validado (uuid) e resolvido no banco; o `priceId` nunca vem do cliente |
| Payload guardado | `stripe_events.payload` contém e-mail e nome do cliente (dados do Stripe). Aceitável em modo de teste; em produção exigiria política de retenção |
| Logs | `eventId`, `type`, `status` e `subscriptionId`; nunca o payload completo, o cabeçalho de assinatura ou as chaves |

## 9. Estratégia de testes

### 9.1 Como os testes simulam o Stripe

- **Gateway falso** (`test/fakes/fake-payment-gateway.ts`): um mapa em memória `subscriptions: Map<subId, SubscriptionSnapshot>` que representa "o estado no Stripe". O teste define o estado e depois envia o evento. Ele permite simular falha (`failNextRetrieve()`) e registra as chamadas (`calls.createCustomer`, por exemplo) para conferir as chaves de idempotência.
- **Assinatura real:** `test/helpers/stripe-webhook.ts` monta o evento (`buildEvent(type, object)`) e assina com `stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_test_secret" })`. A rota verifica com o verificador real.
- **Sem rede:** nenhum teste fala com o Stripe; `STRIPE_SECRET_KEY=sk_test_fake`.

### 9.2 Mapa de critérios → testes

| Arquivo | Tipo | Critérios |
|---|---|---|
| `src/shared/payments/stripe-mappers.test.ts` | Unitário | Mapeamento de *fixtures* reais → `SubscriptionSnapshot`; `extractSubscriptionId` por tipo |
| `src/services/access-policy.test.ts` | Unitário | `hasAccess` para cada status (tabela) |
| `src/shared/config/env.test.ts` | Unitário | AC-ENV-01 |
| `src/routes/checkout.routes.test.ts` | Integração | AC-PAY-01 a 05 |
| `src/routes/webhook.routes.test.ts` | Integração | AC-WH-01 a 11 |
| `src/routes/subscriptions.routes.test.ts` | Integração | AC-SUB-01, 02 |
| `src/routes/downloads.routes.test.ts` | Integração | AC-DL-01 |
| `scripts/reprocess-events.test.ts` | Integração | Segunda parte de AC-WH-10 |

### 9.3 Roteiro dos casos difíceis (nomes dos testes = documentação)

| Teste | Preparação | Ação | Verificação |
|---|---|---|---|
| `AC-WH-03: evento duplicado gera um único efeito` | Retrato `active` no falso | Enviar o mesmo evento 2 vezes | 1 linha em `subscriptions`; `stripe_events.attempts = 1`; `retrieveSubscription` chamado 1 vez; respostas `200` e `200` |
| `AC-WH-04: duplicado em paralelo` | Igual | `Promise.all` com 2 envios | 1 linha; nenhuma resposta `500` |
| `AC-WH-05: dois eventos da mesma renovação não estendem duas vezes` | Retrato com `currentPeriodEnd = D` | Enviar `invoice.paid` e `customer.subscription.updated` | `currentPeriodEnd = D` (não D + 1 mês) |
| `AC-WH-06: updated atrasado não reativa assinatura cancelada` | Retrato `canceled` | Enviar `deleted` e depois um `updated` antigo com `status: active` no payload | Status final `canceled`; `hasAccess = false` |
| `AC-WH-07: evento de assinatura antes do checkout` | Retrato com `metadata.userId` | Enviar `customer.subscription.created` **antes** de `checkout.session.completed` | Assinatura ligada ao usuário certo; o segundo evento não duplica |
| `AC-WH-10: Stripe fora do ar não deixa dados pela metade` | `failNextRetrieve()` | Enviar evento | `500`; evento `FAILED`; nenhuma linha em `subscriptions`; reenviar → `200` e assinatura criada |

### 9.4 Demonstração manual (README)

`docker compose up -d` → `npm run prisma:migrate` → `npm run db:seed` → `npm run stripe:seed` → `npm run dev` → `stripe listen --all-snapshot --forward-to localhost:3333/webhooks/stripe` → cadastro e login → checkout com o cartão `4242 4242 4242 4242` → `GET /subscriptions/me` mostra `hasAccess: true` → `stripe events resend <evt_id>` mostra o duplicado sendo ignorado → cancelamento. Cartões de recusa: `4000 0000 0000 0002` (recusado no checkout) e `4000 0000 0000 0341` (falha na renovação).

## 10. Operação e observabilidade

- Uma linha de log por webhook: `webhook.received`, `webhook.duplicate`, `webhook.processed`, `webhook.failed`, `webhook.ignored`, `webhook.signature_invalid`. Cada linha traz `eventId`, `type`, `subscriptionId` e a duração em ms.
- A tabela `stripe_events` é a trilha de auditoria. Para diagnosticar: `SELECT id, type, status, attempts, "lastError" FROM stripe_events WHERE status = 'FAILED'`.
- O painel do Stripe (Developers → Webhooks) mostra as entregas e permite reenviar.
- Métricas e alertas: não aplicável (sem produção).

## 11. Reversão e recuperação

- **Código:** não há produção. A reversão é `git revert` da etapa.
- **Dados:** o banco é um cache do Stripe (O2). Se ficar inconsistente, basta reprocessar os eventos, ou apagar `subscriptions` e reprocessar todos os `stripe_events`, que reconstrói o estado a partir do Stripe. Essa propriedade é um argumento a favor da O2 e deve aparecer no README.

## 12. Métricas de sucesso

| Indicador | Meta | Como medir |
|---|---|---|
| Critérios AC-PAY/WH/SUB/DL/ENV com teste passando | 20 de 20 | Saída TAP do `npm test` |
| Critérios de sucesso do PRD-000 §5.1 atendidos | 6 de 6 | Tabela de rastreabilidade (§20) |
| Tempo de resposta do webhook (local, com Stripe real) | p95 < 1 s em 20 eventos com `stripe trigger` | Logs de duração. Meta, não medição |
| Roteiro do README executado do zero | Funciona sem passos extras | Execução manual numa pasta limpa |

## 13. Glossário e domínios

| Termo | Significado |
|---|---|
| Retrato (*snapshot*) | Estado atual da assinatura lido do Stripe no momento do processamento |
| Caixa de entrada | Tabela `stripe_events`: todo evento verificado é gravado antes de ser processado |
| Entitlement / acesso | Direito de baixar planilhas, calculado por `hasAccess` a partir do status |
| Idempotência de saída | Chave enviada ao Stripe para que um *retry* não crie objetos duplicados |
| Idempotência de entrada | Garantia de que processar o mesmo evento de novo não muda nada |

**Domínios:**

| Domínio | É dono de |
|---|---|
| `payments` | Checkout e webhooks |
| `subscriptions` | Estado da assinatura e regra de acesso |
| `catalog` | Planos |
| `downloads` | Arquivos (pergunta a `subscriptions` se pode entregar) |
| `users` (TDD-002) | Usuário, sessão e `stripeCustomerId` (gravado via `usersService.setStripeCustomerId`, nunca pelo repository de outro módulo) |

## 14. Alternativas e decisões

As alternativas estão na RFC-003 (K, W, I, O, A, T). Decisões novas deste TDD:

| Decisão | Escolhida | Alternativa | Motivo |
|---|---|---|---|
| Garantia contra duplicado em paralelo | `UPDATE` condicional dentro da transação | Inserir o evento dentro da transação e tratar o `P2002` | Funciona também para reprocessar um evento `FAILED` que já tem linha |
| Chamada ao Stripe | Fora da transação | Dentro | Não segurar conexão e trava durante a rede |
| Verificação de assinatura | Fora do gateway, real nos testes | Dentro do gateway (falsa nos testes) | P2 testado de verdade |
| Chave de idempotência do checkout | Janela de 10 minutos | Chave fixa ou aleatória | Fixa devolveria sessão expirada; aleatória não protege do duplo clique |
| Prova de acesso | Download de planilha de exemplo | Só `hasAccess` no `/subscriptions/me` | O PRD pede "acesso liberado" observável |

**Pendências:** nenhuma de decisão. A etapa 0 confirma fatos da API (§15).

## 15. Dependências e compatibilidade

- **Stripe:** conta em modo de teste, Stripe CLI e SDK `stripe` com `apiVersion` fixada. **Confirmar na etapa 0, na versão fixada:** onde ficam o fim do período (assinatura ou itens), o vínculo fatura→assinatura (`invoice.subscription` ou `invoice.parent.subscription_details.subscription`) e a política de reenvio no modo de teste. Os mapeadores isolam essas diferenças num único arquivo.
- TDD-002: `requireAuth`, `createApp(deps)`, helpers de teste.
- Postgres 17 (o comportamento do `UPDATE` concorrente depende do isolamento `READ COMMITTED`, padrão do Postgres).
- Sem Stripe disponível: o checkout responde `502`, e os webhooks ficam `FAILED` até o reprocessamento.

## 16. Performance e capacidade

- Carga: volume de demonstração (RFC-003, Premissa 2), um processo.
- Webhook: 1 chamada à API do Stripe (centenas de ms, estimativa) + 1 transação curta. Meta: p95 < 1 s (§12). Nenhuma medição feita ainda.
- Se crescer: W2 (worker) tira a chamada ao Stripe do caminho da resposta, sem mudar `processStripeEvent`.

## 17. Migração e implantação

- Migration nova sobre as tabelas do TDD-002. Sem dados anteriores de pagamento, então sem transformação.
- `npm run stripe:seed` é idempotente: procura o preço pelo `lookup_key` antes de criar.
- `npm run db:seed` cadastra as planilhas de exemplo.
- Implantação: não aplicável (sem produção).

## 18. Perguntas e suposições

| # | Pergunta / suposição | Resposta | Fonte |
|---|---|---|---|
| 1 | Período de graça para `past_due`? | Não | Khevyn Alef, 2026-12-13 (RFC-003) |
| 2 | Processar o webhook na hora ou em fila? | Na hora (W1) | Khevyn Alef, 2026-12-13 (RFC-003) |
| 3 | Quais planos e preços? | Suposição: 1 plano mensal e 1 anual em BRL, valores fictícios definidos no *seed* | RFC-003, Premissa 6; ajustar no *seed* |
| 4 | As planilhas de exemplo existem? | Suposição: 1 ou 2 `.xlsx` simples criadas para a demonstração | A criar na etapa 8 |
| 5 | Campos da API na versão fixada | A confirmar na etapa 0 | RFC-003, Action Item 7 |

## 19. Marcos e acompanhamento

| Marco | Etapas | Critério de conclusão |
|---|---|---|
| M1: base | 0 a 3 | *Fixtures* reais, schema, gateway, planos listados |
| M2: caminho feliz | 4 a 6 | Pagar no Stripe de teste e ver `hasAccess: true` (AC-PAY-01, AC-WH-02) |
| M3: casos difíceis | 6, 7, 10 | AC-WH-03 a 07 e 10 verdes |
| M4: acesso e cancelamento | 8, 9 | AC-WH-08, 09, AC-SUB, AC-DL verdes |
| M5: pronto para o avaliador | 11, 12 | README com demonstração e limitações; CI verde (quando publicado) |

Estimativa: 1 a 2 semanas, com incerteza alta. A parte mais incerta é a etapa 0 (descobrir o formato exato dos eventos) e a M3 (testes de concorrência).

## 20. Revisão e rastreabilidade

| PRD-000 §5.1 (critério de sucesso) | RFC-003 | Critérios de aceite |
|---|---|---|
| Usuário escolhe um plano, paga e tem o acesso liberado | K1, A1 | AC-PAY-01, AC-WH-02, AC-DL-01 |
| Acesso pela confirmação do Stripe, não pela página de retorno | K1 | AC-PAY-05 |
| Origem das notificações verificada | W1 (M2) | AC-WH-01 |
| Notificações duplicadas sem efeito duplicado | I3 | AC-WH-03, 04, 05 |
| Não depende da ordem de chegada | O2 | AC-WH-06, 07 |
| Pagamento recusado e cancelamento tratados | A1 | AC-WH-08, 09, AC-SUB-01 |

| PRD-000 §5.2 (evidência de qualidade) | Onde |
|---|---|
| Testes dos 4 cenários (aprovado, recusado, cancelado, duplicado) | AC-WH-02, 08, 09, 03 |
| Testes de falha | AC-WH-10, 11, AC-PAY-02 |
| Pipeline de CI | Etapa 12 |
| Ambiente sem configuração complexa | §9.4, etapa 11 |
| Banco versionado | Migrations Prisma (etapa 1) |
| Validação de entrada | Zod (`planId`), verificação de assinatura |
| Documentação da API | §5.2 (evolução: OpenAPI a partir do Zod, RFC-003 Parte 6) |

| Revisor | Data | Decisão |
|---|---|---|
| Khevyn Alef | 2026-12-13 | Todas as opções recomendadas da RFC-003 aceitas |
