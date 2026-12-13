


# PRD: Plataforma de Assinaturas com Integração de Pagamentos

**Autor:** Khevyn Alef

> **Escopo deste documento:** define apenas **O QUE** é o projeto, **POR QUE** existe e **PARA QUEM** é.
> Decisões de **COMO** construir (arquitetura, bibliotecas, modelagem, estratégia de testes, etc.) ficam para o RFC, que será criado a partir deste PRD.

---

## 1. Contexto e referência (leia primeiro)

### 1.1 Origem da ideia

Este projeto constrói, em cima desse negócio , o **backend de uma plataforma de assinaturas com integração de pagamentos**.

### 1.2 Referência oficial do projeto: vídeo do YouTube
Este projeto segue como **base de referência** um vídeo em que um CTO de uma empresa portuguesa de tecnologia (Losef) explica **quais projetos ele gostaria de encontrar no GitHub de um desenvolvedor júnior** que fosse candidato a uma vaga na equipe dele.

O vídeo apresenta 3 projetos. Este repositório implementa o **Projeto 3: "Plataforma de assinaturas com integração de pagamentos"**.

**Instrução para qualquer IA ou pessoa que trabalhe neste repositório:** as ideias do vídeo descritas neste PRD são a **referência de direção** do projeto. Ao propor, planejar ou implementar algo, considere sempre se está alinhado com o que o CTO diz que avaliaria. Em caso de dúvida entre "mais funcionalidades" e "mais qualidade, testes e clareza", **vale o que o vídeo valoriza: qualidade, testes e clareza**.

### 1.3 Ideia central do vídeo para este projeto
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
Estes são os problemas que o vídeo destaca como o diferencial do projeto. O PRD define **que** precisam ser resolvidos; o **como** será definido no RFC.

| Problema | Descrição |
|---|---|
| **Confirmação de pagamento independente do navegador** | O usuário pode pagar e fechar o navegador logo em seguida. O sistema não pode depender de uma página de "pagamento concluído" para saber que o pagamento aconteceu. O Stripe avisa o backend (via webhooks). |
| **Autenticidade do aviso** | O backend precisa verificar que a notificação realmente veio do Stripe antes de agir sobre ela. |
| **Idempotência** | O mesmo evento pode chegar mais de uma vez (ex.: o Stripe reenvia se achar que a entrega falhou). Processar o mesmo evento várias vezes **não pode produzir efeitos adicionais indevidos** (ex.: estender a assinatura duas vezes por um único pagamento). O resultado financeiro e o acesso do usuário devem permanecer corretos. |
| **Eventos fora de ordem** | Os eventos não chegam necessariamente na ordem em que aconteceram. O sistema não pode assumir que a última notificação recebida representa o último acontecimento, e deve estar preparado para consultar o estado atual da assinatura quando necessário. |
| **Falhas nas integrações** | O sistema deve se comportar de forma correta quando algo falha (pagamento recusado, assinatura cancelada, notificação duplicada, falha de comunicação). |

### 2.4 Cenários de negócio que o produto deve cobrir
Os mesmos cenários que o vídeo cita como os que o CTO gostaria de ver testados:
- Pagamento aprovado
- Pagamento recusado
- Assinatura cancelada
- Webhooks duplicados

### 2.5 Fora do escopo
Seguindo o vídeo ("não precisa de 50 microsserviços, não precisa construir uma Amazon"):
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


### 3.2 Por que seguir o vídeo
O vídeo traz a **visão de quem contrata**: o que um CTO quer encontrar no GitHub de um júnior. Em vez de projetos genéricos (calculadora, lista de tarefas, clone da Netflix), o projeto demonstra capacidade de lidar com problemas que causam prejuízo em empresas reais.

Pontos do vídeo que orientam o projeto:
- **Qualidade acima de quantidade:** prefere-se poucos projetos bem construídos, documentados e testados a muitos incompletos.
- **Não é preciso ser perfeito:** o avaliador quer alguém que entenda o que construiu, reconheça as limitações da própria solução e mostre capacidade de melhorar.
- **Saber que o problema existe e como resolvê-lo** importa mais do que memorizar a implementação. Usar IA como apoio é aceitável, **desde que o autor entenda o que está sendo feito**.
- **Evidência de evolução dentro de uma equipe**, e não um projeto que "pareça feito por um CEO".

---

## 4. PARA QUEM é o projeto

### 4.1 Público 1: avaliadores técnicos (recrutadores, CTOs, tech leads)
Pessoas que vão abrir o GitHub do autor para decidir se o chamam para entrevista. O que elas precisam encontrar, segundo o vídeo:
- Entender **rapidamente** o que foi construído, que problema resolve, que tecnologias usa e como executar, sem perder 40 minutos tentando rodar o projeto
- Evidências concretas de que os problemas difíceis (webhooks duplicados, idempotência, falhas) foram pensados e testados
- Histórico de commits que mostre a evolução do projeto
- Maturidade técnica: limitações conhecidas declaradas pelo próprio autor

### 4.2 Público 2: o autor do projeto
Desenvolvedor em início de carreira, que usa o projeto para:
- Aprender sistemas independentes trabalhando juntos (o que este projeto ensina, segundo o vídeo)
- Construir o hábito de documentar e explicar mudanças como numa equipe real

### 4.3 Público 3 (potencial):
- **Clientes finais:** pessoas que querem criar hábitos saudáveis (dieta, academia, leitura) e pagam uma assinatura para acessar as planilhas.

---

## 5. Critérios de sucesso (o que o vídeo valoriza)

O projeto é considerado bem-sucedido quando um avaliador, ao abrir o repositório, encontra:

### 5.1 Comportamento do produto
- [ ] Usuário escolhe um plano, paga e tem o acesso liberado
- [ ] O acesso é liberado com base na confirmação do Stripe ao backend, **não** na página de retorno do navegador
- [ ] A origem das notificações do Stripe é verificada
- [ ] Notificações duplicadas não geram efeitos duplicados
- [ ] O sistema não depende da ordem de chegada dos eventos
- [ ] Pagamento recusado e assinatura cancelada são tratados corretamente

### 5.2 Evidências de qualidade
- [ ] **Testes automatizados** para: pagamento aprovado, pagamento recusado, assinatura cancelada e webhooks duplicados
- [ ] Testes que demonstram o comportamento correto quando algo falha
- [ ] **Pipeline de integração contínua** no GitHub que roda os testes a cada mudança enviada
- [ ] Ambiente do projeto que pode ser iniciado sem configuração manual complexa
- [ ] Estrutura do banco de dados organizada e versionada
- [ ] Validação dos dados que entram no sistema
- [ ] Documentação da API

### 5.3 Clareza para quem avalia
- [ ] **README** com: o que o projeto é e qual problema resolve; tecnologias usadas; como executar; exemplo de variáveis de ambiente (**nunca credenciais reais**); como rodar os testes; demonstração funcionando (se possível); **limitações conhecidas do projeto**
- [ ] **Histórico de commits compreensível**, mostrando a evolução do projeto (funcionalidades adicionadas, problemas corrigidos)
- [ ] Nenhum segredo ou credencial real versionado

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

## 8. Fonte da referência

Vídeo do YouTube em que o CTO da Losef apresenta os 3 projetos que gostaria de encontrar no GitHub de um desenvolvedor júnior. Este repositório implementa o Projeto 3 (plataforma de assinaturas com integração de pagamentos). Substitua este texto pelo link do vídeo ao adicionar o PRD ao repositório.

---

## 9. Documentos derivados

| Documento | O que decide | Status |
|---|---|---|
| [RFC-001](../rfc/RFC-001-stack-e-arquitetura.md) | Stack e arquitetura do backend | COMPLETE |
| [RFC-002](../rfc/RFC-002-cadastro-autenticacao-autorizacao.md) | Cadastro e login (v1: e-mail e senha simples) | COMPLETE |
| [RFC-003](../rfc/RFC-003-integracao-pagamentos-stripe.md) | Integração com o Stripe: problemas da seção 2.2 e critérios da seção 5 | COMPLETE |
| [TDD-002](../tdd/TDD-002-cadastro-login.md) | Implementação do cadastro e login | Revisado |
| [TDD-003](../tdd/TDD-003-pagamentos-assinaturas.md) | Implementação de pagamentos, assinaturas e regra de acesso | Revisado |
