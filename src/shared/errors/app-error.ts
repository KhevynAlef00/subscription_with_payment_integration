// Erro de negócio esperado: os services lançam, o error handler converte em resposta HTTP.
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
    this.name = "AppError";
  }
}
