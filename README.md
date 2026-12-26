# Spreadsheet Subscriptions: API

[![CI](https://github.com/KhevynAlef00/subscription_with_payment_integration/actions/workflows/ci.yml/badge.svg)](https://github.com/KhevynAlef00/subscription_with_payment_integration/actions/workflows/ci.yml)

**English** · [Português](README.pt-BR.md)

Backend for a subscription platform that sells Excel spreadsheets (meal plans, workouts and habits), with recurring payments through Stripe (test mode).

The point of this project is not the happy path of a payment. It is **staying correct when something goes wrong**: a forged webhook, a duplicated webhook, webhooks out of order, Stripe being down. Each of these cases has a decision written down in an RFC and an automated test that proves the behavior.

**Stack:** Node.js + TypeScript + Express 5 + Prisma ORM 7 (PostgreSQL) + BullMQ (Redis) + Zod · tests with `node --test` (106 tests) · lint with Oxlint

Author: Khevyn Alef

## What goes wrong in a payment integration, and how this project handles it

| # | Problem | What can go wrong | Solution | Test that proves it |
|---|---|---|---|---|
| P1 | Confirmation that does not depend on the browser | The customer pays and closes the tab before coming back; or someone opens `/checkout/success` directly without paying | Only the Stripe webhook grants access; the success page only shows a message | `AC-019`, `AC-022` |
| P2 | Webhook authenticity | Anyone can send a forged POST to `/webhooks/stripe` | The Stripe signature is checked against the raw request body; an invalid webhook gets `400` and nothing is stored | `AC-020` |
| P3 | Idempotency | Stripe sends the same event twice, even at the same time, and the subscription is extended twice | An inbox table, `stripe_events`, keyed by the event ID + effects that set state instead of adding to it | `AC-023`, `AC-024`, `AC-025` |
| P4 | Events out of order | A late `updated (active)` arrives after `deleted` and reactivates a canceled subscription | The event is treated only as a signal: the API fetches the **current** subscription state from Stripe and stores that | `AC-026`, `AC-027` |
| P5 | Integration failures | Declined payment, Stripe down, an error halfway through processing | A single transaction (nothing is half-written), the event is marked `FAILED` with the reason, `500` so Stripe retries, and `npm run events:reprocess` | `AC-028`, `AC-032`, `AC-033` |

The tests are in [webhook.routes.test.ts](src/routes/webhook.routes.test.ts), [checkout.routes.test.ts](src/routes/checkout.routes.test.ts) and [reprocess-events.test.ts](test/reprocess-events.test.ts). Each test title starts with the acceptance criterion code (`@spec:AC-0xx`) from the [payments spec](.spec/features/pagamentos/spec.md). Test titles are in Portuguese.

## How a Stripe webhook is processed

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant API
    participant Stripe
    participant DB as PostgreSQL

    Customer->>API: POST /payments/checkout-session
    API->>Stripe: create the Checkout Session
    API-->>Customer: payment page url
    Customer->>Stripe: pays on the Stripe page
    Stripe->>API: POST /webhooks/stripe (signed event)
    API->>API: verify the signature (P2)
    Note right of API: invalid: 400 and nothing is stored
    API->>DB: store the event in stripe_events, if it is new (P3)
    Note right of API: already processed: 200, no second effect
    API->>Stripe: fetch the current subscription state (P4)
    API->>DB: one transaction: event PROCESSED + subscription upsert (P5)
    API-->>Stripe: 200 (or 500 and Stripe retries)
    Customer->>API: GET /spreadsheets/:id/download
    API->>DB: compute access on the fly from the subscription
```

Processing lives in its own function, `processStripeEvent(eventId)`, in [webhook.service.ts](src/services/webhook.service.ts). The route and the reprocessing command call the same function.

## Design decisions

Every decision is recorded in an RFC, with the options compared and the reason for the choice (in Portuguese):

| Decision | Choice | Where |
|---|---|---|
| Stack | Node.js + TypeScript + Express 5 + Prisma 7, over Fastify, NestJS, Go, ASP.NET and Spring | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md), Part 1 |
| Architecture | Layered modular monolith (CMSR), over full Clean Architecture or microservices | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md), Part 2 |
| Login | Email and password with a cookie session, built by hand; Google sign-in and 2FA are planned as future work | [RFC-002](docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md) |
| Checkout | Payment page hosted by Stripe (Stripe Checkout) | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Part 1 |
| Webhooks | Processed inside the request (W1), with the function isolated so it can move to a queue (W2) later | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Part 2 |
| Idempotency | Deduplication by event ID + effects that set state (I3) | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Part 3 |
| Event ordering | Fetch the current state from Stripe (O2), instead of comparing event timestamps | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Part 4 |
| Access | Computed on the fly from the subscription; `past_due` does not grant access | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Part 5 |
| Tests | Real Postgres + an in-memory fake Stripe, with no real key and no network; `node --test` over Vitest | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), Part 6 |
| Lint | Oxlint over ESLint: `typescript-eslint` does not work with TypeScript 7 yet, and Oxlint runs its type-aware rules on the TypeScript 7 compiler | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md), Follow-up |

### Project documents

| Type | Document | Subject |
|---|---|---|
| PRD | [PRD-000](docs/prds/000-projeto-acompanhado-video-luidpadre.md) | Project reference: what, why and for whom |
| PRD | [PRD-001](docs/prds/001-definicoes-iniciais-produto.md) | Initial product definitions |
| PRD | [PRD-002](docs/prds/002-fluxo-cadastro-cliente-v2.md) | Customer sign-up |
| RFC | [RFC-001](docs/rfc/RFC-001-stack-e-arquitetura.md) | Stack and architecture |
| RFC | [RFC-002](docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md) | Sign-up and login (v1: email and password) |
| RFC | [RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md) | Stripe integration |
| TDD | [TDD-002](docs/tdd/TDD-002-cadastro-login.md) | Sign-up and login implementation |
| TDD | [TDD-003](docs/tdd/TDD-003-pagamentos-assinaturas.md) | Payments and subscriptions implementation |
| Spec | [cadastro-login](.spec/features/cadastro-login/spec.md) | Acceptance criteria and tasks for sign-up and login |
| Spec | [pagamentos](.spec/features/pagamentos/spec.md) | Acceptance criteria and tasks for payments and subscriptions |

PRDs, RFCs, TDDs and specs are written in Portuguese.

## Running it

```bash
npm install                 # also generates the Prisma Client
cp .env.example .env        # if it does not exist yet
npm run prisma:migrate      # creates the tables in the development database
npm run dev                 # http://localhost:3333/health
```

### API documentation

With the API running, open **http://localhost:3333/docs**. It is a Swagger UI page with every route, its request body, its responses and its errors. "Try it out" sends real requests: log in with `POST /auth/login` on the page and the session cookie is used on the protected routes.

The source is [docs/openapi.yaml](docs/openapi.yaml) (OpenAPI 3.1). The same document in JSON is at `/docs/openapi.json`, which Postman can import (*Import* → paste the URL).

You only need **Docker running**. `npm run dev`, `npm test` and `npm run prisma:migrate` start PostgreSQL and Redis on their own (`npm run db:up`), wait until both are ready and regenerate the Prisma Client. If Docker is not running, the error is `Cannot connect to the Docker daemon`: start Docker and run the command again.

| Script | What it does |
|---|---|
| `npm run dev` | Starts the database, generates the Prisma Client and runs the API with auto-reload |
| `npm run db:up` | Starts PostgreSQL and Redis and waits until both are ready |
| `npm run build` / `npm start` | Compiles to `dist/` and runs the compiled version |
| `npm run typecheck` | Checks types without emitting files |
| `npm run lint` | Runs Oxlint with the rules in `.oxlintrc.json`, including type-aware ones such as a Promise without `await` |
| `npm run prisma:migrate` | Creates and applies migrations from `prisma/schema.prisma` and generates the Prisma Client |
| `npm run prisma:generate` | Regenerates the Prisma Client (the scripts above already do this) |
| `npm run db:seed` | Registers the sample spreadsheets from `assets/spreadsheets` (safe to run again, no duplicates) |
| `npm run stripe:seed` | Creates the plans in Stripe (test mode) and stores them in the `plans` table (safe to run again, no duplicates) |
| `npm run events:reprocess` | Retries the Stripe events that failed (see [Payments](#payments-and-subscriptions)) |
| `npm test` | Runs every test against the test database (see [Tests](#tests)) |

## Architecture: CMSR (layered modular monolith)

The code is organized into **C**ontroller, **M**odel, **S**ervice, **R**epository and **S**chemas, with one folder per layer ([TDD-002 §5.1](docs/tdd/TDD-002-cadastro-login.md#51-componentes)). Each file is named after its subject (`users`, `catalog`, `payments`, `subscriptions`, `downloads`) and its layer: `users.service.ts`. Folder, file and function names are kept simple and self-explanatory, because this is a learning project.

```
prisma/schema.prisma         # Model: the database tables (Prisma generates the types)
src/
  app.ts                     # createApp(): builds the application (used by server.ts and by the tests)
  server.ts                  # Opens the HTTP port
  routes/                    # <subject>.routes.ts: maps each URL to a controller method (+ route tests)
  controllers/               # <subject>.controller.ts: validates input with the schema, calls the service, responds
  services/                  # <subject>.service.ts: business rules, with no Express and no Prisma
  repositories/              # <subject>.repository.ts: the only layer that touches the database, behind an interface
  schemas/                   # <subject>.schema.ts: input validation with Zod
  shared/
    auth/                    # Passwords (Argon2id), sessions, cookie, requireAuth and rate limiting
    config/env.ts            # Validated environment variables
    database/prisma.ts       # Prisma Client
    queue/connection.ts      # Redis connection for BullMQ
    errors/ http/            # AppError and the global error handler
  workers/                   # Separate processes for heavy work (building .xlsx files). Webhooks are processed in the request (RFC-003)
assets/spreadsheets/         # The .xlsx spreadsheets subscribers download
scripts/                     # stripe-seed.ts and reprocess-events.ts (npm run commands)
test/
  helpers/                   # cleanDatabase, createUserAndLogin, signing of test webhooks
  fakes/                     # In-memory fake Stripe (the tests never use the network)
  fixtures/stripe/           # Real Stripe events, with no personal data
```

Rules:
- Dependencies always flow **controller → service → repository**. The service receives the repository through its interface.
- A module does not touch another module's repository; it uses that module's service.
- External integrations (payments, storage, email) sit behind interfaces in `shared/`.
- CPU-heavy work never runs inside a request: it goes to the queue and is processed in `src/workers`.

## Sign-up and login

Email and password authentication with a cookie session ([RFC-002](docs/rfc/RFC-002-cadastro-autenticacao-autorizacao.md), [TDD-002](docs/tdd/TDD-002-cadastro-login.md)).

| Method and route | Login required? | Body | Success | Errors |
|---|---|---|---|---|
| `POST /auth/register` | No | `{ name, email, password }` | `201 { id, name, email }` | `422` invalid data, `409` email already registered, `429` |
| `POST /auth/login` | No | `{ email, password }` | `200 { id, name, email }` + `sid` cookie | `422`, `401` invalid email or password, `429` |
| `POST /auth/logout` | No | — | `204` and the cookie is cleared | — |
| `GET /users/me` | Yes | — | `200 { id, name, email }` | `401` |

Validation rules: name with 1 to 100 characters; a valid email, stored trimmed and lowercased; password with 8 to 64 characters. Validation errors look like this (API messages are in Portuguese):

```json
{ "message": "Dados inválidos", "issues": [{ "field": "email", "message": "E-mail inválido" }] }
```

Trying it with `curl` (`-c` saves the cookie and `-b` sends it back):

```bash
curl -X POST http://localhost:3333/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Ana","email":"ana@example.com","password":"strongpassword123"}'

curl -X POST http://localhost:3333/auth/login -H "Content-Type: application/json" -c cookies.txt \
  -d '{"email":"ana@example.com","password":"strongpassword123"}'

curl http://localhost:3333/users/me -b cookies.txt

curl -X POST http://localhost:3333/auth/logout -b cookies.txt
```

Security, in short: the password is stored as an Argon2id hash; the database stores only the SHA-256 hash of the session token; the cookie is `HttpOnly` and `SameSite=Lax`; a session lasts 30 days; a wrong password and an unknown email get the same response.

## Payments and subscriptions

The customer picks a plan, pays on Stripe's own page (**test** mode: no real money) and only then can download the spreadsheets ([RFC-003](docs/rfc/RFC-003-integracao-pagamentos-stripe.md), [TDD-003](docs/tdd/TDD-003-pagamentos-assinaturas.md)).

The main rule: **access is granted by the Stripe webhook, never by the customer's browser.** The API stores every event in an "inbox" (the `stripe_events` table) and, for each one, asks Stripe what the subscription looks like **right now**. That is why the result stays correct even with forged, duplicated or out-of-order events, or with Stripe down.

| Method and route | Login required? | Success | Errors |
|---|---|---|---|
| `GET /plans` | No | `200 [{ id, name, interval, amount, currency }]` | — |
| `POST /payments/checkout-session` | Yes | body `{ planId }` → `201 { url }` (link to the payment page) | `401`, `404` plan, `409` already subscribed, `422`, `502` Stripe |
| `GET /checkout/success` and `/checkout/cancel` | No | `200 { message }` (message only, does not grant access) | — |
| `POST /webhooks/stripe` | Stripe signature | `200 { received: true }` | `400` invalid signature, `500` failure (Stripe retries) |
| `GET /subscriptions/me` | Yes | `200 { status, plan, currentPeriodEnd, cancelAtPeriodEnd, hasAccess }`, or `{ status: null, hasAccess: false }` | `401` |
| `POST /subscriptions/me/cancel` | Yes | `202 { message, accessUntil }` | `401`, `404` no active subscription, `502` |
| `GET /spreadsheets` | Yes | `200 [{ id, name }]` | `401` |
| `GET /spreadsheets/:id/download` | Yes | `200` `.xlsx` file | `401`, `403` no access, `404` |

Who has access: an `active` (or `trialing`) subscription. `past_due` (late payment) does **not** have access, with no grace period. A customer who cancels keeps access until the end of the period they already paid for.

### Demo with the Stripe CLI

Prerequisites: a Stripe account (test mode is free) and the [Stripe CLI](https://docs.stripe.com/stripe-cli) installed (`brew install stripe/stripe-cli/stripe`).

**1. Configure and prepare the database** (once)

```bash
stripe login                       # links the CLI to your test account
cp .env.example .env               # and replace STRIPE_SECRET_KEY with your sk_test_... key
npm run prisma:migrate             # creates the tables
npm run db:seed                    # registers the sample spreadsheets
npm run stripe:seed                # creates the plans in Stripe and in the plans table
```

**2. Receive the Stripe events** (in a second terminal, leave it open)

```bash
stripe listen --all-snapshot --forward-to localhost:3333/webhooks/stripe
```

`--all-snapshot` asks for all of Stripe's classic events (the ones that carry the whole object, such as `customer.subscription.updated`). With Stripe CLI 1.56, without it the bridge did not forward those events to the API.

It prints a `whsec_...` secret. Put that value in `STRIPE_WEBHOOK_SECRET` in `.env`, and only then start the API (`npm run dev`, in the first terminal).

**3. Subscribe**

```bash
# sign-up and login (the cookie is kept in cookies.txt)
curl -X POST http://localhost:3333/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Ana","email":"ana@example.com","password":"strongpassword123"}'
curl -X POST http://localhost:3333/auth/login -H "Content-Type: application/json" -c cookies.txt \
  -d '{"email":"ana@example.com","password":"strongpassword123"}'

curl http://localhost:3333/plans                                     # copy a plan "id"
curl -X POST http://localhost:3333/payments/checkout-session -b cookies.txt \
  -H "Content-Type: application/json" -d '{"planId":"<plan id>"}'    # returns the "url"
```

Open the `url` in the browser and pay with the test card `4242 4242 4242 4242`, any future date and any CVC. In the `stripe listen` terminal, the events arrive with `200`.

**4. Check access and download**

```bash
curl http://localhost:3333/subscriptions/me -b cookies.txt         # "hasAccess": true
curl http://localhost:3333/spreadsheets -b cookies.txt             # copy a spreadsheet "id"
curl http://localhost:3333/spreadsheets/<id>/download -b cookies.txt -o spreadsheet.xlsx
```

**5. Duplicated event** (Stripe sometimes sends the same event twice)

With `stripe listen` still open (it is what delivers the resent event to the API):

```bash
stripe events resend <the evt_... shown by stripe listen>
```

The API log shows `webhook.duplicado`: the event was accepted (`200`) and had no effect the second time.

**6. Cancel**

```bash
curl -X POST http://localhost:3333/subscriptions/me/cancel -b cookies.txt   # 202, "access is valid until ..."
curl http://localhost:3333/subscriptions/me -b cookies.txt                  # "cancelAtPeriodEnd": true and still "hasAccess": true
```

The request only tells Stripe; `cancelAtPeriodEnd` changes when the `customer.subscription.updated` event arrives. To avoid waiting for the end of the period, end the subscription right away with `stripe subscriptions cancel <sub_...>`: `customer.subscription.deleted` arrives, `/subscriptions/me` shows `"hasAccess": false`, and the download returns `403` again.

**Test cards for the failure cases**

| Card | What happens |
|---|---|
| `4242 4242 4242 4242` | Payment approved |
| `4000 0000 0000 0002` | Declined on the payment page: no subscription is created and access is not granted |
| `4000 0000 0000 0341` | The card is saved, but charges fail. Use it to see `past_due` on a renewal, moving time forward with a Stripe [test clock](https://docs.stripe.com/billing/testing/test-clocks) |

### When an event fails

If processing an event fails (for example, Stripe is down), nothing is half-written: the API responds `500`, Stripe retries later, and the event is marked `FAILED` with the reason in `lastError`. To see the failed ones:

```sql
SELECT id, type, status, attempts, "lastError" FROM stripe_events WHERE status = 'FAILED';
```

In test mode Stripe retries only a few times. To retry right away, run `npm run events:reprocess`: it reprocesses `FAILED` events and `RECEIVED` events older than 5 minutes, and it is safe to run as many times as you like.

## Tests

```bash
npm test   # with Docker running; the database starts on its own
```

- The tests use a separate database, `assinatura_planilhas_test`, configured in `.env.test`. `npm test` creates it the first time and applies the migrations before running (the `pretest` script). The development database is never touched.
- Before each test, `cleanDatabase()` deletes the table data. As a safety measure, it refuses to run on a database whose name does not end in `_test`.
- Test files run one at a time (`--test-concurrency=1`), because they share the database.
- Each acceptance-criterion test title starts with `@spec:AC-xxx`, linking the test to the criterion in the [spec](.spec/features/cadastro-login/spec.md). To record the evidence: `node .claude/skills/onp-spec-driven/scripts/onp-spec.mjs verify cadastro-login` (or `verify pagamentos`).
- No test talks to the real Stripe: they use an in-memory fake Stripe (`test/fakes`) and sign the events with the test secret from `.env.test`, which the real verifier checks.

### Lint and CI

`npm run lint` runs [Oxlint](https://oxc.rs/docs/guide/usage/linter) with the `correctness` rules (code that is wrong or useless) and the type-aware rules, such as `no-floating-promises`. Any warning fails the lint. Configuration: [.oxlintrc.json](.oxlintrc.json).

Why not ESLint: the project uses TypeScript 7, which no longer ships the JavaScript compiler API, and `typescript-eslint` depends on that API. Oxlint reads the same config format as ESLint, so moving back is simple once `typescript-eslint` supports TypeScript 7.

The [CI](.github/workflows/ci.yml) runs on every push to `main` and every pull request: `npm ci` → `typecheck` → `lint` → `npm test`. Lint comes before the tests because it takes seconds.

## Known limitations

- **The spreadsheet download is a placeholder.** In a real monthly-subscription product, a download makes no sense: the customer would pay for one month, download everything and cancel. Since this is a study project focused on the payment integration ([PRD-000](docs/prds/000-projeto-acompanhado-video-luidpadre.md)), the download was kept as the simplest way to have something to protect and to test the cycle of a monthly subscription: the customer pays and uses it during the period; Stripe renews the charge every month; if the renewal fails or the customer cancels, the paid features are blocked, and they only come back with a new payment. In the real product, the customer would use the spreadsheets inside the site, logging workouts, diet and habits, and the value of the subscription would be in that ongoing use and in the stored history. Login would keep working without a subscription, so the customer could see their status and renew; only the paid features would be blocked. The change does not touch payments: the access rule lives in one place ([access-policy.ts](src/services/access-policy.ts)).
- **Sign-up reveals whether an email already exists** (`409` response). Without sending email, there is no way to give a generic answer. This will be solved together with email verification (TDD-002 §5.4).
- **The rate limiter lives in the process memory:** it resets when the API restarts and does not work with more than one instance. With several instances, the counter would have to move to Redis.
- **Not built yet:** email verification, "forgot password", password change, Google sign-in and 2FA (RFC-002).
- **Expired sessions are not deleted from the database**, only ignored.
- **Two different events for the same subscription at the same time** can fetch the state from Stripe at different moments and write the older one last. With a single process and demo-level traffic, this is unlikely. The fix would be a per-subscription lock (`SELECT ... FOR UPDATE`) or comparing `lastSyncedAt` (TDD-003 §5.6, option O3 not adopted).
- **The `stripe_events` table stores the whole event**, which includes the customer's email and name. In test mode this is acceptable; in production it would need a rule to delete it after some time.
- **Stripe events are processed inside the request** (decision W1 in RFC-003): if Stripe is slow to respond, the webhook is slow too. The planned evolution is a queue with a worker (W2); processing already lives in its own function, so the change is only in who calls it.
- **Stripe test mode only:** the application refuses to start with a key that does not begin with `sk_test_`. There is no real money and no invoicing.
- **Not built yet:** plan changes, free trials, coupons, refunds, a customer portal and a front end (TDD-003 §4).
