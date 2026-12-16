import { type RequestHandler, Router } from "express";
import type { RateLimits } from "../shared/auth/rate-limit.js";
import type { UsersController } from "../controllers/users.controller.js";

// Rotas públicas de autenticação: /auth/...
export function createAuthRoutes(usersController: UsersController, rateLimits: RateLimits) {
  const router = Router();

  router.post("/register", rateLimits.registerRateLimit, usersController.register);
  router.post("/login", rateLimits.loginRateLimit, usersController.login);
  router.post("/logout", usersController.logout);

  return router;
}

// Rotas da área logada: /users/...
// O requireAuth vale para o router inteiro, então toda rota nova aqui já nasce protegida.
export function createUsersRoutes(usersController: UsersController, requireAuth: RequestHandler) {
  const router = Router();

  router.use(requireAuth);
  router.get("/me", usersController.getMe);

  return router;
}
