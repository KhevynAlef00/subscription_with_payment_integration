import type {
  CreateCheckoutSessionInput,
  CreateCustomerInput,
  PaymentGateway,
  SubscriptionSnapshot,
} from "../../src/shared/payments/payment-gateway.js";

// Um Stripe de mentira, em memória, para os testes (TDD-003 §9.1).
// O teste diz como está "o Stripe" (setSubscription) e depois manda o webhook.
// Ele também anota cada chamada, para o teste conferir o que foi pedido.
export class FakePaymentGateway implements PaymentGateway {
  // O "estado no Stripe": assinaturas por ID (sub_...).
  readonly subscriptions = new Map<string, SubscriptionSnapshot>();

  // Tudo o que foi pedido ao Stripe, na ordem.
  readonly calls = {
    createCustomer: [] as { input: CreateCustomerInput; idempotencyKey: string }[],
    createCheckoutSession: [] as { input: CreateCheckoutSessionInput; idempotencyKey: string }[],
    retrieveSubscription: [] as string[],
    cancelAtPeriodEnd: [] as string[],
  };

  // Como o Stripe de verdade: a mesma chave de idempotência devolve o mesmo resultado.
  private readonly resultsByIdempotencyKey = new Map<string, unknown>();
  private shouldFailNextRetrieve = false;
  private createdCount = 0;

  setSubscription(snapshot: SubscriptionSnapshot) {
    this.subscriptions.set(snapshot.id, snapshot);
  }

  // Simula o Stripe fora do ar na próxima consulta de assinatura (AC-033).
  failNextRetrieve() {
    this.shouldFailNextRetrieve = true;
  }

  async createCustomer(input: CreateCustomerInput, idempotencyKey: string) {
    this.calls.createCustomer.push({ input, idempotencyKey });
    return this.rememberByKey(idempotencyKey, () => ({ customerId: `cus_fake_${this.nextNumber()}` }));
  }

  async createCheckoutSession(input: CreateCheckoutSessionInput, idempotencyKey: string) {
    this.calls.createCheckoutSession.push({ input, idempotencyKey });
    return this.rememberByKey(idempotencyKey, () => {
      const id = `cs_test_fake_${this.nextNumber()}`;
      return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
    });
  }

  async retrieveSubscription(subscriptionId: string) {
    this.calls.retrieveSubscription.push(subscriptionId);

    if (this.shouldFailNextRetrieve) {
      this.shouldFailNextRetrieve = false;
      throw new Error("Stripe fora do ar (simulado pelo FakePaymentGateway)");
    }

    const snapshot = this.subscriptions.get(subscriptionId);
    if (!snapshot) {
      throw new Error(`Assinatura ${subscriptionId} não existe no Stripe falso`);
    }
    return { ...snapshot };
  }

  async cancelAtPeriodEnd(subscriptionId: string) {
    this.calls.cancelAtPeriodEnd.push(subscriptionId);
    const snapshot = this.subscriptions.get(subscriptionId);
    if (snapshot) {
      // Como no Stripe: a assinatura continua active, só marca o cancelamento.
      this.subscriptions.set(subscriptionId, { ...snapshot, cancelAtPeriodEnd: true });
    }
  }

  private rememberByKey<T>(idempotencyKey: string, create: () => T): T {
    if (!this.resultsByIdempotencyKey.has(idempotencyKey)) {
      this.resultsByIdempotencyKey.set(idempotencyKey, create());
    }
    return this.resultsByIdempotencyKey.get(idempotencyKey) as T;
  }

  private nextNumber() {
    this.createdCount += 1;
    return this.createdCount;
  }
}

// Monta um retrato de assinatura com valores padrão; o teste troca só o que importa.
export function buildSubscriptionSnapshot(overrides: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot {
  return {
    id: "sub_test_1",
    customerId: "cus_test_1",
    userId: null,
    status: "active",
    priceId: "price_test_monthly",
    currentPeriodEnd: new Date("2027-01-15T00:00:00.000Z"),
    cancelAtPeriodEnd: false,
    ...overrides,
  };
}
