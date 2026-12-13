import argon2, { type HashOptions } from "argon2";
import { env } from "../config/env.js";

// Gera e confere o hash das senhas com Argon2id.
// A senha em texto puro nunca é salva: o banco guarda só o hash.
export interface PasswordHasher {
  hashPassword(password: string): Promise<string>;
  verifyPassword(password: string, passwordHash: string): Promise<boolean>;
}

// Nos testes, usamos um custo menor para não deixar a suíte lenta.
// O hash continua sendo Argon2id (começa com "$argon2id$").
const argon2Options: HashOptions =
  env.NODE_ENV === "test"
    ? { type: argon2.argon2id, memoryCost: 1024, timeCost: 2 }
    : { type: argon2.argon2id };

export const passwordHasher: PasswordHasher = {
  hashPassword(password) {
    return argon2.hash(password, argon2Options);
  },

  verifyPassword(password, passwordHash) {
    return argon2.verify(passwordHash, password);
  },
};
