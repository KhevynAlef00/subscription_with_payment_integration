import { prisma } from "../../src/shared/database/prisma.js";

// Trava de segurança: estas funções apagam dados, então só podem rodar
// num banco cujo nome termina em "_test" (ver .env.test).
async function ensureTestDatabase() {
  const [result] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  const databaseName = result?.name ?? "";

  if (!databaseName.endsWith("_test")) {
    throw new Error(
      `cleanDatabase recusou rodar no banco "${databaseName}": use o banco de teste (npm test carrega o .env.test).`,
    );
  }
}

// Apaga os dados de todas as tabelas (menos o histórico de migrations do Prisma).
// Use no beforeEach de cada arquivo de teste para que um teste não interfira no outro.
export async function cleanDatabase() {
  await ensureTestDatabase();

  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;

  if (tables.length === 0) {
    return;
  }

  const tableNames = tables.map((table) => `"public"."${table.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tableNames} RESTART IDENTITY CASCADE`);
}

// Fecha a conexão com o banco. Use no after() de cada arquivo de teste:
// sem isso, a conexão aberta impede o processo do teste de terminar.
export async function disconnectDatabase() {
  await prisma.$disconnect();
}
