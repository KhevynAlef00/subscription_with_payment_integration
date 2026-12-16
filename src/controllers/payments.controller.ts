import type { Request, Response } from "express";
import { checkoutSessionSchema } from "../schemas/payments.schema.js";
import { getLoggedUser } from "../shared/auth/require-auth.js";
import type { CheckoutService } from "../services/checkout.service.js";

// Controller dos pagamentos (o "C" do CMSR): cuida só do HTTP.
export class PaymentsController {
  constructor(private readonly checkoutService: CheckoutService) {}

  // POST /payments/checkout-session: devolve o link da página de pagamento do Stripe.
  createCheckoutSession = async (req: Request, res: Response) => {
    const { planId } = checkoutSessionSchema.parse(req.body);
    const { url } = await this.checkoutService.startCheckout(getLoggedUser(req).id, planId);

    res.status(201).json({ url });
  };

  // GET /checkout/success: para onde o Stripe manda o cliente depois de pagar.
  // Só mostra uma mensagem. Esta página NÃO libera acesso: qualquer um pode
  // abrir este endereço, sem ter pago. Quem libera é o webhook (AC-019).
  checkoutSuccess = (_req: Request, res: Response) => {
    res.status(200).json({
      message: "Pagamento em processamento. O acesso é liberado quando o Stripe confirmar.",
    });
  };

  // GET /checkout/cancel: para onde o Stripe manda quem desistiu de pagar.
  checkoutCancel = (_req: Request, res: Response) => {
    res.status(200).json({ message: "Pagamento cancelado." });
  };
}
