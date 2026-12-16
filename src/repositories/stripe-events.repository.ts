import type { Prisma, PrismaClient, StripeEvent, StripeEventStatus } from "../generated/prisma/client.js";

// Repository da "caixa de entrada" dos webhooks (tabela stripe_events, TDD-003 §5.5).
// Cada aviso do Stripe é gravado aqui com o próprio ID do evento (evt_...).
export interface StripeEventsRepository {
  // Grava o evento se ele ainda não existe. Um evento repetido não dá erro: é só ignorado.
  createIfAbsent(data: NewStripeEvent): Promise<void>;
  findById(id: string): Promise<StripeEvent | null>;
}

export type NewStripeEvent = {
  id: string; // evt_...
  type: string;
  status: StripeEventStatus;
  payload: Prisma.InputJsonValue;
};

// Aceita o cliente normal ou o de uma transação ($transaction).
export type DatabaseClient = PrismaClient | Prisma.TransactionClient;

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
}
