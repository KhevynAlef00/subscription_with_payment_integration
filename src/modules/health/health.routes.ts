import { Router } from "express";
import { HealthController } from "./health.controller.js";

const controller = new HealthController();

export const healthRoutes = Router();

healthRoutes.get("/", controller.check);
