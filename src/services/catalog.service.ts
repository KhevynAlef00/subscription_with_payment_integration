import type { PlansRepository } from "../repositories/catalog.repository.js";

// O que o cliente vê de um plano. O stripePriceId fica de fora: o cliente
// escolhe o plano pelo nosso id, e o preço no Stripe é resolvido no servidor
// (TDD-003 §8: "o priceId nunca vem do cliente").
export type PublicPlan = {
  id: string;
  name: string;
  interval: string;
  amount: number;
  currency: string;
};

// Service do catálogo (o "S" do CMSR): regras dos planos, sem Express e sem Prisma.
export class CatalogService {
  constructor(private readonly plansRepository: PlansRepository) {}

  async listActivePlans(): Promise<PublicPlan[]> {
    const plans = await this.plansRepository.findActivePlans();

    return plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      interval: plan.interval,
      amount: plan.amount,
      currency: plan.currency,
    }));
  }
}
