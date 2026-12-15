import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEnv } from "./env.js";

// Um conjunto de variáveis válido. Cada teste troca só a variável que quer testar.
const validValues = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://app:app@localhost:5432/qualquer_test",
  REDIS_URL: "redis://localhost:6379",
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  APP_URL: "http://localhost:3333",
};

test("@spec:AC-013 a aplicação não inicia com uma chave do Stripe que não seja de teste", () => {
  assert.throws(
    () => parseEnv({ ...validValues, STRIPE_SECRET_KEY: "sk_live_123" }),
    /STRIPE_SECRET_KEY: A chave do Stripe precisa ser de teste \(começar com sk_test_\)/,
  );
});

test("@spec:AC-013 a aplicação não inicia sem a chave do Stripe", () => {
  const { STRIPE_SECRET_KEY: _removed, ...valuesWithoutKey } = validValues;

  assert.throws(() => parseEnv(valuesWithoutKey), /STRIPE_SECRET_KEY/);
});

test("@spec:AC-013 com uma chave de teste (sk_test_...) a configuração é aceita", () => {
  const env = parseEnv(validValues);

  assert.equal(env.STRIPE_SECRET_KEY, "sk_test_fake");
  assert.equal(env.APP_URL, "http://localhost:3333");
});

test("o segredo do webhook precisa começar com whsec_", () => {
  assert.throws(
    () => parseEnv({ ...validValues, STRIPE_WEBHOOK_SECRET: "segredo-qualquer" }),
    /STRIPE_WEBHOOK_SECRET/,
  );
});
