# RFC-002: Definir os métodos de cadastro, a política de autenticação (incluindo 2FA) e o modelo de autorização do cliente

| Campo | Valor |
|---|---|
| **Impacto** | HIGH: define como o cliente entra no produto, como a conta é protegida e quem pode acessar o quê (planilhas pagas, dados pessoais, assinatura). Afeta conversão, segurança e conformidade com a LGPD; trocar depois exige migrar contas e sessões de usuários reais |
| **Status** | COMPLETE: decidido em 2026-12-13 com escopo reduzido (ver "Resultado") |
| **Driver** | Khevyn Alef |
| **Approver** | Khevyn Alef |
| **Contributors** | n/a (projeto individual) |
| **Informed** | Avaliadores técnicos que lerem o repositório (PRD-000 §4.1) |
| **Due Date** | 2026-12-13 |
| **Resources** | [PRD-000](../prds/000-projeto-acompanhado-video-luidpadre.md) · [PRD-002](../prds/002-fluxo-cadastro-cliente-v2.md) · [PRD-001](../prds/001-definicoes-iniciais-produto.md) · [RFC-001](RFC-001-stack-e-arquitetura.md) · [RFC-003](RFC-003-integracao-pagamentos-stripe.md) · **TDD: [TDD-002](../tdd/TDD-002-cadastro-login.md)** · seção "Referências" |
| **Criado em** | 2026-12-09 |
| **Última atualização** | 2026-12-25 |

> **Numeração:** a RFC-001 reservou o número 002 para "provedor de pagamento e modelo de assinatura". Esta RFC usa o 002 para acompanhar o PRD-002. A RFC de pagamento passa a ser a **RFC-003**.

> **Revisão de 2026-12-13 (leia antes):** depois desta RFC foi escrito o [PRD-000](../prds/000-projeto-acompanhado-video-luidpadre.md), que define o projeto como portfólio, com Stripe em modo de teste e sem clientes reais, e cujo Princípio 1 é *"pequeno, bem organizado e consistente vence grande e incompleto"*. Por isso a **v1 usa só cadastro e login com e-mail e senha simples**. A análise completa abaixo continua válida como **plano de evolução** (Google, verificação de e-mail, 2FA, passkeys, staff). A decisão da v1 e o que ficou para depois estão em **"Resultado"**.

---

## Contexto (Background)

**Estado atual**
O backend já existe como esqueleto (RFC-001: Node.js + TypeScript + Express 5 + Prisma 7 + PostgreSQL + BullMQ/Redis + Zod, monólito modular em camadas). O módulo `src/modules/users` está vazio e o `schema.prisma` ainda não tem nenhum model. O PRD-002 define que o **cadastro feito pelo próprio cliente** é um fluxo separado de outros cadastros (ex.: contas internas criadas pela equipe) e que login, autenticação e autorização têm de seguir a política do negócio.

**Problema / oportunidade**
O PRD-002 diz *o que* precisa existir, mas não *como*. Antes de modelar a tabela de usuários, precisamos decidir quatro coisas:

1. **Métodos de cadastro/login**: e-mail e senha, login social (Google/Apple), link mágico, código por SMS, passkeys.
2. **Política de autenticação**: se haverá 2FA, para quem, com qual fator, e em quais ações o sistema pede a identidade de novo (*step-up*).
3. **Construir ou adotar**: escrever a autenticação do zero, usar uma biblioteca self-hosted ou contratar um provedor de identidade gerenciado (IdP).
4. **Modelo de autorização**: como representar o que cada usuário pode fazer (cliente comum, cliente com assinatura ativa, suporte, admin).

O produto vende assinaturas para um público amplo (PRD-001: quem quer trocar hábitos ruins por bons), não um público técnico. Cada passo extra no cadastro custa conversão. Ao mesmo tempo, a conta guarda dados pessoais e dá acesso a conteúdo pago, então uma conta invadida vira prejuízo financeiro e incidente de LGPD.

**Por que agora**
- O model `User` é a primeira tabela do sistema, e assinatura, pagamento e downloads apontam para ela. Mudar a identidade depois exige migração de dados.
- A integração de pagamento (RFC-003) precisa saber quem é o cliente e se o e-mail foi verificado antes do checkout. *(v1: sem verificação de e-mail; ver "Resultado".)*
- Sessões e permissões entram em todos os controllers; definir o padrão agora evita retrabalho em cada módulo.

**O que acontece se não decidirmos**
- Cada módulo implementa a própria checagem de acesso, e uma rota esquecida expõe planilhas pagas ou dados de outro cliente.
- O cadastro vira apenas "e-mail + senha sem verificação": contas falsas, e-mails digitados errado que nunca recebem a compra e nenhuma defesa contra *credential stuffing* (senhas vazadas de outros sites).
- Adicionar 2FA, login social ou passkeys mais tarde exige refazer o modelo de dados.

---

## Escopo

**Dentro:**
- Cadastro self-service do cliente (PRD-002), login, logout, recuperação de senha, verificação de e-mail.
- Política de 2FA e *step-up* para clientes e para contas internas (staff).
- Sessões (como o cliente continua logado e como a sessão é revogada).
- Modelo de autorização para clientes e staff.

**Fora (outras RFCs/PRDs):**
- Fluxo de criação de contas internas pela equipe: aqui só a política de autenticação delas.
- Provedor de pagamento e regras de cobrança (RFC-003).
- App mobile nativo. Esta RFC só registra o impacto dele (ver Premissa 4).

---

## Premissas (Assumptions)

| # | Premissa | Owner | Confiança | Gatilho de invalidação |
|---|---|---|---|---|
| 1 | O cliente é B2C, não técnico, e acessa principalmente pelo celular (navegador). A maioria tem conta Google | Driver | Média | Pesquisa ou analytics mostrar outro perfil |
| 2 | Não guardaremos dados de cartão: o provedor de pagamento (RFC-003) cuida disso. A conta guarda nome, e-mail, histórico de assinatura e acesso às planilhas | Driver | Alta | Decisão de guardar dados de pagamento no nosso banco |
| 3 | O dano de uma conta de cliente invadida é médio: acesso às planilhas pagas, dados pessoais e a possibilidade de alterar ou cancelar a assinatura. Uma conta de **staff** invadida tem dano alto: acesso a todos os clientes | Driver | Alta | Clientes passarem a guardar dados sensíveis (ex.: saúde detalhada) nas planilhas hospedadas por nós |
| 4 | No primeiro ano o produto é **web**. Se houver app iOS com login social, a Apple exige "Sign in with Apple" | Driver | Média | Decisão de lançar app nativo |
| 5 | Já existe um provedor de e-mail transacional disponível (ex.: Resend, SES, Brevo) para verificação, recuperação e alertas | Driver | Média | Sem orçamento ou conta para e-mail transacional |
| 6 | Volume inicial abaixo de ~10 mil contas no primeiro ano | Driver | Baixa | Campanha ou parceria que multiplique os cadastros |
| 7 | Equipe de 1 a 3 devs sem especialista em segurança, o que torna arriscado implementar criptografia e fluxos de autenticação do zero | Driver | Alta | Entrada de alguém com experiência em segurança/identidade |

---

## Critérios de decisão

Definidos **antes** das opções. Cada opção recebe nota de **1 a 5** por critério, e a nota final é **Σ (nota × peso)**. Máximo possível: **190** (5 × 38).

| Prioridade | Critério | O que mede | Peso |
|---|---|---|---|
| 1 | **Segurança** | Resistência a invasão de conta (*credential stuffing*, phishing, força bruta, sequestro de sessão), aderência ao OWASP ASVS e ao NIST SP 800-63B | **10** |
| 2 | **Fricção / conversão** | Quantos passos e quanto esforço o cliente tem para se cadastrar, entrar e recuperar o acesso | **9** |
| 3 | **Manutenção e esforço** | Quanto código nosso precisa existir e ser mantido; domínio da equipe; facilidade de testar | **8** |
| 4 | **Custo operacional** | Custo por usuário ou por mensagem (SMS, e-mail, mensalidade de IdP) | **6** |
| 5 | **Reversibilidade / lock-in** | Facilidade de trocar de abordagem depois sem perder contas, senhas ou sessões | **5** |

**Must-haves** (eliminam a opção se não forem atendidos):
- **M1.** Senhas nunca em texto puro nem com hash rápido: **Argon2id** (ou bcrypt/scrypt com custo adequado), conforme o OWASP Password Storage Cheat Sheet.
- **M2.** Sessões **revogáveis** (logout em todos os dispositivos, encerramento após troca de senha).
- **M3.** **E-mail verificado** antes do primeiro checkout e de qualquer download pago. *(Flexibilizado na v1; ver "Resultado".)*
- **M4.** Conformidade com a **LGPD**: coleta mínima de dados, base legal registrada, exclusão de conta sob pedido e dados guardados em infraestrutura sob nosso controle ou com contrato de operador.
- **M5.** Proteção contra força bruta: *rate limit* por IP e por conta, e respostas que não revelem se um e-mail está cadastrado.

**Regra de decisão:** vence a maior nota ponderada entre as opções que atendem a todos os must-haves. Diferenças menores que ~10 pontos (≈5% do máximo) contam como **empate técnico** e são decididas pelos trade-offs descritos.

---

## Dados relevantes

- **NIST SP 800-63B (rev. 4):** senha com no mínimo 8 caracteres quando há outro fator (15 quando é o único fator); **sem regras de composição** ("1 maiúscula, 1 símbolo") e **sem troca periódica obrigatória**; checagem contra listas de senhas vazadas; **SMS é um autenticador "restrito"** por causa de SIM swap e interceptação.
- **OWASP ASVS 5.0** e os Authentication, Session Management e Forgot Password Cheat Sheets: mensagens genéricas no login e na recuperação, tokens de recuperação de uso único e com expiração curta, cookies `HttpOnly` + `Secure` + `SameSite`, novo ID de sessão após o login.
- **Credential stuffing** é o ataque mais comum contra contas B2C: o atacante testa pares e-mail/senha vazados de outros sites. A defesa mais eficaz é não depender só de senha (login social, passkey ou 2FA) e checar se a senha aparece em vazamentos (Have I Been Pwned, *k-anonymity*, sem enviar a senha).
- **Passkeys (WebAuthn/FIDO2)** são resistentes a phishing e hoje funcionam no Chrome, Safari, Android e iOS, mas parte do público ainda não conhece o conceito. Funcionam melhor como **opção adicional** do que como único método.
- **Custos aproximados (verificar antes de decidir):** SMS no Brasil custa alguns centavos de real por mensagem em gateways como Twilio/Zenvia; e-mail transacional tem faixas gratuitas que cobrem o volume da Premissa 6; IdPs gerenciados (Auth0, Clerk) têm plano gratuito até um limite de usuários ativos e cobram por usuário depois disso. Os preços mudam com frequência e precisam ser conferidos no site de cada fornecedor na data da decisão.
- **Lei do SAC (Decreto 11.034/2022) e CDC:** o cancelamento da assinatura tem de ser tão fácil quanto a contratação. **Não** colocar 2FA ou *step-up* como barreira ao cancelamento.

---

## Parte 1: Métodos de cadastro e login

As opções não se excluem. A pergunta é **qual combinação** oferecer no lançamento.

### Opção C0: Não decidir (e-mail + senha, sem verificação nem proteções)

- **Prós:** implementação mais rápida.
- **Contras:** viola **M3 e M5**; e-mail errado faz o cliente pagar e nunca receber o acesso; vulnerável a *credential stuffing*.
- **Desclassificada** pelos must-haves.

### Opção C1: E-mail + senha com verificação de e-mail

O cliente informa nome, e-mail e senha. A conta nasce como "não verificada" e recebe um e-mail com link ou código de 6 dígitos (expira em ~15 a 30 min). Login, catálogo e preços funcionam antes da verificação; checkout e download, não.

- **Prós:** universal, todo mundo entende; sem dependência de terceiros além do e-mail; dados 100% nossos.
- **Contras:** senha é o elo mais fraco (reuso, phishing); exige fluxo de recuperação de senha; um passo a mais (abrir o e-mail).
- **Custo:** SMALL/MEDIUM · Risco: MEDIUM (depende de implementar bem as proteções)

| Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|
| 3 → 30 | 3 → 27 | 4 → 32 | 5 → 30 | 5 → 25 | **144** |

### Opção C2: Login social (Google; Apple quando houver app iOS) via OAuth 2.0 / OpenID Connect

O cliente clica em "Continuar com Google". O e-mail já chega verificado pelo provedor e não existe senha nossa para vazar.

- **Prós:** menor fricção no celular (1 a 2 toques); e-mail já verificado (atende M3 sem passo extra); a proteção da conta (inclusive 2FA) fica com o Google.
- **Contras:** nem todo cliente quer vincular a conta Google; se a conta Google for perdida ou suspensa, o cliente perde o acesso (precisa de um método alternativo); exige tratar a **vinculação de contas** quando o mesmo e-mail já existe com senha, sem permitir *account takeover* por e-mail não verificado.
- **Custo:** SMALL/MEDIUM · Risco: LOW/MEDIUM

| Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|
| 4 → 40 | 5 → 45 | 4 → 32 | 5 → 30 | 3 → 15 | **162** |

### Opção C3: Sem senha por e-mail (link mágico ou código OTP)

O cliente informa só o e-mail e recebe um link ou código a cada login.

- **Prós:** sem senha para vazar ou esquecer; verificação de e-mail embutida.
- **Contras:** todo login depende de abrir o e-mail (atrito alto para uso frequente, como preencher planilha de hábitos); atraso ou spam do e-mail bloqueia o acesso; link mágico aberto em outro navegador ou dispositivo confunde o usuário; a segurança fica igual à da caixa de e-mail.
- **Custo:** SMALL · Risco: MEDIUM

| Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|
| 3 → 30 | 2 → 18 | 4 → 32 | 4 → 24 | 5 → 25 | **129** |

### Opção C4: Telefone + código por SMS (ou WhatsApp)

- **Prós:** familiar para o público brasileiro; número de telefone dificulta contas falsas em massa.
- **Contras:** custo por mensagem; **SMS é autenticador restrito no NIST** (SIM swap); coleta um dado pessoal a mais (vai contra a minimização da LGPD); entrega instável entre operadoras; WhatsApp exige conta Business API e templates aprovados.
- **Custo:** MEDIUM · Risco: MEDIUM/HIGH

| Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|
| 2 → 20 | 4 → 36 | 3 → 24 | 2 → 12 | 4 → 20 | **112** |

### Opção C5: Passkeys (WebAuthn) como método principal

- **Prós:** resistente a phishing; login com biometria do celular; nenhuma senha guardada no servidor.
- **Contras:** parte do público não conhece; recuperar a conta quando o dispositivo é perdido exige outro método; mais complexo de testar.
- **Custo:** MEDIUM · Risco: MEDIUM (adoção)

| Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|
| 5 → 50 | 3 → 27 | 3 → 24 | 5 → 30 | 4 → 20 | **151** |

### Comparativo de métodos

| Opção | Total / 190 |
|---|---|
| C2: Login social (Google) | **162** |
| C5: Passkeys | 151 |
| C1: E-mail + senha verificado | 144 |
| C3: Link mágico / OTP por e-mail | 129 |
| C4: Telefone + SMS | 112 |
| C0: Sem verificação | desclassificada |

**Leitura honesta:** o login social vence sozinho, mas não pode ser o **único** método: quem não usa Google ou perdeu a conta fica sem acesso. As passkeys pontuam alto em segurança e baixo em adoção. O e-mail + senha é o método mais universal e serve de alternativa.

### Recomendação de métodos ⭐

**Combinação C2 + C1 no lançamento, com C5 na fase 2:**
- **"Continuar com Google"** como botão principal, e **e-mail + senha com verificação** como alternativa.
- **Passkeys** como opção que o cliente pode ativar depois de logado (fase 2), sem substituir os outros métodos.
- **Apple** só quando houver app iOS (Premissa 4).
- **SMS não entra**, nem para login nem como 2FA.
- O **código OTP por e-mail (C3)** não vira método de login, mas é reaproveitado para verificar o e-mail e recuperar a conta.

**Regras do cadastro com e-mail + senha:**
- Campos mínimos: nome, e-mail, senha e aceite dos termos e da política de privacidade, com versão e data registradas (LGPD). Nada de CPF ou telefone no cadastro; se o provedor de pagamento exigir CPF, ele é pedido no checkout (RFC-003).
- Senha com no mínimo 8 caracteres e máximo de pelo menos 64, sem regras de composição, verificada contra a base de senhas vazadas (HIBP *k-anonymity*). Barra de força no front.
- Resposta genérica quando o e-mail já existe ("Se o e-mail puder ser usado, você receberá instruções"), com o aviso enviado **por e-mail** ao dono da conta.
- **Vinculação de contas:** se alguém entra com Google usando um e-mail que já tem conta com senha, vincular automaticamente **somente** se a conta existente já tiver o e-mail verificado. Caso contrário, pedir login com senha antes de vincular.

---

## Parte 2: Autenticação (2FA, *step-up* e sessões)

### 2.1 Política de 2FA

| Opção | Descrição | Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|---|---|
| F0: Sem 2FA | Só o primeiro fator | 2 → 20 | 5 → 45 | 5 → 40 | 5 → 30 | 5 → 25 | **160** |
| F1: 2FA obrigatório para todos | TOTP para todos os clientes | 5 → 50 | 1 → 9 | 3 → 24 | 5 → 30 | 3 → 15 | **128** |
| **F2: 2FA opcional para clientes, obrigatório para staff, + step-up em ações sensíveis** ⭐ | Ver abaixo | 4 → 40 | 4 → 36 | 3 → 24 | 5 → 30 | 4 → 20 | **150** |
| F3: 2FA adaptativo (baseado em risco) | Pede o 2º fator só em login suspeito (novo dispositivo, país ou IP) | 4 → 40 | 4 → 36 | 2 → 16 | 4 → 24 | 3 → 15 | **131** |

**Leitura honesta:** pela nota, **F0 (sem 2FA) fica 10 pontos à frente de F2**, no limite da faixa de empate, porque fricção e esforço pesam muito. Mesmo assim, recomendamos **F2**:
- F0 deixa as **contas de staff** (Premissa 3: dano alto) protegidas só por senha. Isso é inaceitável, mesmo sem estar listado como must-have. Se os Approvers concordarem, este ponto deveria virar **must-have M6: 2FA obrigatório para staff**, o que desclassifica F0.
- F2 só adiciona fricção para quem escolhe o 2FA e nas ações sensíveis, que são raras.
- F3 é o ideal no longo prazo, mas exige sinais de risco (fingerprint de dispositivo, geolocalização de IP) que não temos hoje. Fica como evolução.

**Detalhes de F2:**
- **Clientes:** 2FA **opcional** com **TOTP** (Google Authenticator, Authy, 1Password) e **códigos de recuperação** (10 códigos de uso único, guardados com hash). Na fase 2, passkey também conta como segundo fator. Incentivo na tela de conta, sem bloquear nada.
- **Clientes que entram pelo Google:** o 2FA fica a cargo do Google; não pedimos TOTP próprio, exceto no *step-up*.
- **Staff (suporte/admin):** 2FA **obrigatório** (TOTP ou passkey) desde o primeiro login, sem opção de desligar, e sessão mais curta.
- **Sem SMS** como segundo fator (NIST: autenticador restrito; custo).

### 2.2 *Step-up* (pedir a identidade de novo em ações sensíveis)

Se a última autenticação forte tiver mais de ~10 minutos, o sistema pede senha, TOTP, passkey ou novo login Google antes de:

| Ação | Step-up? | Observação |
|---|---|---|
| Trocar e-mail | Sim | Confirmar também no e-mail **novo**; avisar o e-mail **antigo** com link para reverter |
| Trocar senha | Sim (senha atual) | Encerrar as outras sessões depois da troca |
| Ativar ou desativar 2FA, gerar novos códigos de recuperação | Sim | Avisar por e-mail |
| Alterar a forma de pagamento | Sim | Depende do provedor (RFC-003) |
| Excluir a conta (LGPD) | Sim | Confirmação por e-mail; prazo de arrependimento a definir |
| **Cancelar a assinatura** | **Não** | Lei do SAC/CDC: cancelar tem de ser tão fácil quanto contratar. Basta estar logado |

### 2.3 Sessões

| Opção | Descrição | Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|---|---|
| **S1: Sessão no servidor (token opaco em cookie `HttpOnly`)** ⭐ | Token aleatório no cookie; registro da sessão no Postgres, com cache no Redis | 5 → 50 | 4 → 36 | 4 → 32 | 5 → 30 | 4 → 20 | **168** |
| S2: JWT de acesso curto + refresh token rotativo | Access JWT de ~15 min sem estado; refresh guardado e rotacionado | 4 → 40 | 4 → 36 | 3 → 24 | 5 → 30 | 4 → 20 | **150** |
| S3: JWT longo sem estado | Um JWT de dias ou semanas no `localStorage` | 1 → 10 | 5 → 45 | 4 → 32 | 5 → 30 | 4 → 20 | **137** (viola M2) |

**Recomendação: S1.** Num monólito com um único front web, a sessão no servidor é mais simples e atende **M2** (revogação imediata) sem a complexidade de *refresh rotation* e *blocklist* de JWT. Cookie `HttpOnly; Secure; SameSite=Lax`, novo ID após o login, expiração deslizante (~30 dias para clientes, ~8 h para staff) e lista de "dispositivos conectados" na tela da conta. Se surgir um app mobile, o mesmo token opaco pode ir no header `Authorization: Bearer`, sem trocar o modelo. Proteção CSRF obrigatória nas rotas que alteram estado (SameSite + checagem de `Origin` ou token CSRF).

### 2.4 Recuperação de conta

- "Esqueci a senha": código ou link de **uso único**, expira em ~15 a 30 min, guardado com hash e invalidado quando um novo é pedido; resposta genérica; todas as sessões encerradas após a troca.
- Perda do 2FA: códigos de recuperação. Sem eles, processo manual pelo suporte com verificação de identidade (documentado em runbook, nunca resolvido só "por e-mail").

---

## Parte 3: Construir ou adotar

| Opção | Descrição |
|---|---|
| **B0: Implementar do zero** | Escrever cadastro, hash, sessões, OAuth, TOTP e recuperação com bibliotecas de baixo nível (`argon2`, `arctic`/`openid-client`, `otplib`, `@simplewebauthn/server`) |
| **B1: Biblioteca de autenticação self-hosted com adapter Prisma (ex.: Better Auth)** ⭐ | Biblioteca TypeScript que roda dentro da nossa API Express, grava usuários, contas e sessões no **nosso** Postgres via Prisma e traz e-mail/senha, OAuth, 2FA, passkeys e *rate limit* prontos ou como plugins |
| **B2: IdP gerenciado (ex.: Auth0, Clerk, Firebase Auth)** | Telas e fluxos hospedados pelo fornecedor; nossa API só valida o token |
| **B3: IdP self-hosted (ex.: Keycloak, Zitadel)** | Servidor de identidade separado, operado por nós |

| Opção | Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|---|
| B0: Do zero | 2 → 20 | 4 → 36 | 2 → 16 | 5 → 30 | 5 → 25 | **127** |
| **B1: Lib self-hosted (Better Auth)** | 4 → 40 | 4 → 36 | 4 → 32 | 5 → 30 | 4 → 20 | **158** |
| B2: IdP gerenciado | 5 → 50 | 4 → 36 | 5 → 40 | 3 → 18 | 2 → 10 | **154** |
| B3: Keycloak/Zitadel | 4 → 40 | 3 → 27 | 2 → 16 | 3 → 18 | 3 → 15 | **116** |

**Leitura honesta:** B1 e B2 estão em **empate técnico** (4 pontos).
- **B2** ganha em segurança e manutenção: o fornecedor mantém os fluxos, as proteções contra bots e a conformidade. Perde em lock-in (migrar senhas para fora de um IdP pode ser difícil ou depender de exportação paga) e em custo quando o volume cresce. Também exige contrato de operador e atenção à transferência internacional de dados (LGPD, art. 33).
- **B1** mantém os dados no nosso banco (atende M4 de forma direta), combina com a stack da RFC-001 (TypeScript + Prisma + Express) e não tem custo por usuário. O risco é ser uma biblioteca mais jovem: precisamos acompanhar as atualizações de segurança.
- **B0 é desaconselhado** pela Premissa 7: equipe pequena e sem especialista em segurança; cada fluxo (recuperação, vinculação de contas, TOTP) tem armadilhas conhecidas.
- **B3** é pesado demais para 1 a 3 devs (mais um servidor para operar e atualizar).

**Recomendação: B1**, com um PoC curto (Action Item 1) para confirmar a integração com Express 5 e Prisma 7. **Plano B:** se o PoC falhar, seguir com **B2** (Clerk ou Auth0), aceitando o lock-in. Em qualquer caso, a autenticação fica atrás de uma interface em `shared/auth`, para que controllers e services não dependam da biblioteca escolhida.

---

## Parte 4: Autorização

Duas perguntas diferentes:
- **Quem é a pessoa?** Papel: cliente, suporte, admin.
- **O que ela comprou?** Direito de acesso (*entitlement*): assinatura ativa, plano, planilhas liberadas.

Misturar as duas, por exemplo criando um papel "assinante", é um erro comum: o papel muda a cada pagamento e cancelamento, e a regra de negócio vaza para o cadastro do usuário.

### Opções

| Opção | Descrição | Segurança (×10) | Fricção (×9) | Manutenção (×8) | Custo (×6) | Reversib. (×5) | **Total** |
|---|---|---|---|---|---|---|---|
| Z0: Checagens soltas | `if (user.isAdmin)` espalhado pelos controllers | 1 → 10 | 5 → 45 | 1 → 8 | 5 → 30 | 4 → 20 | **113** |
| **Z1: RBAC simples + entitlements + checagem de dono, em funções de política** ⭐ | Ver abaixo | 4 → 40 | 5 → 45 | 4 → 32 | 5 → 30 | 5 → 25 | **172** |
| Z2: RBAC com permissões granulares em tabela | Papéis × permissões editáveis no banco (`role_permissions`) | 4 → 40 | 5 → 45 | 3 → 24 | 5 → 30 | 4 → 20 | **159** |
| Z3: ABAC / motor de políticas (CASL, Cerbos, OPA) | Regras declarativas por atributo | 5 → 50 | 5 → 45 | 2 → 16 | 4 → 24 | 3 → 15 | **150** |

### Recomendação: Z1 ⭐

1. **Papéis (RBAC), fixos no código:** `CUSTOMER` (padrão do cadastro self-service), `SUPPORT` e `ADMIN`. O cadastro self-service **nunca** cria um papel diferente de `CUSTOMER`, e o campo de papel nunca é aceito no corpo da requisição (proteção contra *mass assignment*). Papéis de staff são atribuídos no fluxo interno, que fica fora desta RFC.
2. **Entitlements derivados da assinatura:** o acesso a planilhas pagas é calculado a partir do estado da assinatura (ativa, em período de graça, cancelada com acesso até o fim do ciclo, inadimplente; *a RFC-003, Parte 5, decidiu que não há período de graça na v1*), que vem do módulo `subscriptions` e dos webhooks de pagamento. A regra vive no service de `subscriptions`, por exemplo `canDownload(userId, spreadsheetId)`, e não no usuário.
3. **Checagem de dono:** todo recurso do cliente (perfil, downloads, faturas) é buscado **filtrando pelo `userId` da sessão** no repository (`where: { id, userId }`), nunca só pelo ID da URL. É a principal defesa contra IDOR (acessar o recurso de outra pessoa trocando o ID).
4. **Negar por padrão:** todo grupo de rotas declara um middleware `requireAuth` e, quando for o caso, `requireRole(...)`. Rotas públicas (catálogo, preços, health) ficam numa lista explícita. Um teste automatizado percorre as rotas registradas e falha se alguma rota não pública estiver sem `requireAuth`.
5. **Funções de política por módulo** (ex.: `subscriptionPolicy.canCancel(actor, subscription)`), puras e testáveis sem HTTP nem banco, seguindo a arquitetura em camadas da RFC-001.
6. **Auditoria:** ações de staff sobre dados de clientes (ver, editar, reembolsar) e eventos de segurança (login, falha de login, troca de senha ou e-mail, 2FA ligado/desligado) gravados numa tabela de auditoria só de inserção.

**Matriz inicial (proposta para revisão):**

| Ação | Visitante | CUSTOMER sem assinatura | CUSTOMER com assinatura ativa | SUPPORT | ADMIN |
|---|---|---|---|---|---|
| Ver catálogo e preços | ✅ | ✅ | ✅ | ✅ | ✅ |
| Ver e editar o próprio perfil | ❌ | ✅ | ✅ | n/a | n/a |
| Assinar / checkout | ❌ | ✅ (e-mail verificado; *v1: basta estar logado*) | n/a | ❌ | ❌ |
| Baixar planilhas pagas | ❌ | ❌ | ✅ (do próprio plano) | ❌ | ❌ |
| Cancelar a própria assinatura | ❌ | n/a | ✅ (sem step-up) | ❌ | ❌ |
| Ver dados de um cliente | ❌ | ❌ | ❌ | ✅ (auditado) | ✅ (auditado) |
| Reembolsar ou alterar a assinatura de um cliente | ❌ | ❌ | ❌ | ❌ | ✅ (auditado + step-up) |
| Gerenciar catálogo e planos | ❌ | ❌ | ❌ | ❌ | ✅ |
| Atribuir papéis de staff | ❌ | ❌ | ❌ | ❌ | ✅ (step-up) |

**Quando evoluir:** migrar para Z2 se surgirem papéis novos com frequência ou se for preciso editar permissões sem deploy; migrar para Z3 (CASL) se as regras passarem a depender de muitos atributos (equipes, organizações, planos família).

---

## Resumo da proposta

| Tema | Recomendação original (produto completo) | **Decisão v1 (2026-12-13)** |
|---|---|---|
| Métodos de cadastro/login | Google + e-mail/senha com verificação; passkeys na fase 2; Apple só com app iOS; sem SMS | **Só e-mail e senha, sem verificação de e-mail** |
| 2FA | Opcional para clientes (TOTP + códigos de recuperação); obrigatório para staff | **Sem 2FA** (não há staff na v1) |
| Step-up | Trocar e-mail ou senha, mexer no 2FA, alterar pagamento, excluir conta. **Nunca** para cancelar a assinatura | **Sem step-up** |
| Sessões | Token opaco em cookie `HttpOnly`, guardado no servidor, revogável | **Mantida:** token opaco em cookie `HttpOnly`, sessão no Postgres |
| Construir ou adotar | Biblioteca self-hosted com Prisma (ex.: Better Auth) após PoC; plano B: IdP gerenciado | **B0 reduzido:** implementado por nós (hash com `argon2` + tabela de sessões) |
| Autorização | RBAC fixo (`CUSTOMER`/`SUPPORT`/`ADMIN`) + entitlements da assinatura + checagem de dono + negar por padrão | **Só `CUSTOMER`** + entitlements da assinatura (RFC-003) + checagem de dono + negar por padrão |

**Proteções transversais (valem para qualquer opção):** *rate limit* no login, cadastro, recuperação e verificação (Redis); resposta genérica para e-mail existente ou inexistente; checagem de senha vazada; e-mail de aviso em login de novo dispositivo, troca de senha ou e-mail e mudança no 2FA; logs sem senhas, tokens ou códigos.

---

## Action Items

| Ação | Owner | Prazo | Status |
|---|---|---|---|
| 1. ~~PoC de Better Auth com Express 5 + Prisma 7~~ | n/a | n/a | CANCELADO: v1 implementada por nós (B0 reduzido) |
| 2. ~~Levantar preço de e-mail transacional e de Clerk/Auth0~~ | n/a | n/a | CANCELADO: sem e-mail transacional na v1 |
| 3. ~~Decidir se "2FA obrigatório para staff" vira must-have (M6)~~ | n/a | n/a | CANCELADO: sem staff na v1 |
| 4. Revisar a matriz de autorização (período de graça, acesso após cancelamento) | Khevyn Alef | 2026-12-13 | COMPLETE: decidido na RFC-003, Parte 5 |
| 5. Redigir termos de uso e política de privacidade | Khevyn Alef | Só se o projeto for para produção | NOT STARTED |
| 6. Reunião de decisão e preenchimento da seção "Resultado" | Khevyn Alef | 2026-12-13 | COMPLETE |
| 7. Escrever o TDD do módulo `users`/`auth` (models Prisma, rotas, middlewares, testes) | Khevyn Alef | 2026-12-13 | COMPLETE: [TDD-002](../tdd/TDD-002-cadastro-login.md) |
| 8. Atualizar a RFC-001: a RFC de pagamento passa a ser a RFC-003 | Khevyn Alef | 2026-12-13 | COMPLETE |

**Nota:** aprovada esta RFC, o próximo passo é o TDD de implementação. Esta RFC decide *o que* e *por quê*; o TDD decide *como* (schema, endpoints, testes de cada critério de aceite).

---

## Resultado

**Decisão (v1): cadastro e login simples com e-mail e senha.**

| Entra na v1 | Fica para depois (plano de evolução: as Partes 1 a 4 acima) |
|---|---|
| Cadastro com nome, e-mail e senha | Login com Google (C2) |
| **Validação de formato com Zod** no cadastro e no login, antes de qualquer acesso ao banco: e-mail com formato válido (ex.: tem `@` e domínio), normalizado (sem espaços, minúsculo); senha com **no mínimo 8 caracteres** e no máximo 64, sem regras de composição; nome obrigatório. Entrada inválida → `422` com a lista de campos com erro (mesmo código que o error handler global já usa para erros de validação) | Verificação de que o e-mail existe e pertence à pessoa |
| Senha guardada com hash **Argon2id** (must-have M1 mantido) | Verificação de e-mail (C1 completo) |
| Login com mensagem genérica ("e-mail ou senha inválidos") | Recuperação de senha ("esqueci a senha") |
| *Rate limit* simples no login e no cadastro, em memória | 2FA, *step-up*, passkeys |
| Sessão por token opaco em cookie `HttpOnly`, guardada no Postgres; logout apaga a sessão | Papéis de staff (`SUPPORT`, `ADMIN`) e auditoria |
| Papel único `CUSTOMER`, acesso às planilhas pela assinatura (RFC-003), checagem de dono, negar por padrão | Checagem de senha vazada (HIBP), e-mails de aviso, lista de dispositivos |

**Data da decisão:** 2026-12-13 (validação de formato incluída na mesma data, a pedido do Approver)

**Decidido por:** Khevyn Alef

**Justificativa:**
O PRD-000 definiu que o valor do projeto está na integração de pagamento e nos casos de falha (RFC-003), não na quantidade de funcionalidades (Princípio 1 e §2.5). Sem clientes reais e com o Stripe em modo de teste, o risco que os fluxos avançados protegem não existe nesta fase. Com o escopo reduzido a e-mail e senha, a Premissa 7 (risco de implementar do zero) deixa de pesar: os fluxos com armadilhas (OAuth, TOTP, recuperação de conta) saíram da v1. Por isso **B0 reduzido** substitui B1. Implementar por conta própria também atende ao Princípio 6 do PRD-000 (entender o que foi construído).

**Must-haves flexibilizados conscientemente na v1:**
- **M3 (e-mail verificado):** não atendido. Aceitável porque não há dinheiro real nem entrega por e-mail. Declarado em "Limitações conhecidas" no README. A validação de formato garante que o e-mail **parece** um e-mail, mas não que ele existe nem que pertence a quem se cadastrou.
- **M5 (proteção contra força bruta):** atendido de forma mínima (*rate limit* em memória, sem Redis).
- **M4 (LGPD):** coleta mínima (nome, e-mail, senha); termos e política ficam para uma eventual produção.

**Condições / ressalvas:**
- Retomar as Partes 1 a 4 desta RFC **antes** de qualquer uso com clientes reais.
- A autenticação fica atrás de `shared/auth`, para que trocar por Better Auth (B1) depois não afete controllers e services.

**Follow-up:**
- [x] Criar o TDD do módulo `users`/`auth` com o escopo da v1: [TDD-002](../tdd/TDD-002-cadastro-login.md)
- [x] Listar no README as limitações desta v1 (sem verificação de e-mail, sem recuperação de senha, sem 2FA): seção "Known limitations" do [README](../../README.md#known-limitations) ([versão em português](../../README.pt-BR.md#limitações-conhecidas))
- [x] Atualizar a RFC-001 (RFC de pagamento = RFC-003)

---

## Referências

- NIST SP 800-63B, Digital Identity Guidelines: Authentication and Lifecycle Management: <https://pages.nist.gov/800-63-4/sp800-63b.html>
- OWASP Application Security Verification Standard (ASVS): <https://owasp.org/www-project-application-security-verification-standard/>
- OWASP Authentication Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html>
- OWASP Password Storage Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html>
- OWASP Session Management Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html>
- OWASP Forgot Password Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>
- OWASP Authorization Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html>
- OWASP Multifactor Authentication Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html>
- Have I Been Pwned, Pwned Passwords API (k-anonymity): <https://haveibeenpwned.com/API/v3#PwnedPasswords>
- WebAuthn / Passkeys: <https://passkeys.dev/>
- Better Auth (documentação): <https://www.better-auth.com/docs>
- LGPD, Lei 13.709/2018: <https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm>
- Decreto 11.034/2022 (Lei do SAC): <https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2022/decreto/d11034.htm>
- Apple App Store Review Guidelines 4.8 (Sign in with Apple): <https://developer.apple.com/app-store/review/guidelines/#login-services>
