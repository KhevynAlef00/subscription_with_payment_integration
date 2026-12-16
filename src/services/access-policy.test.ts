import assert from "node:assert/strict";
import { test } from "node:test";
import type { SubscriptionStatus } from "../shared/payments/payment-gateway.js";
import { hasAccess } from "./access-policy.js";

// Tabela com todos os status do Stripe e se cada um dá acesso (TDD-003 §5.7).
const expectedAccessByStatus: Record<SubscriptionStatus, boolean> = {
  active: true,
  trialing: true,
  past_due: false, // pagamento atrasado não dá acesso (ASM-007)
  canceled: false,
  unpaid: false,
  incomplete: false,
  incomplete_expired: false,
  paused: false,
};

for (const [status, expected] of Object.entries(expectedAccessByStatus)) {
  test(`assinatura com status ${status} ${expected ? "dá" : "não dá"} acesso`, () => {
    assert.equal(hasAccess({ status: status as SubscriptionStatus }), expected);
  });
}

test("quem não tem assinatura não tem acesso", () => {
  assert.equal(hasAccess(null), false);
});
