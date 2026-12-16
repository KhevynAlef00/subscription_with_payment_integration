import { type RequestHandler, Router } from "express";
import type { PaymentsController } from "../controllers/payments.controller.js";

// Rotas protegidas de pagamento: /payments/...
// O requireAuth vale para o router inteiro: só quem está logado inicia um pagamento.
export function createPaymentsRoutes(paymentsController: PaymentsController, requireAuth: RequestHandler) {
  const router = Router();

  router.use(requireAuth);
  router.post("/checkout-session", paymentsController.createCheckoutSession);

  return router;
}

// Rotas públicas de volta do Stripe: /checkout/success e /checkout/cancel.
// São públicas porque o Stripe redireciona o navegador para cá; elas só mostram uma mensagem.
export function createCheckoutReturnRoutes(paymentsController: PaymentsController) {
  const router = Router();

  router.get("/success", paymentsController.checkoutSuccess);
  router.get("/cancel", paymentsController.checkoutCancel);

  return router;
}
