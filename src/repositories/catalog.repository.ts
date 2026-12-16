import type { Plan, PrismaClient } from "../generated/prisma/client.js";

// Repository de planos (o "R" do CMSR): a única camada que lê e grava a tabela plans.
export interface PlansRepository {
  findActivePlans(): Promise<Plan[]>;
  findActiveById(id: string): Promise<Plan | null>;
  findByStripePriceId(stripePriceId: string): Promise<Plan | null>;
  upsertByStripePriceId(data: UpsertPlanData): Promise<Plan>;
}

export type UpsertPlanData = {
  name: string;
  stripePriceId: string;
  interval: string;
  amount: number;
  currency: string;
};

export class PrismaPlansRepository implements PlansRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // Do mais barato para o mais caro: a ordem em que o cliente quer ver.
  findActivePlans() {
    return this.prisma.plan.findMany({ where: { active: true }, orderBy: { amount: "asc" } });
  }

  // Usado pelo checkout: um plano desativado não pode mais ser assinado.
  findActiveById(id: string) {
    return this.prisma.plan.findFirst({ where: { id, active: true } });
  }

  // Usado pelo webhook. Procura também os desativados: quem já assinava um
  // plano que saiu de venda continua com a assinatura sincronizada.
  findByStripePriceId(stripePriceId: string) {
    return this.prisma.plan.findUnique({ where: { stripePriceId } });
  }

  // Usado pelo stripe:seed. "Upsert" = cria se não existe, atualiza se já existe.
  // Assim o seed pode rodar várias vezes sem duplicar planos.
  upsertByStripePriceId(data: UpsertPlanData) {
    return this.prisma.plan.upsert({
      where: { stripePriceId: data.stripePriceId },
      create: data,
      update: data,
    });
  }
}
