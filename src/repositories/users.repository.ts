import { Prisma, type PrismaClient, type User } from "../generated/prisma/client.js";
import { AppError } from "../shared/errors/app-error.js";

// Repository de usuários (o "R" do CMSR): a única camada que fala com o banco.
// O service conhece só esta interface; nos testes ela pode ser trocada por uma falsa.
export interface UsersRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  create(data: CreateUserData): Promise<User>;
  // Pagamentos (TDD-003): o ID do cliente no Stripe (cus_...).
  findByStripeCustomerId(stripeCustomerId: string): Promise<User | null>;
  saveStripeCustomerId(userId: string, stripeCustomerId: string): Promise<void>;
}

export type CreateUserData = {
  name: string;
  email: string;
  passwordHash: string;
};

// Código de erro do Prisma para "valor repetido num campo @unique".
const UNIQUE_CONSTRAINT_ERROR = "P2002";

export class PrismaUsersRepository implements UsersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async create(data: CreateUserData) {
    try {
      return await this.prisma.user.create({ data });
    } catch (error) {
      // O banco garante que o e-mail é único (índice @unique no schema.prisma).
      // Mesmo que dois cadastros cheguem ao mesmo tempo, só um passa.
      // Aqui o erro do Prisma vira um erro da aplicação, com status 409.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_CONSTRAINT_ERROR) {
        throw new AppError("E-mail já cadastrado", 409);
      }
      throw error;
    }
  }

  findByStripeCustomerId(stripeCustomerId: string) {
    return this.prisma.user.findUnique({ where: { stripeCustomerId } });
  }

  async saveStripeCustomerId(userId: string, stripeCustomerId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { stripeCustomerId } });
  }
}
