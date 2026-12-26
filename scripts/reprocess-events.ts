// npm run events:reprocess
//
// Tenta de novo os avisos do Stripe que não terminaram (TDD-003 §5.9):
//   - os FAILED (deram erro, ex.: o Stripe estava fora do ar);
//   - os RECEIVED gravados há mais de 5 minutos (o processo caiu no meio).
//
// Por que existe? No modo de teste, o Stripe reenvia um aviso poucas vezes
// (RFC-003, Premissa 5). Se todas falharem, o aviso ficaria perdido.
//
// Pode rodar quantas vezes quiser: quem decide o efeito é o mesmo
// processStripeEvent da rota, que já ignora o que foi processado.
import { pathToFileURL } from "node:url";
import { createWebhookService } from "../src/app.js";
import { PrismaStripeEventsRepository, type StripeEventsRepository } from "../src/repositories/stripe-events.repository.js";
import type { WebhookService } from "../src/services/webhook.service.js";
import { env } from "../src/shared/config/env.js";
import { prisma } from "../src/shared/database/prisma.js";
import { StripePaymentGateway } from "../src/shared/payments/stripe-gateway.js";

// Um RECEIVED mais novo que isso pode estar sendo processado agora pela rota.
const RECEIVED_WAIT_IN_MS = 5 * 60 * 1000;

export type ReprocessDependencies = {
  stripeEventsRepository: StripeEventsRepository;
  webhookService: WebhookService;
  now?: Date;
  log?: (line: string) => void;
};

export type ReprocessSummary = { total: number; succeeded: number; failed: number };

export async function reprocessEvents(dependencies: ReprocessDependencies): Promise<ReprocessSummary> {
  const { stripeEventsRepository, webhookService, now = new Date(), log = console.log } = dependencies;

  const receivedBefore = new Date(now.getTime() - RECEIVED_WAIT_IN_MS);
  const events = await stripeEventsRepository.findEventsToReprocess(receivedBefore);
  const summary: ReprocessSummary = { total: events.length, succeeded: 0, failed: 0 };

  // Um por vez, do mais antigo para o mais novo.
  for (const event of events) {
    try {
      const result = await webhookService.processStripeEvent(event.id);
      summary.succeeded += 1;
      log(`✔ ${event.id} (${event.type}): ${result}`);
    } catch (error) {
      // Um evento que falha não impede os outros. Ele continua FAILED,
      // com o novo motivo, para a próxima rodada.
      summary.failed += 1;
      log(`✘ ${event.id} (${event.type}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  log(`Reprocessados: ${summary.total} · deram certo: ${summary.succeeded} · falharam: ${summary.failed}`);
  return summary;
}

// Só roda sozinho quando é chamado pelo terminal (npm run events:reprocess).
// Quando o teste importa este arquivo, nada acontece até ele chamar reprocessEvents.
const isRunFromTerminal = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isRunFromTerminal) {
  try {
    const summary = await reprocessEvents({
      stripeEventsRepository: new PrismaStripeEventsRepository(prisma),
      webhookService: createWebhookService(new StripePaymentGateway(env.STRIPE_SECRET_KEY)),
    });
    if (summary.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}
