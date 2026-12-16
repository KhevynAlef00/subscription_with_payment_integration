import type { Prisma } from "../generated/prisma/client.js";
import type { PlansRepository } from "../repositories/catalog.repository.js";
import type { StripeEventsRepository } from "../repositories/stripe-events.repository.js";
import type { RunInTransaction } from "../repositories/transaction.js";
import type { UsersRepository } from "../repositories/users.repository.js";
import { AppError } from "../shared/errors/app-error.js";
import type { PaymentGateway } from "../shared/payments/payment-gateway.js";
import { extractSubscriptionId, HANDLED_EVENT_TYPES } from "../shared/payments/stripe-mappers.js";
import type { StripeWebhookVerifier } from "../shared/payments/stripe-webhook-verifier.js";

// O resultado de processar um evento, para o log e para o reprocessamento.
export type ProcessResult = "processado" | "duplicado" | "ignorado";

// O formato de evento que os mapeadores esperam (o Stripe.Event do SDK).
// Fica assim para que só a pasta shared/payments conheça o SDK do Stripe.
type StripeEventPayload = Parameters<typeof extractSubscriptionId>[0];

export type WebhookServiceDependencies = {
  verifier: StripeWebhookVerifier;
  stripeEventsRepository: StripeEventsRepository;
  plansRepository: PlansRepository;
  usersRepository: UsersRepository;
  paymentGateway: PaymentGateway;
  runInTransaction: RunInTransaction;
};

// Service dos webhooks do Stripe (TDD-003 §5.5 e §5.6).
export class WebhookService {
  constructor(private readonly dependencies: WebhookServiceDependencies) {}

  // Recebe um aviso do Stripe: confere a assinatura, grava na caixa de entrada
  // e processa. Se o processamento falhar, o erro sobe e a resposta é 500:
  // assim o Stripe sabe que precisa reenviar o aviso.
  async receiveWebhook(rawBody: unknown, signature: string | undefined): Promise<void> {
    const { verifier, stripeEventsRepository } = this.dependencies;

    // 1. Confere se o aviso veio mesmo do Stripe (problema P2). Se não veio,
    //    responde 400 e NADA é gravado (AC-020).
    let event;
    try {
      event = verifier.constructEvent(Buffer.isBuffer(rawBody) ? rawBody : "", signature);
    } catch {
      console.warn("webhook.signature_invalid");
      throw new AppError("Assinatura do webhook inválida", 400);
    }

    // 2. Grava na caixa de entrada. Tipos que o sistema não trata ficam IGNORED (AC-021).
    const isHandled = HANDLED_EVENT_TYPES.has(event.type);
    await stripeEventsRepository.createIfAbsent({
      id: event.id,
      type: event.type,
      status: isHandled ? "RECEIVED" : "IGNORED",
      payload: event as unknown as Prisma.InputJsonValue,
    });

    if (!isHandled) {
      console.info(`webhook.ignored id=${event.id} type=${event.type}`);
      return;
    }

    // 3. Processa. Um aviso repetido também passa por aqui, e é o
    //    processStripeEvent que percebe que ele já foi processado.
    const result = await this.processStripeEvent(event.id);
    console.info(`webhook.${result} id=${event.id} type=${event.type}`);
  }

  // Aplica o efeito de um evento já gravado (TDD-003 §5.6). Recebe só o ID e
  // lê o resto do banco: assim pode ser chamada pela rota e pelo comando de
  // reprocessamento (scripts/reprocess-events.ts).
  async processStripeEvent(eventId: string): Promise<ProcessResult> {
    const { stripeEventsRepository } = this.dependencies;

    // 1. Já foi processado (ou ignorado)? Então é um aviso repetido (AC-023).
    const storedEvent = await stripeEventsRepository.findById(eventId);
    if (!storedEvent) {
      throw new Error(`Evento ${eventId} não está na caixa de entrada`);
    }
    if (storedEvent.status === "PROCESSED" || storedEvent.status === "IGNORED") {
      return "duplicado";
    }

    // Se qualquer passo daqui para baixo falhar (Stripe fora do ar, plano
    // desconhecido, banco), a transação é desfeita e o evento fica FAILED com
    // o motivo (AC-033). O erro sobe: a rota responde 500 e o Stripe reenvia;
    // o `npm run events:reprocess` também tenta de novo.
    try {
      return await this.applyEvent(eventId, storedEvent.payload as unknown as StripeEventPayload);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await stripeEventsRepository.markFailed(eventId, message);
      console.error(`webhook.failed id=${eventId} error=${message}`);
      throw error;
    }
  }

  // Os passos 2 a 4 do TDD-003 §5.6: descobrir a assinatura, buscar o estado
  // atual no Stripe e gravar, numa transação.
  private async applyEvent(eventId: string, payload: StripeEventPayload): Promise<ProcessResult> {
    const { stripeEventsRepository, plansRepository, paymentGateway, runInTransaction } = this.dependencies;

    // 2. De qual assinatura o evento fala? Pagamento avulso ou fatura avulsa
    //    não falam de nenhuma: não há nada a sincronizar.
    const subscriptionId = extractSubscriptionId(payload);
    if (!subscriptionId) {
      await stripeEventsRepository.markIgnored(eventId);
      return "ignorado";
    }

    // 3. Busca o estado ATUAL da assinatura no Stripe (decisão O2). O conteúdo
    //    do evento nunca vira estado: ele pode estar velho. A chamada fica FORA
    //    da transação, para não deixar o banco travado esperando a rede.
    const snapshot = await paymentGateway.retrieveSubscription(subscriptionId);

    const userId = await this.findUserIdOf(snapshot);
    const plan = await plansRepository.findByStripePriceId(snapshot.priceId);
    if (!plan) {
      throw new Error(`A assinatura ${snapshot.id} usa o preço ${snapshot.priceId}, que não é de nenhum plano`);
    }

    // 4. Numa transação: marca o evento como processado E grava o retrato.
    //    Ou as duas coisas acontecem, ou nenhuma.
    return runInTransaction(async ({ stripeEvents, subscriptions }) => {
      // A trava contra duplicados ao mesmo tempo (AC-024): se outro processo
      // marcou primeiro, este não grava nada.
      const isFirst = await stripeEvents.markProcessed(eventId);
      if (!isFirst) {
        return "duplicado";
      }

      // Grava o estado como está no Stripe, sem somar nada (AC-025).
      await subscriptions.upsertByStripeSubscriptionId({
        stripeSubscriptionId: snapshot.id,
        userId,
        planId: plan.id,
        status: snapshot.status,
        currentPeriodEnd: snapshot.currentPeriodEnd,
        cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
        lastSyncedAt: new Date(),
      });
      return "processado";
    });
  }

  // De quem é a assinatura? (AC-027)
  // 1º: o userId que o NOSSO checkout grava nos metadados da assinatura. Ele
  //     vem junto com a assinatura, então funciona mesmo que o aviso da
  //     assinatura chegue antes do checkout.session.completed.
  // 2º: o cliente do Stripe (cus_...) que o checkout gravou no usuário.
  private async findUserIdOf(snapshot: { id: string; userId: string | null; customerId: string }) {
    if (snapshot.userId) {
      return snapshot.userId;
    }

    const user = await this.dependencies.usersRepository.findByStripeCustomerId(snapshot.customerId);
    if (!user) {
      throw new Error(`A assinatura ${snapshot.id} não tem usuário`);
    }
    return user.id;
  }
}
