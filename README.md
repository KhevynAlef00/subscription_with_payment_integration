# Assinatura de Planilhas: API

Backend da plataforma de assinatura de planilhas Excel (alimentação, treinos e hábitos).
Stack e arquitetura decididas na [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md).

## Documentação do projeto

| Tipo | Documento | Assunto |
|---|---|---|
| PRD | [PRD-000](docs/prds/000-projeto-acompanhado-video-luidpadre.md) | Referência do projeto: o quê, por quê e para quem |
| PRD | [PRD-001](docs/prds/001-definicoes-iniciais-produto.md) | Definições iniciais do produto |
| PRD | [PRD-002](docs/prds/002-fluxo-cadastro-cliente-v2.md) | Cadastro do cliente |
| RFC | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md) | Stack e arquitetura |
| RFC | [RFC-002](docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md) | Cadastro e login (v1: e-mail e senha) |
| RFC | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md) | Integração com o Stripe |
| TDD | [TDD-002](docs/tdd/TDD-002-cadastro-login.md) | Implementação do cadastro e login |
| TDD | [TDD-003](docs/tdd/TDD-003-pagamentos-assinaturas.md) | Implementação de pagamentos e assinaturas |
| Spec | [cadastro-login](.spec/features/cadastro-login/spec.md) | Critérios de aceite e tarefas do cadastro e login |

Autor: Khevyn Alef

**Stack:** Node.js + TypeScript + Express 5 + Prisma ORM 7 (PostgreSQL) + BullMQ (Redis) + Zod

## Como rodar

```bash
npm install                 # também gera o Prisma Client
cp .env.example .env        # se ainda não existir
npm run prisma:migrate      # cria as tabelas no banco de desenvolvimento
npm run dev                 # http://localhost:3333/health
```

Só é preciso deixar o **Docker aberto**. `npm run dev`, `npm test` e `npm run prisma:migrate` sobem o PostgreSQL e o Redis sozinhos (`npm run db:up`), esperam os dois ficarem prontos e geram o Prisma Client de novo. Se o Docker estiver fechado, o erro é `Cannot connect to the Docker daemon`: abra o Docker e rode o comando de novo.

| Script | O que faz |
|---|---|
| `npm run dev` | Sobe o banco, gera o Prisma Client e sobe a API com reload automático |
| `npm run db:up` | Sobe PostgreSQL e Redis e espera os dois ficarem prontos |
| `npm run build` / `npm start` | Compila para `dist/` e roda a versão compilada |
| `npm run typecheck` | Checa os tipos sem gerar arquivos |
| `npm run prisma:migrate` | Cria e aplica migrations a partir de `prisma/schema.prisma` e gera o Prisma Client |
| `npm run prisma:generate` | Gera o Prisma Client de novo (os scripts acima já fazem isso) |
| `npm test` | Roda todos os testes contra o banco de teste (ver [Testes](#testes)) |

## Arquitetura: CMSR (monólito modular em camadas)

O código é organizado em **C**ontroller, **M**odel, **S**ervice, **R**epository e **S**chemas, com uma pasta por camada ([TDD-002 §5.1](docs/tdd/TDD-002-cadastro-login.md#51-componentes)). Cada arquivo leva o nome do assunto (`users`, `catalog`, `payments`, `subscriptions`, `downloads`) e da camada: `users.service.ts`. Os nomes de pastas, arquivos e funções são simples e autoexplicativos, porque o projeto tem fins de aprendizado.

```
prisma/schema.prisma         # Model: as tabelas do banco (o Prisma gera os tipos)
src/
  app.ts                     # createApp(): monta a aplicação (usado pelo server.ts e pelos testes)
  server.ts                  # Abre a porta HTTP
  routes/                    # <assunto>.routes.ts: liga cada URL a um método do controller (+ testes de rota)
  controllers/               # <assunto>.controller.ts: valida a entrada com o schema, chama o service, responde
  services/                  # <assunto>.service.ts: regras de negócio, sem Express nem Prisma
  repositories/              # <assunto>.repository.ts: única camada que acessa o banco, atrás de uma interface
  schemas/                   # <assunto>.schema.ts: validação de entrada com Zod
  shared/
    auth/                    # Senhas (Argon2id), sessões, cookie, requireAuth e limite de tentativas
    config/env.ts            # Variáveis de ambiente validadas
    database/prisma.ts       # Prisma Client
    queue/connection.ts      # Conexão Redis para o BullMQ
    errors/ http/            # AppError e error handler global
  workers/                   # Processos separados para trabalho pesado (gerar .xlsx). Webhooks são processados na requisição (RFC-003)
test/
  helpers/                   # cleanDatabase, createUserAndLogin
```

Regras:
- A dependência vai sempre **controller → service → repository**. O service recebe o repository pela interface.
- Um módulo não acessa o repository de outro; ele usa o service do outro módulo.
- Integrações externas (pagamento, storage, e-mail) ficam atrás de interfaces em `shared/`.
- Trabalho pesado de CPU nunca roda dentro da requisição: vai para a fila e é processado em `src/workers`.

## Cadastro e login

Autenticação com e-mail e senha e sessão em cookie ([RFC-002](docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md), [TDD-002](docs/tdd/TDD-002-cadastro-login.md)).

| Método e rota | Precisa de login? | Corpo | Sucesso | Erros |
|---|---|---|---|---|
| `POST /auth/register` | Não | `{ name, email, password }` | `201 { id, name, email }` | `422` dados inválidos, `409` e-mail já cadastrado, `429` |
| `POST /auth/login` | Não | `{ email, password }` | `200 { id, name, email }` + cookie `sid` | `422`, `401` e-mail ou senha inválidos, `429` |
| `POST /auth/logout` | Não | — | `204` e o cookie é apagado | — |
| `GET /users/me` | Sim | — | `200 { id, name, email }` | `401` |

Regras de validação: nome com 1 a 100 caracteres; e-mail válido, salvo sem espaços e em minúsculas; senha com 8 a 64 caracteres. Erros de validação vêm assim:

```json
{ "message": "Dados inválidos", "issues": [{ "field": "email", "message": "E-mail inválido" }] }
```

Testando com `curl` (o `-c` guarda o cookie e o `-b` envia o cookie de volta):

```bash
curl -X POST http://localhost:3333/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Ana","email":"ana@exemplo.com","password":"senhaforte123"}'

curl -X POST http://localhost:3333/auth/login -H "Content-Type: application/json" -c cookies.txt \
  -d '{"email":"ana@exemplo.com","password":"senhaforte123"}'

curl http://localhost:3333/users/me -b cookies.txt

curl -X POST http://localhost:3333/auth/logout -b cookies.txt
```

Segurança, em resumo: a senha é guardada como hash Argon2id; o banco guarda só o hash SHA-256 do token de sessão; o cookie é `HttpOnly` e `SameSite=Lax`; a sessão vale 30 dias; senha errada e e-mail inexistente recebem a mesma resposta.

## Testes

```bash
npm test   # com o Docker aberto; o banco sobe sozinho
```

- Os testes usam um banco separado, o `assinatura_planilhas_test`, configurado no `.env.test`. O `npm test` cria esse banco na primeira vez e aplica as migrations antes de rodar (script `pretest`). O banco de desenvolvimento nunca é tocado.
- Antes de cada teste, `cleanDatabase()` apaga os dados das tabelas. Por segurança, ela se recusa a rodar em banco cujo nome não termine em `_test`.
- Os arquivos rodam um de cada vez (`--test-concurrency=1`), porque compartilham o banco.
- O título de cada teste de critério começa com `@spec:AC-xxx`, ligando o teste ao critério da [spec](.spec/features/cadastro-login/spec.md). Para registrar as provas: `node .claude/skills/onp-spec-driven/scripts/onp-spec.mjs verify cadastro-login`.

## Limitações conhecidas

- **O cadastro revela se um e-mail já existe** (resposta `409`). Sem envio de e-mail, não há como responder de forma genérica. Vai ser resolvido junto com a verificação de e-mail (TDD-002 §5.4).
- **O limite de tentativas fica na memória do processo:** zera quando a API reinicia e não funciona com mais de uma instância. Com várias instâncias, o contador teria de ir para o Redis.
- **Ainda não existem:** verificação de e-mail, "esqueci a senha", troca de senha, login com Google e 2FA (RFC-002).
- **Sessões vencidas não são apagadas do banco**, só ignoradas.
