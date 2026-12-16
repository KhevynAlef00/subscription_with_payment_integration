import type { SubscriptionsRepository, SubscriptionWithPlan } from "../repositories/subscriptions.repository.js";
import type { SubscriptionStatus } from "../shared/payments/payment-gateway.js";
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

// Service de assinaturas (o "S" do CMSR). É o ÚNICO lugar que responde
// "este cliente tem acesso?" (TDD-003 §5.7): o checkout e o download
// perguntam aqui, em vez de cada um ter a sua própria regra.
export class SubscriptionsService {
  constructor(private readonly subscriptionsRepository: SubscriptionsRepository) {}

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

  // A assinatura "atual" do cliente (TDD-003 §5.3). Um cliente pode ter
  // várias ao longo do tempo (assinou, cancelou, assinou de novo):
  // vale a mais recente que dá acesso; se nenhuma dá, a mais recente.
  private async findCurrentSubscription(userId: string): Promise<SubscriptionWithPlan | null> {
    const subscriptions = await this.subscriptionsRepository.findByUserId(userId); // mais recente primeiro

    return subscriptions.find((subscription) => hasAccess(subscription)) ?? subscriptions[0] ?? null;
  }
}
