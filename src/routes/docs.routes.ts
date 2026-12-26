import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { parse } from "yaml";

// Caminho do docs/openapi.yaml, calculado a partir DESTE arquivo (src/routes
// ou dist/routes), como o SPREADSHEETS_FOLDER: funciona no dev, no start e nos testes.
export const OPENAPI_FILE = fileURLToPath(new URL("../../docs/openapi.yaml", import.meta.url));

// Rotas públicas da documentação da API:
//   GET /docs           → página do Swagger UI (ver e testar as rotas no navegador)
//   GET /docs/openapi.json → o mesmo documento em JSON, para o Postman ou outras ferramentas
// O arquivo é lido uma vez só, quando a aplicação sobe.
export function createDocsRoutes() {
  const openApiDocument = parse(readFileSync(OPENAPI_FILE, "utf8")) as swaggerUi.JsonObject;
  const router = Router();

  router.get("/openapi.json", (_req, res) => {
    res.json(openApiDocument);
  });

  // withCredentials: o "Try it out" envia o cookie sid, então dá para testar as rotas protegidas
  // depois de fazer o login pela própria página.
  router.use("/", swaggerUi.serve, swaggerUi.setup(openApiDocument, { swaggerOptions: { withCredentials: true } }));

  return router;
}
