import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/database/prisma.js";
import { cleanDatabase, disconnectDatabase } from "../../../test/helpers/database.js";

beforeEach(async () => {
  await cleanDatabase();
});

after(async () => {
  await disconnectDatabase();
});

test("@spec:AC-014 a lista de planos mostra só os ativos, sem precisar de login", async () => {
  await prisma.plan.createMany({
    data: [
      { name: "Plano anual", stripePriceId: "price_anual", interval: "year", amount: 29900, currency: "brl" },
      { name: "Plano mensal", stripePriceId: "price_mensal", interval: "month", amount: 2990, currency: "brl" },
      {
        name: "Plano antigo",
        stripePriceId: "price_antigo",
        interval: "month",
        amount: 1990,
        currency: "brl",
        active: false,
      },
    ],
  });

  const response = await request(createApp()).get("/plans");

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.map((plan: { name: string }) => plan.name),
    ["Plano mensal", "Plano anual"], // do mais barato para o mais caro; o desativado não aparece
  );
  assert.deepEqual(Object.keys(response.body[0]).sort(), ["amount", "currency", "id", "interval", "name"]);
  assert.deepEqual(
    { interval: response.body[0].interval, amount: response.body[0].amount, currency: response.body[0].currency },
    { interval: "month", amount: 2990, currency: "brl" },
  );
});

test("sem planos cadastrados, a lista vem vazia", async () => {
  const response = await request(createApp()).get("/plans");

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, []);
});
