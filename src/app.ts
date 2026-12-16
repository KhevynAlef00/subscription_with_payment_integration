import cookieParser from "cookie-parser";
import express from "express";
import { CatalogController } from "./controllers/catalog.controller.js";
import { PrismaPlansRepository } from "./repositories/catalog.repository.js";
import { createCatalogRoutes } from "./routes/catalog.routes.js";
import { CatalogService } from "./services/catalog.service.js";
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

// Opções para os testes ligarem ou desligarem peças da aplicação.
export type CreateAppOptions = {
  // Limite de tentativas por IP. Padrão: ligado, menos nos testes (NODE_ENV=test).
  rateLimitEnabled?: boolean;
};

// createApp monta a aplicação e devolve o Express pronto, sem abrir a porta.
// O server.ts chama createApp() e faz o listen; os testes chamam createApp()
// e usam o supertest, sem precisar subir o servidor.
export function createApp(options: CreateAppOptions = {}) {
  const app = express();

  app.use(express.json());
  app.use(cookieParser()); // lê os cookies da requisição e coloca em req.cookies

  // Peças de autenticação compartilhadas.
  const sessionService = new SessionService(new PrismaSessionsRepository(prisma));
  const requireAuth = createRequireAuth(sessionService);
  const rateLimits = createRateLimits({ enabled: options.rateLimitEnabled ?? env.NODE_ENV !== "test" });

  // Montagem do módulo de usuários: repository → service → controller.
  const usersRepository = new PrismaUsersRepository(prisma);
  const usersService = new UsersService(usersRepository, passwordHasher, sessionService);
  const usersController = new UsersController(usersService);

  // Montagem do módulo de catálogo (planos).
  const catalogController = new CatalogController(new CatalogService(new PrismaPlansRepository(prisma)));

  // Rotas públicas.
  app.use("/health", healthRoutes);
  app.use("/auth", createAuthRoutes(usersController, rateLimits));
  app.use("/plans", createCatalogRoutes(catalogController));

  // Rotas protegidas: cada router aplica o requireAuth em todas as suas rotas.
  app.use("/users", createUsersRoutes(usersController, requireAuth));

  app.use(errorHandler);

  return app;
}
