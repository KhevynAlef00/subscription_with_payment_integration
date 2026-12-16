import type { Prisma } from "../generated/prisma/client.js";
import type { StripeEventsRepository } from "../repositories/stripe-events.repository.js";
import { AppError } from "../shared/errors/app-error.js";
import { HANDLED_EVENT_TYPES } from "../shared/payments/stripe-mappers.js";
import type { StripeWebhookVerifier } from "../shared/payments/stripe-webhook-verifier.js";

// Service dos webhooks do Stripe (TDD-003 §5.5 e §5.6).
export class WebhookService {
  constructor(
    private readonly verifier: StripeWebhookVerifier,
    private readonly stripeEventsRepository: StripeEventsRepository,
  ) {}

  // Recebe um aviso do Stripe: confere a assinatura e grava na caixa de entrada.
  async receiveWebhook(rawBody: unknown, signature: string | undefined): Promise<void> {
    // 1. Confere se o aviso veio mesmo do Stripe (problema P2). Se não veio,
    //    responde 400 e NADA é gravado (AC-020).
    let event;
    try {
      event = this.verifier.constructEvent(Buffer.isBuffer(rawBody) ? rawBody : "", signature);
    } catch {
      console.warn("webhook.signature_invalid");
      throw new AppError("Assinatura do webhook inválida", 400);
    }

    // 2. Grava na caixa de entrada. Tipos que o sistema não trata ficam IGNORED (AC-021).
    const isHandled = HANDLED_EVENT_TYPES.has(event.type);
    await this.stripeEventsRepository.createIfAbsent({
      id: event.id,
      type: event.type,
      status: isHandled ? "RECEIVED" : "IGNORED",
      payload: event as unknown as Prisma.InputJsonValue,
    });

    console.info(`webhook.received id=${event.id} type=${event.type} handled=${isHandled}`);
  }
}
