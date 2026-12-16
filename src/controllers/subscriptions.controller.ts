import type { Request, Response } from "express";
import { getLoggedUser } from "../shared/auth/require-auth.js";
import type { SubscriptionsService } from "../services/subscriptions.service.js";

// Controller das assinaturas (o "C" do CMSR): cuida só do HTTP.
// Não tem schema: as rotas não recebem dados. O cliente é sempre o da
// sessão, nunca um ID vindo da URL (TDD-003 §8).
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  // GET /subscriptions/me: a situação da assinatura de quem está logado.
  getMySubscription = async (req: Request, res: Response) => {
    const subscription = await this.subscriptionsService.getMySubscription(getLoggedUser(req).id);

    res.status(200).json(subscription);
  };
}
