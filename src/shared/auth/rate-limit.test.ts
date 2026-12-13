import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import request from "supertest";
import { createApp } from "../../app.js";
import { cleanDatabase, disconnectDatabase } from "../../../test/helpers/database.js";

// Aqui o limite fica LIGADO (nos outros testes ele é desligado).
// Cada teste cria um app novo, então os contadores começam do zero.

const incorrectPassword = "senha-errada-123";

beforeEach(async () => {
  await cleanDatabase();
});

after(async () => {
  await disconnectDatabase();
});

test("@spec:AC-011 a 11ª tentativa de login do mesmo IP em 15 minutos é bloqueada com 429", async () => {
  const app = createApp({ rateLimitEnabled: true });
  const loginAttempt = () =>
    request(app).post("/auth/login").send({ email: "ana@exemplo.com", password: incorrectPassword });

  for (let attempt = 1; attempt <= 10; attempt++) {
    const response = await loginAttempt();
    assert.equal(response.status, 401, `a tentativa ${attempt} deveria passar pelo limite`);
  }

  const eleventhAttempt = await loginAttempt();

  assert.equal(eleventhAttempt.status, 429);
  assert.deepEqual(eleventhAttempt.body, { message: "Muitas tentativas. Tente de novo mais tarde." });
});

test("o 6º cadastro do mesmo IP em uma hora é bloqueado com 429", async () => {
  const app = createApp({ rateLimitEnabled: true });
  const registerAttempt = (number: number) =>
    request(app)
      .post("/auth/register")
      .send({ name: "Ana", email: `ana${number}@exemplo.com`, password: incorrectPassword });

  for (let number = 1; number <= 5; number++) {
    assert.equal((await registerAttempt(number)).status, 201);
  }

  assert.equal((await registerAttempt(6)).status, 429);
});

test("com o limite desligado, várias tentativas seguidas não são bloqueadas", async () => {
  const app = createApp({ rateLimitEnabled: false });

  for (let attempt = 1; attempt <= 12; attempt++) {
    const response = await request(app)
      .post("/auth/login")
      .send({ email: "ana@exemplo.com", password: incorrectPassword });
    assert.equal(response.status, 401);
  }
});
