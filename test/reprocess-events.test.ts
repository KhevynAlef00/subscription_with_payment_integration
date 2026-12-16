import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import request from "supertest";
import { reprocessEvents } from "../scripts/reprocess-events.js";
import type { Prisma } from "../src/generated/prisma/client.js";
import { createApp, createWebhookService } from "../src/app.js";
import { PrismaStripeEventsRepository } from "../src/repositories/stripe-events.repository.js";
import { prisma } from "../src/shared/database/prisma.js";
import { buildSubscriptionSnapshot, FakePaymentGateway } from "./fakes/fake-payment-gateway.js";
import { cleanDatabase, disconnectDatabase } from "./helpers/database.js";
import { buildStripeEvent, signStripePayload } from "./helpers/stripe-webhook.js";

// Testes do `npm run events:reprocess` (TDD-003 §5.9). O comando usa o mesmo
// processStripeEvent da rota; aqui o Stripe é o falso, em memória.

let paymentGateway: FakePaymentGateway;
const logLines: string[] = [];

beforeEach(async () => {
  await cleanDatabase();
  paymentGateway = new FakePaymentGateway();
  logLines.length = 0;
});

after(async () => {
  await disconnectDatabase();
});

function runReprocess(now = new Date()) {
  return reprocessEvents({
    stripeEventsRepository: new PrismaStripeEventsRepository(prisma),
    webhookService: createWebhookService(paymentGateway),
    now,
    log: (line) => logLines.push(line),
  });
}

async function createCustomerAndPlan() {
  const user = await prisma.user.create({
    data: { name: "Cliente", email: "cliente@exemplo.com", passwordHash: "hash-qualquer" },
  });
  await prisma.plan.create({
    data: { name: "Plano mensal", stripePriceId: "price_test_monthly", interval: "month", amount: 2990, currency: "brl" },
  });
  return user;
}

// O evento, no tipo que o Prisma aceita numa coluna Json.
function asJson(event: object) {
  return event as Prisma.InputJsonValue;
}

// Grava um evento direto na caixa de entrada, como se a rota tivesse gravado.
function saveEvent(status: "RECEIVED" | "FAILED", receivedAt: Date, subscriptionId = "sub_test_1") {
  const event = buildStripeEvent("customer.subscription.updated", { id: subscriptionId, object: "subscription" });
  return prisma.stripeEvent.create({
    data: { id: event.id, type: event.type, status, payload: asJson(event), receivedAt },
  });
}

test("@spec:AC-033 o reprocessamento, com o Stripe de volta, grava a assinatura do evento que falhou", async () => {
  const user = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id }));
  paymentGateway.failNextRetrieve();
  const event = buildStripeEvent("checkout.session.completed", {
    id: "cs_test_1",
    object: "checkout.session",
    mode: "subscription",
    subscription: "sub_test_1",
  });
  const payload = JSON.stringify(event);
  // 1. O aviso chega com o Stripe fora do ar: 500 e FAILED.
  const response = await request(createApp({ paymentGateway }))
    .post("/webhooks/stripe")
    .set("Content-Type", "application/json")
    .set("Stripe-Signature", signStripePayload(payload))
    .send(payload);
  assert.equal(response.status, 500);
  assert.equal(await prisma.subscription.count(), 0);

  // 2. O Stripe voltou: o comando tenta de novo.
  const summary = await runReprocess();

  assert.deepEqual(summary, { total: 1, succeeded: 1, failed: 0 });
  const subscription = await prisma.subscription.findUniqueOrThrow({ where: { stripeSubscriptionId: "sub_test_1" } });
  assert.equal(subscription.userId, user.id);
  const savedEvent = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(savedEvent.status, "PROCESSED");
});

test("RECEIVED antigo é reprocessado, RECEIVED recente fica para a rota terminar", async () => {
  const user = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id }));
  const now = new Date("2026-12-16T12:00:00.000Z");
  const old = await saveEvent("RECEIVED", new Date("2026-12-16T11:50:00.000Z")); // 10 min atrás
  const recent = await saveEvent("RECEIVED", new Date("2026-12-16T11:58:00.000Z")); // 2 min atrás

  const summary = await runReprocess(now);

  assert.deepEqual(summary, { total: 1, succeeded: 1, failed: 0 });
  assert.equal((await prisma.stripeEvent.findUniqueOrThrow({ where: { id: old.id } })).status, "PROCESSED");
  assert.equal((await prisma.stripeEvent.findUniqueOrThrow({ where: { id: recent.id } })).status, "RECEIVED");
});

test("um evento que falha de novo continua FAILED e não impede os outros", async () => {
  const user = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id }));
  // O primeiro aponta para uma assinatura que não existe no Stripe falso.
  const broken = await saveEvent("FAILED", new Date("2026-12-16T11:00:00.000Z"), "sub_inexistente");
  const good = await saveEvent("FAILED", new Date("2026-12-16T11:01:00.000Z"));

  const summary = await runReprocess(new Date("2026-12-16T12:00:00.000Z"));

  assert.deepEqual(summary, { total: 2, succeeded: 1, failed: 1 });
  const brokenAfter = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: broken.id } });
  assert.equal(brokenAfter.status, "FAILED");
  assert.match(brokenAfter.lastError ?? "", /sub_inexistente/);
  assert.equal((await prisma.stripeEvent.findUniqueOrThrow({ where: { id: good.id } })).status, "PROCESSED");
  assert.equal(logLines.at(-1), "Reprocessados: 2 · deram certo: 1 · falharam: 1");
});

test("eventos já processados ou ignorados não são tocados", async () => {
  const event = buildStripeEvent("customer.created", { id: "cus_test_1" });
  await prisma.stripeEvent.create({
    data: { id: event.id, type: event.type, status: "IGNORED", payload: asJson(event), receivedAt: new Date("2026-01-01") },
  });

  const summary = await runReprocess();

  assert.deepEqual(summary, { total: 0, succeeded: 0, failed: 0 });
  assert.equal(paymentGateway.calls.retrieveSubscription.length, 0);
});
