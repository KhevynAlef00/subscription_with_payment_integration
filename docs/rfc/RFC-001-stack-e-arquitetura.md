# RFC-001: Escolher a stack e a arquitetura do backend da plataforma de assinatura de planilhas

| Campo | Valor |
|---|---|
| **Impacto** | HIGH: define a linguagem, o framework, o ORM e a organização do código de todo o produto; trocar depois significa reescrever |
| **Status** | COMPLETE: decidido em 2026-12-08 (ver "Resultado") |
| **Driver** | Khevyn Alef |
| **Approver** | Khevyn Alef |
| **Contributors** | n/a (projeto individual) |
| **Informed** | Avaliadores técnicos que lerem o repositório |
| **Due Date** | 2026-12-08 |
| **Resources** | [PRD-000](../prds/000-projeto-acompanhado-video-luidpadre.md) · [PRD-001](../prds/001-definicoes-iniciais-produto.md) · [RFC-002](RFC-002-cadastro-autenticacao-autorizacao.md) · [RFC-003](RFC-003-integracao-pagamentos-stripe.md) · [TDD-002](../tdd/TDD-002-cadastro-login.md) · [TDD-003](../tdd/TDD-003-pagamentos-assinaturas.md) · seção "Referências" |
| **Criado em** | 2026-12-08 |
| **Última atualização** | 2026-12-26 |

> **Revisão de 2026-12-13 (leia antes):** a stack e a arquitetura continuam valendo. Duas decisões posteriores ajustam detalhes desta RFC: (1) a [RFC-003](RFC-003-integracao-pagamentos-stripe.md), Parte 2, decidiu processar os webhooks **na própria requisição** (W1), e não num worker; a fila BullMQ continua prevista para trabalho pesado de CPU (planilhas); (2) a RFC-003, Parte 6, trocou Vitest por `node --test` + `tsx`. Os trechos afetados estão marcados abaixo.

---

## Contexto (Background)

**Estado atual**
O projeto está começando do zero. O produto é uma plataforma que vende planilhas Excel para o usuário acompanhar alimentação, treinos e hábitos saudáveis. O modelo de cobrança será por **assinatura**, com integração de pagamento numa fase posterior. A equipe já domina **Node.js, Express e Prisma ORM**.

**Problema / oportunidade**
Antes de escrever código, precisamos decidir:

1. **Qual stack** (linguagem, framework HTTP, acesso ao banco) atende melhor ao negócio.
2. **Qual arquitetura** organiza o código de forma escalável, separada e desacoplada. Exemplo: *controllers* cuidam do HTTP, *services* das regras de negócio e *repositories* da persistência.

O sistema terá:
- **Concorrência**: muitos usuários ao mesmo tempo (login, catálogo, checkout, downloads) e *webhooks* do provedor de pagamento chegando em paralelo às requisições dos usuários.
- **Paralelismo**: trabalho de CPU, como gerar ou personalizar planilhas `.xlsx`, compactar arquivos e montar relatórios, que precisa usar vários núcleos sem travar a API.
- **Manutenção de longo prazo**: o produto vai crescer (novas planilhas, planos, integrações), e o código precisa continuar fácil de mudar.

**Por que agora**
A stack e a arquitetura são as decisões mais caras de reverter. Decidir antes da primeira linha de código evita retrabalho quando a integração de pagamento chegar.

**O que acontece se não decidirmos**
- O código cresce sem padrão e as regras de negócio se misturam com HTTP e banco, o que dificulta testes e a integração de pagamento.
- Gargalos de CPU (geração de planilhas) aparecem só em produção, já com clientes pagando.

---

## Premissas (Assumptions)

| # | Premissa | Owner | Confiança | Gatilho de invalidação |
|---|---|---|---|---|
| 1 | A equipe é pequena (1 a 3 devs) e domina Node.js, Express e Prisma, mas não Go, C# ou Java | Driver | Alta | Entrada de alguém experiente em outra stack |
| 2 | Nos primeiros 12 meses a carga fica abaixo de ~1.000 req/s no pico | Driver | Média | Campanha de marketing ou parceria que multiplique o tráfego |
| 3 | O trabalho pesado de CPU é gerar ou personalizar `.xlsx` sob demanda; planilhas estáticas podem ser servidas direto de um storage (S3/R2) com URL assinada | Driver | Média | Se o produto passar a gerar relatórios complexos por usuário em tempo real |
| 4 | O banco será relacional (PostgreSQL), porque assinatura, pagamento e usuário são dados transacionais | Driver | Alta | Mudança no modelo de dados |
| 5 | O provedor de pagamento (ex.: Stripe, Mercado Pago, Asaas) envia eventos por webhook que precisam ser processados de forma idempotente | Driver | Alta | Escolha de um provedor sem webhooks |

---

## Critérios de decisão

Definidos **antes** das opções. Cada opção recebe nota de **1 a 5** em cada critério, e a nota final é **Σ (nota × peso)**. O máximo possível é **135** (5×10 + 5×8 + 5×9).

| Prioridade | Critério | O que mede | Peso |
|---|---|---|---|
| 1 | **Concorrência** | Atender muitas requisições simultâneas, principalmente de I/O (banco, pagamento, storage), com latência baixa e estável | **10** |
| 2 | **Manutenção** | Clareza do código, tipagem, maturidade do ecossistema, facilidade de testar e **domínio da equipe** sobre a tecnologia | **9** |
| 3 | **Paralelismo** | Usar vários núcleos para trabalho de CPU (gerar `.xlsx`, compactar, relatórios) sem bloquear quem está sendo atendido | **8** |

**Must-haves** (eliminam a opção se não forem atendidos):
- Suporte maduro a PostgreSQL e transações.
- SDK ou biblioteca HTTP confiável para o provedor de pagamento.
- Biblioteca de geração de `.xlsx` madura.

Todas as opções abaixo atendem aos must-haves.

**Regra de decisão:** vence a maior nota ponderada. Diferenças menores que ~10 pontos (≈7% do máximo) são consideradas **empate técnico** e devem ser decididas pelos trade-offs descritos.

---

## Dados relevantes

**Desempenho HTTP (TechEmpower Round 23, fev/2025, teste *Fortunes*: consulta ao Postgres + renderização):**

| Framework | Requisições/s | Relativo |
|---|---|---|
| ASP.NET Core (C#) | 609.966 | 7,8× Express |
| Go Fiber | 338.096\* | 4,3× Express |
| Java Spring | 243.639 | 3,1× Express |
| Express (Node.js) | 78.136 | 1,0× |
| Django (Python) | 32.651 | 0,4× Express |

\*Valor estimado pelo autor da análise a partir da razão ORM/raw; Fiber não aparece diretamente com filtro de ORM.
Fastify, NestJS e Gin não estão nessa tabela. Os números oficiais estão em [techempower.com](https://www.techempower.com/benchmarks/).

**O que esses números significam para nós:** mesmo o Express (78 mil req/s em hardware de benchmark) fica **muito acima** da carga prevista na Premissa 2. A diferença de desempenho bruto só vira problema real numa escala bem maior. O que mais afeta a concorrência no dia a dia é **não bloquear o event loop / threads** e **usar bem o pool de conexões do banco**.

**Adoção e ecossistema (Stack Overflow Developer Survey 2025):**
- Node.js é a tecnologia web mais usada (~48,7% dos respondentes).
- ASP.NET Core: ~19,7%.
- Ecossistema grande significa mais bibliotecas, mais respostas prontas e contratação mais fácil.

**Prisma ORM (versão 7, nov/2025):**
- Removeu o motor em Rust. O bundle ficou ~90% menor e consultas com resultados grandes ficaram até ~3× mais rápidas.
- A própria Prisma admite uma **regressão em muitas consultas pequenas repetidas em loop** (microbenchmarks). Isso pede atenção a N+1 e uso de `include`/`select` bem planejado.

**Paralelismo em Node.js vs Go:**
- Node.js roda o JavaScript em **uma thread por processo**. Para trabalho de CPU é preciso usar `worker_threads`, vários processos (cluster/containers) ou uma fila com workers separados.
- Go usa goroutines distribuídas automaticamente em todos os núcleos. Benchmarks da comunidade (antigos: Node 14 / Go 1.15) recomendam Go para CPU-bound.
- **Não há benchmark público confiável de geração de Excel** (`exceljs` no Node vs `excelize` no Go). Recomenda-se um PoC (ver Action Items).

---

## Parte 1: Opções de stack

### Opção S0: Não decidir agora (Node.js + JavaScript + Express, "do jeito que der")

**Descrição:** começar a codar com o que já se sabe, sem TypeScript, sem camadas e sem fila para trabalho pesado.

**Prós**
- Zero curva de aprendizado; começa hoje.

**Contras**
- Sem tipagem, erros de contrato (payload de pagamento, DTOs) aparecem só em runtime.
- Gerar planilhas dentro da requisição **bloqueia o event loop** e derruba a concorrência para todos os usuários.
- Sem padrão, a manutenção piora a cada feature.

**Custo estimado:** SMALL no início, LARGE no longo prazo · Risco: HIGH

| Concorrência (×10) | Paralelismo (×8) | Manutenção (×9) | **Total** |
|---|---|---|---|
| 3 → 30 | 1 → 8 | 2 → 18 | **56** |

---

### Opção S1: Node.js + TypeScript + Express + Prisma (+ fila BullMQ/Redis para workers) ✅ (Escolhida)

**Descrição:** a stack já dominada, com três melhorias: **TypeScript**, **arquitetura em camadas** e **fila de jobs** (BullMQ + Redis) que roda geração de planilhas e processamento de webhooks em **processos worker separados**.

**Prós**
- Domínio total da equipe; maior ecossistema do mercado.
- Prisma oferece schema declarativo, migrations e tipos gerados automaticamente.
- Workers separados resolvem o paralelismo de forma simples (escala-se o número de workers).

**Contras**
- Express é o framework Node mais lento da lista e não tem validação de schema nativa (exige Zod ou similar).
- Paralelismo depende de arquitetura extra (fila + workers); não vem "de graça" da linguagem.
- Prisma 7 tem regressão em muitas queries pequenas.

**Custo estimado:** SMALL · Esforço: nenhuma curva de aprendizado · Risco: LOW

| Concorrência (×10) | Paralelismo (×8) | Manutenção (×9) | **Total** |
|---|---|---|---|
| 3 → 30 | 3 → 24 | 5 → 45 | **99** |

---

### Opção S2: Node.js + TypeScript + Fastify + Prisma (+ BullMQ)

**Descrição:** igual à S1, trocando o Express pelo **Fastify**, que tem API parecida, é bem mais rápido em throughput e traz validação/serialização por JSON Schema nativa.

**Prós**
- Mais throughput e menor overhead por requisição que o Express.
- Validação de entrada embutida, bom suporte a TypeScript, sistema de plugins organizado.
- Curva curta para quem já sabe Express.

**Contras**
- Ecossistema de middlewares menor que o do Express; alguns tutoriais da aula não se aplicam diretamente.
- Mesmo limite de paralelismo do Node (precisa de workers).

**Custo estimado:** SMALL/MEDIUM · Esforço: ~1 semana de adaptação · Risco: LOW

| Concorrência (×10) | Paralelismo (×8) | Manutenção (×9) | **Total** |
|---|---|---|---|
| 4 → 40 | 3 → 24 | 4 → 36 | **100** |

---

### Opção S3: NestJS (com adapter Fastify) + Prisma (+ BullMQ)

**Descrição:** framework Node opinativo que **já impõe** controllers, services, providers (repositories), módulos e injeção de dependência.

**Prós**
- A arquitetura em camadas vem pronta e padronizada, ótima para manutenção em equipe.
- Integração oficial com filas (`@nestjs/bullmq`), validação, testes.

**Contras**
- Curva de aprendizado de decorators e DI; muita "mágica" para um time pequeno.
- Mais boilerplate; mesmo limite de paralelismo do Node.

**Custo estimado:** MEDIUM · Esforço: ~2 a 3 semanas de aprendizado · Risco: LOW/MEDIUM

| Concorrência (×10) | Paralelismo (×8) | Manutenção (×9) | **Total** |
|---|---|---|---|
| 4 → 40 | 3 → 24 | 4 → 36 | **100** |

---

### Opção S4: Go (Gin ou chi) + pgx/sqlc

**Descrição:** linguagem compilada, com concorrência e paralelismo nativos (goroutines usam todos os núcleos automaticamente). Acesso ao banco por SQL tipado gerado com `sqlc`, ou ORM como GORM.

**Prós**
- Excelente em concorrência **e** paralelismo sem infraestrutura extra.
- Binário único, baixo consumo de memória, deploy barato.
- Linguagem pequena e explícita, que tende a ser fácil de manter depois de aprendida.

**Contras**
- **Equipe não domina**: o primeiro produto pago seria também o primeiro projeto em Go.
- Não há equivalente direto ao Prisma (sqlc/GORM são bem diferentes); migrations ficam com outra ferramenta (goose, Atlas).
- Tratamento de erros verboso; ecossistema de SaaS menor que o do Node.

**Custo estimado:** LARGE · Esforço: ~4 a 6 semanas até produtividade · Risco: MEDIUM

| Concorrência (×10) | Paralelismo (×8) | Manutenção (×9) | **Total** |
|---|---|---|---|
| 5 → 50 | 5 → 40 | 2 → 18 | **108** |

---

### Opção S5: C# + ASP.NET Core + Entity Framework Core

**Descrição:** framework mais rápido do benchmark, com async/await nativo, multithread real e EF Core como ORM.

**Prós**
- Melhor desempenho medido e ótimo paralelismo (Task Parallel Library).
- Ecossistema corporativo maduro; EF Core é um ORM completo.

**Contras**
- Equipe não domina; linguagem e ferramentas mais "pesadas" para um time pequeno.
- Mais cerimônia (DI, projetos, configurações) para um MVP.

**Custo estimado:** LARGE · Esforço: ~6 a 8 semanas até produtividade · Risco: MEDIUM

| Concorrência (×10) | Paralelismo (×8) | Manutenção (×9) | **Total** |
|---|---|---|---|
| 5 → 50 | 5 → 40 | 2 → 18 | **108** |

---

### Opção S6: Java + Spring Boot 3 (virtual threads) + JPA/Hibernate

**Prós**
- Ecossistema mais maduro para sistemas de pagamento; virtual threads simplificam a concorrência.
- Paralelismo nativo excelente.

**Contras**
- Equipe não domina; verboso, com consumo de memória e tempo de inicialização maiores.
- Hibernate tem curva de aprendizado alta (lazy loading, N+1).

**Custo estimado:** LARGE · Esforço: ~6 a 8 semanas · Risco: MEDIUM

| Concorrência (×10) | Paralelismo (×8) | Manutenção (×9) | **Total** |
|---|---|---|---|
| 4 → 40 | 5 → 40 | 2 → 18 | **98** |

---

### Comparativo de stack

| Opção | Concorrência (×10) | Paralelismo (×8) | Manutenção (×9) | **Total / 135** |
|---|---|---|---|---|
| S4: Go | 50 | 40 | 18 | **108** |
| S5: ASP.NET Core | 50 | 40 | 18 | **108** |
| S2: Node + TS + Fastify + Prisma | 40 | 24 | 36 | **100** |
| S3: NestJS + Prisma | 40 | 24 | 36 | **100** |
| S1: Node + TS + Express + Prisma | 30 | 24 | 45 | **99** |
| S6: Spring Boot | 40 | 40 | 18 | **98** |
| S0: Não decidir | 30 | 8 | 18 | **56** |

**Leitura honesta do resultado**
- Com os pesos definidos, **Go e ASP.NET Core lideram (108)**, puxados por concorrência e paralelismo nativos.
- As opções em Node ficam a **8 a 9 pontos** de distância, dentro da faixa de empate técnico definida na regra de decisão. Elas perdem em paralelismo e ganham em manutenção, por causa do domínio da equipe.
- **Sensibilidade:** se a equipe aprender Go e a nota de manutenção de S4 subir de 2 para 3, Go passa a 117 e a vantagem deixa de ser empate. Se a geração de planilhas for pequena (Premissa 3) e o paralelismo pesar menos na prática, as opções Node passam à frente.
- **S0 está descartada**: perde em todos os critérios.

### Recomendação de stack ⭐

A decisão está entre dois caminhos, e cabe aos Approvers escolher:

- **Caminho A: S2 (Node.js + TypeScript + Fastify + Prisma + BullMQ).** Recomendado se a prioridade for colocar o produto e a assinatura no ar rápido com a equipe atual. O ponto fraco (paralelismo) é contornado com workers em processos separados, e a arquitetura (Parte 2) deixa o worker de geração de planilhas isolado. Se o PoC mostrar que ele é o gargalo, ele pode ser reescrito em Go **sem mexer na API**.
- **Caminho B: S4 (Go).** Recomendado se a equipe aceitar a curva de aprendizado em troca do melhor resultado nos critérios mais pesados. Entre Go e ASP.NET Core, empatados, **Go é preferido** por ser mais simples, mais leve em memória e mais barato de hospedar.

Para desempatar: rodar o PoC de geração de `.xlsx` (Action Items 1 e 2). Se o Node com workers atender a meta de latência, ficar com o **Caminho A**.

---

## Parte 2: Opções de arquitetura

Mesmos critérios e pesos.

### Opção A0: Sem camadas (rota faz tudo)

A rota recebe o HTTP, aplica as regras e chama o banco no mesmo arquivo.

- **Prós:** rápido para protótipos.
- **Contras:** impossível testar regras sem banco/HTTP; trocar o provedor de pagamento obriga a mexer em todas as rotas.

| Concorrência | Paralelismo | Manutenção | **Total** |
|---|---|---|---|
| 3 → 30 | 2 → 16 | 1 → 9 | **55** |

### Opção A1: Monólito modular em camadas ✅ (Escolhida)

Um único deploy da API, organizado **por módulo de domínio** (`users`, `catalog`, `subscriptions`, `payments`, `downloads`). Dentro de cada módulo, as camadas são:

```
src/
  modules/
    subscriptions/
      subscription.controller.ts   # HTTP: valida entrada, chama o service, devolve resposta
      subscription.service.ts      # Regras de negócio (sem saber de HTTP nem de Prisma)
      subscription.repository.ts   # Persistência (Prisma), implementa uma interface
      subscription.dto.ts          # Contratos de entrada/saída (Zod/JSON Schema)
      subscription.routes.ts
  shared/
    database/                      # Cliente Prisma
    queue/                         # BullMQ (produtores)
    errors/  config/  http/
  workers/
    spreadsheet.worker.ts          # Gera/personaliza .xlsx fora da API
    payment-webhook.worker.ts      # (substituído: RFC-003 W1 processa webhooks na requisição)
```

> **Atualização (2026-12-16): pastas por camada.** A árvore acima é a proposta original. As pastas passaram a ser **por camada** (`src/routes/`, `src/controllers/`, `src/services/`, `src/repositories/`, `src/schemas/`), e cada arquivo leva o nome do assunto (`users.service.ts`, `catalog.repository.ts`). A arquitetura continua sendo a A1: as mesmas camadas, a mesma direção controller → service → repository e as mesmas interfaces. Mudou só a forma de agrupar os arquivos. **Motivo:** é o formato CMSR que o autor já conhece dos cursos de Node.js, e o projeto tem fins de aprendizado. A troca foi feita antes de criar os assuntos de pagamentos, assinaturas e downloads, quando custava menos. `*.dto.ts` virou `*.schema.ts` (TDD-002 §5.1). Detalhes no [TDD-002 §5.1](../tdd/TDD-002-cadastro-login.md#51-componentes).

Regras da arquitetura:
- **Controller → Service → Repository**, sempre nessa direção. O service depende de uma **interface** de repository (inversão de dependência), o que permite testar com um repository em memória.
- **Integrações externas** (gateway de pagamento, storage S3/R2, e-mail) ficam atrás de interfaces (`PaymentGateway`, `FileStorage`). Trocar Stripe por Mercado Pago muda um arquivo, não o domínio.
- **Trabalho pesado vai para a fila**: a API responde rápido e os workers rodam em processos ou containers separados, escalados conforme a demanda. É assim que a stack Node ganha paralelismo real.
- ~~Webhooks: a API só valida a assinatura, grava o evento e enfileira. O worker processa com **chave de idempotência**.~~ **Substituído pela RFC-003 (W1):** a API valida a assinatura, grava o evento e processa na mesma transação; a função de processamento fica isolada para poder ir para um worker no futuro (W2).

- **Prós:** separação clara e testável; um deploy só (simples para time pequeno); cada módulo pode virar um serviço separado no futuro sem reescrever o domínio.
- **Contras:** exige disciplina para não deixar um módulo acessar o repository do outro; Redis vira uma dependência a mais. Com pastas por camada (atualização de 2026-12-16), essa fronteira entre assuntos não aparece nas pastas: ela vale pela regra de que um service só usa o repository do próprio assunto, ou recebe o de outro explicitamente pelo construtor.

| Concorrência | Paralelismo | Manutenção | **Total** |
|---|---|---|---|
| 4 → 40 | 4 → 32 | 5 → 45 | **117** |

### Opção A2: Clean Architecture / Hexagonal completa

Entities, use cases, ports e adapters em camadas rigorosas.

- **Prós:** desacoplamento máximo; domínio totalmente independente de framework.
- **Contras:** muito boilerplate para um MVP com time pequeno; mais arquivos por feature.

| Concorrência | Paralelismo | Manutenção | **Total** |
|---|---|---|---|
| 4 → 40 | 4 → 32 | 4 → 36 | **108** |

### Opção A3: Microserviços

Serviços separados (auth, catálogo, assinatura, pagamento), cada um com seu banco.

- **Prós:** escala e deploy independentes; melhor nota em concorrência e paralelismo.
- **Contras:** complexidade operacional (rede, observabilidade, consistência entre serviços) desproporcional a 1 a 3 devs; consistência de pagamento fica mais difícil.

| Concorrência | Paralelismo | Manutenção | **Total** |
|---|---|---|---|
| 5 → 50 | 5 → 40 | 2 → 18 | **108** |

### Comparativo de arquitetura

| Opção | Total / 135 |
|---|---|
| **A1: Monólito modular em camadas** ⭐ | **117** |
| A2: Clean/Hexagonal | 108 |
| A3: Microserviços | 108 |
| A0: Sem camadas | 55 |

**Recomendação:** **A1**. Entrega a separação pedida (controller/service/repository) com o melhor equilíbrio entre os três critérios. A2 e A3 podem ser adotadas mais tarde, de forma incremental, se o crescimento exigir. A1 foi desenhada justamente para permitir essa evolução.

---

## Action Items

| Ação | Owner | Prazo | Status |
|---|---|---|---|
| 1. PoC: gerar 1.000 planilhas `.xlsx` personalizadas com `exceljs` em Node com 4 workers BullMQ; medir tempo e CPU | Khevyn Alef | Antes do primeiro worker de planilhas (fora do escopo do PRD-000) | NOT STARTED |
| 2. ~~Mesmo PoC em Go com `excelize`~~ | n/a | n/a | CANCELADO: Go fora do escopo agora (ver "Resultado") |
| 3. Teste de carga (k6 ou autocannon) da API de catálogo + checkout com a stack escolhida | Khevyn Alef | Só se o projeto for para produção | NOT STARTED |
| 4. Reunião de decisão e preenchimento da seção "Resultado" | Khevyn Alef | 2026-12-08 | COMPLETE |
| 5. Criar o esqueleto do projeto seguindo a arquitetura A1 (pastas, Prisma, fila, error handler, health check) | Khevyn Alef | 2026-12-08 | COMPLETE: os testes ficaram prontos com o TDD-002; o lint entrou em 2026-12-26 com o Oxlint (ver follow-up) |
| 6. Abrir a RFC de provedor de pagamento e modelo de assinatura | Khevyn Alef | 2026-12-13 | COMPLETE: virou a [RFC-003](RFC-003-integracao-pagamentos-stripe.md) (Stripe, definido no PRD-000) |
| 7. Escrever TDD de implementação após a aprovação | Khevyn Alef | 2026-12-13 | COMPLETE: o esqueleto já foi implementado; os TDDs foram escritos por módulo: [TDD-002](../tdd/TDD-002-cadastro-login.md) e [TDD-003](../tdd/TDD-003-pagamentos-assinaturas.md) |

---

## Resultado

**Decisão:**
- **Stack: Opção S1**: Node.js + TypeScript + Express 5 + Prisma ORM 7 (PostgreSQL) + BullMQ/Redis + Zod.
- **Arquitetura: Opção A1**: monólito modular em camadas (controller → service → repository), com workers separados para trabalho pesado.
- **Go (S4) fica fora do escopo agora.** Não haverá código, PoC nem worker em Go nesta fase.

**Data da decisão:** 2026-12-08

**Decidido por:** Khevyn Alef

**Justificativa:**
A S1 fez 99 pontos, contra 108 de Go e ASP.NET Core. A diferença está dentro da faixa de empate técnico (< 10 pontos) definida na regra de decisão. Dentro dessa faixa, pesou o critério de **Manutenção (×9)**: a S1 é a única opção com nota máxima nele, porque a equipe já domina a stack e o projeto acompanha o material do curso. A S1 foi escolhida no lugar da S2 (Fastify, 100 pontos), também empatada, porque Express é a ferramenta já dominada e a diferença de throughput não importa na carga prevista (Premissa 2).

**Fatores-chave:**
- Domínio da equipe e curva de aprendizado zero → entrega mais rápida da assinatura.
- Na carga prevista, o desempenho do Express é mais que suficiente (78 mil req/s no TechEmpower R23 contra ~1.000 req/s de pico estimado).
- O paralelismo, ponto fraco da S1, é tratado pela arquitetura (fila BullMQ + processos worker), e não pela linguagem.

**Condições / ressalvas:**
- Nenhum trabalho pesado de CPU (gerar `.xlsx`, compactar, relatórios) pode rodar dentro de uma requisição HTTP; ele vai sempre para `src/workers`.
- **Revisar esta RFC** se: o PoC de geração de planilhas (Action Item 1) não atender a latência esperada com workers Node; o pico passar de ~1.000 req/s (Premissa 2); ou alguém com experiência em Go entrar na equipe (Premissa 1). Nesses casos, a primeira alternativa é reescrever **apenas o worker** em Go, sem mexer na API.

**Follow-up:**
- [x] Criar o esqueleto do projeto (S1 + A1): `src/`, `prisma/`, `docker-compose.yml`, `README.md`
- [x] Atualizar o README do projeto
- [x] Configurar lint, com um passo de lint no CI: feito em 2026-12-26 com o **Oxlint** em vez do ESLint, porque o typescript-eslint não funciona com o TypeScript 7 (que não tem mais a API em JavaScript). Configuração em [`.oxlintrc.json`](../../.oxlintrc.json), regras `correctness`, com as regras que olham os tipos ligadas
- [x] Escolher a ferramenta de testes: `node --test` + `tsx` (trocado de Vitest na RFC-003, Parte 6)
- [x] Infraestrutura de testes com banco de teste: [TDD-002](../tdd/TDD-002-cadastro-login.md), etapa 1 (banco `assinatura_planilhas_test`, `cleanDatabase()` e migrations no `pretest`; 104 testes passando em 2026-12-25)
- [x] Criar os TDDs de implementação: [TDD-002](../tdd/TDD-002-cadastro-login.md) (cadastro e login) e [TDD-003](../tdd/TDD-003-pagamentos-assinaturas.md) (pagamentos e assinaturas)
- [x] Abrir a RFC de provedor de pagamento e modelo de assinatura (RFC-003)
- [ ] Revisar a decisão em 6 meses (2027-06) ou quando alguma premissa for invalidada

---

## Referências

- TechEmpower Framework Benchmarks, Round 23: <https://www.techempower.com/blog/tag/round-23/>
- Análise do Round 23 (teste Fortunes): <https://dev.to/tuananhpham/popular-backend-frameworks-performance-benchmark-1bkh>
- Stack Overflow Developer Survey 2025, Tecnologia: <https://survey.stackoverflow.co/2025/technology/>
- Resumo do survey (ASP.NET Core 19,7%): <https://visualstudiomagazine.com/Articles/2025/08/01/Stack-Overflow-Dev-Survey-Visual-Studio-VS-Code-Hold-of-AI-IDEs-to-Remain-on-Top.aspx>
- Resumo do survey (Node.js ~48,7%): <https://eu.36kr.com/en/p/3402628843964551>
- Prisma 7: Performance and Benchmarks (dez/2025): <https://www.prisma.io/blog/prisma-7-performance-benchmarks>
- Prisma ORM sem Rust, benchmarks: <https://www.prisma.io/blog/prisma-orm-without-rust-latest-performance-benchmarks>
- Node worker threads vs Go goroutines (comunidade): <https://medium.com/@cazanator/go-goroutines-vs-node-cluster-worker-threads-part-1-26933b44f5ee>
- Worker threads no Node.js: <https://betterstack.com/community/guides/scaling-nodejs/nodejs-workers-explained/>
