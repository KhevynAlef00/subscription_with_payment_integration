import type { Request, RequestHandler } from "express";
import { AppError } from "../errors/app-error.js";
import { SESSION_COOKIE_NAME } from "./session-cookie.js";
import type { LoggedUser, SessionService } from "./session.service.js";

// Ensina o TypeScript que req.user existe depois do requireAuth.
declare global {
  namespace Express {
    interface Request {
      user?: LoggedUser;
    }
  }
}

function notLoggedInError() {
  return new AppError("Você precisa estar logado", 401);
}

// Cria o middleware requireAuth, que bloqueia quem não está logado:
// 1. lê o cookie "sid"  2. procura uma sessão válida  3. coloca o dono em req.user.
// Sem cookie, com cookie inventado ou com sessão vencida → 401.
export function createRequireAuth(sessionService: SessionService): RequestHandler {
  return async function requireAuth(req, _res, next) {
    const token: unknown = req.cookies?.[SESSION_COOKIE_NAME];
    const loggedUser = typeof token === "string" ? await sessionService.findValidSession(token) : null;

    if (!loggedUser) {
      throw notLoggedInError();
    }

    req.user = loggedUser;
    next();
  };
}

// Para usar nos controllers de rotas protegidas: devolve quem está logado.
export function getLoggedUser(req: Request): LoggedUser {
  if (!req.user) {
    throw notLoggedInError();
  }
  return req.user;
}
