import type { Plan, Subscription, SubscriptionStatus } from "../generated/prisma/client.js";
import type { DatabaseClient } from "../shared/database/prisma.js";

// Repository de assinaturas (o "R" do CMSR): a única camada que lê e grava a tabela subscriptions.
export interface SubscriptionsRepository {
  // As assinaturas do cliente, cada uma com o seu plano, da mais recente para a mais antiga.
  findByUserId(userId: string): Promise<SubscriptionWithPlan[]>;
  // Grava o retrato da assinatura: cria se não existe, sobrescreve se existe.
  upsertByStripeSubscriptionId(data: SubscriptionData): Promise<Subscription>;
}

export type SubscriptionWithPlan = Subscription & { plan: Plan };

export type SubscriptionData = {
  stripeSubscriptionId: string;
  userId: string;
  planId: string;
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  lastSyncedAt: Date;
};

export class PrismaSubscriptionsRepository implements SubscriptionsRepository {
  constructor(private readonly prisma: DatabaseClient) {}

  // A mais recente primeiro. Um cliente pode ter várias ao longo do tempo
  // (ex.: assinou, cancelou e assinou de novo).
  findByUserId(userId: string) {
    return this.prisma.subscription.findMany({
      where: { userId },
      include: { plan: true },
      orderBy: { createdAt: "desc" },
    });
  }

  // Grava o ESTADO, nunca soma nada (decisão I2 da RFC-003). Gravar duas
  // vezes o mesmo retrato dá o mesmo resultado que gravar uma vez.
  upsertByStripeSubscriptionId(data: SubscriptionData) {
    return this.prisma.subscription.upsert({
      where: { stripeSubscriptionId: data.stripeSubscriptionId },
      create: data,
      update: data,
    });
  }
}
