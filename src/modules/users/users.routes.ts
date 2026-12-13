import { Router } from "express";
import type { UsersController } from "./users.controller.js";

// Rotas públicas de autenticação: /auth/...
export function createAuthRoutes(usersController: UsersController) {
  const router = Router();

  router.post("/register", usersController.register);
  router.post("/login", usersController.login);

  return router;
}
