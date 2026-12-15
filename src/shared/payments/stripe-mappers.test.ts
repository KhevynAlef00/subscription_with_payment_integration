import assert from "node:assert/strict";
import { test } from "node:test";
import type Stripe from "stripe";
import { buildStripeEvent, loadStripeFixture } from "../../../test/helpers/stripe-webhook.js";
import { extractSubscriptionId, HANDLED_EVENT_TYPES, toSubscriptionSnapshot } from "./stripe-mappers.js";

// Testes com eventos REAIS do Stripe, capturados na T-010 (API 2026-11-18.endive).
// Se o Stripe mudar o formato e a gente atualizar as fixtures, estes testes
// mostram na hora o que quebrou.

const subscriptionOf = (fixtureName: string) => loadStripeFixture(fixtureName).data.object as Stripe.Subscription;

test("o retrato de uma assinatura real traz o preço e o fim do período que ficam no item", () => {
  const snapshot = toSubscriptionSnapshot(subscriptionOf("customer-subscription-created"));

  assert.deepEqual(snapshot, {
    id: "sub_1Un4FeJrp9Wko2LTJ1UfjWoU",
    customerId: "cus_VoheP8IgCJNniD",
    userId: null, // o stripe trigger não grava metadata.userId; o nosso checkout grava
    status: "active",
    priceId: "price_1Un4FdJrp9Wko2LTC582Vwdm",
    currentPeriodEnd: new Date(1800052278 * 1000),
    cancelAtPeriodEnd: false,
  });
});

test("o retrato pega o userId do metadata da assinatura", () => {
  const subscription = subscriptionOf("customer-subscription-created");
  const withUser = { ...subscription, metadata: { userId: "user-123" } };

  assert.equal(toSubscriptionSnapshot(withUser).userId, "user-123");
});

test("o retrato de uma assinatura apagada vem com status canceled", () => {
  assert.equal(toSubscriptionSnapshot(subscriptionOf("customer-subscription-deleted")).status, "canceled");
});

test("o retrato aceita o cliente como objeto inteiro, e não só como ID", () => {
  const subscription = subscriptionOf("customer-subscription-created");
  const withExpandedCustomer = { ...subscription, customer: { id: "cus_expandido" } } as unknown as Stripe.Subscription;

  assert.equal(toSubscriptionSnapshot(withExpandedCustomer).customerId, "cus_expandido");
});

test("uma assinatura sem itens é um erro, e não um retrato pela metade", () => {
  const subscription = subscriptionOf("customer-subscription-created");
  const withoutItems = { ...subscription, items: { ...subscription.items, data: [] } };

  assert.throws(() => toSubscriptionSnapshot(withoutItems), /não tem itens/);
});

test("um status que o sistema não conhece é um erro, e não é gravado às cegas", () => {
  const subscription = subscriptionOf("customer-subscription-created");
  const withNewStatus = { ...subscription, status: "status_inventado_no_futuro" } as unknown as Stripe.Subscription;

  assert.throws(() => toSubscriptionSnapshot(withNewStatus), /status desconhecido: status_inventado_no_futuro/);
});

test("eventos de assinatura apontam para a própria assinatura", () => {
  for (const name of ["customer-subscription-created", "customer-subscription-updated", "customer-subscription-deleted"]) {
    const event = loadStripeFixture(name);
    assert.equal(extractSubscriptionId(event), (event.data.object as Stripe.Subscription).id, name);
  }
});

test("invoice.paid aponta para a assinatura pelo campo parent.subscription_details", () => {
  assert.equal(extractSubscriptionId(loadStripeFixture("invoice-paid")), "sub_1Un4FeJrp9Wko2LTJ1UfjWoU");
});

test("uma fatura avulsa (sem assinatura) não aponta para nenhuma assinatura", () => {
  assert.equal(extractSubscriptionId(loadStripeFixture("invoice-payment-failed")), null);
});

test("um checkout de pagamento avulso (mode: payment) não aponta para nenhuma assinatura", () => {
  assert.equal(extractSubscriptionId(loadStripeFixture("checkout-session-completed")), null);
});

test("um checkout de assinatura (mode: subscription) aponta para a assinatura criada", () => {
  const event = loadStripeFixture("checkout-session-completed");
  const session = { ...(event.data.object as Stripe.Checkout.Session), mode: "subscription", subscription: "sub_do_checkout" };
  const subscriptionCheckout = { ...event, data: { object: session } } as unknown as Stripe.Event;

  assert.equal(extractSubscriptionId(subscriptionCheckout), "sub_do_checkout");
});

test("um tipo de evento que o sistema não trata não aponta para nenhuma assinatura", () => {
  const event = buildStripeEvent("customer.created", { id: "cus_1" }) as unknown as Stripe.Event;

  assert.equal(extractSubscriptionId(event), null);
  assert.equal(HANDLED_EVENT_TYPES.has("customer.created"), false);
});

test("o sistema trata exatamente os 6 tipos de evento do TDD-003 §5.5", () => {
  assert.deepEqual(
    [...HANDLED_EVENT_TYPES].sort(),
    [
      "checkout.session.completed",
      "customer.subscription.created",
      "customer.subscription.deleted",
      "customer.subscription.updated",
      "invoice.paid",
      "invoice.payment_failed",
    ],
  );
});
