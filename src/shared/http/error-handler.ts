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

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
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
