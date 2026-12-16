import type { Request, Response } from "express";
import type { WebhookService } from "../services/webhook.service.js";

// Controller do webhook (o "C" do CMSR): cuida só do HTTP.
// Não tem schema Zod: quem valida o aviso é a assinatura do Stripe.
export class WebhookController {
  constructor(private readonly webhookService: WebhookService) {}

  // POST /webhooks/stripe. O req.body aqui é o corpo BRUTO (Buffer), graças ao
  // express.raw da rota: a assinatura só confere com os bytes originais.
  receiveStripeWebhook = async (req: Request, res: Response) => {
    await this.webhookService.receiveWebhook(req.body, req.header("stripe-signature"));

    res.status(200).json({ received: true });
  };
}
