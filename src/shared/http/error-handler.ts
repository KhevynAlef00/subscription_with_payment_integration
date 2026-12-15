import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors/app-error.js";

// Transforma os erros do Zod num formato simples para quem usa a API:
// [{ field: "email", message: "E-mail inválido" }]
export function formatValidationIssues(error: ZodError) {
  return error.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
}

// O express.json() lança este erro quando o corpo não é um JSON válido
// (ex.: vírgula sobrando). A culpa é de quem enviou, então a resposta é 400.
// Importante: o erro carrega o corpo da requisição (que pode ter a senha),
// por isso ele nunca vai para o console.error (TDD-002 §8).
function isInvalidJsonError(err: unknown) {
  return typeof err === "object" && err !== null && "type" in err && err.type === "entity.parse.failed";
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (isInvalidJsonError(err)) {
    res.status(400).json({ message: "JSON inválido" });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }

  if (err instanceof ZodError) {
    res.status(422).json({ message: "Dados inválidos", issues: formatValidationIssues(err) });
    return;
  }

  console.error(err);
  res.status(500).json({ message: "Erro interno do servidor" });
};
