import cookieParser from "cookie-parser";
import express from "express";
import { healthRoutes } from "./modules/health/health.routes.js";
import { UsersController } from "./modules/users/users.controller.js";
import { PrismaUsersRepository } from "./modules/users/users.repository.js";
import { createAuthRoutes, createUsersRoutes } from "./modules/users/users.routes.js";
import { UsersService } from "./modules/users/users.service.js";
import { passwordHasher } from "./shared/auth/password-hasher.js";
import { createRequireAuth } from "./shared/auth/require-auth.js";
import { PrismaSessionsRepository } from "./shared/auth/session.repository.js";
import { SessionService } from "./shared/auth/session.service.js";
import { prisma } from "./shared/database/prisma.js";
import { errorHandler } from "./shared/http/error-handler.js";

// createApp monta a aplicação e devolve o Express pronto, sem abrir a porta.
// O server.ts chama createApp() e faz o listen; os testes chamam createApp()
// e usam o supertest, sem precisar subir o servidor.
export function createApp() {
  const app = express();

  app.use(express.json());
  app.use(cookieParser()); // lê os cookies da requisição e coloca em req.cookies

  // Peças de autenticação compartilhadas.
  const sessionService = new SessionService(new PrismaSessionsRepository(prisma));
  const requireAuth = createRequireAuth(sessionService);

  // Montagem do módulo de usuários: repository → service → controller.
  const usersRepository = new PrismaUsersRepository(prisma);
  const usersService = new UsersService(usersRepository, passwordHasher, sessionService);
  const usersController = new UsersController(usersService);

  // Rotas públicas.
  app.use("/health", healthRoutes);
  app.use("/auth", createAuthRoutes(usersController));

  // Rotas protegidas: cada router aplica o requireAuth em todas as suas rotas.
  app.use("/users", createUsersRoutes(usersController, requireAuth));

  app.use(errorHandler);

  return app;
}
