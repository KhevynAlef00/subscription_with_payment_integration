import type { PrismaClient, Subscription } from "../generated/prisma/client.js";

// Repository de assinaturas (o "R" do CMSR): a única camada que lê e grava a tabela subscriptions.
export interface SubscriptionsRepository {
  findByUserId(userId: string): Promise<Subscription[]>;
}

export class PrismaSubscriptionsRepository implements SubscriptionsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // A mais recente primeiro. Um cliente pode ter várias ao longo do tempo
  // (ex.: assinou, cancelou e assinou de novo).
  findByUserId(userId: string) {
    return this.prisma.subscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
  }
}
