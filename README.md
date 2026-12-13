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

Autor: Khevyn Alef

**Stack:** Node.js + TypeScript + Express 5 + Prisma ORM 7 (PostgreSQL) + BullMQ (Redis) + Zod

## Como rodar

```bash
npm install                 # também gera o Prisma Client
docker compose up -d        # sobe PostgreSQL e Redis
cp .env.example .env        # se ainda não existir
npm run dev                 # http://localhost:3333/health
```

| Script | O que faz |
|---|---|
| `npm run dev` | Sobe a API com reload automático |
| `npm run build` / `npm start` | Compila para `dist/` e roda a versão compilada |
| `npm run typecheck` | Checa os tipos sem gerar arquivos |
| `npm run prisma:migrate` | Cria e aplica migrations a partir de `prisma/schema.prisma` |

## Arquitetura (monólito modular em camadas)

```
src/
  modules/<modulo>/          # users, catalog, subscriptions, payments, downloads
    <modulo>.routes.ts       # Rotas Express do módulo
    <modulo>.controller.ts   # HTTP: valida entrada (Zod), chama o service, responde
    <modulo>.service.ts      # Regras de negócio, sem Express nem Prisma
    <modulo>.repository.ts   # Persistência com Prisma, atrás de uma interface
    <modulo>.dto.ts          # Schemas Zod de entrada/saída
  shared/
    config/env.ts            # Variáveis de ambiente validadas
    database/prisma.ts       # Prisma Client
    queue/connection.ts      # Conexão Redis para o BullMQ
    errors/ http/            # AppError e error handler global
  workers/                   # Processos separados para trabalho pesado (gerar .xlsx). Webhooks são processados na requisição (RFC-003)
```

Regras:
- A dependência vai sempre **controller → service → repository**. O service recebe o repository pela interface.
- Um módulo não acessa o repository de outro; ele usa o service do outro módulo.
- Integrações externas (pagamento, storage, e-mail) ficam atrás de interfaces em `shared/`.
- Trabalho pesado de CPU nunca roda dentro da requisição: vai para a fila e é processado em `src/workers`.
