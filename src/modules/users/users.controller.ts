import type { Request, Response } from "express";
import { registerSchema } from "./users.schema.js";
import type { UsersService } from "./users.service.js";

// Controller de usuários (o "C" do CMSR): cuida só do HTTP.
// 1. valida a entrada com o schema  2. chama o service  3. monta a resposta.
// Se a validação falhar, o Zod lança um erro que o error handler transforma em 422.
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  // Os métodos são arrow functions para não perder o "this" quando o Express os chama.
  register = async (req: Request, res: Response) => {
    const data = registerSchema.parse(req.body);
    const user = await this.usersService.registerUser(data);

    res.status(201).json(user);
  };
}
