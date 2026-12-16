import type { Prisma, StripeEvent, StripeEventStatus } from "../generated/prisma/client.js";
import type { DatabaseClient } from "../shared/database/prisma.js";

// Repository da "caixa de entrada" dos webhooks (tabela stripe_events, TDD-003 §5.5).
// Cada aviso do Stripe é gravado aqui com o próprio ID do evento (evt_...).
export interface StripeEventsRepository {
  // Grava o evento se ele ainda não existe. Um evento repetido não dá erro: é só ignorado.
  createIfAbsent(data: NewStripeEvent): Promise<void>;
  findById(id: string): Promise<StripeEvent | null>;
  // Marca como PROCESSED só se ainda estiver pendente (RECEIVED ou FAILED).
  // Devolve false se outro processo já marcou: é a trava contra duplicados.
  markProcessed(id: string): Promise<boolean>;
  // Marca como IGNORED um evento tratado que não fala de assinatura (ex.: pagamento avulso).
  markIgnored(id: string): Promise<void>;
  // Marca como FAILED, guardando o motivo (só se ainda estiver pendente).
  markFailed(id: string, errorMessage: string): Promise<void>;
  // Os eventos que o reprocessamento deve tentar de novo, do mais antigo para o
  // mais novo: os FAILED e os RECEIVED gravados antes de `receivedBefore`.
  findEventsToReprocess(receivedBefore: Date): Promise<StripeEvent[]>;
}

export type NewStripeEvent = {
  id: string; // evt_...
  type: string;
  status: StripeEventStatus;
  payload: Prisma.InputJsonValue;
};

export class PrismaStripeEventsRepository implements StripeEventsRepository {
  constructor(private readonly prisma: DatabaseClient) {}

  async createIfAbsent(data: NewStripeEvent) {
    // skipDuplicates: se o ID já existe (o Stripe reenviou o aviso), o banco
    // não grava de novo e também não lança erro.
    await this.prisma.stripeEvent.createMany({ data: [data], skipDuplicates: true });
  }

  findById(id: string) {
    return this.prisma.stripeEvent.findUnique({ where: { id } });
  }

  // UPDATE ... WHERE id = ? AND status IN (RECEIVED, FAILED).
  // Se dois processos tentam ao mesmo tempo, o banco trava a linha: o segundo
  // espera o primeiro terminar, encontra PROCESSED e não atualiza nada (count = 0).
  async markProcessed(id: string) {
    const { count } = await this.prisma.stripeEvent.updateMany({
      where: { id, status: { in: PENDING_STATUSES } },
      data: { status: "PROCESSED", processedAt: new Date(), attempts: { increment: 1 } },
    });
    return count === 1;
  }

  async markIgnored(id: string) {
    await this.prisma.stripeEvent.updateMany({
      where: { id, status: { in: PENDING_STATUSES } },
      data: { status: "IGNORED", processedAt: new Date(), attempts: { increment: 1 } },
    });
  }

  // Também é condicional: se outro processo já processou o evento, um erro
  // atrasado deste processo não pode "desfazer" o PROCESSED.
  async markFailed(id: string, errorMessage: string) {
    await this.prisma.stripeEvent.updateMany({
      where: { id, status: { in: PENDING_STATUSES } },
      data: { status: "FAILED", lastError: errorMessage.slice(0, MAX_ERROR_LENGTH), attempts: { increment: 1 } },
    });
  }

  findEventsToReprocess(receivedBefore: Date) {
    return this.prisma.stripeEvent.findMany({
      where: { OR: [{ status: "FAILED" }, { status: "RECEIVED", receivedAt: { lt: receivedBefore } }] },
      orderBy: { receivedAt: "asc" },
    });
  }
}

// O motivo da falha é cortado neste tamanho: é para diagnóstico, não um log completo.
const MAX_ERROR_LENGTH = 500;

// Eventos que ainda precisam ser processados.
const PENDING_STATUSES: StripeEventStatus[] = ["RECEIVED", "FAILED"];
