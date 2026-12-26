# PRD: Plataforma de Assinaturas com Integração de Pagamentos

**Autor:** Khevyn Alef

> **Escopo deste documento:** define apenas **O QUE** é o projeto, **POR QUE** existe e **PARA QUEM** é.
> Decisões de **COMO** construir (arquitetura, bibliotecas, modelagem, estratégia de testes, etc.) ficam para o RFC, que será criado a partir deste PRD.

---

## 1. Contexto (leia primeiro)

### 1.1 Origem da ideia

Este projeto constrói o **backend de uma plataforma de assinaturas com integração de pagamentos**, que vende as planilhas em Excel do Nutrimentis (alimentação, treinos e hábitos).

### 1.2 Direção do projeto
O projeto é feito para ser avaliado por quem contrata: um CTO ou tech lead que abre o GitHub de um desenvolvedor júnior e quer ver, em poucos minutos, se ele sabe lidar com problemas reais.

**Instrução para qualquer IA ou pessoa que trabalhe neste repositório:** as ideias deste PRD são a **referência de direção** do projeto. Ao propor, planejar ou implementar algo, considere sempre se está alinhado com o que um avaliador técnico procuraria. Em caso de dúvida entre "mais funcionalidades" e "mais qualidade, testes e clareza", **vale qualidade, testes e clareza**.

### 1.3 Ideia central do projeto
> Integrar dois sistemas que estão funcionando é relativamente fácil. **O desafio real aparece quando um deles falha.**

O projeto não é valioso por "cobrar uma assinatura", e sim por **lidar corretamente com os problemas que existem em integrações reais de pagamento**.

---

## 2. O QUE é o projeto

### 2.1 Descrição
Uma plataforma de assinaturas em que o usuário:
1. Escolhe um plano
2. Realiza o pagamento
3. Tem o acesso ao conteúdo liberado pelo sistema

Neste caso, o conteúdo é o catálogo de **planilhas em Excel do Nutrimentis**, acessível apenas para quem tem assinatura ativa.

Pagamentos usam o **Stripe em ambiente de teste** (sem movimentar dinheiro real).
O que sera feito posteriormente isso não sera decidido agora nesse PRD ou no RFC dessa PRD em especifico


### 2.2 Problemas reais que o produto precisa resolver
Estes problemas são o diferencial do projeto. O PRD define **que** precisam ser resolvidos; o **como** será definido no RFC.

| Problema | Descrição |
|---|---|
| **Confirmação de pagamento independente do navegador** | O usuário pode pagar e fechar o navegador logo em seguida. O sistema não pode depender de uma página de "pagamento concluído" para saber que o pagamento aconteceu. O Stripe avisa o backend (via webhooks). |
| **Autenticidade do aviso** | O backend precisa verificar que a notificação realmente veio do Stripe antes de agir sobre ela. |
| **Idempotência** | O mesmo evento pode chegar mais de uma vez (ex.: o Stripe reenvia se achar que a entrega falhou). Processar o mesmo evento várias vezes **não pode produzir efeitos adicionais indevidos** (ex.: estender a assinatura duas vezes por um único pagamento). O resultado financeiro e o acesso do usuário devem permanecer corretos. |
| **Eventos fora de ordem** | Os eventos não chegam necessariamente na ordem em que aconteceram. O sistema não pode assumir que a última notificação recebida representa o último acontecimento, e deve estar preparado para consultar o estado atual da assinatura quando necessário. |
| **Falhas nas integrações** | O sistema deve se comportar de forma correta quando algo falha (pagamento recusado, assinatura cancelada, notificação duplicada, falha de comunicação). |

### 2.4 Cenários de negócio que o produto deve cobrir
Os cenários que um avaliador técnico espera ver testados:
- Pagamento aprovado
- Pagamento recusado
- Assinatura cancelada
- Webhooks duplicados

### 2.5 Fora do escopo
Seguindo o princípio 1 (seção 6), não são precisos dezenas de microsserviços nem um sistema do tamanho de um grande e-commerce:
- Não é objetivo ter muitas funcionalidades. **Um sistema pequeno, bem organizado e consistente é suficiente.**
- Não é objetivo movimentar dinheiro real (somente ambiente de teste do Stripe).
- Não é objetivo reproduzir tudo que o negócio do Nutrimentis possa vir a precisar. O foco é o núcleo de assinatura, pagamento e liberação de acesso.

---

## 3. POR QUE o projeto existe

### 3.1 Objetivo principal: portfólio para o mercado de trabalho
O autor está começando a se candidatar a vagas de desenvolvimento. Este projeto é a **evidência técnica** de que consegue:
- Integrar sistemas externos (comunicação entre sistemas)
- Pensar em segurança (validação de origem dos eventos)
- Processar eventos corretamente (idempotência, ordem)
- Tratar falhas
- Escrever testes automatizados dos casos difíceis


### 3.2 Por que este projeto
O projeto parte da **visão de quem contrata**: o que um CTO quer encontrar no GitHub de um júnior. Em vez de projetos genéricos (calculadora, lista de tarefas, clone da Netflix), o projeto demonstra capacidade de lidar com problemas que causam prejuízo em empresas reais.

Pontos que orientam o projeto:
- **Qualidade acima de quantidade:** prefere-se poucos projetos bem construídos, documentados e testados a muitos incompletos.
- **Não é preciso ser perfeito:** o avaliador quer alguém que entenda o que construiu, reconheça as limitações da própria solução e mostre capacidade de melhorar.
- **Saber que o problema existe e como resolvê-lo** importa mais do que memorizar a implementação. Usar IA como apoio é aceitável, **desde que o autor entenda o que está sendo feito**.
- **Evidência de evolução dentro de uma equipe**, e não um projeto que "pareça feito por um CEO".

---

## 4. PARA QUEM é o projeto

### 4.1 Público 1: avaliadores técnicos (recrutadores, CTOs, tech leads)
Pessoas que vão abrir o GitHub do autor para decidir se o chamam para entrevista. O que elas precisam encontrar:
- Entender **rapidamente** o que foi construído, que problema resolve, que tecnologias usa e como executar, sem perder 40 minutos tentando rodar o projeto
- Evidências concretas de que os problemas difíceis (webhooks duplicados, idempotência, falhas) foram pensados e testados
- Histórico de commits que mostre a evolução do projeto
- Maturidade técnica: limitações conhecidas declaradas pelo próprio autor

### 4.2 Público 2: o autor do projeto
Desenvolvedor em início de carreira, que usa o projeto para:
- Aprender sistemas independentes trabalhando juntos
- Construir o hábito de documentar e explicar mudanças como numa equipe real

### 4.3 Público 3 (potencial):
- **Clientes finais:** pessoas que querem criar hábitos saudáveis (dieta, academia, leitura) e pagam uma assinatura para acessar as planilhas.

---

## 5. Critérios de sucesso (o que o avaliador procura)

O projeto é considerado bem-sucedido quando um avaliador, ao abrir o repositório, encontra:

### 5.1 Comportamento do produto
- [x] Usuário escolhe um plano, paga e tem o acesso liberado (`AC-022`, `AC-030`)
- [x] O acesso é liberado com base na confirmação do Stripe ao backend, **não** na página de retorno do navegador (`AC-019`, `AC-022`)
- [x] A origem das notificações do Stripe é verificada (`AC-020`)
- [x] Notificações duplicadas não geram efeitos duplicados (`AC-023`, `AC-024`, `AC-025`)
- [x] O sistema não depende da ordem de chegada dos eventos (`AC-026`, `AC-027`)
- [x] Pagamento recusado e assinatura cancelada são tratados corretamente (`AC-028`, `AC-031`, `AC-032`)

### 5.2 Evidências de qualidade
- [x] **Testes automatizados** para: pagamento aprovado, pagamento recusado, assinatura cancelada e webhooks duplicados (106 testes; os de pagamento em `src/routes/webhook.routes.test.ts` e `src/routes/checkout.routes.test.ts`)
- [x] Testes que demonstram o comportamento correto quando algo falha (`AC-033`: Stripe fora do ar e reprocessamento)
- [x] **Pipeline de integração contínua** no GitHub que roda os testes a cada mudança enviada (`.github/workflows/ci.yml`: typecheck, lint e testes)
- [x] Ambiente do projeto que pode ser iniciado sem configuração manual complexa (`docker-compose.yml`; `npm run dev` sobe o banco sozinho)
- [x] Estrutura do banco de dados organizada e versionada (`prisma/schema.prisma` + `prisma/migrations`)
- [x] Validação dos dados que entram no sistema (Zod em `src/schemas`; assinatura do Stripe no webhook)
- [x] Documentação da API (`docs/openapi.yaml`, Swagger UI em `/docs`)

### 5.3 Clareza para quem avalia
- [x] **README** com: o que o projeto é e qual problema resolve; tecnologias usadas; como executar; exemplo de variáveis de ambiente (**nunca credenciais reais**); como rodar os testes; demonstração funcionando (se possível); **limitações conhecidas do projeto**
- [x] **Histórico de commits compreensível**, mostrando a evolução do projeto (funcionalidades adicionadas, problemas corrigidos)
- [x] Nenhum segredo ou credencial real versionado (conferido no histórico inteiro do Git em 2026-12-26; `.env.test` só tem valores falsos)

---

## 6. Princípios para guiar decisões

1. **Pequeno, bem organizado e consistente** vence "grande e incompleto".
2. **Os casos difíceis são o produto.** Idempotência, eventos fora de ordem e falhas de integração têm prioridade sobre funcionalidades extras.
3. **Tudo que for crítico precisa de teste automatizado.**
4. **Quem avalia tem pouco tempo.** README claro e execução simples são parte do produto.
5. **Declarar limitações é um ponto forte**, não uma fraqueza.
6. **Entender antes de implementar.** O objetivo é saber que o problema existe e como resolvê-lo, mesmo usando IA como apoio.

---

## 7. Próximo passo

Criar o **RFC** a partir deste PRD para definir o **COMO**: arquitetura, modelagem, estratégia de idempotência e de tratamento de eventos fora de ordem, estratégia de testes, CI, ambiente local, etc. O RFC deve usar a seção 2.2 (problemas reais) e a seção 5 (critérios de sucesso) como requisitos de entrada.

---

## 8. Documentos derivados

| Documento | O que decide | Status |
|---|---|---|
| [RFC-001](../rfc/RFC-001-stack-e-arquitetura.md) | Stack e arquitetura do backend | COMPLETE |
| [RFC-002](../rfc/RFC-002-cadastro-autenticacao-autorizacao.md) | Cadastro e login (v1: e-mail e senha simples) | COMPLETE |
| [RFC-003](../rfc/RFC-003-integracao-pagamentos-stripe.md) | Integração com o Stripe: problemas da seção 2.2 e critérios da seção 5 | COMPLETE |
| [TDD-002](../tdd/TDD-002-cadastro-login.md) | Implementação do cadastro e login | Revisado |
| [TDD-003](../tdd/TDD-003-pagamentos-assinaturas.md) | Implementação de pagamentos, assinaturas e regra de acesso | Revisado |
