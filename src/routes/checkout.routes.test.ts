import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, beforeEach, test } from "node:test";
import request from "supertest";
import { createApp } from "../app.js";
import { PrismaSubscriptionsRepository } from "../repositories/subscriptions.repository.js";
import { SubscriptionsService } from "../services/subscriptions.service.js";
import { prisma } from "../shared/database/prisma.js";
import { FakePaymentGateway } from "../../test/fakes/fake-payment-gateway.js";
import { createUserAndLogin } from "../../test/helpers/auth.js";
import { cleanDatabase, disconnectDatabase } from "../../test/helpers/database.js";

// Testes do checkout (TDD-003 §5.4). O Stripe é o falso, em memória:
// nenhum teste fala com o Stripe de verdade.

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

function createPlan(overrides: { active?: boolean } = {}) {
  return prisma.plan.create({
    data: {
      name: "Plano mensal",
      stripePriceId: "price_mensal",
      interval: "month",
      amount: 2990,
      currency: "brl",
      ...overrides,
    },
  });
}

function userHasAccess(userId: string) {
  return new SubscriptionsService(new PrismaSubscriptionsRepository(prisma), paymentGateway).userHasAccess(userId);
}

test("@spec:AC-015 o cliente logado recebe o link da página de pagamento do Stripe", async () => {
  const plan = await createPlan();
  const { user, cookie } = await createUserAndLogin(app);

  const response = await request(app).post("/payments/checkout-session").set("Cookie", cookie).send({ planId: plan.id });

  assert.equal(response.status, 201);
  assert.match(response.body.url, /^https:\/\/checkout\.stripe\.com\//);

  // O Stripe recebeu o preço do plano (resolvido no servidor) e o usuário certo.
  const [checkoutCall] = paymentGateway.calls.createCheckoutSession;
  assert.equal(checkoutCall?.input.priceId, "price_mensal");
  assert.equal(checkoutCall?.input.userId, user.id);
  assert.equal(checkoutCall?.input.successUrl, "http://localhost:3333/checkout/success?session_id={CHECKOUT_SESSION_ID}");
  assert.equal(checkoutCall?.input.cancelUrl, "http://localhost:3333/checkout/cancel");
  assert.match(checkoutCall?.idempotencyKey ?? "", new RegExp(`^checkout:${user.id}:${plan.id}:\\d+$`));
});

test("@spec:AC-016 plano desativado, plano inexistente e falta de login são recusados", async () => {
  const disabledPlan = await createPlan({ active: false });
  const activePlan = await prisma.plan.create({
    data: { name: "Plano anual", stripePriceId: "price_anual", interval: "year", amount: 29900, currency: "brl" },
  });
  const { cookie } = await createUserAndLogin(app);

  const disabledResponse = await request(app)
    .post("/payments/checkout-session")
    .set("Cookie", cookie)
    .send({ planId: disabledPlan.id });
  const missingResponse = await request(app)
    .post("/payments/checkout-session")
    .set("Cookie", cookie)
    .send({ planId: randomUUID() });
  const anonymousResponse = await request(app).post("/payments/checkout-session").send({ planId: activePlan.id });

  assert.equal(disabledResponse.status, 404);
  assert.equal(disabledResponse.body.message, "Plano não encontrado");
  assert.equal(missingResponse.status, 404);
  assert.equal(missingResponse.body.message, "Plano não encontrado");
  assert.equal(anonymousResponse.status, 401);
  assert.equal(paymentGateway.calls.createCheckoutSession.length, 0);
});

test("um planId que não é um uuid é recusado com 422", async () => {
  const { cookie } = await createUserAndLogin(app);

  const response = await request(app).post("/payments/checkout-session").set("Cookie", cookie).send({ planId: "abc" });

  assert.equal(response.status, 422);
  assert.equal(response.body.issues[0].field, "planId");
});

test("@spec:AC-017 quem já tem uma assinatura ativa não paga de novo", async () => {
  const plan = await createPlan();
  const { user, cookie } = await createUserAndLogin(app);
  await prisma.subscription.create({
    data: {
      stripeSubscriptionId: "sub_ja_ativa",
      userId: user.id,
      planId: plan.id,
      status: "active",
      currentPeriodEnd: new Date("2027-01-15T00:00:00.000Z"),
      cancelAtPeriodEnd: false,
      lastSyncedAt: new Date(),
    },
  });

  const response = await request(app).post("/payments/checkout-session").set("Cookie", cookie).send({ planId: plan.id });

  assert.equal(response.status, 409);
  assert.equal(response.body.message, "Você já tem uma assinatura ativa");
  assert.equal(paymentGateway.calls.createCheckoutSession.length, 0); // nenhuma sessão criada no Stripe
});

test("@spec:AC-018 o cliente é cadastrado no Stripe uma única vez", async () => {
  const plan = await createPlan();
  const { user, cookie } = await createUserAndLogin(app);

  const first = await request(app).post("/payments/checkout-session").set("Cookie", cookie).send({ planId: plan.id });
  const savedUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const second = await request(app).post("/payments/checkout-session").set("Cookie", cookie).send({ planId: plan.id });

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);

  // O primeiro pedido criou o cliente no Stripe e gravou o ID no usuário.
  assert.equal(paymentGateway.calls.createCustomer.length, 1);
  assert.equal(paymentGateway.calls.createCustomer[0]?.idempotencyKey, `customer:${user.id}`);
  assert.match(savedUser.stripeCustomerId ?? "", /^cus_/);

  // O segundo reaproveitou o mesmo cliente.
  const customerIds = paymentGateway.calls.createCheckoutSession.map((call) => call.input.customerId);
  assert.deepEqual(customerIds, [savedUser.stripeCustomerId, savedUser.stripeCustomerId]);
});

test("@spec:AC-019 voltar à página de sucesso não libera o acesso sozinho", async () => {
  const plan = await createPlan();
  const { user, cookie } = await createUserAndLogin(app);
  await request(app).post("/payments/checkout-session").set("Cookie", cookie).send({ planId: plan.id });

  const response = await request(app).get("/checkout/success?session_id=cs_test_fake_1").set("Cookie", cookie);

  assert.equal(response.status, 200);
  assert.equal(response.body.message, "Pagamento em processamento. O acesso é liberado quando o Stripe confirmar.");
  assert.equal(await userHasAccess(user.id), false); // sem webhook, continua sem acesso
  assert.equal(await prisma.subscription.count(), 0);
});

test("a página de cancelamento só mostra uma mensagem", async () => {
  const response = await request(app).get("/checkout/cancel");

  assert.equal(response.status, 200);
  assert.equal(response.body.message, "Pagamento cancelado.");
});

test("se o Stripe falhar, o cliente recebe 502", async () => {
  const plan = await createPlan();
  const { cookie } = await createUserAndLogin(app);
  paymentGateway.createCheckoutSession = async () => {
    throw new Error("Stripe fora do ar");
  };

  const response = await request(app).post("/payments/checkout-session").set("Cookie", cookie).send({ planId: plan.id });

  assert.equal(response.status, 502);
  assert.equal(response.body.message, "Não foi possível iniciar o pagamento");
});
