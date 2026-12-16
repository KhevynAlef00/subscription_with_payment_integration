import type { Request, Response } from "express";
import { getLoggedUser } from "../shared/auth/require-auth.js";
import { AppError } from "../shared/errors/app-error.js";
import type { DownloadsService } from "../services/downloads.service.js";

// Controller dos downloads (o "C" do CMSR): cuida só do HTTP.
export class DownloadsController {
  constructor(private readonly downloadsService: DownloadsService) {}

  // GET /spreadsheets: a lista das planilhas.
  listSpreadsheets = async (_req: Request, res: Response) => {
    res.status(200).json(await this.downloadsService.listSpreadsheets());
  };

  // GET /spreadsheets/:id/download: envia o arquivo .xlsx.
  downloadSpreadsheet = async (req: Request, res: Response) => {
    const file = await this.downloadsService.getSpreadsheetFile(getLoggedUser(req).id, String(req.params["id"]));

    // res.download põe o cabeçalho Content-Disposition (o navegador salva o
    // arquivo) e o Content-Type do .xlsx. A opção root impede sair da pasta.
    await new Promise<void>((resolve, reject) => {
      res.download(file.fileName, file.downloadName, { root: file.folder }, (error) => {
        if (error) {
          // Arquivo cadastrado no banco, mas ausente da pasta: para o cliente, a planilha não existe.
          const isMissingFile = "status" in error && error.status === 404;
          reject(isMissingFile ? new AppError("Planilha não encontrada", 404) : error);
        } else {
          resolve();
        }
      });
    });
  };
}
