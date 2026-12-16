import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import request from "supertest";
import { createApp } from "../app.js";
import { prisma } from "../shared/database/prisma.js";
import { FakePaymentGateway } from "../../test/fakes/fake-payment-gateway.js";
import { cleanDatabase, disconnectDatabase } from "../../test/helpers/database.js";
import { buildStripeEvent, signStripePayload } from "../../test/helpers/stripe-webhook.js";

// Testes do webhook (TDD-003 §5.5, §5.6 e §9.3). Os avisos são assinados com
// o mesmo segredo do .env.test e conferidos pelo verificador DE VERDADE.
// O "estado no Stripe" é o do FakePaymentGateway.

let paymentGateway: FakePaymentGateway;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  await cleanDatabase();
  paymentGateway = new FakePaymentGateway();
  app = createApp({ paymentGateway });
});

after(async () => {
  await disconnectDatabase();
});

// Envia um aviso como o Stripe faria: corpo JSON + cabeçalho Stripe-Signature.
function sendStripeEvent(event: object) {
  const payload = JSON.stringify(event);
  return request(app)
    .post("/webhooks/stripe")
    .set("Content-Type", "application/json")
    .set("Stripe-Signature", signStripePayload(payload))
    .send(payload);
}

test("@spec:AC-020 aviso sem assinatura ou com assinatura inválida é rejeitado e nada é gravado", async () => {
  const payload = JSON.stringify(buildStripeEvent("customer.subscription.created", { id: "sub_test_1" }));

  const withoutSignature = await request(app)
    .post("/webhooks/stripe")
    .set("Content-Type", "application/json")
    .send(payload);
  const withWrongSignature = await request(app)
    .post("/webhooks/stripe")
    .set("Content-Type", "application/json")
    .set("Stripe-Signature", signStripePayload(payload, "whsec_segredo_errado"))
    .send(payload);

  assert.equal(withoutSignature.status, 400);
  assert.equal(withWrongSignature.status, 400);
  assert.equal(withWrongSignature.body.message, "Assinatura do webhook inválida");
  assert.equal(await prisma.stripeEvent.count(), 0);
});

test("um aviso com o corpo alterado depois de assinado é rejeitado", async () => {
  const payload = JSON.stringify(buildStripeEvent("customer.subscription.created", { id: "sub_test_1" }));
  const tamperedPayload = payload.replace("sub_test_1", "sub_de_outra_pessoa");

  const response = await request(app)
    .post("/webhooks/stripe")
    .set("Content-Type", "application/json")
    .set("Stripe-Signature", signStripePayload(payload))
    .send(tamperedPayload);

  assert.equal(response.status, 400);
  assert.equal(await prisma.stripeEvent.count(), 0);
});

test("@spec:AC-021 tipo de evento não tratado é aceito e fica gravado como IGNORED", async () => {
  const event = buildStripeEvent("customer.created", { id: "cus_test_1", object: "customer" });

  const response = await sendStripeEvent(event);

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { received: true });
  const saved = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(saved.status, "IGNORED");
  assert.equal(saved.type, "customer.created");
  assert.equal(paymentGateway.calls.retrieveSubscription.length, 0);
});
