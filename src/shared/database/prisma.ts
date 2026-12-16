import { PrismaPg } from "@prisma/adapter-pg";
import { type Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { env } from "../config/env.js";

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

export const prisma = new PrismaClient({ adapter });

// O cliente normal ou o de uma transação ($transaction). Os repositories que
// participam de transações aceitam os dois.
export type DatabaseClient = PrismaClient | Prisma.TransactionClient;
