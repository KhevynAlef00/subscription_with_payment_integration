import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { createApp } from "../../app.js";
import { hashSessionToken } from "../../shared/auth/session.service.js";
import { prisma } from "../../shared/database/prisma.js";
import { createUserAndLogin } from "../../../test/helpers/auth.js";
import { cleanDatabase, disconnectDatabase } from "../../../test/helpers/database.js";

// Testes de integração: requisições HTTP de verdade contra o app e o banco de teste.

const app = createApp();
const validPassword = "senhaforte123";
const incorrectPassword = "senha-errada-123";

const validRegisterData = {
  name: "Ana Souza",
  email: "ana@exemplo.com",
  password: validPassword,
};

beforeEach(async () => {
  await cleanDatabase();
});

after(async () => {
  await disconnectDatabase();
});

describe("POST /auth/register", () => {
  test("@spec:AC-001 cadastro com dados válidos cria a conta e não expõe a senha", async () => {
    const response = await request(app).post("/auth/register").send(validRegisterData);

    assert.equal(response.status, 201);
    assert.deepEqual(Object.keys(response.body).sort(), ["email", "id", "name"]);
    assert.equal(response.body.email, "ana@exemplo.com");
    assert.equal(response.body.name, "Ana Souza");
  });

  test("@spec:AC-002 e-mail sem formato válido responde 422 com aviso no campo email", async () => {
    const response = await request(app)
      .post("/auth/register")
      .send({ ...validRegisterData, email: "ana.exemplo.com" });

    assert.equal(response.status, 422);
    assert.deepEqual(response.body.issues, [{ field: "email", message: "E-mail inválido" }]);
  });

  test("@spec:AC-003 senha curta responde 422 com aviso no campo password", async () => {
    const response = await request(app)
      .post("/auth/register")
      .send({ ...validRegisterData, password: "1234567" });

    assert.equal(response.status, 422);
    assert.deepEqual(response.body.issues, [
      { field: "password", message: "A senha deve ter entre 8 e 64 caracteres" },
    ]);
  });

  test("@spec:AC-004 e-mail com espaços e maiúsculas é tratado como o mesmo e-mail", async () => {
    const first = await request(app)
      .post("/auth/register")
      .send({ ...validRegisterData, email: " Ana@Exemplo.com " });
    const second = await request(app).post("/auth/register").send(validRegisterData);

    assert.equal(first.status, 201);
    assert.equal(first.body.email, "ana@exemplo.com");
    assert.equal(second.status, 409);
  });

  test("@spec:AC-005 e-mail já cadastrado responde 409", async () => {
    await request(app).post("/auth/register").send(validRegisterData);

    const response = await request(app).post("/auth/register").send(validRegisterData);

    assert.equal(response.status, 409);
    assert.equal(response.body.message, "E-mail já cadastrado");
  });

  test("@spec:AC-006 o banco guarda um hash Argon2id, nunca a senha", async () => {
    await request(app).post("/auth/register").send(validRegisterData);

    const savedUser = await prisma.user.findUniqueOrThrow({ where: { email: "ana@exemplo.com" } });

    assert.ok(savedUser.passwordHash.startsWith("$argon2id$"));
    assert.notEqual(savedUser.passwordHash, validPassword);
  });

  test("@spec:AC-012 o campo role enviado no cadastro é ignorado (sempre CUSTOMER)", async () => {
    const response = await request(app)
      .post("/auth/register")
      .send({ ...validRegisterData, role: "ADMIN" });

    const savedUser = await prisma.user.findUniqueOrThrow({ where: { id: response.body.id } });

    assert.equal(response.status, 201);
    assert.equal(savedUser.role, "CUSTOMER");
  });

  test("corpo que não é JSON é recusado com 422", async () => {
    const response = await request(app)
      .post("/auth/register")
      .type("form")
      .send("name=Ana&email=ana@exemplo.com");

    assert.equal(response.status, 422);
  });
});

describe("POST /auth/login", () => {
  beforeEach(async () => {
    await request(app).post("/auth/register").send(validRegisterData);
  });

  test("@spec:AC-007 login correto responde 200 e envia o cookie de sessão HttpOnly", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ email: "ana@exemplo.com", password: validPassword });

    const sessionCookie = response.headers["set-cookie"]?.[0] ?? "";

    assert.equal(response.status, 200);
    assert.equal(response.body.email, "ana@exemplo.com");
    assert.match(sessionCookie, /^sid=[\w-]{43,};/);
    assert.match(sessionCookie, /HttpOnly/);
    assert.match(sessionCookie, /SameSite=Lax/);
  });

  test("@spec:AC-008 senha errada e e-mail inexistente recebem a mesma resposta 401", async () => {
    const wrongPassword = await request(app)
      .post("/auth/login")
      .send({ email: "ana@exemplo.com", password: incorrectPassword });
    const unknownEmail = await request(app)
      .post("/auth/login")
      .send({ email: "ninguem@exemplo.com", password: validPassword });

    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.deepEqual(wrongPassword.body, unknownEmail.body);
    assert.deepEqual(wrongPassword.body, { message: "E-mail ou senha inválidos" });
    assert.equal(wrongPassword.headers["set-cookie"], undefined);
  });

  test("login com e-mail em maiúsculas encontra a mesma conta", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ email: " ANA@exemplo.com ", password: validPassword });

    assert.equal(response.status, 200);
  });

  test("JSON malformado responde 400 e não imprime o corpo (com a senha) no terminal", async (t) => {
    const consoleError = t.mock.method(console, "error", () => {});

    const response = await request(app)
      .post("/auth/login")
      .set("Content-Type", "application/json")
      .send(`{"email":"ana@exemplo.com","password":"${validPassword}",`); // vírgula sobrando

    assert.equal(response.status, 400);
    assert.deepEqual(response.body, { message: "JSON inválido" });
    assert.equal(consoleError.mock.callCount(), 0);
  });
});

describe("GET /users/me", () => {
  test("com sessão válida, devolve os dados de quem está logado", async () => {
    const { user, cookie } = await createUserAndLogin(app);

    const response = await request(app).get("/users/me").set("Cookie", cookie);

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, user);
  });

  test("@spec:AC-009 sem cookie, com cookie inventado ou com sessão vencida, o acesso é negado com 401", async () => {
    const { user } = await createUserAndLogin(app);

    // Sessão vencida: gravada direto no banco com data de validade no passado.
    await prisma.session.create({
      data: {
        tokenHash: hashSessionToken("token-de-sessao-vencida"),
        userId: user.id,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const withoutCookie = await request(app).get("/users/me");
    const withInventedCookie = await request(app).get("/users/me").set("Cookie", "sid=cookie-inventado");
    const withExpiredSession = await request(app).get("/users/me").set("Cookie", "sid=token-de-sessao-vencida");

    assert.equal(withoutCookie.status, 401);
    assert.equal(withInventedCookie.status, 401);
    assert.equal(withExpiredSession.status, 401);
  });
});

describe("POST /auth/logout", () => {
  test("@spec:AC-010 depois do logout, o mesmo cookie não funciona mais", async () => {
    const { cookie } = await createUserAndLogin(app);

    const logoutResponse = await request(app).post("/auth/logout").set("Cookie", cookie);
    const meResponse = await request(app).get("/users/me").set("Cookie", cookie);

    assert.equal(logoutResponse.status, 204);
    assert.match(logoutResponse.headers["set-cookie"]?.[0] ?? "", /^sid=;/); // o cookie é apagado no navegador
    assert.equal(meResponse.status, 401);
  });

  test("logout sem estar logado também responde 204", async () => {
    const response = await request(app).post("/auth/logout");

    assert.equal(response.status, 204);
  });
});

describe("negar por padrão", () => {
  test("uma rota qualquer de /users sem cookie responde 401, mesmo que ela não exista", async () => {
    const response = await request(app).get("/users/rota-que-ainda-nao-existe");

    assert.equal(response.status, 401);
  });
});
