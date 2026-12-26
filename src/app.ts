import cookieParser from "cookie-parser";
import express from "express";
import { CatalogController } from "./controllers/catalog.controller.js";
import { DownloadsController } from "./controllers/downloads.controller.js";
import { SubscriptionsController } from "./controllers/subscriptions.controller.js";
import { PrismaSpreadsheetsRepository } from "./repositories/downloads.repository.js";
import { createDownloadsRoutes } from "./routes/downloads.routes.js";
import { createSubscriptionsRoutes } from "./routes/subscriptions.routes.js";
import { DownloadsService } from "./services/downloads.service.js";
import { PaymentsController } from "./controllers/payments.controller.js";
import { WebhookController } from "./controllers/webhook.controller.js";
import { PrismaStripeEventsRepository } from "./repositories/stripe-events.repository.js";
import { createRunInTransaction } from "./repositories/transaction.js";
import { createWebhookRoutes } from "./routes/webhook.routes.js";
import { WebhookService } from "./services/webhook.service.js";
import { PrismaSubscriptionsRepository } from "./repositories/subscriptions.repository.js";
import { createCheckoutReturnRoutes, createPaymentsRoutes } from "./routes/payments.routes.js";
import { CheckoutService } from "./services/checkout.service.js";
import { SubscriptionsService } from "./services/subscriptions.service.js";
import { PrismaPlansRepository } from "./repositories/catalog.repository.js";
import { createCatalogRoutes } from "./routes/catalog.routes.js";
import { CatalogService } from "./services/catalog.service.js";
import { createDocsRoutes } from "./routes/docs.routes.js";
import { healthRoutes } from "./routes/health.routes.js";
import { UsersController } from "./controllers/users.controller.js";
import { PrismaUsersRepository } from "./repositories/users.repository.js";
import { createAuthRoutes, createUsersRoutes } from "./routes/users.routes.js";
import { UsersService } from "./services/users.service.js";
import { passwordHasher } from "./shared/auth/password-hasher.js";
import { createRateLimits } from "./shared/auth/rate-limit.js";
import { createRequireAuth } from "./shared/auth/require-auth.js";
import { PrismaSessionsRepository } from "./shared/auth/session.repository.js";
import { SessionService } from "./shared/auth/session.service.js";
import { env } from "./shared/config/env.js";
import { prisma } from "./shared/database/prisma.js";
import { errorHandler } from "./shared/http/error-handler.js";
import type { PaymentGateway } from "./shared/payments/payment-gateway.js";
import { StripePaymentGateway } from "./shared/payments/stripe-gateway.js";
import { createStripeWebhookVerifier } from "./shared/payments/stripe-webhook-verifier.js";

// Monta o service dos webhooks. Fica separado porque o comando de
// reprocessamento (scripts/reprocess-events.ts) usa exatamente o mesmo
// service, sem precisar do Express.
export function createWebhookService(paymentGateway: PaymentGateway) {
  return new WebhookService({
    verifier: createStripeWebhookVerifier(env.STRIPE_WEBHOOK_SECRET),
    stripeEventsRepository: new PrismaStripeEventsRepository(prisma),
    plansRepository: new PrismaPlansRepository(prisma),
    usersRepository: new PrismaUsersRepository(prisma),
    paymentGateway,
    runInTransaction: createRunInTransaction(prisma),
  });
}

// Opções para os testes ligarem ou desligarem peças da aplicação.
export type CreateAppOptions = {
  // Limite de tentativas por IP. Padrão: ligado, menos nos testes (NODE_ENV=test).
  rateLimitEnabled?: boolean;
  // Quem fala com o Stripe. Padrão: o Stripe de verdade (modo de teste).
  // Os testes passam o FakePaymentGateway, que não usa a rede (TDD-003 §9.1).
  paymentGateway?: PaymentGateway;
};

// createApp monta a aplicação e devolve o Express pronto, sem abrir a porta.
// O server.ts chama createApp() e faz o listen; os testes chamam createApp()
// e usam o supertest, sem precisar subir o servidor.
export function createApp(options: CreateAppOptions = {}) {
  const app = express();

  // Peças de autenticação compartilhadas.
  const sessionService = new SessionService(new PrismaSessionsRepository(prisma));
  const requireAuth = createRequireAuth(sessionService);
  const rateLimits = createRateLimits({ enabled: options.rateLimitEnabled ?? env.NODE_ENV !== "test" });

  // Montagem do módulo de usuários: repository → service → controller.
  const usersRepository = new PrismaUsersRepository(prisma);
  const usersService = new UsersService(usersRepository, passwordHasher, sessionService);
  const usersController = new UsersController(usersService);

  // Montagem do módulo de catálogo (planos).
  const plansRepository = new PrismaPlansRepository(prisma);
  const catalogController = new CatalogController(new CatalogService(plansRepository));

  // Montagem dos pagamentos: assinaturas (regra de acesso) e checkout.
  const paymentGateway = options.paymentGateway ?? new StripePaymentGateway(env.STRIPE_SECRET_KEY);
  const subscriptionsService = new SubscriptionsService(new PrismaSubscriptionsRepository(prisma), paymentGateway);
  const checkoutService = new CheckoutService(plansRepository, usersRepository, subscriptionsService, paymentGateway, {
    appUrl: env.APP_URL,
  });
  const paymentsController = new PaymentsController(checkoutService);
  const subscriptionsController = new SubscriptionsController(subscriptionsService);

  // Montagem dos downloads: pergunta ao subscriptionsService se o cliente tem acesso.
  const downloadsController = new DownloadsController(
    new DownloadsService(new PrismaSpreadsheetsRepository(prisma), subscriptionsService),
  );
  const webhookController = new WebhookController(createWebhookService(paymentGateway));

  // O webhook vem ANTES do express.json(): ele precisa do corpo bruto para
  // conferir a assinatura do Stripe (TDD-003 §5.5). Se o express.json() viesse
  // antes, ele leria o corpo primeiro e a assinatura nunca conferiria.
  app.use("/webhooks/stripe", createWebhookRoutes(webhookController));

  app.use(express.json());
  app.use(cookieParser()); // lê os cookies da requisição e coloca em req.cookies

  // Rotas públicas.
  app.use("/health", healthRoutes);
  app.use("/docs", createDocsRoutes()); // documentação da API (docs/openapi.yaml)
  app.use("/auth", createAuthRoutes(usersController, rateLimits));
  app.use("/plans", createCatalogRoutes(catalogController));
  app.use("/checkout", createCheckoutReturnRoutes(paymentsController));

  // Rotas protegidas: cada router aplica o requireAuth em todas as suas rotas.
  app.use("/users", createUsersRoutes(usersController, requireAuth));
  app.use("/payments", createPaymentsRoutes(paymentsController, requireAuth));
  app.use("/subscriptions", createSubscriptionsRoutes(subscriptionsController, requireAuth));
  app.use("/spreadsheets", createDownloadsRoutes(downloadsController, requireAuth));

  app.use(errorHandler);

  return app;
}
