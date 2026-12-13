import { type RequestHandler, Router } from "express";
import type { UsersController } from "./users.controller.js";

// Rotas públicas de autenticação: /auth/...
export function createAuthRoutes(usersController: UsersController) {
  const router = Router();

  router.post("/register", usersController.register);
  router.post("/login", usersController.login);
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
