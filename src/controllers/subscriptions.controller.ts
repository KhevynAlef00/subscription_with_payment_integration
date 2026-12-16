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

  // POST /subscriptions/me/cancel: 202 = "pedido aceito, o efeito vem depois"
  // (quando o webhook do Stripe chegar).
  cancelMySubscription = async (req: Request, res: Response) => {
    const result = await this.subscriptionsService.cancelMySubscription(getLoggedUser(req).id);

    res.status(202).json(result);
  };
}
