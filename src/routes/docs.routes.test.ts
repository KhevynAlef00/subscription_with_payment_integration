import assert from "node:assert/strict";
import { after, test } from "node:test";
import request from "supertest";
import { createApp } from "../app.js";
import { disconnectDatabase } from "../../test/helpers/database.js";

after(async () => {
  await disconnectDatabase();
});

test("GET /docs/openapi.json devolve o documento OpenAPI, sem precisar de login", async () => {
  const response = await request(createApp()).get("/docs/openapi.json");

  assert.equal(response.status, 200);
  assert.equal(response.body.openapi, "3.1.0");
  assert.ok(response.body.paths["/payments/checkout-session"], "a rota de checkout está documentada");
});

test("GET /docs/ mostra a página do Swagger UI", async () => {
  const response = await request(createApp()).get("/docs/");

  assert.equal(response.status, 200);
  assert.match(response.headers["content-type"] ?? "", /text\/html/);
  assert.match(response.text, /swagger-ui/);
});
