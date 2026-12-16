import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SpreadsheetsRepository } from "../repositories/downloads.repository.js";
import { AppError } from "../shared/errors/app-error.js";
import type { SubscriptionsService } from "./subscriptions.service.js";

// Pasta dos arquivos .xlsx. O caminho é calculado a partir DESTE arquivo
// (src/services ou dist/services), e não da pasta em que o comando foi
// rodado: assim funciona no `npm run dev`, no `npm start` e nos testes.
export const SPREADSHEETS_FOLDER = fileURLToPath(new URL("../../assets/spreadsheets/", import.meta.url));

export type SpreadsheetFile = {
  folder: string; // pasta onde o arquivo está
  fileName: string; // nome do arquivo dentro da pasta
  downloadName: string; // nome com que o cliente recebe o arquivo
};

// Service dos downloads (o "S" do CMSR).
// Quem decide se o cliente pode baixar é o SubscriptionsService (TDD-003
// §5.7): este service só pergunta, não tem regra de acesso própria.
export class DownloadsService {
  constructor(
    private readonly spreadsheetsRepository: SpreadsheetsRepository,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly folder = SPREADSHEETS_FOLDER,
  ) {}

  // GET /spreadsheets: qualquer cliente logado vê o que existe (é o catálogo),
  // mas só quem tem acesso consegue baixar.
  async listSpreadsheets() {
    const spreadsheets = await this.spreadsheetsRepository.findAll();
    return spreadsheets.map((spreadsheet) => ({ id: spreadsheet.id, name: spreadsheet.name }));
  }

  // GET /spreadsheets/:id/download (AC-030).
  async getSpreadsheetFile(userId: string, spreadsheetId: string): Promise<SpreadsheetFile> {
    const spreadsheet = await this.spreadsheetsRepository.findById(spreadsheetId);
    if (!spreadsheet) {
      throw new AppError("Planilha não encontrada", 404);
    }

    if (!(await this.subscriptionsService.userHasAccess(userId))) {
      throw new AppError("Você precisa de uma assinatura ativa para baixar as planilhas", 403);
    }

    // path.basename tira qualquer pasta do caminho gravado (ex.: "../../.env"),
    // para que o download nunca saia da pasta das planilhas.
    const fileName = path.basename(spreadsheet.filePath);
    return { folder: this.folder, fileName, downloadName: fileName };
  }
}
