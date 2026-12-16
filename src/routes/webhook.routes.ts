import express, { Router } from "express";
import type { WebhookController } from "../controllers/webhook.controller.js";

// Rota dos avisos do Stripe: POST /webhooks/stripe.
// Não usa requireAuth: quem chama é o Stripe, e a prova de que é ele é a
// assinatura no cabeçalho Stripe-Signature (conferida no service).
//
// express.raw guarda o corpo como veio (Buffer), sem transformar em objeto.
// Por isso esta rota é registrada no app ANTES do express.json(): se o JSON
// fosse lido e reescrito, os bytes mudariam e a assinatura nunca conferiria.
export function createWebhookRoutes(webhookController: WebhookController) {
  const router = Router();

  router.post("/", express.raw({ type: "application/json" }), webhookController.receiveStripeWebhook);

  return router;
}
