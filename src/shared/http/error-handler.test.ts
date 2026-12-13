import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { formatValidationIssues } from "./error-handler.js";

test("erros de validação viram uma lista de { field, message }", () => {
  const schema = z.object({ address: z.object({ city: z.string("Informe a cidade") }) });
  const result = schema.safeParse({ address: {} });

  assert.equal(result.success, false);
  assert.deepEqual(formatValidationIssues(result.error!), [
    { field: "address.city", message: "Informe a cidade" },
  ]);
});
