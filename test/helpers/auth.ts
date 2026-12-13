import type { Express } from "express";
import request from "supertest";

// Cadastra um usuário, faz login e devolve o cookie de sessão pronto para usar:
//   const { cookie } = await createUserAndLogin(app);
//   await request(app).get("/users/me").set("Cookie", cookie);
// Usado pelos testes de rotas protegidas (inclusive os de pagamento, TDD-003).

const defaultPassword = "senha-do-cliente-de-teste";

type NewUser = {
  name?: string;
  email?: string;
  password?: string;
};

export async function createUserAndLogin(app: Express, newUser: NewUser = {}) {
  const userData = {
    name: newUser.name ?? "Cliente de Teste",
    email: newUser.email ?? "cliente@exemplo.com",
    password: newUser.password ?? defaultPassword,
  };

  const registerResponse = await request(app).post("/auth/register").send(userData);
  if (registerResponse.status !== 201) {
    throw new Error(`createUserAndLogin: cadastro falhou com status ${registerResponse.status}`);
  }

  const loginResponse = await request(app)
    .post("/auth/login")
    .send({ email: userData.email, password: userData.password });
  if (loginResponse.status !== 200) {
    throw new Error(`createUserAndLogin: login falhou com status ${loginResponse.status}`);
  }

  // O cabeçalho vem como "sid=abc...; Path=/; HttpOnly; ...". Para enviar de volta, basta "sid=abc...".
  const setCookieHeader = loginResponse.headers["set-cookie"]?.[0] ?? "";
  const cookie = setCookieHeader.split(";")[0] ?? "";

  return { user: registerResponse.body as { id: string; name: string; email: string }, cookie };
}
