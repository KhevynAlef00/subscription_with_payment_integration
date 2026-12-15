import type Stripe from "stripe";
import type { SubscriptionSnapshot, SubscriptionStatus } from "./payment-gateway.js";

// Funções puras que traduzem objetos do Stripe para o formato do sistema.
// Todo o conhecimento sobre "em que campo do Stripe fica cada dado" mora
// aqui, num lugar só, e é testado com eventos reais (test/fixtures/stripe).
// Se o Stripe mudar um campo numa versão nova da API, só este arquivo muda.

// Os tipos de evento que o sistema trata (TDD-003 §5.5). Os demais são
// gravados como IGNORED.
export const HANDLED_EVENT_TYPES = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
]);

// Os status que o sistema conhece (iguais ao enum SubscriptionStatus do schema.prisma).
const KNOWN_STATUSES: readonly SubscriptionStatus[] = [
  "incomplete",
  "incomplete_expired",
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
  "paused",
];

// Assinatura do Stripe → retrato usado pelo sistema.
// Na API 2026-11-18.endive, o preço e o fim do período ficam no ITEM da
// assinatura, e não mais na assinatura (descoberto na T-010, Q-001).
export function toSubscriptionSnapshot(subscription: Stripe.Subscription): SubscriptionSnapshot {
  const firstItem = subscription.items.data[0];

  if (!firstItem) {
    throw new Error(`A assinatura ${subscription.id} não tem itens`);
  }

  return {
    id: subscription.id,
    customerId: typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id,
    userId: subscription.metadata.userId ?? null,
    status: toKnownStatus(subscription.status, subscription.id),
    priceId: firstItem.price.id,
    currentPeriodEnd: new Date(firstItem.current_period_end * 1000), // o Stripe usa segundos
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
  };
}

// Descobre de qual assinatura um evento fala. Devolve null quando o evento
// não é de assinatura (pagamento avulso, fatura avulsa): nesse caso não há
// nada a sincronizar.
export function extractSubscriptionId(event: Stripe.Event): string | null {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.mode !== "subscription" || !session.subscription) {
        return null;
      }
      return idOf(session.subscription);
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return event.data.object.id;

    case "invoice.paid":
    case "invoice.payment_failed": {
      // Na API 2026-11-18.endive, `invoice.subscription` não existe mais:
      // o vínculo fica em `invoice.parent.subscription_details` (Q-001).
      const subscription = event.data.object.parent?.subscription_details?.subscription;
      return subscription ? idOf(subscription) : null;
    }

    default:
      return null;
  }
}

// O SDK avisa que o Stripe pode criar status novos no futuro. Um status
// desconhecido vira erro (o evento fica FAILED e aparece no log), em vez de
// ser gravado às cegas ou, pior, dar acesso por engano.
function toKnownStatus(status: string, subscriptionId: string): SubscriptionStatus {
  if (!KNOWN_STATUSES.includes(status as SubscriptionStatus)) {
    throw new Error(`A assinatura ${subscriptionId} tem um status desconhecido: ${status}`);
  }
  return status as SubscriptionStatus;
}

// O Stripe às vezes manda só o ID ("sub_...") e às vezes o objeto inteiro.
function idOf(value: string | { id: string }): string {
  return typeof value === "string" ? value : value.id;
}
