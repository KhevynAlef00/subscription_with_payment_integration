import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import request from "supertest";
import { createApp } from "../app.js";
import { prisma } from "../shared/database/prisma.js";
import { FakePaymentGateway } from "../../test/fakes/fake-payment-gateway.js";
import { createUserAndLogin } from "../../test/helpers/auth.js";
import { cleanDatabase, disconnectDatabase } from "../../test/helpers/database.js";

// Testes das planilhas (TDD-003 §5.2). Usam um arquivo de verdade de
// assets/spreadsheets, o mesmo que o `npm run db:seed` cadastra.

const XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  await cleanDatabase();
  app = createApp({ paymentGateway: new FakePaymentGateway() });
});

after(async () => {
  await disconnectDatabase();
});

function createSpreadsheet(filePath = "planilha-treinos.xlsx") {
  return prisma.spreadsheet.create({ data: { name: "Planilha de treinos", filePath } });
}

async function giveAccessTo(userId: string) {
  const plan = await prisma.plan.create({
    data: { name: "Plano mensal", stripePriceId: "price_mensal", interval: "month", amount: 2990, currency: "brl" },
  });
  await prisma.subscription.create({
    data: {
      stripeSubscriptionId: "sub_test_1",
      userId,
      planId: plan.id,
      status: "active",
      currentPeriodEnd: new Date("2027-01-15T00:00:00.000Z"),
      cancelAtPeriodEnd: false,
      lastSyncedAt: new Date(),
    },
  });
}

// O supertest não junta sozinho um corpo binário: este parser junta os pedaços num Buffer.
function binaryParser(res: unknown, callback: (error: Error | null, body: Buffer) => void) {
  const stream = res as NodeJS.ReadableStream; // em tempo de execução, a resposta é um stream
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  stream.on("end", () => callback(null, Buffer.concat(chunks)));
}

test("@spec:AC-030 só quem tem acesso baixa a planilha", async () => {
  const spreadsheet = await createSpreadsheet();
  const subscriber = await createUserAndLogin(app, { email: "assinante@exemplo.com" });
  const nonSubscriber = await createUserAndLogin(app, { email: "sem-acesso@exemplo.com" });
  await giveAccessTo(subscriber.user.id);
  const url = `/spreadsheets/${spreadsheet.id}/download`;

  const withAccess = await request(app).get(url).set("Cookie", subscriber.cookie).buffer(true).parse(binaryParser);
  const withoutAccess = await request(app).get(url).set("Cookie", nonSubscriber.cookie);
  const visitor = await request(app).get(url);

  assert.equal(withAccess.status, 200);
  assert.equal(withAccess.headers["content-type"], XLSX_CONTENT_TYPE);
  assert.match(withAccess.headers["content-disposition"] ?? "", /^attachment; filename="?planilha-treinos\.xlsx"?$/);
  // Todo .xlsx é um arquivo zip, e todo zip começa com as letras "PK".
  assert.equal((withAccess.body as Buffer).subarray(0, 2).toString(), "PK");
  assert.equal(withoutAccess.status, 403);
  assert.equal(withoutAccess.body.message, "Você precisa de uma assinatura ativa para baixar as planilhas");
  assert.equal(visitor.status, 401);
});

test("planilha que não existe recebe 404", async () => {
  const { user, cookie } = await createUserAndLogin(app);
  await giveAccessTo(user.id);

  const response = await request(app).get("/spreadsheets/nao-existe/download").set("Cookie", cookie);

  assert.equal(response.status, 404);
  assert.equal(response.body.message, "Planilha não encontrada");
});

test("um caminho gravado com ../ não sai da pasta das planilhas", async () => {
  const spreadsheet = await createSpreadsheet("../../package.json");
  const { user, cookie } = await createUserAndLogin(app);
  await giveAccessTo(user.id);

  const response = await request(app).get(`/spreadsheets/${spreadsheet.id}/download`).set("Cookie", cookie);

  // O sistema procura "package.json" DENTRO de assets/spreadsheets, onde ele não existe.
  assert.equal(response.status, 404);
});

test("GET /spreadsheets lista as planilhas para quem está logado, e pede login para o visitante", async () => {
  const spreadsheet = await createSpreadsheet();
  const { cookie } = await createUserAndLogin(app);

  const loggedIn = await request(app).get("/spreadsheets").set("Cookie", cookie);
  const visitor = await request(app).get("/spreadsheets");

  assert.equal(loggedIn.status, 200);
  assert.deepEqual(loggedIn.body, [{ id: spreadsheet.id, name: "Planilha de treinos" }]);
  assert.equal(visitor.status, 401);
});
