import type { CookieOptions } from "express";
import { env } from "../config/env.js";
import { SESSION_DURATION_IN_MS } from "./session.service.js";

// Nome e opções do cookie de sessão, usados no login, no logout e no requireAuth.
export const SESSION_COOKIE_NAME = "sid";

export const sessionCookieOptions: CookieOptions = {
  httpOnly: true, // o JavaScript da página não consegue ler o cookie
  sameSite: "lax", // o navegador não envia o cookie em POST vindo de outro site
  secure: env.NODE_ENV === "production", // em produção, só por HTTPS
  path: "/",
};

// Opções para criar o cookie no login: as mesmas, mais o tempo de vida.
export const sessionCookieOptionsWithMaxAge: CookieOptions = {
  ...sessionCookieOptions,
  maxAge: SESSION_DURATION_IN_MS,
};
