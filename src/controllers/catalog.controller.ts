import type { Request, Response } from "express";
import type { CatalogService } from "../services/catalog.service.js";

// Controller do catálogo (o "C" do CMSR): cuida só do HTTP.
// Não tem schema: GET /plans não recebe dados do cliente.
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  listPlans = async (_req: Request, res: Response) => {
    const plans = await this.catalogService.listActivePlans();

    res.status(200).json(plans);
  };
}
