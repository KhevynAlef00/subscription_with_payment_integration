import type { User } from "../../generated/prisma/client.js";
import type { PasswordHasher } from "../../shared/auth/password-hasher.js";
import type { UsersRepository } from "./users.repository.js";
import type { RegisterInput } from "./users.schema.js";

// Service de usuários (o "S" de Service no CMSR): as regras de negócio.
// Não conhece Express (req/res) nem Prisma: recebe tudo pelo construtor.

// Dados do usuário que podem sair na resposta da API (nunca o hash da senha).
export type PublicUser = {
  id: string;
  name: string;
  email: string;
};

function toPublicUser(user: User): PublicUser {
  return { id: user.id, name: user.name, email: user.email };
}

export class UsersService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async registerUser(input: RegisterInput): Promise<PublicUser> {
    const passwordHash = await this.passwordHasher.hashPassword(input.password);

    // O papel não vem da requisição: o banco usa o padrão CUSTOMER.
    const user = await this.usersRepository.create({
      name: input.name,
      email: input.email,
      passwordHash,
    });

    return toPublicUser(user);
  }
}
