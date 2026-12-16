import type { SubscriptionStatus } from "../shared/payments/payment-gateway.js";

// A regra de acesso (decisão A1 da RFC-003, TDD-003 §5.7), num lugar só.
// Só "active" e "trialing" dão acesso:
//   - "past_due" (pagamento atrasado) não dá acesso, sem período de graça (ASM-007);
//   - "active" com cancelamento marcado continua com acesso: o Stripe só muda
//     para "canceled" no fim do período que já foi pago.
// A regra NÃO olha a data de fim do período: quem diz se a assinatura vale é
// o status que veio do Stripe.
const STATUSES_WITH_ACCESS: ReadonlySet<SubscriptionStatus> = new Set(["active", "trialing"]);

export function hasAccess(subscription: { status: SubscriptionStatus } | null): boolean {
  return subscription !== null && STATUSES_WITH_ACCESS.has(subscription.status);
}
