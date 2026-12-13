# Tasks: Cadastro e login

> feature: cadastro-login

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
  As tarefas seguem as etapas do TDD-002 §7, na mesma ordem.
  Cada tarefa termina com testes passando e um commit (PRD-000 §5.3).
  São sequenciais: cada uma usa a anterior. Só a T-007 pode andar junto com a T-006.
-->

## T-001 — Infraestrutura de testes com banco separado [concluida]

- Refs: US-001, US-002, US-003
- Arquivos: package.json, onpspec.config.json, prisma.config.ts, .env.test, test/helpers/database.ts, test/database-connection.test.ts
- Notas: TDD-002 §9.3 e etapa 1. O `npm test` usa `--env-file=.env.test` e `--test-concurrency=1` e procura testes só em `src/**/*.test.ts` e `test/**/*.test.ts`, porque o `node_modules` tem arquivos `*.test.ts` de bibliotecas. O `testCommand` do `onpspec.config.json` virou `npm test --silent`, para o `verify` também passar pelo `pretest`. O `pretest` roda `NODE_ENV=test prisma migrate deploy`. O `prisma.config.ts` escolhe o `.env.test` quando `NODE_ENV=test`, e o `migrate deploy` **cria o banco `assinatura_planilhas_test` se ele não existir**: não foi preciso script de inicialização no Docker (testado em 2026-12-13). O `.env.test` é versionado, porque só tem valores locais e falsos. `cleanDatabase()` limpa todas as tabelas e se recusa a rodar se o nome do banco não terminar em `_test`; `disconnectDatabase()` fecha a conexão no `after()`. Pronto quando `npm test` roda um teste de exemplo contra o banco de teste. Commit: `test: infraestrutura de testes com node --test e banco de teste`.

## T-002 — Tabelas de usuário e sessão [concluida]

- Refs: US-001, US-002, US-003
- Arquivos: prisma/schema.prisma, prisma/migrations/
- Notas: TDD-002 §5.5 e etapa 2. Models `User` e `Session` e enum `Role`. É a primeira migration do projeto. Pronto quando `prisma migrate dev` cria as tabelas `users` e `sessions`. Commit: `feat(users): models de usuário e sessão`.

## T-003 — Schemas de validação e erros por campo [concluida]

- Refs: AC-002, AC-003, AC-004, AC-012
- Arquivos: src/modules/users/users.schema.ts, src/modules/users/users.schema.test.ts, src/shared/http/error-handler.ts, src/shared/http/error-handler.test.ts
- Notas: TDD-002 §5.3 e etapa 3. `registerSchema` e `loginSchema` com Zod. O error handler passa a devolver `issues: [{ field, message }]`, com `field = issue.path.join(".")`. Testes unitários, sem HTTP. Commit: `feat(users): validação de cadastro e login`.

## T-004 — Cadastro com senha protegida [concluida]

- Refs: AC-001, AC-005, AC-006
- Arquivos: src/shared/auth/password-hasher.ts, src/modules/users/users.repository.ts, src/modules/users/users.service.ts, src/modules/users/users.controller.ts, src/modules/users/users.routes.ts, src/modules/users/users.routes.test.ts, src/app.ts, src/server.ts, tsconfig.json, tsconfig.build.json, package.json
- Notas: TDD-002 §5.4 e etapa 4. Nova dependência: `argon2`; para desenvolvimento, `supertest` e `@types/supertest`. O `app.ts` vira a função `createApp(deps)`, para que os testes possam trocar peças (TDD-002 §5.1). O service recebe o repository e o `password-hasher` pelo construtor. E-mail repetido (Prisma `P2002`) vira `AppError("E-mail já cadastrado", 409)`. Commit: `feat(users): cadastro com senha em argon2id`.

## T-005 — Login com cookie de sessão [concluida]

- Refs: AC-007, AC-008
- Arquivos: src/shared/auth/session.service.ts, src/shared/auth/session.service.test.ts, src/shared/auth/session.repository.ts, src/shared/auth/session-cookie.ts, src/modules/users/users.schema.test.ts, src/modules/users/users.service.ts, src/modules/users/users.controller.ts, src/modules/users/users.routes.ts, src/modules/users/users.routes.test.ts, src/app.ts
- Notas: TDD-002 §5.4 e etapa 5. Nova dependência: `cookie-parser` (e `@types/cookie-parser`). O token é aleatório (32 bytes) e o banco guarda só o SHA-256 dele. A sessão vale 30 dias. Para e-mail inexistente, o login confere a senha contra um hash falso, para que o tempo de resposta não revele se o e-mail existe. Commit: `feat(auth): login com sessão em cookie HttpOnly`.

## T-006 — Área logada e logout [concluida]

- Refs: AC-009, AC-010
- Arquivos: src/shared/auth/require-auth.ts, src/modules/users/users.service.ts, src/modules/users/users.controller.ts, src/modules/users/users.routes.ts, src/modules/users/users.routes.test.ts, test/helpers/auth.ts
- Notas: TDD-002 §5.4, §5.6 e etapa 6. `requireAuth` é aplicado no router inteiro de `/users`, para que uma rota nova já nasça protegida. `createUserAndLogin()` fica pronto para o módulo de pagamentos (TDD-003). Commit: `feat(auth): rotas protegidas e logout`.

## T-007 — Limite de tentativas por IP [concluida]

- Refs: AC-011
- Arquivos: src/shared/auth/rate-limit.ts, src/shared/auth/rate-limit.test.ts, src/modules/users/users.routes.ts, src/app.ts
- Notas: TDD-002 §8 e etapa 7. Nova dependência: `express-rate-limit`. Os limites ficam desligados em `NODE_ENV=test`, exceto no teste do AC-011, que liga o limite pelo `createApp(deps)`. Pode andar junto com a T-006: os únicos arquivos em comum são as ligações em `app.ts`. Commit: `feat(auth): limite de tentativas de login e cadastro`.

## T-008 — README: rotas, testes e limitações [concluida]

- Refs: US-001, US-002, US-003
- Arquivos: README.md
- Notas: TDD-002 etapa 8. Documentar as rotas, como rodar os testes (incluindo a criação do banco de teste) e as limitações conhecidas: enumeração pelo `409` (ASM-003) e rate limit em memória. Revisão manual. Commit: `docs: cadastro e login no README`.

## T-009 — Esqueleto herdado do backend (registro) [concluida]

- Refs: US-001, US-002, US-003
- Arquivos: src/shared/config/env.ts, src/shared/database/prisma.ts, src/shared/errors/app-error.ts, src/modules/health/health.controller.ts, src/modules/health/health.routes.ts, src/shared/queue/connection.ts
- Notas: tarefa de registro, sem código novo. Estes arquivos vieram do esqueleto do backend (commit `6e24e99`, RFC-001), antes desta spec, e o audit exige que todo código esteja ligado a uma tarefa. `env.ts`, `prisma.ts`, `app-error.ts` e o health são usados por esta feature. O `queue/connection.ts` (Redis/BullMQ) **não** é usado pelo cadastro e login: fica aqui só até existir a spec dos workers, que deve passar a mapeá-lo. O código gerado pelo Prisma (`src/generated/**`) e os `.gitkeep` estão em `ignoreGlobs` no `onpspec.config.json`, porque não são código escrito à mão.

