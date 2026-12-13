import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../src/shared/database/prisma.js";
import { cleanDatabase, disconnectDatabase } from "./helpers/database.js";

// Teste da própria infraestrutura (T-001): garante que `npm test`
// fala com o banco de teste e nunca com o banco de desenvolvimento.

after(async () => {
  await disconnectDatabase();
});

test("os testes usam o banco de teste, e não o de desenvolvimento", async () => {
  const [result] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;

  assert.equal(result?.name, "assinatura_planilhas_test");
});

test("cleanDatabase limpa o banco de teste sem erro", async () => {
  await assert.doesNotReject(cleanDatabase());
});
