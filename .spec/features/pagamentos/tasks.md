# Tasks: Pagamentos

> feature: pagamentos

<!--
  Como ler este arquivo (o formato é verificado por `onp-spec audit`):
  - T-xxx = tarefa (código de rastreio, único no projeto inteiro).
  - Toda tarefa referencia em `Refs:` pelo menos uma história de usuário
    (US-xxx) ou critério de aceite (AC-xxx).
  - Toda tarefa lista os arquivos que cria/altera em `Arquivos:` — capriche:
    é o que decide o que `onp-spec plano` roda em PARALELO (arquivos
    disjuntos) e o que roda em sequência.
  - Campos opcionais por tarefa, usados pelo plano de execução:
    `- Modelo: claude-sonnet-5` e `- Esforço: alto` (baixo|medio|alto|xalto|max).
  - Uma tarefa só pode virar [concluida] quando os critérios de aceite dela
    tiverem prova PASS registrada por `onp-spec verify`.
  Status: pendente | em-andamento | concluida
    (atalho: `onp-spec tarefa <feature> <T-xxx> <status>`)
-->

<!--
  As tarefas seguem as etapas do TDD-003 §7, agrupadas nas 3 etapas da spec
  (ver "Divisão em 3 etapas" no spec.md). Uma etapa por vez, cada uma com a
  própria branch e um resumo didático no fim.
  Cada tarefa termina com testes passando e um commit (PRD-000 §5.3).

  ETAPA 1 — Base ............................ T-010 a T-013 (TDD etapas 0 a 3)
  ETAPA 2 — Checkout e webhook .............. T-014 a T-017 (TDD etapas 4 a 7)
  ETAPA 3 — Acesso, cancelamento e falhas ... T-018 a T-021 (TDD etapas 8 a 11)
-->

<!-- ===================== ETAPA 1 — Base ===================== -->

## T-010 — Eventos reais do Stripe salvos como fixtures [concluida]

- Refs: US-007
- Arquivos: test/fixtures/stripe/
- Notas: TDD-003 etapa 0 e §15. **Feita em dupla:** Khevyn cria a conta de teste no Stripe, instala a Stripe CLI e roda `stripe listen --print-json` junto com `stripe trigger <tipo>` para os 6 tipos tratados (`checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`). Claude limpa os dados pessoais (e-mail, nome, endereço) e salva um JSON por tipo. Responde a Q-001: em que campo ficam o fim do período e o vínculo da fatura com a assinatura. **Resultado (2026-12-15):** API `2026-11-18.endive`; respostas da Q-001 registradas na spec. Os eventos foram gerados com `stripe trigger` e lidos com `stripe events list` (sem precisar do `stripe listen`). Dois deles não são de assinatura: o `checkout.session.completed` é de pagamento avulso (`mode: payment`) e o `invoice.payment_failed` é de fatura avulsa (`parent: null`). Eles servem para testar o caminho "ignorar". Um checkout de assinatura de verdade será capturado na etapa 2, com o nosso próprio checkout. Commit: `test: fixtures de eventos reais do Stripe`.

## T-011 — Tabelas de planos, assinaturas, eventos e planilhas, mais as variáveis do Stripe [concluida]

- Refs: AC-013, US-004
- Arquivos: prisma/schema.prisma, prisma/migrations/, src/shared/config/env.ts, src/shared/config/env.test.ts, .env.example, .env.test
- Notas: TDD-003 etapa 1, §5.3 e §5.10. Models `Plan`, `Subscription`, `StripeEvent` e `Spreadsheet`, enums `SubscriptionStatus` e `StripeEventStatus`, e o campo `stripeCustomerId` no `User`. O `env.ts` ganha `STRIPE_SECRET_KEY` (precisa começar com `sk_test_`), `STRIPE_WEBHOOK_SECRET` (`whsec_`) e `APP_URL`. Para testar sem mexer no `process.env`, o `env.ts` passa a exportar `parseEnv(values)`, e o `env` continua sendo `parseEnv(process.env)`. Commit: `feat(payments): modelo de dados de planos, assinaturas e eventos`.

## T-012 — Gateway do Stripe atrás de uma interface, Stripe falso e mapeadores [concluida]

- Refs: US-007
- Arquivos: package.json, package-lock.json, src/shared/payments/payment-gateway.ts, src/shared/payments/stripe-gateway.ts, src/shared/payments/stripe-webhook-verifier.ts, src/shared/payments/stripe-mappers.ts, src/shared/payments/stripe-mappers.test.ts, test/fakes/fake-payment-gateway.ts, test/helpers/stripe-webhook.ts
- Notas: TDD-003 etapa 2, §5.1 e §9.1. Nova dependência: `stripe`, com `apiVersion` fixada numa constante em `stripe-gateway.ts`. Depende da T-010: os testes dos mapeadores (`toSubscriptionSnapshot`, `extractSubscriptionId`) usam as fixtures reais. O Stripe falso guarda as assinaturas num `Map`, registra as chamadas e tem `failNextRetrieve()`. O `stripe-webhook.ts` assina eventos de teste com `generateTestHeaderString`. Commit: `feat(payments): gateway do Stripe atrás de interface`.
- Esforço: alto

## T-013 — Planos criados no Stripe pelo seed e listados em GET /plans [concluida]

- Refs: AC-014, US-005
- Arquivos: scripts/stripe-seed.ts, src/routes/catalog.routes.ts, src/controllers/catalog.controller.ts, src/services/catalog.service.ts, src/repositories/catalog.repository.ts, src/routes/catalog.routes.test.ts, src/app.ts, package.json
- Notas: TDD-003 etapa 3 e §17. `npm run stripe:seed` é idempotente: procura o preço pelo `lookup_key` antes de criar, e grava ou atualiza a tabela `plans`. Valores dos planos: ASM-005. Commit: `feat(catalog): planos sincronizados com o Stripe`.

<!-- ============ ETAPA 2 — Checkout e webhook ============ -->

## T-014 — Checkout com Stripe Checkout [concluida]

- Refs: AC-015, AC-016, AC-017, AC-018, AC-019
- Arquivos: src/routes/payments.routes.ts, src/controllers/payments.controller.ts, src/schemas/payments.schema.ts, src/services/checkout.service.ts, src/routes/checkout.routes.test.ts, src/services/access-policy.ts, src/services/access-policy.test.ts, src/services/subscriptions.service.ts, src/repositories/subscriptions.repository.ts, src/repositories/users.repository.ts, src/repositories/catalog.repository.ts, src/app.ts, src/server.ts
- Notas: TDD-003 etapa 4, §5.4 e §5.7. A regra de acesso (`hasAccess`, `userHasAccess`) foi antecipada para cá (ver "Divisão em 3 etapas" na spec). O `createApp` passa a receber o `paymentGateway`, para os testes usarem o Stripe falso. Chaves de idempotência: `customer:<userId>` e `checkout:<userId>:<planId>:<janela de 10 min>`. Falha do Stripe → `502`. Commit: `feat(payments): checkout com Stripe Checkout`.

## T-015 — Webhook com verificação de assinatura [concluida]

- Refs: AC-020, AC-021
- Arquivos: src/routes/webhook.routes.ts, src/controllers/webhook.controller.ts, src/services/webhook.service.ts, src/repositories/stripe-events.repository.ts, src/routes/webhook.routes.test.ts, src/app.ts
- Notas: TDD-003 etapa 5 e §5.5. A rota usa `express.raw` e é registrada **antes** do `express.json()`. Nada é gravado antes de a assinatura ser verificada. Pode andar junto com a T-013/T-014, se os arquivos não se cruzarem (os três mexem em `src/app.ts`). Commit: `feat(payments): webhook com verificação de assinatura`.

## T-016 — Processamento idempotente dos eventos [concluida]

- Refs: AC-022, AC-023, AC-024, AC-025
- Arquivos: src/services/webhook.service.ts, src/repositories/stripe-events.repository.ts, src/routes/webhook.routes.test.ts, src/services/subscriptions.service.ts, src/repositories/subscriptions.repository.ts, src/repositories/catalog.repository.ts, src/repositories/users.repository.ts, src/repositories/transaction.ts, src/shared/database/prisma.ts, src/app.ts
- Notas: TDD-003 etapa 6 e §5.6. `processStripeEvent(eventId)`: tabela `stripe_events` como caixa de entrada, `UPDATE` condicional dentro da transação (resolve o duplicado em paralelo) e *upsert* que grava o estado, sem somar. Depende da T-015. Commit: `feat(payments): processamento idempotente de eventos`.
- Esforço: alto

## T-017 — Estado sempre buscado no Stripe (eventos fora de ordem) [concluida]

- Refs: AC-026, AC-027
- Arquivos: src/services/webhook.service.ts, src/routes/webhook.routes.test.ts, src/services/subscriptions.service.ts, src/app.ts
- Notas: TDD-003 etapa 7 e §5.6 (O2). O conteúdo do evento nunca vira estado: vale o `retrieveSubscription` de agora. O usuário vem de `metadata.userId` ou do `stripeCustomerId`. Depende da T-016. Commit: `feat(subscriptions): estado sincronizado com o Stripe`.

<!-- ====== ETAPA 3 — Acesso, cancelamento e falhas ====== -->

## T-018 — Minha assinatura, downloads e pagamento atrasado [concluida]

- Refs: AC-028, AC-029, AC-030
- Arquivos: src/routes/subscriptions.routes.ts, src/controllers/subscriptions.controller.ts, src/services/subscriptions.service.ts, src/repositories/subscriptions.repository.ts, src/routes/subscriptions.routes.test.ts, src/routes/downloads.routes.ts, src/controllers/downloads.controller.ts, src/services/downloads.service.ts, src/repositories/downloads.repository.ts, src/routes/downloads.routes.test.ts, src/routes/webhook.routes.test.ts, assets/spreadsheets/, prisma/seed.ts, package.json, src/app.ts
- Notas: TDD-003 etapa 8, §5.2 e §5.7. `GET /subscriptions/me`, `GET /spreadsheets` e `GET /spreadsheets/:id/download`. `npm run db:seed` cadastra as planilhas de exemplo (ASM-006). **Resultado (2026-12-16):** a assinatura "atual" é a mais recente que dá acesso, ou a mais recente (TDD-003 §5.3); o `userHasAccess` usa a mesma escolha. Duas planilhas de exemplo (`planilha-alimentacao.xlsx`, `planilha-treinos.xlsx`), geradas sem dependência nova. O download usa `path.basename` e `res.download` com `root`, para nunca sair de `assets/spreadsheets`. Commit: `feat(subscriptions): regra de acesso e download`.

## T-019 — Cancelamento ao fim do período [concluida]

- Refs: AC-031, AC-032
- Arquivos: src/routes/subscriptions.routes.ts, src/controllers/subscriptions.controller.ts, src/services/subscriptions.service.ts, src/routes/subscriptions.routes.test.ts, src/routes/webhook.routes.test.ts, src/routes/checkout.routes.test.ts, src/app.ts
- Notas: TDD-003 etapa 9 e §5.8. O pedido só avisa o Stripe (`cancelAtPeriodEnd`). O banco muda depois, pelo webhook, como no P1. **Resultado (2026-12-16):** o `SubscriptionsService` passa a receber o `paymentGateway`. Resposta `202 { message, accessUntil }`, com a data no fuso de São Paulo (`15/01/2027`). Sem assinatura ativa → `404`; falha do Stripe → `502`. Commit: `feat(subscriptions): cancelamento ao fim do período`.

## T-020 — Falhas e reprocessamento de eventos [concluida]

- Refs: AC-033
- Arquivos: src/services/webhook.service.ts, src/repositories/stripe-events.repository.ts, src/app.ts, src/routes/webhook.routes.test.ts, scripts/reprocess-events.ts, test/reprocess-events.test.ts, package.json
- Notas: TDD-003 etapa 10 e §5.9. Erro → transação desfeita, evento `FAILED` com `lastError`, resposta `500`. `npm run events:reprocess` reprocessa os `FAILED` e os `RECEIVED` com mais de 5 minutos. O teste fica em `test/`, não em `scripts/` como no TDD §9.2, porque o `npm test` só procura testes em `src/` e `test/`. **Resultado (2026-12-16):** o `markFailed` também é condicional (não desfaz um `PROCESSED` de outro processo), e o `lastError` é cortado em 500 caracteres. O `createWebhookService` saiu do `createApp` para o app e o comando montarem o MESMO service. Um evento que falha no reprocessamento não impede os outros; o comando sai com código 1 se algum falhar. Commit: `feat(payments): falhas e reprocessamento de eventos`.
- Esforço: alto

## T-021 — README com a demonstração do pagamento [concluida]

- Refs: US-006, US-007, US-008, US-009
- Arquivos: README.md
- Notas: TDD-003 etapa 11 e §9.4. Passo a passo com a Stripe CLI, cartões de teste (`4242…`, `4000 0000 0000 0002`, `4000 0000 0000 0341`) e limitações conhecidas (corrida entre eventos diferentes, O3 não adotada; payload com dados pessoais guardado). Pronto quando o roteiro funciona do zero numa pasta limpa. **Situação (2026-12-16):** README escrito e comandos da Stripe CLI conferidos com `--help` (v1.56.4); `db:seed` e `events:reprocess` executados no banco local. Fechada por decisão de Khevyn Alef em 2026-12-16 ("pode fechar a t021 e juntar a main"). **Pendente:** o roteiro manual de ponta a ponta com a conta de teste, a ser feito depois, passo a passo, em dupla com o Claude. Commit: `docs: demonstração do fluxo de pagamento`.
