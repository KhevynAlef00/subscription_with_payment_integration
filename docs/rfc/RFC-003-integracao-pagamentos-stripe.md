# RFC-003: Definir como integrar o Stripe para que pagamento, assinatura e acesso continuem corretos quando algo falha

| Campo | Valor |
|---|---|
| **Impacto** | HIGH: é o núcleo do projeto (PRD-000 §1.3). Define o fluxo de checkout, como os webhooks são recebidos e processados, como o acesso às planilhas é liberado e como tudo isso é testado e entregue no CI. Errar aqui significa cobrar sem liberar acesso, liberar acesso sem cobrar ou estender uma assinatura duas vezes |
| **Status** | COMPLETE: decidido em 2026-12-13 (ver "Resultado") |
| **Driver** | Khevyn Alef |
| **Approver** | Khevyn Alef |
| **Contributors** | n/a (projeto individual) |
| **Informed** | Avaliadores técnicos que lerem o repositório (PRD-000 §4.1) |
| **Due Date** | TBD (precisa estar decidida antes do TDD dos módulos `payments` e `subscriptions`) |
| **Resources** | [PRD-000](../prds/000-projeto-acompanhado-video-luidpadre.md) · [PRD-001](../prds/001-definicoes-iniciais-produto.md) · [RFC-001](RFC-001-stack-e-arquitetura.md) · [RFC-002](RFC-002-cadastro-autenticacao-autorizacao.md) · **TDD: [TDD-003](../tdd/TDD-003-pagamentos-assinaturas.md)** · seção "Referências" |
| **Criado em** | 2026-12-13 |
| **Última atualização** | 2026-12-26 |

> **Requisitos de entrada:** esta RFC usa como requisitos a tabela de problemas reais (PRD-000 §2.2, citada no PRD como "2.3"), os cenários de negócio (§2.4) e os critérios de sucesso (§5). Cada decisão abaixo aponta qual desses itens ela atende.

---

## Contexto (Background)

**Estado atual**
O backend existe como esqueleto (RFC-001: Node.js + TypeScript + Express 5 + Prisma 7 + PostgreSQL + BullMQ/Redis + Zod, monólito modular em camadas). Os módulos `src/modules/payments` e `src/modules/subscriptions` estão vazios, o `schema.prisma` não tem nenhum model, não há testes, CI nem commits no repositório. A RFC-002 (cadastro e autenticação) ainda não foi decidida.

O PRD-000 fixou o provedor: **Stripe em ambiente de teste**. Ele também mudou o objetivo do projeto: o repositório é a **evidência técnica para um avaliador** (CTO, tech lead) e segue o vídeo do CTO da Losef, cuja ideia central é:

> Integrar dois sistemas que estão funcionando é relativamente fácil. **O desafio real aparece quando um deles falha.**

**Problema / oportunidade**
Uma integração de assinatura "que funciona no caminho feliz" leva uma tarde. O PRD-000 pede algo diferente: uma integração que continua correta quando:

| # | Problema (PRD-000 §2.2) | O que pode dar errado sem tratamento |
|---|---|---|
| P1 | Confirmação independente do navegador | Usuário paga, fecha a aba e nunca recebe acesso; ou alguém abre `/success` direto e ganha acesso sem pagar |
| P2 | Autenticidade do aviso | Qualquer pessoa manda um POST falso para `/webhooks/stripe` e libera acesso |
| P3 | Idempotência | Stripe reenvia o mesmo evento e a assinatura é estendida duas vezes |
| P4 | Eventos fora de ordem | `subscription.updated (active)` chega depois de `subscription.deleted` e reativa uma assinatura cancelada |
| P5 | Falhas de integração | Pagamento recusado, Stripe fora do ar, banco caindo no meio do processamento |

Para cada um, há mais de uma forma razoável de resolver, com custos diferentes. Esta RFC escolhe uma por tema.

**Por que agora**
- É a próxima peça depois da stack (RFC-001), e é a peça que o avaliador vai procurar primeiro.
- O model de assinatura e a tabela de eventos definem o schema do banco. Mudar depois exige migração.
- A estratégia de testes precisa ser decidida antes do código: os testes dos casos difíceis são critério de sucesso (PRD-000 §5.2), não um extra.

**O que acontece se não decidirmos**
- O projeto vira mais uma "integração com Stripe que funciona na demo": exatamente o que o vídeo diz que não diferencia um candidato.
- Decisões de idempotência e ordem são tomadas implicitamente, dentro do código, e não ficam explicáveis numa entrevista ("por que você fez assim?").

---

## Escopo

**Dentro:**
- Fluxo de checkout de uma assinatura (escolher plano → pagar → acesso liberado).
- Recebimento, verificação, deduplicação e processamento de webhooks do Stripe.
- Modelo de estado local da assinatura e regra de acesso às planilhas.
- Cancelamento pelo usuário.
- Estratégia de testes, CI e ambiente local para essa parte.

**Fora:**
- Cadastro, login e sessão (RFC-002). Esta RFC assume que existe um usuário autenticado com `userId` (Premissa 3).
- Upgrade/downgrade de plano, cupons, trial, reembolsos, notas fiscais, impostos, múltiplas moedas.
- Dinheiro real e modo *live* do Stripe (PRD-000 §2.5).
- Geração e entrega das planilhas em si (módulo `downloads`). Aqui só a regra que diz **se** o usuário pode baixar.

---

## Premissas (Assumptions)

| # | Premissa | Owner | Confiança | Gatilho de invalidação |
|---|---|---|---|---|
| 1 | O projeto roda só no modo de teste do Stripe; não há dinheiro real nem obrigações fiscais | Driver | Alta | Decisão de vender de verdade (PRD-000 diz que isso fica para depois) |
| 2 | O volume é de demonstração: dezenas de eventos por dia, um único processo de API | Driver | Alta | Projeto virar produto com clientes reais |
| 3 | Existe um usuário autenticado com `userId` e e-mail antes do checkout. A RFC-002 decidiu por cadastro simples com e-mail e senha, **sem verificação de e-mail** na v1 | Driver | Alta | RFC-002 decidir por um fluxo de "checkout primeiro, conta depois" |
| 4 | O Stripe entrega eventos **pelo menos uma vez** e **sem garantia de ordem**, e reenvia quando não recebe 2xx (documentação oficial de webhooks) | Driver | Alta | Mudança na política do Stripe |
| 5 | No modo de teste, o Stripe reenvia um evento falho poucas vezes num intervalo de horas (no modo *live* são até 3 dias). Por isso o sistema não pode depender só do reenvio do Stripe para se recuperar | Driver | Média (confirmar na documentação na hora de implementar) | Documentação indicar outra política |
| 6 | Haverá 1 ou 2 planos (ex.: mensal e anual), com preços criados no Stripe por script, e não pelo painel à mão | Driver | Alta | Necessidade de planos dinâmicos criados por admin |
| 7 | O avaliador gasta poucos minutos no repositório: o que não estiver no README e nos testes, na prática, não existe (PRD-000 §4.1) | Driver | Alta | n/a |

---

## Critérios de decisão

Definidos **antes** das opções. Cada opção recebe nota de **1 a 5** por critério; a nota final é **Σ (nota × peso)**. Máximo: **190** (5 × 38).

| Prioridade | Critério | O que mede | Peso |
|---|---|---|---|
| 1 | **Correção sob falha** | Resolve P1 a P5 sem efeitos duplicados, perdidos ou invertidos | **10** |
| 2 | **Testabilidade** | Dá para provar o comportamento com testes automatizados rápidos e determinísticos, rodando no CI sem chaves reais | **9** |
| 3 | **Clareza para o avaliador** | Um tech lead entende a solução lendo o código e o README em poucos minutos; o autor consegue explicar numa entrevista (PRD-000 §3.2 e Princípio 6) | **8** |
| 4 | **Aderência à prática recomendada** | Segue o que a documentação do Stripe e o mercado recomendam | **6** |
| 5 | **Esforço** | Quanto código, infraestrutura e tempo exige (5 = menor esforço) | **5** |

**Must-haves** (eliminam a opção):
- **M1:** o acesso nunca é liberado pela página de retorno do navegador (P1, PRD-000 §5.1).
- **M2:** todo webhook tem a assinatura verificada antes de qualquer efeito (P2).
- **M3:** nenhum segredo real versionado; testes rodam no CI sem chave do Stripe (PRD-000 §5.3).

**Regra de decisão:** vence a maior nota entre as opções que atendem aos must-haves. Diferença menor que 10 pontos (~5% do máximo) é **empate técnico**, decidido pelo Princípio 1 do PRD-000: *pequeno, bem organizado e consistente vence grande e incompleto*.

---

## Dados relevantes

- **Entrega:** o Stripe documenta que pode enviar o mesmo evento mais de uma vez e que **não garante a ordem** de entrega. A recomendação oficial é registrar os IDs de eventos já processados e, quando a ordem importa, buscar o objeto atual na API.
- **Assinatura do webhook:** cada envio traz o cabeçalho `Stripe-Signature` (HMAC-SHA256 do corpo **bruto** com um timestamp). O SDK oferece `stripe.webhooks.constructEvent(rawBody, header, secret)`, que valida assinatura e tolerância de tempo (protege contra *replay*). Se o Express fizer o parse do JSON antes, a verificação falha.
- **Testes sem rede:** o SDK expõe `stripe.webhooks.generateTestHeaderString(...)`, que gera um cabeçalho válido para um payload e um segredo de teste. Isso permite testar a rota de webhook de ponta a ponta sem falar com o Stripe.
- **Ferramentas de teste do Stripe:** a Stripe CLI (`stripe listen --forward-to`, `stripe trigger`, `stripe events resend`) encaminha e reenvia eventos reais do modo de teste para a máquina local, e há cartões de teste para aprovação, recusa (`4000 0000 0000 0002`) e falha na cobrança de renovação (`4000 0000 0000 0341`).
- **Mudança recente na API:** nas versões mais novas da API, os campos de período (`current_period_end`) passaram da assinatura para os itens da assinatura. A versão da API deve ser **fixada** no cliente do SDK e o mapeamento confirmado nessa versão.
- **Retorno rápido:** a documentação recomenda responder 2xx rapidamente, antes de lógica demorada, para evitar *timeouts* e reenvios.

---

## Parte 1: Fluxo de checkout (atende P1, cenário "pagamento aprovado")

### Opção K0: Não decidir: liberar o acesso quando o usuário volta para a página de sucesso
O backend cria a cobrança e, quando o navegador chega em `/success?session_id=...`, marca a assinatura como ativa.
- **Contra:** viola **M1**. Se o usuário fechar a aba, nunca recebe acesso. É o anti-padrão que o vídeo e o PRD citam pelo nome. **Desclassificada**; fica aqui só para registrar por que não.

### Opção K1: Stripe Checkout hospedado (`mode: 'subscription'`) ⭐
O backend cria uma `Checkout Session` com o `price` do plano, o `customer` do usuário e `client_reference_id = userId`, e redireciona o usuário para a página do Stripe. O acesso só é liberado pelo webhook. A página `/success` apenas mostra "processando" e consulta o **nosso** backend.
- **Prós:** o Stripe cuida do formulário de cartão, 3-D Secure, recusa na hora e PCI. Menos código e o foco fica nos webhooks, que é o que o PRD valoriza. Fluxo mais comum no mercado para assinaturas.
- **Contras:** menos controle visual; depende do redirecionamento.

### Opção K2: Payment Element embutido + API de Subscriptions
O backend cria a `Subscription` com `payment_behavior: 'default_incomplete'` e o front confirma o pagamento com o Payment Element.
- **Prós:** controle total da experiência; mostra domínio da API em mais detalhes.
- **Contras:** precisa de front-end com Stripe.js, trata estados `incomplete` e 3-D Secure manualmente e tem mais superfície para bugs. Esse esforço não aparece nos critérios de sucesso do PRD.

### Opção K3: Payment Links
Links de pagamento criados no painel, com `client_reference_id` na URL.
- **Prós:** quase zero código de checkout.
- **Contras:** o backend não controla a criação (difícil impedir assinatura duplicada para o mesmo usuário); o vínculo com o usuário depende de um parâmetro de URL. Mostra pouco para o avaliador.

| Opção | Correção (×10) | Testab. (×9) | Clareza (×8) | Prática (×6) | Esforço (×5) | **Total** |
|---|---|---|---|---|---|---|
| K0 | desclassificada (M1) | | | | | n/a |
| **K1 ⭐** | 5 → 50 | 4 → 36 | 5 → 40 | 5 → 30 | 4 → 20 | **176** |
| K2 | 4 → 40 | 3 → 27 | 3 → 24 | 5 → 30 | 2 → 10 | **131** |
| K3 | 3 → 30 | 3 → 27 | 4 → 32 | 3 → 18 | 5 → 25 | **132** |

**Recomendação: K1**, com estas regras:
1. Um `Customer` do Stripe por usuário, criado na primeira compra e guardado em `users.stripeCustomerId` (com `metadata.userId` no Stripe, para o caminho inverso).
2. Antes de criar a sessão, o backend verifica se o usuário **já tem assinatura que dá acesso** e recusa com `409`. Isso evita duas assinaturas pagas para a mesma pessoa.
3. Chamadas que criam objetos no Stripe usam **chave de idempotência** (`idempotencyKey`), para que um duplo clique ou um *retry* de rede não crie duas sessões ou dois customers.
4. O `priceId` vem de uma lista de planos validada no backend (Zod), nunca direto do corpo da requisição.

---

## Parte 2: Recebimento e processamento de webhooks (atende P2, P5)

Comum a todas as opções válidas (must-have M2):
- A rota `POST /webhooks/stripe` é registrada **antes** do `express.json()` global e usa `express.raw({ type: 'application/json' })`.
- Assinatura inválida, ausente ou fora da tolerância de tempo → `400` sem nenhum efeito e com log.
- Eventos de tipos que não tratamos → `200` (só registrados), para o Stripe não reenviar para sempre.

### Opção W0: Confiar no corpo do POST sem verificar a assinatura
**Desclassificada** (M2). Registrada porque é o erro mais comum em tutoriais.

### Opção W1: Verificar, registrar e processar na própria requisição ⭐
O handler verifica a assinatura, grava o evento na tabela `stripe_events` (a "caixa de entrada") e processa o efeito **na mesma transação do banco**. Sucesso → `200`. Falha → a transação é desfeita, o evento fica marcado como `FAILED` e a resposta é `500`, e o Stripe reenvia.
- **Prós:** um único caminho de código, fácil de ler e de testar com `supertest`. A tabela de eventos já serve para deduplicação, auditoria e reprocessamento manual.
- **Contras:** a resposta espera o processamento (inclui uma chamada à API do Stripe, ver Parte 4). Depende do reenvio do Stripe para se recuperar, que no modo de teste é curto (Premissa 5). Por isso entra um comando de reprocessamento (`npm run events:reprocess`) que reexecuta eventos `FAILED`.

### Opção W2: Verificar, registrar, responder 200 e processar num worker (BullMQ)
O handler só verifica, grava em `stripe_events` com status `PENDING`, enfileira o ID do evento e responde `200`. Um worker processa com *retry* e *backoff* exponencial.
- **Prós:** segue à risca a recomendação de responder rápido. O controle de *retry* é nosso, não do Stripe. Usa a fila já prevista na RFC-001.
- **Contras:** mais peças (Redis, processo worker, estado `PENDING`/`PROCESSING`), testes precisam rodar o worker ou chamar o processador diretamente, e mais coisas para o avaliador entender. Exige tratar o caso "gravou no banco mas não enfileirou" (um *job* de varredura de eventos `PENDING` antigos).

| Opção | Correção (×10) | Testab. (×9) | Clareza (×8) | Prática (×6) | Esforço (×5) | **Total** |
|---|---|---|---|---|---|---|
| W0 | desclassificada (M2) | | | | | n/a |
| **W1 ⭐** | 4 → 40 | 5 → 45 | 5 → 40 | 3 → 18 | 5 → 25 | **168** |
| W2 | 5 → 50 | 4 → 36 | 4 → 32 | 5 → 30 | 3 → 15 | **163** |

**Recomendação: W1**, por **empate técnico** (5 pontos de diferença) decidido pelo Princípio 1 do PRD-000. A condição é escrever o processamento numa função isolada, `processStripeEvent(eventId)`, que não sabe se foi chamada pelo handler HTTP ou por um worker. Assim, migrar para W2 é mudar **quem chama** a função, não a função. Essa evolução vai para "Limitações conhecidas" no README, o que o PRD considera um ponto forte (Princípio 5).

> **Decidido (2026-12-13): W1.** W2 fica registrada como evolução em "Limitações conhecidas".

---

## Parte 3: Idempotência (atende P3, cenário "webhooks duplicados")

### Opção I0: Nenhuma
Cada entrega gera efeito. Duas entregas de `invoice.paid` = assinatura estendida duas vezes. Falha em P3.

### Opção I1: Deduplicar pelo ID do evento
`stripe_events.id` (o `evt_...` do Stripe) é chave primária. A inserção acontece na mesma transação do efeito; se o ID já existe com status `PROCESSED`, responde `200` sem fazer nada. Duas entregas simultâneas: a segunda bate na restrição única (erro `P2002` do Prisma) e também responde `200`.
- **Contra:** não protege contra **eventos diferentes que descrevem o mesmo fato** (ex.: `invoice.paid` e `customer.subscription.updated` da mesma renovação). Se o efeito for "somar 30 dias", os dois somam.

### Opção I2: Efeitos idempotentes por natureza
O efeito nunca é "somar", e sim "gravar o estado": `status = active`, `currentPeriodEnd = <data que veio do Stripe>`. Aplicar duas vezes dá o mesmo resultado.
- **Contra:** sozinha, processa e loga o mesmo evento várias vezes e não deixa registro do que já foi visto.

### Opção I3: I1 + I2 (defesa em duas camadas) ⭐
Deduplicação por ID **e** efeitos que só gravam estado. A primeira camada evita trabalho repetido e dá rastreabilidade; a segunda garante que, mesmo que algo escape da primeira, o resultado continua certo.

| Opção | Correção (×10) | Testab. (×9) | Clareza (×8) | Prática (×6) | Esforço (×5) | **Total** |
|---|---|---|---|---|---|---|
| I0 | 1 → 10 | 5 → 45 | 5 → 40 | 1 → 6 | 5 → 25 | **126** |
| I1 | 3 → 30 | 5 → 45 | 5 → 40 | 4 → 24 | 4 → 20 | **159** |
| I2 | 4 → 40 | 4 → 36 | 4 → 32 | 3 → 18 | 4 → 20 | **146** |
| **I3 ⭐** | 5 → 50 | 5 → 45 | 4 → 32 | 5 → 30 | 4 → 20 | **177** |

**Recomendação: I3.** Junto com a chave de idempotência nas chamadas de saída (Parte 1, regra 3), o sistema fica idempotente nos dois sentidos: no que **recebe** do Stripe e no que **envia** para ele.

---

## Parte 4: Eventos fora de ordem (atende P4, P5, cenário "assinatura cancelada")

### Opção O0: Aplicar o payload na ordem em que chega
O último evento recebido vence. Falha em P4: um `updated (active)` atrasado reativa uma assinatura já cancelada.

### Opção O1: Comparar o timestamp do evento
Guardar em cada assinatura o `created` do último evento aplicado e ignorar eventos mais antigos.
- **Prós:** sem chamadas extras à API.
- **Contras:** `created` tem precisão de segundos (dois eventos no mesmo segundo empatam); o evento ignorado pode conter um dado que o mais novo não tem; é uma regra sutil, fácil de errar e difícil de explicar.

### Opção O2: Tratar o evento como "sinal" e buscar o estado atual no Stripe ⭐
Para qualquer evento de assinatura (`checkout.session.completed`, `customer.subscription.created/updated/deleted`, `invoice.paid`, `invoice.payment_failed`), o processador extrai o ID da assinatura, chama `stripe.subscriptions.retrieve(id)` e grava esse **retrato atual** no banco (*upsert*). A ordem de chegada deixa de importar: qualquer evento leva ao mesmo estado final, que é o estado verdadeiro no Stripe.
- **Prós:** correção mais simples de argumentar ("o Stripe é a fonte da verdade, o banco é um cache"). É exatamente o que o PRD-000 §2.2 pede ("consultar o estado atual da assinatura quando necessário"). Também resolve o evento que chega **antes** de conhecermos a assinatura (o `userId` vem de `metadata` / `client_reference_id`).
- **Contras:** uma chamada à API por evento (irrelevante no volume da Premissa 2); se o Stripe estiver fora, o processamento falha e precisa de *retry* (coberto pela Parte 2). Nos testes, o cliente do Stripe é substituído por um *fake*.

### Opção O3: Híbrido (O2 + guarda de timestamp)
O2, mas guardando também `lastSyncedAt` para ignorar um retrato mais velho que o já gravado (caso de duas chamadas concorrentes à API).
- **Prós:** fecha a corrida rara entre dois processamentos simultâneos.
- **Contras:** mais uma regra para explicar e testar, para um caso que, com um único processo (Premissa 2) e transação, é muito improvável.

| Opção | Correção (×10) | Testab. (×9) | Clareza (×8) | Prática (×6) | Esforço (×5) | **Total** |
|---|---|---|---|---|---|---|
| O0 | 1 → 10 | 5 → 45 | 5 → 40 | 1 → 6 | 5 → 25 | **126** |
| O1 | 3 → 30 | 4 → 36 | 2 → 16 | 3 → 18 | 4 → 20 | **120** |
| **O2 ⭐** | 5 → 50 | 4 → 36 | 5 → 40 | 5 → 30 | 4 → 20 | **176** |
| O3 | 5 → 50 | 4 → 36 | 3 → 24 | 5 → 30 | 3 → 15 | **155** |

**Recomendação: O2.** A corrida que O3 resolve vai para "Limitações conhecidas", com a observação de que a correção passa por O3 ou por uma trava por assinatura (`SELECT ... FOR UPDATE`).

---

## Parte 5: Regra de acesso às planilhas (atende cenários "pagamento recusado" e "assinatura cancelada")

### Opção A1: Calcular o acesso na hora, a partir do retrato local da assinatura ⭐
Função pura `hasAccess(subscription, now)` no service de `subscriptions` (alinhada à RFC-002, Parte 4: *entitlements* separados de papéis). Sem flag gravada.

### Opção A2: Gravar uma flag `hasAccess` atualizada pelos webhooks
- **Contra:** a flag pode ficar desatualizada se um evento se perder, e precisa de um *job* para expirar acessos. São dois lugares que dizem a mesma coisa.

**Recomendação: A1.** Regra proposta para a v1:

| Status no Stripe | Acesso? | Por quê |
|---|---|---|
| `active`, `trialing` | ✅ | Pagou (ou está em teste) |
| `active` com `cancel_at_period_end = true` | ✅ até o fim do período | Cancelou, mas já pagou o ciclo; o Stripe muda para `canceled` no fim |
| `past_due` | ❌ (decidido em 2026-12-13: sem período de graça na v1) | Renovação recusada. Regra mais simples: sem pagamento em dia, sem acesso. Se o Stripe conseguir cobrar numa nova tentativa, o status volta para `active` e o acesso volta sozinho |
| `canceled`, `unpaid`, `incomplete`, `incomplete_expired`, `paused` | ❌ | Sem pagamento válido |

**Cancelamento pelo usuário:** `POST /subscriptions/me/cancel` chama o Stripe com `cancel_at_period_end: true` e **não** altera o banco diretamente. O estado local muda quando chega o webhook. É o mesmo princípio de P1: o banco só reflete o que o Stripe confirmou.

---

## Parte 6: Testes, CI e ambiente (atende PRD-000 §5.2 e §5.3)

### Opção T1: Só testes manuais com a Stripe CLI
**Desclassificada** como estratégia principal: não atende ao critério de sucesso "testes automatizados" nem roda no CI sem chaves (M3). Continua útil como **demonstração**.

### Opção T2: Testes contra o Stripe real (modo de teste) no CI
- **Contras:** precisa de chave secreta no CI, depende de rede, é lento e instável, e eventos assíncronos não chegam no runner do GitHub. Ruim para M3 e para testabilidade.

### Opção T3: Pirâmide com Stripe substituído por um *fake* + banco real ⭐
1. **Unitários** (sem banco, sem HTTP): `hasAccess`, mapeamento Stripe → model local, funções de política.
2. **Integração** (Postgres real via Docker, Stripe *fake* atrás de uma interface `PaymentGateway`): `POST /webhooks/stripe` com payload assinado por `generateTestHeaderString` e um segredo de teste. Cobre a matriz abaixo.
3. **Demonstração manual** (README): `stripe listen` + `stripe trigger` + cartões de teste, com um GIF ou vídeo curto do fluxo completo.

| Opção | Correção (×10) | Testab. (×9) | Clareza (×8) | Prática (×6) | Esforço (×5) | **Total** |
|---|---|---|---|---|---|---|
| T1 | desclassificada (M3) | | | | | n/a |
| T2 | 4 → 40 | 2 → 18 | 3 → 24 | 2 → 12 | 2 → 10 | **104** |
| **T3 ⭐** | 4 → 40 | 5 → 45 | 5 → 40 | 5 → 30 | 3 → 15 | **170** |

**Matriz mínima de testes de integração** (cada linha é um teste com nome legível, porque os nomes são parte da documentação para o avaliador):

| Cenário | Origem no PRD | Resultado esperado |
|---|---|---|
| Pagamento aprovado: `checkout.session.completed` | §2.4, §5.1 | Assinatura `active`, `hasAccess = true` |
| Acesso **não** é liberado ao visitar `/success` sem webhook | P1, M1 | `hasAccess = false` |
| Assinatura inválida ou ausente | P2 | `400`, nenhuma linha gravada |
| Mesmo evento entregue 2 vezes | P3, §2.4 | Um único efeito, segunda resposta `200` |
| Mesmo evento entregue 2 vezes **em paralelo** | P3 | Um único efeito, nenhuma resposta `500` |
| Dois eventos diferentes da mesma renovação | P3 (I2) | `currentPeriodEnd` correto, sem dupla extensão |
| `updated (active)` chega depois de `deleted` | P4 | Continua `canceled` (fonte: retrato do Stripe) |
| Evento de assinatura chega antes do `checkout.session.completed` | P4 | Assinatura criada e vinculada ao usuário certo |
| Renovação recusada: `invoice.payment_failed` → `past_due` | §2.4 | Acesso negado; volta quando o status voltar para `active` |
| Cancelamento: `cancel_at_period_end`, depois `deleted` | §2.4 | Acesso até o fim do período, depois negado |
| Stripe API fora do ar durante o processamento | P5 | `500`, evento `FAILED`, nada gravado pela metade; reprocessamento depois corrige |
| Tipo de evento desconhecido | P5 | `200`, só registrado |

**Ferramenta de testes (decidida: `node --test`, ver abaixo):** a RFC-001 previu **Vitest**, e o `onpspec.config.json` estava com `node --test`, que é o valor padrão gravado pelo `onpspec init`, não uma escolha. O onpspec aceita os dois: `reporter: "tap"` para `node --test` e `reporter: "vitest-json"` para Vitest.

| | `node --test` (nativo do Node) | Vitest |
|---|---|---|
| **Dependências** | Nenhuma: já vem com o Node | Mais uma dependência de desenvolvimento (traz o Vite junto) |
| **TypeScript** | Roda `.ts` removendo os tipos (*type stripping*): só aceita sintaxe "apagável" e ignora o `tsconfig` (ex.: `paths`) | Entende TypeScript e o `tsconfig` de fábrica |
| **Asserções** | `node:assert` (`assert.equal`, `assert.deepEqual`): funciona, mas é menos expressivo | `expect(...).toBe(...)`, mesmo estilo do Jest, o mais conhecido no mercado |
| **Mocks** | `mock.fn` e `mock.method` estáveis; mock de módulo inteiro ainda experimental | `vi.fn`, `vi.mock` de módulo, relógio falso (`vi.useFakeTimers`), tudo estável |
| **Cobertura e *watch*** | Existem, parte ainda marcada como experimental | Estáveis (`--coverage`, `--watch`, interface web opcional) |
| **onpspec** | Funciona com o config atual, sem mudar nada | Trocar para `"testCommand": "npx vitest run --reporter=json --outputFile=.spec/verification/raw.json"`, `"reporter": "vitest-json"` e `"reporterOutputFile"` |
| **Para o avaliador** | Mostra que conhece o Node "puro"; menos comum em vagas | Reconhecido de imediato (estilo Jest); aparece mais em vagas |
| **Material de estudo** | Pouco, por ser mais novo | Muito: tutoriais, exemplos, respostas prontas |

Neste projeto, o Stripe é substituído por um *fake* passado por parâmetro (interface `PaymentGateway`), não por mock de módulo. Isso reduz a vantagem do Vitest nos mocks.

**Decidido (2026-12-13): `node --test`**, carregado com o `tsx` (já é dependência de desenvolvimento do projeto):

```bash
node --import tsx --test --test-reporter=tap "**/*.test.ts"
```

Por que o `--import tsx`: o código importa com extensão `.js` (`import ... from "./app.js"`, exigido pelo `module: nodenext`) e usa sintaxe que não é só "apagável" (ex.: `public readonly` no construtor de `AppError`). O Node sozinho não resolve nenhuma das duas coisas. Testado em 2026-12-13 com Node 24.21: sem `tsx`, `ERR_MODULE_NOT_FOUND`; com `tsx`, o teste passa. Esse comando vira o `npm test` e o `testCommand` do `onpspec.config.json` (reporter `tap`).

**CI (GitHub Actions)**, a cada push e pull request: `npm ci` → `typecheck` → `lint` → `prisma migrate deploy` num serviço Postgres → testes. Sem nenhum segredo do Stripe: os testes usam o *fake* e um segredo de webhook falso.

**Ambiente local:** `docker compose up` (Postgres e Redis já existem) + `npm run db:setup` (migrações + *seed* dos planos; na implementação virou `npm run prisma:migrate` + `npm run db:seed` + `npm run stripe:seed`) + `stripe listen --forward-to localhost:3333/webhooks/stripe`. O `.env.example` ganha `STRIPE_SECRET_KEY=sk_test_...` e `STRIPE_WEBHOOK_SECRET=whsec_...` só como exemplo, e o `env.ts` (Zod) recusa iniciar se a chave não começar com `sk_test_` (reforça a Premissa 1).

**Documentação da API:** OpenAPI gerado a partir dos schemas Zod que já validam as entradas, para não manter duas fontes. A biblioteca exata fica para o TDD.

---

## Esboço do modelo de dados (detalhado no TDD)

| Tabela | Campos principais | Papel |
|---|---|---|
| `users` (RFC-002) | + `stripeCustomerId` (único, opcional) | Vínculo usuário ↔ customer |
| `plans` | `id`, `name`, `stripePriceId` (único), `interval`, `active` | Planos oferecidos; criados por *seed* |
| `subscriptions` | `id`, `userId`, `stripeSubscriptionId` (único), `status`, `planId`, `currentPeriodEnd`, `cancelAtPeriodEnd`, `lastSyncedAt` | Retrato local (cache) do estado no Stripe |
| `stripe_events` | `id` (= `evt_...`, PK), `type`, `status` (`PROCESSED`/`FAILED`/`IGNORED`), `attempts`, `lastError`, `payload` (JSON), `receivedAt`, `processedAt` | Caixa de entrada: deduplicação, auditoria e reprocessamento |

---

## Resumo da proposta

| Tema | Recomendação | Problema atendido |
|---|---|---|
| Checkout | **K1:** Stripe Checkout hospedado; acesso só pelo webhook; idempotency key nas chamadas de saída | P1 |
| Webhooks | **W1:** raw body + `constructEvent`; caixa de entrada `stripe_events`; processamento na mesma transação; `processStripeEvent` isolado para migrar para W2 | P2, P5 |
| Idempotência | **I3:** dedup por `evt_...` + efeitos que gravam estado, nunca somam | P3 |
| Ordem | **O2:** evento é sinal; buscar o retrato atual no Stripe e fazer *upsert* | P4 |
| Acesso | **A1:** `hasAccess(subscription, now)` calculado na hora | Cenários de recusa e cancelamento |
| Testes / CI | **T3:** unitários + integração com Postgres real e Stripe *fake*; GitHub Actions sem segredos; demo com Stripe CLI | §5.2, §5.3 |

**Limitações conhecidas a declarar no README** (PRD-000 Princípio 5):
- Processamento síncrono (W1): uma chamada lenta ao Stripe deixa o webhook lento; evolução prevista para W2.
- Corrida rara entre dois processamentos concorrentes da mesma assinatura (O3 não adotada).
- Sem upgrade/downgrade, trial, cupons nem reembolso.
- Só modo de teste do Stripe.

---

## Action Items

| Ação | Owner | Prazo | Status |
|---|---|---|---|
| 1. Fazer o primeiro commit **local** do repositório (Git, sem GitHub), e um commit por passo daqui em diante; publicar no GitHub fica para depois | Khevyn Alef | Imediato | COMPLETE: primeiro commit em 2026-12-13 (`6e24e99`); um commit por passo desde então |
| 2. Decidir o escopo mínimo da RFC-002 à luz do PRD-000 (Princípio 1) | Khevyn Alef | 2026-12-13 | COMPLETE: só e-mail e senha simples na v1 |
| 3. Confirmar W1 (síncrono) ou W2 (worker) | Khevyn Alef | 2026-12-13 | COMPLETE: W1 |
| 4. Decidir se `past_due` mantém o acesso (período de graça) ou não | Khevyn Alef | 2026-12-13 | COMPLETE: não mantém |
| 5. Escolher a ferramenta de testes (Vitest ou `node --test`) e alinhar RFC-001 e `onpspec.config.json` | Khevyn Alef | 2026-12-13 | COMPLETE: `node --test` com `tsx` |
| 6. Criar conta Stripe de teste, instalar a Stripe CLI e validar `stripe listen` + `stripe trigger checkout.session.completed` localmente | Khevyn Alef | Antes de implementar (etapa 1 do TDD-003) | COMPLETE: validado em 2026-12-15, com um evento real de cada tipo salvo em `test/fixtures/stripe/` (commit `e5adaf5`); demonstração completa com a Stripe CLI em 2026-12-25 |
| 7. Confirmar na documentação, na versão da API fixada, os campos de período e a política de reenvio no modo de teste (Premissa 5) | Khevyn Alef | Antes de implementar (etapa 1 do TDD-003) | COMPLETE: com a API `2026-11-18.endive` fixada, o fim do período fica nos itens (`items.data[0].current_period_end`) e o vínculo da fatura em `invoice.parent.subscription_details.subscription` (spec de pagamentos, Q-001). A política de reenvio não foi confirmada na documentação; o `npm run events:reprocess` cobre o caso sem depender dela |
| 8. Reunião de decisão e preenchimento da seção "Resultado" | Khevyn Alef | 2026-12-13 | COMPLETE |
| 9. Escrever o TDD dos módulos `payments` e `subscriptions` (schema, rotas, `processStripeEvent`, matriz de testes) | Khevyn Alef | 2026-12-13 | COMPLETE: [TDD-003](../tdd/TDD-003-pagamentos-assinaturas.md) |
| 10. Publicar o repositório no GitHub e configurar o CI (GitHub Actions). O CI só roda no GitHub, então depende dessa publicação; até lá, os testes rodam localmente com `npm test` | Khevyn Alef | Quando o repositório for para o GitHub | COMPLETE: publicado em 2026-12-25 ([repositório](https://github.com/KhevynAlef00/subscription_with_payment_integration)); o CI ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)) roda `npm ci` → `typecheck` → `lint` → `npm test`. O PostgreSQL sobe pelo mesmo `docker-compose.yml` do desenvolvimento, e não como serviço do GitHub Actions, para o CI repetir o `npm test` local. O passo de lint entrou em 2026-12-26, com o Oxlint (follow-up da RFC-001) |

---

## Resultado

**Decisão:** todas as opções recomendadas foram aceitas.
- **Checkout:** K1, Stripe Checkout hospedado
- **Webhooks:** W1, processamento síncrono na própria requisição, com caixa de entrada `stripe_events`
- **Idempotência:** I3, deduplicação por ID do evento + efeitos que gravam estado
- **Ordem:** O2, buscar o estado atual da assinatura no Stripe
- **Acesso:** A1, calculado na hora; `past_due` **não** dá acesso (sem período de graça)
- **Testes:** T3, rodando com `node --test` + `tsx` (sem Vitest)

**Data da decisão:** 2026-12-13

**Decidido por:** Khevyn Alef

**Justificativa:**
Todas as escolhas tiveram a maior nota nos critérios, exceto W1, que empatou tecnicamente com W2 (168 contra 163). O empate foi decidido pelo Princípio 1 do PRD-000: o projeto já tem casos difíceis suficientes (P1 a P5), e uma fila a mais aumentaria o que precisa ser explicado sem mudar o resultado para o avaliador. Pelo mesmo motivo, `past_due` não dá acesso: é a regra com menos casos especiais. Para os testes, `node --test` foi escolhido no lugar do Vitest por não exigir nenhuma dependência nova (o `tsx` já estava no projeto) e por já ser o formato que o onpspec usa.

**Fatores-chave:**
- Correção sob falha (P1 a P5) com o menor número de peças possível
- Tudo provado por testes automatizados que rodam sem chave real do Stripe

**Condições / ressalvas:**
- `processStripeEvent` fica isolado do HTTP, para permitir migrar para W2 sem reescrever o processamento
- Revisar se o projeto passar a operar em modo *live* (Premissa 1) ou deixar de ser um único processo (Premissa 2)

**Follow-up:**
- [x] Escolher a ferramenta de testes (Action Item 5)
- [x] Criar o TDD de `payments` e `subscriptions`: [TDD-003](../tdd/TDD-003-pagamentos-assinaturas.md)
- [x] Atualizar o README (como rodar, como testar, limitações conhecidas): [README](../../README.md) em inglês e [README.pt-BR](../../README.pt-BR.md)
- [x] Atualizar a RFC-001 (follow-up "RFC de pagamento" → esta RFC; webhooks na requisição)
- [ ] Revisar a decisão quando alguma premissa for invalidada

---

## Referências

- PRD-000: referência do vídeo do CTO da Losef (Projeto 3: plataforma de assinaturas com integração de pagamentos)
- Stripe: Receive events in your webhook endpoint (assinatura, reenvio, eventos duplicados e ordem): <https://docs.stripe.com/webhooks>
- Stripe: Using webhooks with subscriptions: <https://docs.stripe.com/billing/subscriptions/webhooks>
- Stripe: Build a subscriptions integration com Checkout: <https://docs.stripe.com/billing/subscriptions/build-subscriptions>
- Stripe: Idempotent requests: <https://docs.stripe.com/api/idempotent_requests>
- Stripe: Subscription statuses: <https://docs.stripe.com/billing/subscriptions/overview#subscription-statuses>
- Stripe: Cancel subscriptions: <https://docs.stripe.com/billing/subscriptions/cancel>
- Stripe: Testing (cartões de teste): <https://docs.stripe.com/testing>
- Stripe CLI: <https://docs.stripe.com/stripe-cli>
- Stripe: API versioning e changelog: <https://docs.stripe.com/upgrades>
