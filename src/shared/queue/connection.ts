import { Redis } from "ioredis";
import { env } from "../config/env.js";

// Conexão compartilhada pelas filas BullMQ (produtores na API, consumidores em src/workers).
// BullMQ exige maxRetriesPerRequest: null nos workers.
export function createRedisConnection() {
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
}
