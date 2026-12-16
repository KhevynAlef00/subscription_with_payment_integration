# TDD-002: Cadastro e login com e-mail e senha (v1)

> módulos: `users`, `shared/auth`
> status: revisado: pronto para implementar

**Documentos vinculados:** [PRD-000](../prds/000-projeto-acompanhado-video-luidpadre.md) · [PRD-002](../prds/002-fluxo-cadastro-cliente-v2.md) · [RFC-001](../rfc/RFC-001-stack-e-arquitetura.md) (stack e camadas) · [RFC-002](../rfc/RFC-002-cadastro-autenticacao-autorizacao.md) (decisão desta implementação) · [TDD-003](TDD-003-pagamentos-assinaturas.md) (usa o usuário e a sessão definidos aqui)

---

## 1. Identificação e responsáveis

| Campo | Valor |
|---|---|
| Autor | Khevyn Alef |
| Responsável técnico | Khevyn Alef |
| Revisores | Khevyn Alef |
| Data | 2026-12-13 |
| Versão | 1.1 |
| Estado | Revisado |

## 2. Contexto e sistema atual

O backend é um esqueleto (RFC-001): Express 5, Prisma 7 com PostgreSQL, Zod, error handler global (`AppError` → status do erro; `ZodError` → `422`). O `schema.prisma` não tem models, `src/modules/users` está vazio e não existe nenhum teste.

A RFC-002 decidiu a v1: cadastro e login com e-mail e senha, **validação de formato**, hash Argon2id, sessão em cookie `HttpOnly` guardada no Postgres, papel único `CUSTOMER`. Verificação de e-mail, recuperação de senha, Google e 2FA ficaram para depois.

## 3. Problema e motivação

O TDD-003 (pagamentos) precisa de um **usuário identificado** para criar o checkout, vincular o `Customer` do Stripe e decidir quem pode baixar planilhas. Sem cadastro, login e sessão, nenhuma rota de pagamento pode ser protegida. O PRD-000 pede o mínimo bem feito: esta é a fundação, não o diferencial do projeto.

Custo de não fazer: o TDD-003 teria de usar um usuário "fixo" de mentira, e os testes de autorização (checagem de dono, negar por padrão) não teriam o que testar.

## 4. Escopo e não objetivos

**Entregas:**
- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /users/me`.
- Validação de formato com Zod no cadastro e no login.
- Middleware `requireAuth` reutilizado pelo TDD-003.
- Infraestrutura de testes (banco de teste, helpers), usada também pelo TDD-003.

**Não objetivos (RFC-002, "Resultado"):** verificação de e-mail, "esqueci a senha", troca de e-mail ou senha, exclusão de conta, login com Google, 2FA, passkeys, papéis de staff, checagem de senha vazada, e-mails de aviso.

**Critérios de aceite** (cada um vira pelo menos um teste, ver §9):

| ID | Critério |
|---|---|
| AC-AUTH-01 | Cadastro com dados válidos cria o usuário e responde `201` sem expor o hash da senha |
| AC-AUTH-02 | E-mail sem formato válido (ex.: sem `@`) → `422` indicando o campo `email` |
| AC-AUTH-03 | Senha com menos de 8 caracteres → `422` indicando o campo `password` |
| AC-AUTH-04 | E-mail é salvo sem espaços e em minúsculas; `" Ana@X.com "` e `"ana@x.com"` são o mesmo usuário |
| AC-AUTH-05 | E-mail já cadastrado → `409` |
| AC-AUTH-06 | A senha nunca é gravada em texto puro (o banco guarda um hash Argon2id) |
| AC-AUTH-07 | Login correto → `200` + cookie de sessão `HttpOnly` |
| AC-AUTH-08 | Senha errada ou e-mail inexistente → `401` com a **mesma** mensagem |
| AC-AUTH-09 | `GET /users/me` sem cookie, com cookie inválido ou com sessão expirada → `401` |
| AC-AUTH-10 | Depois do logout, o mesmo cookie não funciona mais |
| AC-AUTH-11 | Mais de N tentativas de login por IP na janela → `429` |
| AC-AUTH-12 | O campo `role` enviado no cadastro é ignorado (sempre `CUSTOMER`) |

## 5. Solução e arquitetura

### 5.1 Componentes

```
src/
  routes/users.routes.ts              # /auth/* (públicas) e /users/me (protegida)
  controllers/users.controller.ts     # valida com Zod, chama o service, monta a resposta e o cookie
  services/users.service.ts           # register, login, logout, getMe (sem Express e sem Prisma)
  repositories/users.repository.ts    # interface UsersRepository + implementação Prisma
  schemas/users.schema.ts             # schemas Zod: registerSchema, loginSchema
  shared/auth/
    password-hasher.ts     # interface PasswordHasher { hash, verify } + implementação argon2
    session.service.ts     # create, resolve, revoke (token → hash → tabela sessions)
    require-auth.ts        # middleware: lê o cookie, resolve a sessão, põe req.user
    rate-limit.ts          # limitadores de login e cadastro (express-rate-limit, em memória)
```

A dependência segue a RFC-001: controller → service → repository. O service recebe `UsersRepository`, `PasswordHasher` e `SessionService` por parâmetro do construtor. Assim, ele é testável sem HTTP.

**Estilo de arquitetura: CMSR.** O projeto inteiro (este TDD, o TDD-003 e os próximos) organiza o código em **C**ontroller, **M**odel, **S**ervice, **R**epository e **S**chemas, com **uma pasta por camada** (atualização de 2026-12-16 da RFC-001; antes era uma pasta por módulo). É a forma concreta da Opção A1 da RFC-001:

| Camada | Onde fica | Responsabilidade |
|---|---|---|
| Rotas | `src/routes/<assunto>.routes.ts` | Liga cada URL a um método do controller |
| Controller | `src/controllers/<assunto>.controller.ts` | Recebe a requisição, valida com o schema, chama o service e devolve a resposta |
| Model | `prisma/schema.prisma` | Tabelas do banco. O Prisma gera os tipos, então não há arquivo de model por assunto |
| Service | `src/services/<assunto>.service.ts` | Regras de negócio, sem Express e sem Prisma |
| Repository | `src/repositories/<assunto>.repository.ts` | Única camada que acessa o banco |
| Schemas | `src/schemas/<assunto>.schema.ts` | Validação de entrada com Zod |

O arquivo `<modulo>.routes.ts` só liga cada URL a um método do controller. Por ser um projeto de aprendizado, pastas, arquivos e funções usam nomes simples e autoexplicativos (ex.: `registerUser`, `hashPassword`). Decisão de Khevyn Alef em 2026-12-13; na v1.0 deste TDD, o arquivo de schemas se chamava `users.dto.ts`.

**`app.ts` vira uma fábrica:** `createApp(deps)` monta o Express com as dependências recebidas. Hoje, `app.ts` exporta uma instância pronta. `server.ts` chama `createApp` com as implementações reais, e os testes chamam com as de teste. Exemplos: limite de tentativas ligado ou desligado neste TDD; gateway de pagamento falso no TDD-003. Sem isso, os testes não conseguem trocar uma peça sem *mock* de módulo.

### 5.2 Contratos da API

**Erros:** todo erro segue o formato do error handler: `{ "message": string }`. Erros de validação têm também `issues: [{ "field": string, "message": string }]`. O handler atual devolve `err.issues` cru do Zod; ele passa a mapear `issue.path.join(".")` → `field`.

| Método e rota | Auth | Corpo | Sucesso | Erros |
|---|---|---|---|---|
| `POST /auth/register` | pública | `{ name, email, password }` | `201 { id, name, email }` | `422` formato, `409` e-mail já cadastrado, `429` |
| `POST /auth/login` | pública | `{ email, password }` | `200 { id, name, email }` + `Set-Cookie` | `422` formato, `401` credenciais, `429` |
| `POST /auth/logout` | pública (idempotente) | n/a | `204` + cookie apagado | n/a |
| `GET /users/me` | `requireAuth` | n/a | `200 { id, name, email }` | `401` |

O cadastro **não** faz login automático. O cliente chama `/auth/login` em seguida, o que deixa um único caminho de criação de sessão.

### 5.3 Regras de validação (Zod, `users.schema.ts`)

| Campo | Regra | Mensagem |
|---|---|---|
| `name` | string, sem espaços nas pontas, 1 a 100 caracteres | "Informe seu nome" |
| `email` | string, sem espaços nas pontas, convertida para minúsculas, formato de e-mail válido (`z.email()`), até 254 caracteres | "E-mail inválido" |
| `password` | string, **8 a 64 caracteres**, sem `trim` e sem regras de composição (NIST SP 800-63B) | "A senha deve ter entre 8 e 64 caracteres" |

- O login usa as mesmas regras de `email` e `password`. Uma senha de 3 caracteres nunca corresponde a uma conta, então responder `422` não revela nada.
- Campos desconhecidos (ex.: `role`) são descartados pelo `z.object` (comportamento padrão *strip*), o que atende AC-AUTH-12 (proteção contra *mass assignment*).

### 5.4 Fluxos

**Cadastro:** validar → `hash = argon2id(password)` → `repository.create({ name, email, passwordHash })` → em violação da restrição única de `email` (Prisma `P2002`), lançar `AppError("E-mail já cadastrado", 409)`.

> **Decisão consciente:** sem envio de e-mail, não dá para usar a "resposta genérica" da RFC-002 (ela depende de avisar o dono por e-mail). O `409` permite descobrir se um e-mail está cadastrado (*enumeração de contas*). Isso entra em "Limitações conhecidas" no README.

**Login:**
1. Validar o corpo.
2. Buscar o usuário pelo e-mail.
3. Se não existir, executar `argon2.verify` contra um hash fixo de mentira, para que o tempo de resposta seja parecido com o de um e-mail existente (evita descobrir e-mails pelo tempo).
4. Se a senha não conferir → `AppError("E-mail ou senha inválidos", 401)`.
5. `SessionService.create(userId)`:
   - gera `token = randomBytes(32)` em base64url;
   - grava `tokenHash = sha256(token)` e `expiresAt = agora + 30 dias`;
   - devolve o `token`.
6. O controller envia o cookie: `Set-Cookie: sid=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`, mais `Secure` quando `NODE_ENV=production`.

O banco guarda só o **hash** do token. Quem tiver acesso ao banco não consegue usar as sessões.

**`requireAuth`:**
1. Lê o cookie `sid` (via `cookie-parser`).
2. Calcula `sha256` e busca a sessão com `expiresAt > agora`.
3. Se não achar → `401`. Se achar → `req.user = { id, role }`.

A expiração é **fixa** (30 dias a partir do login), sem renovação deslizante. É mais simples e suficiente para a v1.

**Logout:** se houver cookie, apaga a sessão correspondente. Sempre responde `204` e limpa o cookie.

### 5.5 Modelo de dados (Prisma)

```prisma
enum Role {
  CUSTOMER
}

model User {
  id           String    @id @default(uuid())
  name         String
  email        String    @unique
  passwordHash String
  role         Role      @default(CUSTOMER)
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt
  sessions     Session[]
  // stripeCustomerId e subscriptions são adicionados pelo TDD-003

  @@map("users")
}

model Session {
  id        String   @id @default(uuid())
  tokenHash String   @unique
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  expiresAt DateTime
  createdAt DateTime @default(now())

  @@index([userId])
  @@map("sessions")
}
```

Sessões expiradas não são apagadas automaticamente na v1 (só ignoradas). Volume irrelevante na Premissa 2 da RFC-003.

### 5.6 Negar por padrão

Em `app.ts`, as rotas públicas (`/health`, `/auth/*` e, no TDD-003, `/plans` e `/webhooks/stripe`) são registradas explicitamente. Todo router de recurso do cliente (`/users`, `/subscriptions`, `/payments`, `/spreadsheets`) aplica `requireAuth` no próprio router, e não rota a rota, para que uma rota nova já nasça protegida. Um teste por router chama uma rota sem cookie e espera `401`.

## 6. Riscos e mitigação

| Risco | Evidência / hipótese | Probabilidade | Impacto | Mitigação | Responsável |
|---|---|---|---|---|---|
| `argon2` (módulo nativo) não compilar na máquina ou no CI | Pacote usa binários pré-compilados; falha em plataformas incomuns | Baixa | Médio | Plano B: `bcrypt` via `PasswordHasher` (troca de 1 arquivo) | Khevyn Alef |
| Testes lentos pelo custo do Argon2 | Cada hash leva dezenas de ms com os parâmetros padrão | Média | Baixo | Parâmetros vêm da configuração; em `NODE_ENV=test`, custo de memória menor | Khevyn Alef |
| Enumeração de contas via `409` | Decisão consciente (§5.4) | Alta | Baixo (sem clientes reais) | Declarado no README; resolver junto com a verificação de e-mail | Khevyn Alef |
| Rate limit em memória zera ao reiniciar e não funciona com várias instâncias | Característica do *store* em memória | Alta | Baixo (1 processo) | Trocar o *store* por Redis se houver mais de uma instância | Khevyn Alef |

## 7. Plano de implementação

Cada etapa termina com testes passando e **um commit**, para que o histórico mostre a evolução (PRD-000 §5.3).

| # | Etapa | Entrega verificável | Commit sugerido |
|---|---|---|---|
| 1 | Infraestrutura de testes (§9.3) | `npm test` roda um teste de exemplo contra o banco de teste | `test: infraestrutura de testes com node --test e banco de teste` |
| 2 | Models `User` e `Session` + migration | `prisma migrate dev` cria as tabelas | `feat(users): models de usuário e sessão` |
| 3 | Schemas Zod + formato de `issues` no error handler | AC-AUTH-02, 03, 04, 12 | `feat(users): validação de cadastro e login` |
| 4 | `PasswordHasher` + cadastro | AC-AUTH-01, 05, 06 | `feat(users): cadastro com senha em argon2id` |
| 5 | `SessionService` + login | AC-AUTH-07, 08 | `feat(auth): login com sessão em cookie HttpOnly` |
| 6 | `requireAuth`, `/users/me`, logout | AC-AUTH-09, 10 | `feat(auth): rotas protegidas e logout` |
| 7 | Rate limit | AC-AUTH-11 | `feat(auth): limite de tentativas de login e cadastro` |
| 8 | README: rotas, como testar, limitações | Revisão manual | `docs: cadastro e login no README` |

**Novas dependências:** `argon2`, `cookie-parser`, `express-rate-limit`. Para desenvolvimento: `supertest`, `@types/supertest`, `@types/cookie-parser`.

As etapas são sequenciais: cada uma usa a anterior. Só a 7 pode ser feita em paralelo com a 6.

## 8. Segurança e privacidade

| Tema | Tratamento |
|---|---|
| Senhas | Argon2id com parâmetros padrão da biblioteca; nunca em log nem em resposta; sem `trim` (espaço faz parte da senha) |
| Sessão | Token de 256 bits aleatório; banco guarda só o SHA-256; cookie `HttpOnly` (JavaScript não lê), `SameSite=Lax`, `Secure` em produção; logout revoga no servidor |
| CSRF | `SameSite=Lax` impede o envio do cookie em `POST` vindo de outro site. Além disso, a API só aceita `application/json`: um formulário HTML de outro site chega sem corpo e é recusado com `422` |
| Força bruta | Login: 10 tentativas por IP a cada 15 min. Cadastro: 5 por IP por hora. Resposta `429`. Desligado em `NODE_ENV=test`, exceto no teste de AC-AUTH-11 |
| Enumeração | Login com mensagem única e tempo equalizado (§5.4). O cadastro revela e-mails existentes (limitação declarada) |
| *Mass assignment* | Zod descarta campos não previstos; `role` nunca vem da requisição |
| Dados pessoais (LGPD) | Coleta mínima: nome, e-mail e hash da senha. Sem termos de uso na v1 (projeto de portfólio sem clientes reais, RFC-002) |
| Logs | Nunca registrar corpo de `/auth/*`, cookies ou cabeçalho `Authorization` |

## 9. Estratégia de testes

### 9.1 Mapa de critérios → testes

| Camada | Arquivo | Critérios |
|---|---|---|
| Unitário | `src/schemas/users.schema.test.ts` | AC-AUTH-02, 03, 04, 12 (schemas Zod sem HTTP) |
| Unitário | `src/shared/auth/session.service.test.ts` | Token aleatório, hash diferente do token, expiração |
| Integração | `src/routes/users.routes.test.ts` | AC-AUTH-01 a 12, via `supertest` contra o `app` e o banco de teste |

Os nomes dos testes começam pelo ID do critério, por exemplo `test("AC-AUTH-08: senha errada e e-mail inexistente recebem a mesma resposta 401", ...)`. Assim, a saída do `npm test` serve como lista de comportamentos para o avaliador.

### 9.2 Casos de falha obrigatórios

- AC-AUTH-08 compara o **corpo** das duas respostas (senha errada e e-mail inexistente), não só o status.
- AC-AUTH-09 cobre três casos: sem cookie, cookie com valor aleatório e sessão com `expiresAt` no passado (inserida direto no banco).
- AC-AUTH-06 lê o registro direto do banco e verifica que `passwordHash` começa com `$argon2id$` e é diferente da senha.

### 9.3 Infraestrutura de testes (compartilhada com o TDD-003)

- **Banco de teste:** banco `assinatura_planilhas_test` no mesmo Postgres do `docker compose`. O arquivo `.env.test` é versionado: ele só tem valores locais e falsos, sem segredo real.
- **Script final:** `npm test` = `node --env-file=.env.test --import tsx --test --test-concurrency=1 --test-reporter=tap "**/*.test.ts"`.
  - `--env-file` carrega o `.env.test`, e o `dotenv` não sobrescreve variáveis que já existem.
  - `--test-concurrency=1` faz os arquivos rodarem um de cada vez, porque compartilham o banco.
  - O `onpspec.config.json` recebe o mesmo comando.
- **`pretest`:** `prisma migrate deploy` com o `.env.test`, para que o schema do banco de teste esteja sempre atualizado.
- **Isolamento:** `beforeEach` em `test/helpers/db.ts` executa `TRUNCATE ... RESTART IDENTITY CASCADE` em todas as tabelas.
- **Helpers:** `test/helpers/auth.ts` com `createUserAndLogin(agent)`, que devolve o cookie (usado pelo TDD-003).

## 10. Operação e observabilidade

- Log de uma linha por evento de autenticação: `auth.register`, `auth.login.success`, `auth.login.failure`, `auth.logout`. Registra o `userId` quando houver e o IP, **nunca** o e-mail digitado na falha, a senha ou o token.
- Sem métricas nem alertas: não há ambiente de produção (PRD-000 §2.5). Não aplicável nesta versão.

## 11. Reversão e recuperação

Não aplicável: não há produção nem dados reais. Em desenvolvimento, a reversão é `git revert` do commit da etapa + `prisma migrate reset`. Se o projeto for para produção, este tópico precisa ser refeito.

## 12. Métricas de sucesso

| Indicador | Meta | Como medir |
|---|---|---|
| Critérios AC-AUTH cobertos por teste passando | 12 de 12 | Saída TAP do `npm test` |
| Tempo do `npm test` deste módulo | < 15 s numa máquina de desenvolvimento | Linha `duration_ms` do TAP. Meta, não medição |

## 13. Glossário e domínios

| Termo | Significado |
|---|---|
| Sessão | Registro no banco que liga um token de cookie a um usuário até `expiresAt` |
| Token | Valor aleatório enviado no cookie `sid`; só o hash dele fica no banco |
| `CUSTOMER` | Único papel da v1: cliente que se cadastrou sozinho (PRD-002) |
| Entitlement | Direito de acesso às planilhas; **não** é papel, vem da assinatura (TDD-003) |

Domínios: `users` (este TDD) é dono de usuários e sessões. `subscriptions` (TDD-003) lê o `userId` da sessão, mas nunca acessa o repository de usuários diretamente (RFC-001).

## 14. Alternativas e decisões

A análise completa está na RFC-002. Resumo do que se aplica aqui:

| Decisão | Escolhida | Alternativa descartada | Motivo |
|---|---|---|---|
| Construir ou adotar | Implementação própria (B0 reduzido) | Better Auth (B1) | Com só e-mail e senha, sobra pouco código; entender cada linha atende ao PRD-000 |
| Sessão | Token opaco no servidor (S1) | JWT | Revogação imediata no logout, sem *refresh token* |
| Expiração | Fixa em 30 dias | Deslizante | Menos regras; suficiente para a v1 |
| Login após cadastro | Manual | Automático | Um único caminho de criação de sessão |
| Status de validação | `422` | `400` | Já é o código do error handler existente |

Nenhuma decisão pendente.

## 15. Dependências e compatibilidade

- Node 24 (testado com 24.21), PostgreSQL 17 (docker compose), Express 5, Prisma 7, Zod 4.
- `argon2` precisa de binário compatível com a plataforma (macOS arm64 e Linux x64 do GitHub Actions têm binários prontos).
- Sem dependência de serviço externo.

## 16. Performance e capacidade

- Carga esperada: demonstração (dezenas de logins por dia).
- O custo dominante é o Argon2: cada login ou cadastro consome dezenas de ms de CPU e cerca de 64 MiB de memória temporária com os parâmetros padrão. Aceitável para um processo único. Sob carga real, o hash deveria ir para um *thread pool*, o que a biblioteca já faz internamente.
- `requireAuth` faz 1 consulta por requisição, indexada por `tokenHash` (único).
- Nenhuma medição feita ainda: os números acima são estimativas da documentação, não resultados.

## 17. Migração e implantação

Primeira migration do projeto: cria `users` e `sessions`. Não há dados anteriores, então não há transformação nem compatibilidade retroativa. Implantação: não aplicável (sem produção).

## 18. Perguntas e suposições

| # | Pergunta / suposição | Resposta | Fonte |
|---|---|---|---|
| 1 | Pode haver enumeração de contas pelo `409` no cadastro? | Sim, declarada como limitação | Consequência da RFC-002 (sem e-mail); registrada neste TDD |
| 2 | O cliente usa a API direto (sem front-end)? | Sim: demonstração via Postman/Insomnia/curl e Stripe Checkout | PRD-000 (foco no backend) |
| 3 | Há regra para formato de nome? | Não; só obrigatório e até 100 caracteres | Suposição; ajustar se o negócio pedir |

## 19. Marcos e acompanhamento

| Marco | Etapas (§7) | Critério de conclusão |
|---|---|---|
| M1: testes rodando | 1 | `npm test` verde com o banco de teste |
| M2: cadastro | 2 a 4 | AC-AUTH-01 a 06 e 12 verdes |
| M3: login e sessão | 5 a 7 | AC-AUTH-07 a 11 verdes |
| M4: pronto para o TDD-003 | 8 | README atualizado; `createUserAndLogin` disponível |

Estimativa: 2 a 4 dias de trabalho, com incerteza alta por ser a primeira implementação do projeto (inclui aprender `node --test` e `supertest`).

## 20. Revisão e rastreabilidade

```
PRD-000 (§4.3 clientes, Princípio 1) ─┐
PRD-002 (cadastro pelo cliente) ──────┼─► RFC-002 "Resultado" (v1) ─► TDD-002 ─► AC-AUTH-01..12 ─► src/{routes,schemas}/users.*.test.ts
RFC-001 (camadas, Zod, Prisma) ───────┘                                  │
                                                                          └─► TDD-003 (usa requireAuth e users.id)
```

| Revisor | Data | Decisão |
|---|---|---|
| Khevyn Alef | 2026-12-13 | Escopo v1 e validação de formato aprovados (RFC-002) |
| Khevyn Alef | 2026-12-13 | v1.1: estilo CMSR registrado no §5.1; `users.dto.ts` passa a se chamar `users.schema.ts` |
