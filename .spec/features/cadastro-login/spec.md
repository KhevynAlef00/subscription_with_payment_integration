# Spec: Cadastro e login

> feature: cadastro-login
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

O cliente precisa criar uma conta e entrar com e-mail e senha para depois assinar um plano e baixar planilhas. Esta spec é a fundação do projeto: o módulo de pagamentos (TDD-003) depende do usuário logado e da proteção de rotas criados aqui.

**Documentos de origem** (esta spec aponta para eles, não os substitui):
[PRD-000](../../../docs/prds/000-projeto-acompanhado-video-luidpadre.md) ·
[PRD-002](../../../docs/prds/002-fluxo-cadastro-cliente-v2.md) ·
[RFC-001](../../../docs/rfc/RFC-001-stack-e-arquitetura.md) (stack e camadas) ·
[RFC-002](../../../docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md) (decisões de autenticação) ·
[TDD-002](../../../docs/tdd/TDD-002-cadastro-login.md) (desenho técnico)

**Correspondência de códigos:** o motor `onp-spec` só reconhece critérios numéricos. Cada critério aqui leva entre parênteses o código do TDD-002: `AC-001` = `AC-AUTH-01`, …, `AC-012` = `AC-AUTH-12`.

## Arquitetura e nomes

Arquitetura em camadas **controller → service → repository**, com **schemas** de validação (RFC-001, Opção A1). Nomes simples e autoexplicativos, porque o projeto tem fins de aprendizado.

| Camada | Arquivo | Responsabilidade | Funções principais |
|---|---|---|---|
| Rotas | `src/modules/users/users.routes.ts` | Liga cada URL a um método do controller | `createAuthRoutes`, `createUsersRoutes` |
| Controller | `src/modules/users/users.controller.ts` | Valida a entrada com o schema, chama o service, devolve a resposta e o cookie | `register`, `login`, `logout`, `getMe` |
| Service | `src/modules/users/users.service.ts` | Regras de negócio, sem Express e sem Prisma | `registerUser`, `loginUser`, `logoutUser`, `getUserById` |
| Repository | `src/modules/users/users.repository.ts` | Única camada que acessa o banco (Prisma) | `PrismaUsersRepository`: `findByEmail`, `findById`, `create` |
| Schema | `src/modules/users/users.schema.ts` | Regras de validação com Zod | `registerSchema`, `loginSchema` |
| Model | `prisma/schema.prisma` | Tabelas `User` e `Session` | — |

Peças de autenticação compartilhadas com os outros módulos ficam em `src/shared/auth/`:

| Arquivo | O que faz | Funções |
|---|---|---|
| `password-hasher.ts` | Gera e confere o hash da senha (Argon2id) | `hashPassword`, `verifyPassword` |
| `session.service.ts` | Regras das sessões: token aleatório, hash, validade de 30 dias | `createSession`, `findValidSession`, `deleteSession`, `hashSessionToken` |
| `session.repository.ts` | Única parte que lê e grava a tabela `sessions` | `PrismaSessionsRepository`: `create`, `findByTokenHash`, `deleteByTokenHash` |
| `session-cookie.ts` | Nome (`sid`) e opções do cookie de sessão | `SESSION_COOKIE_NAME`, `sessionCookieOptions` |
| `require-auth.ts` | Middleware que bloqueia quem não está logado | `createRequireAuth` (devolve o middleware `requireAuth`) |
| `rate-limit.ts` | Limita tentativas por IP | `createRateLimits` (devolve `loginRateLimit` e `registerRateLimit`) |

Ajudantes de teste ficam em `test/helpers/`: `database.ts` (`cleanDatabase`, `disconnectDatabase`) e `auth.ts` (`createUserAndLogin`).

**Detalhes em relação ao TDD-002 §5.1** (mesmo comportamento, mais separação): no TDD, o `session.service.ts` acessava o banco direto. Aqui ele usa o `session.repository.ts`, para manter a regra do CMSR de que só o repository fala com o banco. O `session-cookie.ts` concentra as opções do cookie, que o login, o logout e o `requireAuth` usam.

O estilo CMSR e esses nomes estão registrados no [TDD-002 §5.1](../../../docs/tdd/TDD-002-cadastro-login.md#51-componentes) (v1.1). Decisão de Khevyn Alef em 2026-12-13: *"utilizar os nomes simplificados e autoexplicativos para pastas, ficheiro e funcoes"*.

## Histórias

### US-001 — Criar minha conta

Como visitante, quero me cadastrar com nome, e-mail e senha, para depois poder assinar um plano.

#### AC-001 — Cadastro com dados válidos cria a conta (AC-AUTH-01)

- **Dado** que não existe conta com o e-mail `ana@exemplo.com`
- **Quando** o visitante envia nome, e-mail e senha válidos para `POST /auth/register`
- **Então** a conta é criada e a resposta traz `id`, `name` e `email` (status `201`)
- **E** a resposta não contém a senha nem o hash da senha

#### AC-002 — E-mail inválido é recusado com aviso no campo (AC-AUTH-02)

- **Dado** um visitante na tela de cadastro
- **Quando** ele envia um e-mail sem formato válido, como `ana.exemplo.com`
- **Então** o cadastro é recusado com aviso no campo `email` (status `422`)

#### AC-003 — Senha curta é recusada com aviso no campo (AC-AUTH-03)

- **Dado** um visitante na tela de cadastro
- **Quando** ele envia uma senha com menos de 8 caracteres
- **Então** o cadastro é recusado com aviso no campo `password` (status `422`)

#### AC-004 — E-mail com espaços ou maiúsculas vale como o mesmo e-mail (AC-AUTH-04)

- **Dado** um cadastro feito com o e-mail `" Ana@Exemplo.com "`
- **Quando** o e-mail é salvo e alguém tenta cadastrar `ana@exemplo.com`
- **Então** o e-mail fica salvo como `ana@exemplo.com`
- **E** o segundo cadastro é tratado como e-mail repetido

#### AC-005 — E-mail já cadastrado é avisado (AC-AUTH-05)

- **Dado** que já existe conta com o e-mail `ana@exemplo.com`
- **Quando** alguém tenta se cadastrar com o mesmo e-mail
- **Então** o cadastro é recusado com a mensagem "E-mail já cadastrado" (status `409`)

#### AC-006 — A senha nunca fica salva em texto puro (AC-AUTH-06)

- **Dado** um cadastro feito com a senha `senhaforte123`
- **Quando** o registro do usuário é lido direto no banco
- **Então** o campo `passwordHash` começa com `$argon2id$`
- **E** é diferente da senha digitada

#### AC-012 — Ninguém consegue se cadastrar como administrador (AC-AUTH-12)

- **Dado** um visitante mal-intencionado
- **Quando** ele envia `"role": "ADMIN"` junto com os dados de cadastro
- **Então** a conta é criada com o papel `CUSTOMER`

### US-002 — Entrar na minha conta

Como cliente cadastrado, quero entrar com e-mail e senha, para acessar as áreas que exigem login.

#### AC-007 — Login correto abre uma sessão (AC-AUTH-07)

- **Dado** um cliente cadastrado com `ana@exemplo.com` e `senhaforte123`
- **Quando** ele envia esses dados para `POST /auth/login`
- **Então** a resposta traz os dados do cliente (status `200`)
- **E** o navegador recebe um cookie de sessão `sid` marcado como `HttpOnly`

#### AC-008 — Login errado não revela se o e-mail existe (AC-AUTH-08)

- **Dado** um cliente cadastrado com `ana@exemplo.com`
- **Quando** alguém tenta entrar com a senha errada e, em seguida, com um e-mail que não existe
- **Então** as duas tentativas recebem exatamente a mesma resposta: "E-mail ou senha inválidos" (status `401`)

#### AC-011 — Muitas tentativas seguidas são bloqueadas por um tempo (AC-AUTH-11)

- **Dado** o limite de 10 tentativas de login por IP a cada 15 minutos
- **Quando** o mesmo IP faz a 11ª tentativa dentro da janela
- **Então** a tentativa é recusada com aviso de muitas tentativas (status `429`)

### US-003 — Usar e encerrar minha sessão

Como cliente logado, quero ver meus dados e poder sair, para que ninguém use minha sessão depois.

#### AC-009 — Sem sessão válida, a área logada fica bloqueada (AC-AUTH-09)

- **Dado** uma requisição para `GET /users/me`
- **Quando** ela chega sem cookie, com um cookie inventado ou com uma sessão vencida
- **Então** o acesso é negado nos três casos (status `401`)

#### AC-010 — Depois de sair, o cookie antigo não funciona mais (AC-AUTH-10)

- **Dado** um cliente logado que guardou o próprio cookie
- **Quando** ele chama `POST /auth/logout` e depois tenta usar o mesmo cookie em `GET /users/me`
- **Então** o logout responde `204`
- **E** o acesso com o cookie antigo é negado (status `401`)

## Fora de escopo

Fica para versões futuras (RFC-002, "Resultado"):

- Verificação de e-mail, "esqueci a senha", troca de e-mail ou senha e exclusão de conta.
- Login com Google, 2FA e passkeys.
- Papéis de equipe (admin, suporte): a v1 só tem `CUSTOMER`.
- Checagem de senha vazada e e-mails de aviso.
- Front-end: a demonstração usa Postman, Insomnia ou curl.

## Suposições

| ID | Suposição | Status | Resolução |
|---|---|---|---|
| ASM-001 | O nome não tem regra de formato: só é obrigatório e tem até 100 caracteres | confirmada | Khevyn Alef, 2026-12-13, nesta conversa: "sim confirmo" |
| ASM-002 | O cliente usa a API direto, sem front-end (Postman, Insomnia ou curl) | confirmada | PRD-000, foco no backend; TDD-002 §18 |
| ASM-003 | O `409` do cadastro revela se um e-mail já existe, e isso é aceito como limitação da v1 | confirmada | RFC-002 e TDD-002 §5.4; vai para "Limitações conhecidas" no README |
| ASM-004 | Limites por IP: login com 10 tentativas a cada 15 minutos, cadastro com 5 por hora | confirmada | TDD-002 §8, revisado por Khevyn Alef em 2026-12-13 |

## Perguntas em aberto

Nenhuma.
