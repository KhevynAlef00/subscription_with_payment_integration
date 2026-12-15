import Stripe from "stripe";
import type {
  CreateCheckoutSessionInput,
  CreateCustomerInput,
  PaymentGateway,
  SubscriptionSnapshot,
} from "./payment-gateway.js";
import { toSubscriptionSnapshot } from "./stripe-mappers.js";

// Versão da API do Stripe FIXADA. Sem isso, o formato dos objetos dependeria
// da configuração da conta e poderia mudar sem aviso. É a mesma versão dos
// eventos reais em test/fixtures/stripe (TDD-003 §5.1 e §15).
export const STRIPE_API_VERSION = "2026-11-18.endive";

// Cria o cliente do SDK. Também é usado pelo scripts/stripe-seed.ts.
export function createStripeClient(secretKey: string): Stripe {
  return new Stripe(secretKey, { apiVersion: STRIPE_API_VERSION });
}

// A implementação de verdade do PaymentGateway, que fala com o Stripe pela rede.
export class StripePaymentGateway implements PaymentGateway {
  private readonly stripe: Stripe;

  constructor(secretKey: string) {
    this.stripe = createStripeClient(secretKey);
  }

  async createCustomer(input: CreateCustomerInput, idempotencyKey: string) {
    const customer = await this.stripe.customers.create(
      { email: input.email, name: input.name, metadata: { userId: input.userId } },
      { idempotencyKey },
    );
    return { customerId: customer.id };
  }

  async createCheckoutSession(input: CreateCheckoutSessionInput, idempotencyKey: string) {
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: "subscription",
        customer: input.customerId,
        line_items: [{ price: input.priceId, quantity: 1 }],
        // Liga a sessão e a ASSINATURA ao nosso usuário. O metadata na
        // assinatura permite reconhecer o usuário mesmo se um evento de
        // assinatura chegar antes do checkout.session.completed (AC-027).
        client_reference_id: input.userId,
        subscription_data: { metadata: { userId: input.userId } },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
      },
      { idempotencyKey },
    );

    if (!session.url) {
      throw new Error(`O Stripe não devolveu a URL da sessão de checkout ${session.id}`);
    }

    return { id: session.id, url: session.url };
  }

  async retrieveSubscription(subscriptionId: string): Promise<SubscriptionSnapshot> {
    const subscription = await this.stripe.subscriptions.retrieve(subscriptionId);
    return toSubscriptionSnapshot(subscription);
  }

  async cancelAtPeriodEnd(subscriptionId: string) {
    await this.stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true });
  }
}
