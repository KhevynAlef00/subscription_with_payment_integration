import type { PrismaClient, Role } from "../../generated/prisma/client.js";

// Repository de sessões: a única parte do código que lê e grava a tabela "sessions".

export type CreateSessionData = {
  tokenHash: string;
  userId: string;
  expiresAt: Date;
};

// Sessão encontrada no banco, já com o id e o papel do dono.
export type StoredSession = {
  expiresAt: Date;
  user: { id: string; role: Role };
};

export interface SessionsRepository {
  create(data: CreateSessionData): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<StoredSession | null>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
}

export class PrismaSessionsRepository implements SessionsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(data: CreateSessionData) {
    await this.prisma.session.create({ data });
  }

  findByTokenHash(tokenHash: string) {
    return this.prisma.session.findUnique({
      where: { tokenHash },
      select: { expiresAt: true, user: { select: { id: true, role: true } } },
    });
  }

  async deleteByTokenHash(tokenHash: string) {
    // deleteMany não dá erro se a sessão já não existir: sair duas vezes é permitido.
    await this.prisma.session.deleteMany({ where: { tokenHash } });
  }
}
