import { z } from "zod";

// Schemas de validação do módulo de usuários (o "S" de Schemas no CMSR).
// Regras do TDD-002 §5.3. Campos que não estão aqui (ex.: "role") são
// descartados automaticamente: ninguém escolhe o próprio papel no cadastro.

const nameField = z
  .string({ error: "Informe seu nome" })
  .trim()
  .min(1, "Informe seu nome")
  .max(100, "Informe seu nome");

// Primeiro tira os espaços e passa para minúsculas; depois confere o formato.
// Assim " Ana@X.com " e "ana@x.com" viram o mesmo e-mail.
const emailField = z
  .string({ error: "E-mail inválido" })
  .trim()
  .toLowerCase()
  .max(254, "E-mail inválido")
  .pipe(z.email("E-mail inválido"));

// Sem trim: espaço também faz parte da senha.
// Sem regras de composição (maiúscula, símbolo...), seguindo a NIST SP 800-63B.
const passwordField = z
  .string({ error: "A senha deve ter entre 8 e 64 caracteres" })
  .min(8, "A senha deve ter entre 8 e 64 caracteres")
  .max(64, "A senha deve ter entre 8 e 64 caracteres");

export const registerSchema = z.object({
  name: nameField,
  email: emailField,
  password: passwordField,
});

export const loginSchema = z.object({
  email: emailField,
  password: passwordField,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
