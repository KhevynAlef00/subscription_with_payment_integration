import express from "express";
import { healthRoutes } from "./modules/health/health.routes.js";
import { errorHandler } from "./shared/http/error-handler.js";

export const app = express();

app.use(express.json());

// Registre aqui as rotas de cada módulo (users, catalog, subscriptions, payments, downloads).
app.use("/health", healthRoutes);

app.use(errorHandler);
