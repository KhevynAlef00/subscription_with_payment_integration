import { Router } from "express";
import type { CatalogController } from "../controllers/catalog.controller.js";

// Rotas públicas do catálogo: /plans. Não exigem login, para que o visitante
// veja os planos antes de criar a conta (ASM-009).
export function createCatalogRoutes(catalogController: CatalogController) {
  const router = Router();

  router.get("/", catalogController.listPlans);

  return router;
}
