import { z } from "zod";

// Schemas de validação dos pagamentos (o "S" de Schemas no CMSR).
// O cliente manda só o ID do NOSSO plano. O preço no Stripe (price_...) é
// buscado no banco: ele nunca vem do cliente (TDD-003 §8).
export const checkoutSessionSchema = z.object({
  planId: z.uuid("Plano inválido"),
});

export type CheckoutSessionInput = z.infer<typeof checkoutSessionSchema>;
