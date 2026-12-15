import Stripe from "stripe";

// Confere se um webhook veio mesmo do Stripe (problema P2 do PRD-000).
// O Stripe assina cada aviso com o segredo do webhook (whsec_...). Sem essa
// conferência, qualquer pessoa poderia mandar um "pagamento aprovado" falso.
//
// Fica FORA do PaymentGateway de propósito: os testes usam o gateway falso,
// mas este verificador é o de verdade, então a conferência também é testada.

// Tolerância de 5 minutos: um aviso assinado há mais tempo é recusado, para
// que alguém que copiou um aviso antigo não consiga reenviá-lo (replay).
const SIGNATURE_TOLERANCE_IN_SECONDS = 5 * 60;

export type StripeWebhookVerifier = {
  // Lança erro se a assinatura estiver ausente, inválida ou vencida.
  constructEvent(rawBody: Buffer | string, signature: string | undefined): Stripe.Event;
};

export function createStripeWebhookVerifier(webhookSecret: string): StripeWebhookVerifier {
  return {
    constructEvent(rawBody, signature) {
      if (!signature) {
        throw new Error("Cabeçalho Stripe-Signature ausente");
      }
      // Precisa do corpo BRUTO, exatamente como chegou: se o JSON for lido e
      // reescrito, os bytes mudam e a assinatura não confere mais.
      return Stripe.webhooks.constructEvent(rawBody, signature, webhookSecret, SIGNATURE_TOLERANCE_IN_SECONDS);
    },
  };
}
