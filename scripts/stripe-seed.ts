// npm run stripe:seed
//
// Cria os planos no Stripe (modo de TESTE) e grava cada um na tabela plans.
// Pode rodar quantas vezes quiser: um preço que já existe é reaproveitado,
// e não duplicado (TDD-003 §17).
//
// Como ele sabe que o preço já existe? Pelo lookup_key, um "apelido" fixo que
// damos a cada preço no Stripe. Antes de criar, o seed procura pelo apelido.
import { PrismaPlansRepository } from "../src/modules/catalog/catalog.repository.js";
import { env } from "../src/shared/config/env.js";
import { prisma } from "../src/shared/database/prisma.js";
import { createStripeClient } from "../src/shared/payments/stripe-gateway.js";

type PlanDefinition = {
  lookupKey: string;
  name: string;
  interval: "month" | "year";
  amount: number; // em centavos
};

// Valores fictícios, confirmados por Khevyn Alef em 2026-12-15 (ASM-005).
const CURRENCY = "brl";
const PLANS: PlanDefinition[] = [
  { lookupKey: "planilhas_mensal", name: "Plano mensal", interval: "month", amount: 2990 },
  { lookupKey: "planilhas_anual", name: "Plano anual", interval: "year", amount: 29900 },
];

async function seedPlans() {
  const stripe = createStripeClient(env.STRIPE_SECRET_KEY);
  const plansRepository = new PrismaPlansRepository(prisma);

  for (const definition of PLANS) {
    // 1. Procura o preço pelo apelido.
    const found = await stripe.prices.list({ lookup_keys: [definition.lookupKey], limit: 1 });
    let price = found.data[0];

    // 2. Não existe: cria o preço e, junto, o produto (product_data).
    if (!price) {
      price = await stripe.prices.create({
        lookup_key: definition.lookupKey,
        currency: CURRENCY,
        unit_amount: definition.amount,
        recurring: { interval: definition.interval },
        product_data: { name: definition.name },
      });
    }

    // 3. Grava (ou atualiza) o plano no nosso banco, ligado ao preço do Stripe.
    const plan = await plansRepository.upsertByStripePriceId({
      name: definition.name,
      stripePriceId: price.id,
      interval: definition.interval,
      amount: definition.amount,
      currency: CURRENCY,
    });

    const situation = found.data[0] ? "já existia no Stripe" : "criado no Stripe";
    console.log(`✔ ${plan.name}: ${price.id} (${situation})`);
  }
}

seedPlans()
  .catch((error: unknown) => {
    console.error("✘ O seed dos planos falhou:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
