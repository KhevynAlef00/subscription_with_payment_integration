import type { User } from "../generated/prisma/client.js";
import type { PasswordHasher } from "../shared/auth/password-hasher.js";
import type { SessionService } from "../shared/auth/session.service.js";
import { AppError } from "../shared/errors/app-error.js";
import type { UsersRepository } from "../repositories/users.repository.js";
import type { LoginInput, RegisterInput } from "../schemas/users.schema.js";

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

// Mesma mensagem para senha errada e e-mail inexistente:
// assim ninguém descobre quais e-mails têm conta (AC-008).
function invalidCredentialsError() {
  return new AppError("E-mail ou senha inválidos", 401);
}

export class UsersService {
  // Hash de uma senha qualquer, usado quando o e-mail não existe (ver loginUser).
  private fakePasswordHash: Promise<string> | null = null;

  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly sessionService: SessionService,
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

  // Confere e-mail e senha; se estiverem certos, cria uma sessão.
  async loginUser(input: LoginInput) {
    const user = await this.usersRepository.findByEmail(input.email);

    if (!user) {
      // Conferir a senha contra um hash falso leva o mesmo tempo de uma conferência real.
      // Sem isso, a resposta para e-mail inexistente seria mais rápida e revelaria o e-mail.
      await this.passwordHasher.verifyPassword(input.password, await this.getFakePasswordHash());
      throw invalidCredentialsError();
    }

    const passwordIsCorrect = await this.passwordHasher.verifyPassword(input.password, user.passwordHash);

    if (!passwordIsCorrect) {
      throw invalidCredentialsError();
    }

    const session = await this.sessionService.createSession(user.id);

    return { user: toPublicUser(user), sessionToken: session.token };
  }

  // Sair: apaga a sessão, se houver uma. Sair sem estar logado não é erro.
  async logoutUser(sessionToken: string | undefined) {
    if (sessionToken) {
      await this.sessionService.deleteSession(sessionToken);
    }
  }

  async getUserById(id: string): Promise<PublicUser> {
    const user = await this.usersRepository.findById(id);

    if (!user) {
      throw new AppError("Usuário não encontrado", 404);
    }

    return toPublicUser(user);
  }

  private getFakePasswordHash() {
    this.fakePasswordHash ??= this.passwordHasher.hashPassword("hash-falso-para-igualar-o-tempo");
    return this.fakePasswordHash;
  }
}
