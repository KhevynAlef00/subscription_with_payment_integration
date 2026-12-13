import { createHash, randomBytes } from "node:crypto";
import type { Role } from "../../generated/prisma/client.js";
import type { SessionsRepository } from "./session.repository.js";

// Regras das sessões de login (TDD-002 §5.4).
// O navegador guarda o token no cookie; o banco guarda só o hash SHA-256 dele.
// Assim, quem conseguir ler o banco não consegue usar as sessões.

export const SESSION_DURATION_IN_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias, sem renovação

// Quem está logado: é isso que o requireAuth coloca em req.user.
export type LoggedUser = {
  id: string;
  role: Role;
};

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export class SessionService {
  constructor(private readonly sessionsRepository: SessionsRepository) {}

  // Cria a sessão e devolve o token que vai no cookie.
  async createSession(userId: string) {
    const token = randomBytes(32).toString("base64url"); // 256 bits aleatórios
    const expiresAt = new Date(Date.now() + SESSION_DURATION_IN_MS);

    await this.sessionsRepository.create({ tokenHash: hashSessionToken(token), userId, expiresAt });

    return { token, expiresAt };
  }

  // Devolve o dono da sessão, ou null se o token não existir ou estiver vencido.
  async findValidSession(token: string): Promise<LoggedUser | null> {
    const session = await this.sessionsRepository.findByTokenHash(hashSessionToken(token));

    if (!session || session.expiresAt <= new Date()) {
      return null;
    }

    return { id: session.user.id, role: session.user.role };
  }

  async deleteSession(token: string) {
    await this.sessionsRepository.deleteByTokenHash(hashSessionToken(token));
  }
}
