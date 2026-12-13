import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Nos testes (NODE_ENV=test), o Prisma usa o banco de teste do .env.test.
// No resto do tempo, usa o banco de desenvolvimento do .env.
const envFile = process.env["NODE_ENV"] === "test" ? ".env.test" : ".env";
config({ path: envFile, quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
