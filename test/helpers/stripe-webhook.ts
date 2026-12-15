import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import Stripe from "stripe";
import { env } from "../../src/shared/config/env.js";
import { STRIPE_API_VERSION } from "../../src/shared/payments/stripe-gateway.js";

// Ajudantes para testar webhooks com a assinatura de VERDADE (TDD-003 §9.1):
// o teste monta o evento, assina com o mesmo segredo do .env.test, e a rota
// confere com o verificador real.

// Lê um evento real salvo em test/fixtures/stripe (ex.: "invoice-paid").
export function loadStripeFixture(name: string): Stripe.Event {
  const fileUrl = new URL(`../fixtures/stripe/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(fileUrl, "utf8")) as Stripe.Event;
}

// Monta um evento no formato do Stripe, com um ID novo a cada chamada.
export function buildStripeEvent(type: string, object: Record<string, unknown>, id = `evt_test_${randomUUID()}`) {
  return {
    id,
    object: "event",
    api_version: STRIPE_API_VERSION,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
    data: { object },
  };
}

// Gera o cabeçalho Stripe-Signature para um corpo, como o Stripe faria.
export function signStripePayload(payload: string, secret = env.STRIPE_WEBHOOK_SECRET): string {
  return Stripe.webhooks.generateTestHeaderString({ payload, secret });
}
