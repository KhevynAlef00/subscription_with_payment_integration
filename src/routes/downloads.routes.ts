import { type RequestHandler, Router } from "express";
import type { DownloadsController } from "../controllers/downloads.controller.js";

// Rotas protegidas das planilhas: /spreadsheets/...
// O requireAuth vale para o router inteiro (visitante sem login → 401).
export function createDownloadsRoutes(downloadsController: DownloadsController, requireAuth: RequestHandler) {
  const router = Router();

  router.use(requireAuth);
  router.get("/", downloadsController.listSpreadsheets);
  router.get("/:id/download", downloadsController.downloadSpreadsheet);

  return router;
}
