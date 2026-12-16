import type { SubscriptionsRepository, SubscriptionWithPlan } from "../repositories/subscriptions.repository.js";
import { AppError } from "../shared/errors/app-error.js";
import type { PaymentGateway, SubscriptionStatus } from "../shared/payments/payment-gateway.js";
import { hasAccess } from "./access-policy.js";

// O que o cliente vê em GET /subscriptions/me (TDD-003 §5.2).
export type MySubscription =
  | {
      status: SubscriptionStatus;
      plan: { id: string; name: string; interval: string };
      currentPeriodEnd: Date;
      cancelAtPeriodEnd: boolean;
      hasAccess: boolean;
    }
  | { status: null; hasAccess: false };

// A data em que o acesso acaba, no formato e no fuso do Brasil (ex.: "15/01/2027").
function formatBrazilianDate(date: Date) {
  return date.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

// Service de assinaturas (o "S" do CMSR). É o ÚNICO lugar que responde
// "este cliente tem acesso?" (TDD-003 §5.7): o checkout e o download
// perguntam aqui, em vez de cada um ter a sua própria regra.
export class SubscriptionsService {
  constructor(
    private readonly subscriptionsRepository: SubscriptionsRepository,
    private readonly paymentGateway: PaymentGateway,
  ) {}

  async userHasAccess(userId: string): Promise<boolean> {
    return hasAccess(await this.findCurrentSubscription(userId));
  }

  // GET /subscriptions/me (AC-029). Quem nunca assinou vê status null.
  async getMySubscription(userId: string): Promise<MySubscription> {
    const subscription = await this.findCurrentSubscription(userId);
    if (!subscription) {
      return { status: null, hasAccess: false };
    }

    return {
      status: subscription.status,
      plan: { id: subscription.plan.id, name: subscription.plan.name, interval: subscription.plan.interval },
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      hasAccess: hasAccess(subscription),
    };
  }

  // POST /subscriptions/me/cancel (AC-031, TDD-003 §5.8).
  // Só AVISA o Stripe: "cancele no fim do período que já foi pago". O banco
  // NÃO muda aqui. Quem muda é o webhook customer.subscription.updated, como
  // em todo o resto do sistema (o Stripe é a fonte da verdade, decisão P1).
  async cancelMySubscription(userId: string): Promise<{ message: string; accessUntil: Date }> {
    const subscription = await this.findCurrentSubscription(userId);
    if (!subscription || !hasAccess(subscription)) {
      throw new AppError("Você não tem uma assinatura ativa para cancelar", 404);
    }

    try {
      await this.paymentGateway.cancelAtPeriodEnd(subscription.stripeSubscriptionId);
    } catch (error) {
      console.error("subscriptions.cancel_failed:", error instanceof Error ? error.message : error);
      throw new AppError("Não foi possível cancelar a assinatura agora. Tente de novo.", 502);
    }

    const accessUntil = subscription.currentPeriodEnd;
    return {
      message: `Cancelamento solicitado; o acesso vale até ${formatBrazilianDate(accessUntil)}.`,
      accessUntil,
    };
  }

  // A assinatura "atual" do cliente (TDD-003 §5.3). Um cliente pode ter
  // várias ao longo do tempo (assinou, cancelou, assinou de novo):
  // vale a mais recente que dá acesso; se nenhuma dá, a mais recente.
  private async findCurrentSubscription(userId: string): Promise<SubscriptionWithPlan | null> {
    const subscriptions = await this.subscriptionsRepository.findByUserId(userId); // mais recente primeiro

    return subscriptions.find((subscription) => hasAccess(subscription)) ?? subscriptions[0] ?? null;
  }
}
