import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loginSchema, registerSchema } from "./users.schema.js";

// Testes unitários dos schemas: só validação, sem HTTP e sem banco.

const validPassword = "senhaforte123";

const validRegisterData = {
  name: "Ana Souza",
  email: "ana@exemplo.com",
  password: validPassword,
};

// Devolve os nomes dos campos com erro, ex.: ["email"].
function fieldsWithError(result: ReturnType<typeof registerSchema.safeParse>) {
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("registerSchema", () => {
  test("aceita dados válidos", () => {
    const result = registerSchema.safeParse(validRegisterData);

    assert.equal(result.success, true);
  });

  test("@spec:AC-002 e-mail sem formato válido é recusado com aviso no campo email", () => {
    const result = registerSchema.safeParse({ ...validRegisterData, email: "ana.exemplo.com" });

    assert.deepEqual(fieldsWithError(result), ["email"]);
  });

  test("@spec:AC-003 senha com menos de 8 caracteres é recusada com aviso no campo password", () => {
    const result = registerSchema.safeParse({ ...validRegisterData, password: "1234567" });

    assert.deepEqual(fieldsWithError(result), ["password"]);
  });

  test("senha com mais de 64 caracteres é recusada", () => {
    const result = registerSchema.safeParse({ ...validRegisterData, password: "a".repeat(65) });

    assert.deepEqual(fieldsWithError(result), ["password"]);
  });

  test("espaços na senha são mantidos (fazem parte da senha)", () => {
    const passwordWithSpaces = "  senha com espaço  ";
    const result = registerSchema.safeParse({ ...validRegisterData, password: passwordWithSpaces });

    assert.equal(result.success && result.data.password, passwordWithSpaces);
  });

  test("@spec:AC-004 e-mail é salvo sem espaços e em minúsculas", () => {
    const result = registerSchema.safeParse({ ...validRegisterData, email: " Ana@Exemplo.com " });

    assert.equal(result.success && result.data.email, "ana@exemplo.com");
  });

  test("@spec:AC-012 o campo role enviado no cadastro é descartado", () => {
    const result = registerSchema.safeParse({ ...validRegisterData, role: "ADMIN" });

    assert.equal(result.success, true);
    assert.equal(result.success && "role" in result.data, false);
  });

  test("nome vazio é recusado", () => {
    const result = registerSchema.safeParse({ ...validRegisterData, name: "   " });

    assert.deepEqual(fieldsWithError(result), ["name"]);
  });
});

describe("loginSchema", () => {
  test("usa as mesmas regras de e-mail do cadastro", () => {
    const result = loginSchema.safeParse({ email: " Ana@Exemplo.com ", password: validPassword });

    assert.equal(result.success && result.data.email, "ana@exemplo.com");
  });

  test("recusa login sem e-mail", () => {
    const result = loginSchema.safeParse({ password: validPassword });

    assert.equal(result.success, false);
  });
});
