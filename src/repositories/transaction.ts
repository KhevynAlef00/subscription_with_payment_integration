import type { PrismaClient } from "../generated/prisma/client.js";
import { PrismaStripeEventsRepository, type StripeEventsRepository } from "./stripe-events.repository.js";
import { PrismaSubscriptionsRepository, type SubscriptionsRepository } from "./subscriptions.repository.js";

// Os repositories que podem ser usados DENTRO de uma transação.
export type TransactionRepositories = {
  stripeEvents: StripeEventsRepository;
  subscriptions: SubscriptionsRepository;
};

// Roda um trabalho numa transação do banco: ou tudo é gravado, ou nada é.
// O service recebe esta função e não precisa conhecer o Prisma.
export type RunInTransaction = <T>(work: (repositories: TransactionRepositories) => Promise<T>) => Promise<T>;

export function createRunInTransaction(prisma: PrismaClient): RunInTransaction {
  return (work) =>
    prisma.$transaction((transaction) =>
      work({
        stripeEvents: new PrismaStripeEventsRepository(transaction),
        subscriptions: new PrismaSubscriptionsRepository(transaction),
      }),
    );
}
