// O "contrato" do Stripe para o resto do sistema (TDD-003 §5.1).
// Os services só conhecem esta interface, nunca o SDK do Stripe. Assim:
//   - na aplicação, quem a implementa é o StripePaymentGateway (stripe-gateway.ts);
//   - nos testes, é o FakePaymentGateway (test/fakes), que não usa a rede.

// Os mesmos status que o Stripe usa para uma assinatura (iguais ao enum do schema.prisma).
export type SubscriptionStatus =
  | "incomplete"
  | "incomplete_expired"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "paused";

// O "retrato" de uma assinatura no Stripe, só com o que o sistema usa.
export type SubscriptionSnapshot = {
  id: string; // sub_...
  customerId: string; // cus_...
  userId: string | null; // metadata.userId, gravado pelo nosso checkout
  status: SubscriptionStatus;
  priceId: string; // price_...
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
};

export type CreateCustomerInput = { userId: string; email: string; name: string };

export type CreateCheckoutSessionInput = {
  customerId: string;
  priceId: string;
  userId: string;
  successUrl: string;
  cancelUrl: string;
};

export interface PaymentGateway {
  // A chave de idempotência faz o Stripe devolver o MESMO resultado se o
  // pedido for repetido (duplo clique, nova tentativa depois de erro de rede).
  createCustomer(input: CreateCustomerInput, idempotencyKey: string): Promise<{ customerId: string }>;
  createCheckoutSession(
    input: CreateCheckoutSessionInput,
    idempotencyKey: string,
  ): Promise<{ id: string; url: string }>;
  // Busca o estado ATUAL da assinatura no Stripe (decisão O2 da RFC-003).
  retrieveSubscription(subscriptionId: string): Promise<SubscriptionSnapshot>;
  cancelAtPeriodEnd(subscriptionId: string): Promise<void>;
}
