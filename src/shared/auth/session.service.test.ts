import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { CreateSessionData, SessionsRepository, StoredSession } from "./session.repository.js";
import { hashSessionToken, SESSION_DURATION_IN_MS, SessionService } from "./session.service.js";

// Testes unitários do SessionService, sem banco de dados.
// Como o service recebe o repository pelo construtor, aqui usamos um repository
// falso que guarda as sessões num Map em memória.
class InMemorySessionsRepository implements SessionsRepository {
  sessions = new Map<string, CreateSessionData>();

  async create(data: CreateSessionData) {
    this.sessions.set(data.tokenHash, data);
  }

  async findByTokenHash(tokenHash: string): Promise<StoredSession | null> {
    const session = this.sessions.get(tokenHash);
    return session ? { expiresAt: session.expiresAt, user: { id: session.userId, role: "CUSTOMER" } } : null;
  }

  async deleteByTokenHash(tokenHash: string) {
    this.sessions.delete(tokenHash);
  }
}

let sessionsRepository: InMemorySessionsRepository;
let sessionService: SessionService;

beforeEach(() => {
  sessionsRepository = new InMemorySessionsRepository();
  sessionService = new SessionService(sessionsRepository);
});

test("cada sessão recebe um token aleatório diferente", async () => {
  const first = await sessionService.createSession("user-1");
  const second = await sessionService.createSession("user-1");

  assert.notEqual(first.token, second.token);
  assert.ok(first.token.length >= 43); // 32 bytes em base64url
});

test("o banco guarda o hash do token, nunca o token", async () => {
  const { token } = await sessionService.createSession("user-1");

  const [savedTokenHash] = [...sessionsRepository.sessions.keys()];

  assert.notEqual(savedTokenHash, token);
  assert.equal(savedTokenHash, hashSessionToken(token));
});

test("a sessão vence 30 dias depois do login", async () => {
  const before = Date.now();
  const { expiresAt } = await sessionService.createSession("user-1");

  const durationInMs = expiresAt.getTime() - before;

  assert.ok(Math.abs(durationInMs - SESSION_DURATION_IN_MS) < 1000);
});

test("findValidSession devolve o dono de uma sessão válida", async () => {
  const { token } = await sessionService.createSession("user-1");

  assert.deepEqual(await sessionService.findValidSession(token), { id: "user-1", role: "CUSTOMER" });
});

test("findValidSession devolve null para sessão vencida ou token desconhecido", async () => {
  await sessionsRepository.create({
    tokenHash: hashSessionToken("token-vencido"),
    userId: "user-1",
    expiresAt: new Date(Date.now() - 1000),
  });

  assert.equal(await sessionService.findValidSession("token-vencido"), null);
  assert.equal(await sessionService.findValidSession("token-que-nao-existe"), null);
});

test("deleteSession apaga a sessão", async () => {
  const { token } = await sessionService.createSession("user-1");

  await sessionService.deleteSession(token);

  assert.equal(await sessionService.findValidSession(token), null);
});
