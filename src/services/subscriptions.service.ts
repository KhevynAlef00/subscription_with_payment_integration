import type { SubscriptionsRepository } from "../repositories/subscriptions.repository.js";
import { hasAccess } from "./access-policy.js";

// Service de assinaturas (o "S" do CMSR). É o ÚNICO lugar que responde
// "este cliente tem acesso?" (TDD-003 §5.7): o checkout e, na etapa 3, o
// download perguntam aqui, em vez de cada um ter a sua própria regra.
export class SubscriptionsService {
  constructor(private readonly subscriptionsRepository: SubscriptionsRepository) {}

  async userHasAccess(userId: string): Promise<boolean> {
    const subscriptions = await this.subscriptionsRepository.findByUserId(userId);

    return subscriptions.some((subscription) => hasAccess(subscription));
  }
}
