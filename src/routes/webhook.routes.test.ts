import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import request from "supertest";
import { createApp } from "../app.js";
import { PrismaSubscriptionsRepository } from "../repositories/subscriptions.repository.js";
import { SubscriptionsService } from "../services/subscriptions.service.js";
import { prisma } from "../shared/database/prisma.js";
import { buildSubscriptionSnapshot, FakePaymentGateway } from "../../test/fakes/fake-payment-gateway.js";
import { cleanDatabase, disconnectDatabase } from "../../test/helpers/database.js";
import { buildStripeEvent, loadStripeFixture, signStripePayload } from "../../test/helpers/stripe-webhook.js";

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

// Um cliente e um plano, como se ele tivesse passado pelo nosso checkout.
async function createCustomerAndPlan() {
  const user = await prisma.user.create({
    data: { name: "Cliente", email: "cliente@exemplo.com", passwordHash: "hash-qualquer" },
  });
  const plan = await prisma.plan.create({
    data: { name: "Plano mensal", stripePriceId: "price_test_monthly", interval: "month", amount: 2990, currency: "brl" },
  });
  return { user, plan };
}

function userHasAccess(userId: string) {
  return new SubscriptionsService(new PrismaSubscriptionsRepository(prisma), paymentGateway).userHasAccess(userId);
}

// Os objetos que vêm dentro dos eventos, só com os campos que o sistema lê.
function checkoutSessionCompleted(subscriptionId: string) {
  return buildStripeEvent("checkout.session.completed", {
    id: "cs_test_1",
    object: "checkout.session",
    mode: "subscription",
    subscription: subscriptionId,
  });
}

function subscriptionEvent(type: string, subscriptionId: string, extra: Record<string, unknown> = {}) {
  return buildStripeEvent(type, { id: subscriptionId, object: "subscription", ...extra });
}

function invoiceEvent(type: string, subscriptionId: string) {
  return buildStripeEvent(type, {
    id: "in_test_1",
    object: "invoice",
    parent: { type: "subscription_details", subscription_details: { subscription: subscriptionId } },
  });
}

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

test("@spec:AC-022 pagamento aprovado grava a assinatura e libera o acesso", async () => {
  const { user, plan } = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id, status: "active" }));
  const event = checkoutSessionCompleted("sub_test_1");

  const response = await sendStripeEvent(event);

  assert.equal(response.status, 200);
  const subscription = await prisma.subscription.findUniqueOrThrow({ where: { stripeSubscriptionId: "sub_test_1" } });
  assert.equal(subscription.status, "active");
  assert.equal(subscription.userId, user.id);
  assert.equal(subscription.planId, plan.id);
  assert.equal(await userHasAccess(user.id), true);
  const savedEvent = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(savedEvent.status, "PROCESSED");
});

test("@spec:AC-023 aviso repetido, um depois do outro, gera um único efeito", async () => {
  const { user } = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id }));
  const event = checkoutSessionCompleted("sub_test_1");

  const first = await sendStripeEvent(event);
  const second = await sendStripeEvent(event);

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(await prisma.subscription.count(), 1);
  assert.equal(paymentGateway.calls.retrieveSubscription.length, 1); // o Stripe foi consultado uma única vez
  const savedEvent = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(savedEvent.attempts, 1);
});

test("@spec:AC-024 aviso repetido ao mesmo tempo também gera um único efeito", async () => {
  const { user } = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id }));
  const event = checkoutSessionCompleted("sub_test_1");

  const responses = await Promise.all([sendStripeEvent(event), sendStripeEvent(event)]);

  assert.deepEqual(
    responses.map((response) => response.status),
    [200, 200],
  );
  assert.equal(await prisma.subscription.count(), 1);
  const savedEvent = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(savedEvent.attempts, 1); // só um dos dois aplicou o efeito
});

test("@spec:AC-025 dois avisos da mesma renovação não estendem o período duas vezes", async () => {
  const { user } = await createCustomerAndPlan();
  const periodEnd = new Date("2027-02-15T00:00:00.000Z"); // a data D
  paymentGateway.setSubscription(
    buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id, currentPeriodEnd: periodEnd }),
  );

  const invoicePaid = await sendStripeEvent(invoiceEvent("invoice.paid", "sub_test_1"));
  const subscriptionUpdated = await sendStripeEvent(subscriptionEvent("customer.subscription.updated", "sub_test_1"));

  assert.equal(invoicePaid.status, 200);
  assert.equal(subscriptionUpdated.status, 200);
  const subscription = await prisma.subscription.findUniqueOrThrow({ where: { stripeSubscriptionId: "sub_test_1" } });
  assert.equal(subscription.currentPeriodEnd.toISOString(), periodEnd.toISOString()); // D, e não D + 1 mês
  assert.equal(await prisma.subscription.count(), 1);
});

test("um checkout de pagamento avulso (evento real) é aceito e ignorado, sem consultar o Stripe", async () => {
  const event = loadStripeFixture("checkout-session-completed"); // mode: payment

  const response = await sendStripeEvent(event);

  assert.equal(response.status, 200);
  const savedEvent = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(savedEvent.status, "IGNORED");
  assert.equal(paymentGateway.calls.retrieveSubscription.length, 0);
  assert.equal(await prisma.subscription.count(), 0);
});

test("@spec:AC-026 aviso atrasado não reativa uma assinatura cancelada", async () => {
  const { user } = await createCustomerAndPlan();
  // No Stripe, a assinatura já está cancelada.
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id, status: "canceled" }));

  const deleted = await sendStripeEvent(subscriptionEvent("customer.subscription.deleted", "sub_test_1", { status: "canceled" }));
  // Um aviso antigo, que diz "active" no conteúdo, chega por último.
  const lateUpdated = await sendStripeEvent(
    subscriptionEvent("customer.subscription.updated", "sub_test_1", { status: "active" }),
  );

  assert.equal(deleted.status, 200);
  assert.equal(lateUpdated.status, 200);
  const subscription = await prisma.subscription.findUniqueOrThrow({ where: { stripeSubscriptionId: "sub_test_1" } });
  assert.equal(subscription.status, "canceled"); // vale o que o Stripe diz agora, não o conteúdo do aviso
  assert.equal(await userHasAccess(user.id), false);
});

test("@spec:AC-027 aviso de assinatura que chega antes do checkout é ligado ao cliente certo", async () => {
  const { user } = await createCustomerAndPlan();
  await prisma.user.create({ data: { name: "Outra pessoa", email: "outra@exemplo.com", passwordHash: "hash-qualquer" } });
  // O nosso checkout grava o userId nos metadados da assinatura.
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id }));

  const created = await sendStripeEvent(subscriptionEvent("customer.subscription.created", "sub_test_1"));
  const checkout = await sendStripeEvent(checkoutSessionCompleted("sub_test_1"));

  assert.equal(created.status, 200);
  assert.equal(checkout.status, 200);
  const subscriptions = await prisma.subscription.findMany();
  assert.equal(subscriptions.length, 1); // o checkout que chegou depois não criou uma segunda
  assert.equal(subscriptions[0]?.userId, user.id);
});

test("sem userId nos metadados, o usuário é encontrado pelo cliente do Stripe", async () => {
  const { user } = await createCustomerAndPlan();
  await prisma.user.update({ where: { id: user.id }, data: { stripeCustomerId: "cus_test_1" } });
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: null, customerId: "cus_test_1" }));

  const response = await sendStripeEvent(subscriptionEvent("customer.subscription.created", "sub_test_1"));

  assert.equal(response.status, 200);
  const subscription = await prisma.subscription.findUniqueOrThrow({ where: { stripeSubscriptionId: "sub_test_1" } });
  assert.equal(subscription.userId, user.id);
});

test("@spec:AC-028 pagamento recusado tira o acesso, e o pagamento em dia devolve", async () => {
  const { user } = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id, status: "active" }));
  await sendStripeEvent(checkoutSessionCompleted("sub_test_1"));
  assert.equal(await userHasAccess(user.id), true);

  // A renovação falhou: no Stripe, a assinatura fica past_due (pagamento atrasado).
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id, status: "past_due" }));
  const paymentFailed = await sendStripeEvent(invoiceEvent("invoice.payment_failed", "sub_test_1"));

  assert.equal(paymentFailed.status, 200);
  assert.equal(await userHasAccess(user.id), false); // sem período de graça (ASM-007)

  // O cliente trocou o cartão e o Stripe cobrou de novo: a assinatura volta a active.
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id, status: "active" }));
  const invoicePaid = await sendStripeEvent(invoiceEvent("invoice.paid", "sub_test_1"));

  assert.equal(invoicePaid.status, 200);
  assert.equal(await userHasAccess(user.id), true);
});

test("@spec:AC-032 o acesso vale até o fim do período e acaba quando a assinatura termina", async () => {
  const { user } = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id, status: "active" }));
  await sendStripeEvent(checkoutSessionCompleted("sub_test_1"));

  // O cliente pediu o cancelamento: no Stripe, continua active, com o cancelamento marcado.
  await paymentGateway.cancelAtPeriodEnd("sub_test_1");
  const updated = await sendStripeEvent(
    subscriptionEvent("customer.subscription.updated", "sub_test_1", { cancel_at_period_end: true }),
  );

  assert.equal(updated.status, 200);
  const marked = await prisma.subscription.findUniqueOrThrow({ where: { stripeSubscriptionId: "sub_test_1" } });
  assert.equal(marked.cancelAtPeriodEnd, true);
  assert.equal(await userHasAccess(user.id), true); // ainda dentro do período que já foi pago

  // Chegou o fim do período: o Stripe encerra a assinatura.
  paymentGateway.setSubscription(
    buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id, status: "canceled", cancelAtPeriodEnd: true }),
  );
  const deleted = await sendStripeEvent(subscriptionEvent("customer.subscription.deleted", "sub_test_1"));

  assert.equal(deleted.status, 200);
  assert.equal(await userHasAccess(user.id), false);
});

test("@spec:AC-033 Stripe fora do ar: resposta 500, evento FAILED e nenhuma assinatura gravada", async () => {
  const { user } = await createCustomerAndPlan();
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: user.id }));
  paymentGateway.failNextRetrieve();
  const event = checkoutSessionCompleted("sub_test_1");

  const response = await sendStripeEvent(event);

  assert.equal(response.status, 500); // o Stripe entende que precisa reenviar
  const savedEvent = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(savedEvent.status, "FAILED");
  assert.equal(savedEvent.attempts, 1);
  assert.match(savedEvent.lastError ?? "", /Stripe fora do ar/);
  assert.equal(await prisma.subscription.count(), 0); // nada pela metade

  // O Stripe reenvia o mesmo aviso, agora com o Stripe de volta.
  const retry = await sendStripeEvent(event);

  assert.equal(retry.status, 200);
  assert.equal(await prisma.subscription.count(), 1);
  const retriedEvent = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(retriedEvent.status, "PROCESSED");
  assert.equal(retriedEvent.attempts, 2);
});

test("erro dentro da transação desfaz tudo: o evento não fica PROCESSED sem a assinatura", async () => {
  await createCustomerAndPlan();
  // Assinatura sem userId e com um cliente do Stripe que nenhum usuário tem.
  paymentGateway.setSubscription(buildSubscriptionSnapshot({ id: "sub_test_1", userId: null, customerId: "cus_ninguem" }));
  const event = subscriptionEvent("customer.subscription.created", "sub_test_1");

  const response = await sendStripeEvent(event);

  assert.equal(response.status, 500);
  const savedEvent = await prisma.stripeEvent.findUniqueOrThrow({ where: { id: event.id } });
  assert.equal(savedEvent.status, "FAILED");
  assert.match(savedEvent.lastError ?? "", /não tem usuário/);
  assert.equal(await prisma.subscription.count(), 0);
});
