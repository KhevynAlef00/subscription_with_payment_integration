import type { PlansRepository } from "../repositories/catalog.repository.js";
import type { UsersRepository } from "../repositories/users.repository.js";
import { AppError } from "../shared/errors/app-error.js";
import type { PaymentGateway } from "../shared/payments/payment-gateway.js";
import type { SubscriptionsService } from "./subscriptions.service.js";

// Janela da chave de idempotência do checkout (TDD-003 §5.4). Dentro de 10
// minutos, um duplo clique ou uma nova tentativa depois de erro de rede
// devolve a MESMA sessão de pagamento. Depois disso, um novo pedido cria
// outra sessão (uma chave fixa devolveria para sempre uma sessão já vencida).
const CHECKOUT_IDEMPOTENCY_WINDOW_IN_MS = 10 * 60 * 1000;

export type CheckoutServiceOptions = {
  appUrl: string; // endereço da API, para os links de volta do Stripe
  now?: () => Date; // relógio; os testes podem trocar
};

// Service do checkout (o "S" do CMSR): as regras para começar um pagamento
// (decisão K1 da RFC-003: a página de pagamento é a do próprio Stripe).
// Este service NUNCA libera acesso: quem libera é o webhook (TDD-003 §5.6).
export class CheckoutService {
  private readonly now: () => Date;

  constructor(
    private readonly plansRepository: PlansRepository,
    private readonly usersRepository: UsersRepository,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly paymentGateway: PaymentGateway,
    private readonly options: CheckoutServiceOptions,
  ) {
    this.now = options.now ?? (() => new Date());
  }

  async startCheckout(userId: string, planId: string): Promise<{ url: string }> {
    // 1. Só planos ativos podem ser assinados (AC-016).
    const plan = await this.plansRepository.findActiveById(planId);
    if (!plan) {
      throw new AppError("Plano não encontrado", 404);
    }

    // 2. Quem já tem acesso não paga de novo (AC-017).
    if (await this.subscriptionsService.userHasAccess(userId)) {
      throw new AppError("Você já tem uma assinatura ativa", 409);
    }

    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new AppError("Você precisa estar logado", 401);
    }

    // 3. O cliente é cadastrado no Stripe uma única vez (AC-018).
    const customerId = user.stripeCustomerId ?? (await this.createStripeCustomer(user));

    // 4. Cria a sessão de pagamento na página do Stripe (AC-015).
    const session = await this.callStripe(() =>
      this.paymentGateway.createCheckoutSession(
        {
          customerId,
          priceId: plan.stripePriceId,
          userId: user.id,
          // {CHECKOUT_SESSION_ID} é trocado pelo próprio Stripe pelo ID da sessão.
          successUrl: `${this.options.appUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${this.options.appUrl}/checkout/cancel`,
        },
        `checkout:${user.id}:${plan.id}:${this.currentIdempotencyWindow()}`,
      ),
    );

    return { url: session.url };
  }

  private async createStripeCustomer(user: { id: string; email: string; name: string }) {
    // Chave fixa por usuário: se dois pedidos chegarem juntos, o Stripe
    // devolve o MESMO cliente para os dois, em vez de criar dois.
    const { customerId } = await this.callStripe(() =>
      this.paymentGateway.createCustomer(
        { userId: user.id, email: user.email, name: user.name },
        `customer:${user.id}`,
      ),
    );

    await this.usersRepository.saveStripeCustomerId(user.id, customerId);
    return customerId;
  }

  // Número da janela de 10 minutos em que estamos (muda a cada 10 minutos).
  private currentIdempotencyWindow() {
    return Math.floor(this.now().getTime() / CHECKOUT_IDEMPOTENCY_WINDOW_IN_MS);
  }

  // Se o Stripe falhar (rede, chave errada, fora do ar), o cliente recebe 502:
  // o erro não é dele nem nosso, é do serviço de fora (TDD-003 §5.2).
  private async callStripe<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      console.error("checkout.stripe_failed:", error instanceof Error ? error.message : error);
      throw new AppError("Não foi possível iniciar o pagamento", 502);
    }
  }
}
