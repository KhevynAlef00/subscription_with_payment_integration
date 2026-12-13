import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";

// Limites de tentativas por IP, contra força bruta (TDD-002 §8).
// Os contadores ficam na memória do processo: zeram quando a API reinicia
// e não funcionam com várias instâncias (limitação declarada no README).

const FIFTEEN_MINUTES_IN_MS = 15 * 60 * 1000;
const ONE_HOUR_IN_MS = 60 * 60 * 1000;

const tooManyAttemptsMessage = { message: "Muitas tentativas. Tente de novo mais tarde." };

// Middleware que não faz nada: usado quando os limites estão desligados.
const noLimit: RequestHandler = (_req, _res, next) => next();

// Cria os limites de login e de cadastro.
// Nos testes eles ficam desligados (enabled: false), menos no teste do próprio limite.
export function createRateLimits({ enabled }: { enabled: boolean }) {
  if (!enabled) {
    return { loginRateLimit: noLimit, registerRateLimit: noLimit };
  }

  const loginRateLimit = rateLimit({
    windowMs: FIFTEEN_MINUTES_IN_MS,
    limit: 10, // 10 tentativas de login por IP a cada 15 minutos
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: tooManyAttemptsMessage,
  });

  const registerRateLimit = rateLimit({
    windowMs: ONE_HOUR_IN_MS,
    limit: 5, // 5 cadastros por IP a cada hora
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: tooManyAttemptsMessage,
  });

  return { loginRateLimit, registerRateLimit };
}

export type RateLimits = ReturnType<typeof createRateLimits>;
