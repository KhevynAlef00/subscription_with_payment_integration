import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3333),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  // Stripe (TDD-003 §5.10). Só a chave de TESTE é aceita: assim, um engano
  // na configuração nunca vira cobrança de verdade (RFC-003, Premissa 1).
  STRIPE_SECRET_KEY: z
    .string()
    .startsWith("sk_test_", "A chave do Stripe precisa ser de teste (começar com sk_test_)"),
  STRIPE_WEBHOOK_SECRET: z
    .string()
    .startsWith("whsec_", "O segredo do webhook do Stripe precisa começar com whsec_"),
  // Endereço público da API, usado nos links de volta do checkout.
  APP_URL: z.string().url(),
});

export type Env = z.infer<typeof envSchema>;

// Lê e valida as variáveis de ambiente. Se alguma estiver errada, para a
// aplicação com uma mensagem que diz qual variável e por quê.
// Recebe os valores por parâmetro para que os testes não mexam no process.env.
export function parseEnv(values: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(values);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Configuração inválida no .env:\n${problems}`);
  }

  return result.data;
}

export const env = parseEnv(process.env);
