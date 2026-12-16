import { type RequestHandler, Router } from "express";
import type { SubscriptionsController } from "../controllers/subscriptions.controller.js";

// Rotas protegidas das assinaturas: /subscriptions/...
// O requireAuth vale para o router inteiro: cada um só vê a própria assinatura.
export function createSubscriptionsRoutes(subscriptionsController: SubscriptionsController, requireAuth: RequestHandler) {
  const router = Router();

  router.use(requireAuth);
  router.get("/me", subscriptionsController.getMySubscription);
  router.post("/me/cancel", subscriptionsController.cancelMySubscription);

  return router;
}
