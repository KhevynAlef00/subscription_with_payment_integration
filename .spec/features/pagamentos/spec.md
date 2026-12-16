# Spec: Pagamentos

> feature: pagamentos
> status: auditada

<!--
  Como ler este arquivo (o formato é verificado por `onp-spec audit`):
  - US-xxx = história de usuário · AC-xxx = critério de aceite
    ASM-xxx = suposição · Q-xxx = pergunta em aberto
    São códigos de rastreio: ligam a especificação às tarefas e aos testes.
  - Toda história de usuário precisa de pelo menos um critério de aceite.
  - Todo critério de aceite precisa de Dado/Quando/Então completos.
  - Os códigos são únicos no projeto inteiro (nunca reutilize um número).
  - Suposições e Perguntas em aberto são OBRIGATÓRIAS: se não há nenhuma,
    escreva "Nenhuma." — mas desconfie: quase toda feature esconde uma.
-->

## Contexto

O cliente logado escolhe um plano, paga no Stripe (modo de teste) e só então ganha acesso para baixar as planilhas. É o núcleo do projeto (PRD-000 §1.3): **a integração tem de continuar correta quando algo falha**, ou seja, com aviso falso, aviso repetido, avisos fora de ordem e Stripe fora do ar.

**Documentos de origem** (esta spec aponta para eles, não os substitui):
[PRD-000](../../../docs/prds/000-projeto-acompanhado-video-luidpadre.md) ·
[RFC-001](../../../docs/rfc/RFC-001-stack-e-arquitetura.md) (stack e camadas) ·
[RFC-003](../../../docs/rfc/RFC-003-integracao-pagamentos-stripe.md) (decisões K1, W1, I3, O2, A1, T3) ·
[TDD-003](../../../docs/tdd/TDD-003-pagamentos-assinaturas.md) (desenho técnico) ·
[TDD-002](../../../docs/tdd/TDD-002-cadastro-login.md) (usuário, sessão, `requireAuth`, testes)

**Correspondência de códigos:** o motor `onp-spec` só reconhece critérios numéricos. Cada critério leva entre parênteses o código do TDD-003 (`AC-PAY-01`, `AC-WH-01`, …). O AC-014 (lista de planos) é novo: o TDD-003 entrega `GET /plans` na etapa 3, mas não tinha critério para ele.

## Divisão em 3 etapas

Decisão de Khevyn Alef em 2026-12-15: *"gostaria q a spec fosse feitas em 3 etapas, uma de cada vez"*. Cada etapa tem a própria branch e o próprio PR, e termina com um resumo didático.

| Etapa | Etapas do TDD-003 §7 | Critérios | Branch |
|---|---|---|---|
| 1. Base | 0 a 3 | AC-013, AC-014 + testes dos mapeadores | `feat/pagamentos-etapa-1` |
| 2. Checkout e webhook | 4 a 7 | AC-015 a AC-027 | `feat/pagamentos-etapa-2` |
| 3. Acesso, cancelamento e falhas | 8 a 11 | AC-028 a AC-033 | `feat/pagamentos-etapa-3` |

A etapa 12 do TDD (CI no GitHub Actions) fica para quando o repositório for publicado.

**Ajuste em relação ao TDD-003 §7:** a regra de acesso (`access-policy.ts` e `userHasAccess`) passa da etapa 8 para a etapa 2. O checkout precisa dela para recusar quem já tem acesso (AC-017), e o webhook precisa dela para provar que o pagamento liberou o acesso (AC-022). Isso também resolve uma incoerência do marco M2 do TDD, que pedia `hasAccess: true` antes de a regra existir. A etapa 3 continua com `GET /subscriptions/me` e os downloads.

## Arquitetura e nomes

Estilo CMSR do [TDD-002 §5.1](../../../docs/tdd/TDD-002-cadastro-login.md#51-componentes): rotas → controller → service → repository, com schemas Zod em `*.schema.ts` e models no `schema.prisma`. As pastas são **por camada** (`src/controllers/`, `src/services/`, `src/repositories/`, `src/schemas/`, `src/routes/`), conforme a atualização de 2026-12-16 da RFC-001.

| Assunto | Arquivos (cada um na pasta da sua camada) | Responsabilidade |
|---|---|---|
| Stripe (`src/shared/payments/`) | `payment-gateway.ts`, `stripe-gateway.ts`, `stripe-webhook-verifier.ts`, `stripe-mappers.ts` | Tudo o que fala com o Stripe. Só aqui o SDK `stripe` é importado |
| Catálogo | `routes/catalog.routes.ts`, `controllers/catalog.controller.ts`, `services/catalog.service.ts`, `repositories/catalog.repository.ts` | Planos: `GET /plans` |
| Pagamentos | `routes/payments.routes.ts`, `controllers/payments.controller.ts`, `schemas/payments.schema.ts`, `services/checkout.service.ts`, `routes/webhook.routes.ts`, `controllers/webhook.controller.ts`, `services/webhook.service.ts`, `repositories/stripe-events.repository.ts` | Checkout e recebimento/processamento dos webhooks |
| Assinaturas | `routes/subscriptions.routes.ts`, `controllers/subscriptions.controller.ts`, `services/subscriptions.service.ts`, `repositories/subscriptions.repository.ts`, `services/access-policy.ts` | Estado da assinatura e a regra de acesso |
| Downloads | `routes/downloads.routes.ts`, `controllers/downloads.controller.ts`, `services/downloads.service.ts`, `repositories/downloads.repository.ts` | Lista e download das planilhas |
| `scripts/` | `stripe-seed.ts`, `reprocess-events.ts` | Comandos `npm run stripe:seed` e `npm run events:reprocess` |
| `test/fakes/`, `test/helpers/`, `test/fixtures/stripe/` | `fake-payment-gateway.ts`, `stripe-webhook.ts`, eventos reais em JSON | Stripe falso em memória, assinatura de webhooks de teste, payloads reais |

Funções principais (nomes do TDD-003 §5): `createCustomer`, `createCheckoutSession`, `retrieveSubscription`, `cancelAtPeriodEnd` (gateway); `toSubscriptionSnapshot`, `extractSubscriptionId` (mapeadores); `receiveWebhook`, `processStripeEvent` (webhook); `hasAccess`, `userHasAccess`, `syncFromSnapshot`, `getMySubscription`, `cancelMySubscription` (assinaturas).

## Histórias

### US-004 — Nunca cobrar dinheiro de verdade

Como dono do projeto, quero que a aplicação só rode com chave de teste do Stripe, para que nenhuma cobrança real aconteça por engano.

#### AC-013 — A aplicação recusa uma chave que não seja de teste (AC-ENV-01)

- **Dado** a variável `STRIPE_SECRET_KEY` com um valor que não começa com `sk_test_` (por exemplo `sk_live_123`)
- **Quando** a configuração da aplicação é lida
- **Então** a aplicação não inicia e avisa que a chave do Stripe precisa ser de teste
- **E** com `sk_test_...` a configuração é aceita

### US-005 — Ver os planos

Como visitante, quero ver os planos disponíveis com preço e período, para escolher qual assinar.

#### AC-014 — A lista mostra só os planos ativos (novo)

- **Dado** um plano mensal ativo, um plano anual ativo e um plano desativado
- **Quando** o visitante pede `GET /plans`, sem login
- **Então** a resposta traz os dois planos ativos com `id`, `name`, `interval`, `amount` e `currency` (status `200`)
- **E** o plano desativado não aparece

### US-006 — Assinar um plano

Como cliente logado, quero começar o pagamento de um plano, para ser levado à página segura do Stripe.

#### AC-015 — O cliente recebe o link de pagamento do Stripe (AC-PAY-01)

- **Dado** um cliente logado e um plano ativo
- **Quando** ele pede `POST /payments/checkout-session` com o `planId`
- **Então** a resposta traz a `url` da página de pagamento do Stripe (status `201`)

#### AC-016 — Plano inexistente e falta de login são recusados (AC-PAY-02)

- **Dado** um plano desativado e um `planId` que não existe
- **Quando** um cliente logado pede o checkout de cada um, e um visitante sem login pede o checkout de um plano ativo
- **Então** os dois primeiros recebem "Plano não encontrado" (status `404`)
- **E** o visitante sem login recebe status `401`

#### AC-017 — Quem já tem acesso não paga de novo (AC-PAY-03)

- **Dado** um cliente com assinatura `active`
- **Quando** ele pede outro checkout
- **Então** o pedido é recusado com a mensagem "Você já tem uma assinatura ativa" (status `409`)
- **E** nenhuma sessão é criada no Stripe

#### AC-018 — O cliente é cadastrado no Stripe uma única vez (AC-PAY-04)

- **Dado** um cliente que nunca pagou
- **Quando** ele pede o checkout duas vezes
- **Então** o primeiro pedido cria o cliente no Stripe e grava o `stripeCustomerId` no usuário
- **E** o segundo reutiliza o mesmo `stripeCustomerId`, sem criar outro

#### AC-019 — Voltar à página de sucesso não libera acesso sozinho (AC-PAY-05)

- **Dado** um cliente que iniciou o checkout e nenhum webhook recebido
- **Quando** ele visita `GET /checkout/success`
- **Então** vê a mensagem "Pagamento em processamento. O acesso é liberado quando o Stripe confirmar." (status `200`)
- **E** continua sem acesso

### US-007 — Ter o acesso liberado só quando o Stripe confirmar

Como cliente, quero que meu acesso reflita o que de fato aconteceu no Stripe, mesmo quando os avisos chegam repetidos, fora de ordem ou com falha.

#### AC-020 — Aviso sem assinatura válida é rejeitado (AC-WH-01)

- **Dado** um webhook sem o cabeçalho `Stripe-Signature`, e outro com uma assinatura inválida
- **Quando** cada um chega em `POST /webhooks/stripe`
- **Então** os dois são rejeitados (status `400`)
- **E** nada é gravado no banco

#### AC-021 — Tipo de evento não tratado é aceito e ignorado (AC-WH-11)

- **Dado** um webhook válido de um tipo que o sistema não trata, como `customer.created`
- **Quando** ele chega
- **Então** a resposta é `200`
- **E** o evento fica gravado como `IGNORED`

#### AC-022 — Pagamento aprovado libera o acesso (AC-WH-02)

- **Dado** um cliente que pagou e uma assinatura `active` no Stripe
- **Quando** chega um `checkout.session.completed` válido
- **Então** a assinatura é gravada como `active` para esse cliente
- **E** o cliente passa a ter acesso

#### AC-023 — Aviso repetido gera um único efeito (AC-WH-03)

- **Dado** uma assinatura `active` no Stripe
- **Quando** o mesmo evento chega duas vezes, um depois do outro
- **Então** existe uma única assinatura gravada e o Stripe foi consultado uma única vez
- **E** as duas respostas são `200`

#### AC-024 — Aviso repetido ao mesmo tempo também gera um único efeito (AC-WH-04)

- **Dado** uma assinatura `active` no Stripe
- **Quando** o mesmo evento chega duas vezes em paralelo
- **Então** existe uma única assinatura gravada
- **E** nenhuma resposta é `500`

#### AC-025 — Dois avisos da mesma renovação não estendem o período duas vezes (AC-WH-05)

- **Dado** uma assinatura no Stripe com fim de período na data D
- **Quando** chegam `invoice.paid` e `customer.subscription.updated` da mesma renovação
- **Então** o fim do período gravado é D, e não D + 1 mês

#### AC-026 — Aviso atrasado não reativa uma assinatura cancelada (AC-WH-06)

- **Dado** uma assinatura `canceled` no Stripe
- **Quando** chega o `customer.subscription.deleted` e depois um `customer.subscription.updated` antigo com `status: active` no conteúdo
- **Então** a assinatura continua `canceled`
- **E** o cliente continua sem acesso

#### AC-027 — Aviso de assinatura que chega antes do checkout é ligado ao cliente certo (AC-WH-07)

- **Dado** uma assinatura no Stripe com o `userId` do cliente nos metadados
- **Quando** o `customer.subscription.created` chega antes do `checkout.session.completed`
- **Então** a assinatura é gravada para o cliente certo
- **E** o `checkout.session.completed` que chega depois não cria uma segunda assinatura

#### AC-028 — Pagamento recusado tira o acesso, e o pagamento em dia devolve (AC-WH-08)

- **Dado** um cliente com acesso
- **Quando** chega `invoice.payment_failed` e a assinatura no Stripe está `past_due`
- **Então** o cliente perde o acesso
- **E** quando a assinatura volta a `active` e chega o `invoice.paid`, o acesso volta

#### AC-033 — Stripe fora do ar não deixa dados pela metade (AC-WH-10)

- **Dado** o Stripe fora do ar no momento de consultar a assinatura
- **Quando** chega um webhook válido
- **Então** a resposta é `500`, o evento fica `FAILED` e nenhuma assinatura é gravada
- **E** o reprocessamento (`npm run events:reprocess`), com o Stripe de volta, grava a assinatura

### US-008 — Acompanhar e cancelar minha assinatura

Como cliente logado, quero ver a situação da minha assinatura e poder cancelá-la, mantendo o acesso até o fim do período que já paguei.

#### AC-029 — O cliente vê a situação da assinatura (AC-SUB-02)

- **Dado** um cliente com assinatura `active` e outro sem assinatura
- **Quando** cada um pede `GET /subscriptions/me`
- **Então** o primeiro vê `status`, `plan`, `currentPeriodEnd`, `cancelAtPeriodEnd` e `hasAccess: true`
- **E** o segundo vê `status: null` e `hasAccess: false`

#### AC-031 — Pedir o cancelamento avisa o Stripe e não muda nada aqui ainda (AC-SUB-01)

- **Dado** um cliente com assinatura `active`
- **Quando** ele pede `POST /subscriptions/me/cancel`
- **Então** o Stripe recebe o pedido de cancelar no fim do período e a resposta é `202`, com a data até a qual o acesso vale
- **E** a assinatura no banco continua igual até o webhook chegar

#### AC-032 — O acesso vale até o fim do período e acaba quando a assinatura termina (AC-WH-09)

- **Dado** um cliente que pediu o cancelamento
- **Quando** chega o `customer.subscription.updated` com `cancel_at_period_end: true`
- **Então** o cliente continua com acesso
- **E** quando chega o `customer.subscription.deleted`, ele perde o acesso

### US-009 — Baixar as planilhas

Como assinante, quero baixar as planilhas, que é o que estou pagando.

#### AC-030 — Só quem tem acesso baixa a planilha (AC-DL-01)

- **Dado** uma planilha cadastrada
- **Quando** um cliente com acesso, um cliente sem acesso e um visitante sem login pedem `GET /spreadsheets/:id/download`
- **Então** o cliente com acesso recebe o arquivo `.xlsx` (status `200`)
- **E** o cliente sem acesso recebe `403`, e o visitante recebe `401`

## Fora de escopo

TDD-003 §4, "Não objetivos":

- Troca de plano (upgrade ou downgrade), período de teste grátis, cupons, reembolso e faturas para o cliente.
- Portal do cliente do Stripe e front-end: a demonstração usa Postman, Insomnia ou curl.
- Modo *live* (dinheiro de verdade).
- Planilhas `.xlsx` personalizadas por cliente (worker da RFC-001).
- Fila para os webhooks (W2): o processamento é feito na própria requisição (W1).
- CI no GitHub Actions (etapa 12 do TDD), até o repositório ser publicado.

## Suposições

| ID | Suposição | Status | Resolução |
|---|---|---|---|
| ASM-005 | Dois planos em BRL com valores fictícios: mensal de R$ 29,90 e anual de R$ 299,00, criados pelo `stripe:seed` | confirmada | Khevyn Alef, 2026-12-15, nesta conversa: "R$ 29,90/mês e R$ 299,00/ano" |
| ASM-006 | As planilhas de exemplo são 1 ou 2 arquivos `.xlsx` simples, feitos só para a demonstração | confirmada | Khevyn Alef, 2026-12-16, nesta conversa: "Confirmo" (duas planilhas: alimentação e treinos, em `assets/spreadsheets`) |
| ASM-007 | `past_due` (pagamento atrasado) não dá acesso, sem período de graça | confirmada | Khevyn Alef, 2026-12-13 (RFC-003; TDD-003 §18 nº 1) |
| ASM-008 | O webhook é processado na própria requisição, sem fila | confirmada | Khevyn Alef, 2026-12-13 (RFC-003, W1; TDD-003 §18 nº 2) |
| ASM-009 | `GET /plans` é público e mostra só os planos com `active = true` | confirmada | Khevyn Alef, 2026-12-15, nesta conversa: "Sim, público e só os ativos" |

## Perguntas em aberto

| ID | Pergunta | Status | Resposta |
|---|---|---|---|
| Q-001 | Na versão da API do Stripe que vamos fixar, onde ficam o fim do período (na assinatura ou nos itens) e o vínculo da fatura com a assinatura (`invoice.subscription` ou `invoice.parent.subscription_details.subscription`)? | respondida | T-010, 2026-12-15, eventos reais da API `2026-11-18.endive`: o fim do período fica nos itens (`items.data[0].current_period_end`), e o vínculo da fatura fica em `invoice.parent.subscription_details.subscription` (`invoice.subscription` não existe mais) |
