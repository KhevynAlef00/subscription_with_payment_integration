import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import request from "supertest";
import { createApp } from "../app.js";
import { prisma } from "../shared/database/prisma.js";
import { FakePaymentGateway } from "../../test/fakes/fake-payment-gateway.js";
import { createUserAndLogin } from "../../test/helpers/auth.js";
import { cleanDatabase, disconnectDatabase } from "../../test/helpers/database.js";

// Testes de /subscriptions/me (TDD-003 §5.2 e §5.8). As assinaturas são
// gravadas direto no banco, como se o webhook já tivesse chegado.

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

function createPlan() {
  return prisma.plan.create({
    data: { name: "Plano mensal", stripePriceId: "price_mensal", interval: "month", amount: 2990, currency: "brl" },
  });
}

type NewSubscription = {
  userId: string;
  planId: string;
  status?: "active" | "past_due" | "canceled";
  stripeSubscriptionId?: string;
  cancelAtPeriodEnd?: boolean;
};

function createSubscription(data: NewSubscription) {
  return prisma.subscription.create({
    data: {
      stripeSubscriptionId: data.stripeSubscriptionId ?? "sub_test_1",
      userId: data.userId,
      planId: data.planId,
      status: data.status ?? "active",
      currentPeriodEnd: new Date("2027-01-15T12:00:00.000Z"),
      cancelAtPeriodEnd: data.cancelAtPeriodEnd ?? false,
      lastSyncedAt: new Date(),
    },
  });
}

test("@spec:AC-029 o cliente vê a situação da assinatura, e quem não assinou vê status null", async () => {
  const plan = await createPlan();
  const subscriber = await createUserAndLogin(app, { email: "assinante@exemplo.com" });
  const nonSubscriber = await createUserAndLogin(app, { email: "visitante@exemplo.com" });
  await createSubscription({ userId: subscriber.user.id, planId: plan.id });

  const subscriberResponse = await request(app).get("/subscriptions/me").set("Cookie", subscriber.cookie);
  const nonSubscriberResponse = await request(app).get("/subscriptions/me").set("Cookie", nonSubscriber.cookie);

  assert.equal(subscriberResponse.status, 200);
  assert.deepEqual(subscriberResponse.body, {
    status: "active",
    plan: { id: plan.id, name: "Plano mensal", interval: "month" },
    currentPeriodEnd: "2027-01-15T12:00:00.000Z",
    cancelAtPeriodEnd: false,
    hasAccess: true,
  });
  assert.equal(nonSubscriberResponse.status, 200);
  assert.deepEqual(nonSubscriberResponse.body, { status: null, hasAccess: false });
});

test("GET /subscriptions/me sem login recebe 401", async () => {
  const response = await request(app).get("/subscriptions/me");

  assert.equal(response.status, 401);
});

test("quem cancelou e assinou de novo vê a assinatura que dá acesso", async () => {
  const plan = await createPlan();
  const { user, cookie } = await createUserAndLogin(app);
  await createSubscription({ userId: user.id, planId: plan.id, status: "active", stripeSubscriptionId: "sub_nova" });
  // A cancelada foi gravada por último, mas é a ativa que vale.
  await createSubscription({ userId: user.id, planId: plan.id, status: "canceled", stripeSubscriptionId: "sub_antiga" });

  const response = await request(app).get("/subscriptions/me").set("Cookie", cookie);

  assert.equal(response.body.status, "active");
  assert.equal(response.body.hasAccess, true);
});

test("pagamento atrasado aparece como past_due e sem acesso", async () => {
  const plan = await createPlan();
  const { user, cookie } = await createUserAndLogin(app);
  await createSubscription({ userId: user.id, planId: plan.id, status: "past_due" });

  const response = await request(app).get("/subscriptions/me").set("Cookie", cookie);

  assert.equal(response.body.status, "past_due");
  assert.equal(response.body.hasAccess, false);
});

test("@spec:AC-031 pedir o cancelamento avisa o Stripe e não muda nada aqui ainda", async () => {
  const plan = await createPlan();
  const { user, cookie } = await createUserAndLogin(app);
  const subscriptionBefore = await createSubscription({ userId: user.id, planId: plan.id, stripeSubscriptionId: "sub_test_1" });

  const response = await request(app).post("/subscriptions/me/cancel").set("Cookie", cookie);

  assert.equal(response.status, 202);
  assert.deepEqual(response.body, {
    message: "Cancelamento solicitado; o acesso vale até 15/01/2027.",
    accessUntil: "2027-01-15T12:00:00.000Z",
  });
  assert.deepEqual(paymentGateway.calls.cancelAtPeriodEnd, ["sub_test_1"]); // o Stripe recebeu o pedido
  // O banco continua igual: quem muda o banco é o webhook que vem depois.
  const subscriptionAfter = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionBefore.id } });
  assert.deepEqual(subscriptionAfter, subscriptionBefore);
});

test("quem não tem assinatura ativa não tem o que cancelar (404), e nada vai para o Stripe", async () => {
  const plan = await createPlan();
  const { user, cookie } = await createUserAndLogin(app);
  await createSubscription({ userId: user.id, planId: plan.id, status: "canceled" });

  const response = await request(app).post("/subscriptions/me/cancel").set("Cookie", cookie);
  const visitor = await request(app).post("/subscriptions/me/cancel");

  assert.equal(response.status, 404);
  assert.equal(response.body.message, "Você não tem uma assinatura ativa para cancelar");
  assert.equal(paymentGateway.calls.cancelAtPeriodEnd.length, 0);
  assert.equal(visitor.status, 401);
});
