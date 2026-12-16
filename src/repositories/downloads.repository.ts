import type { PrismaClient, Spreadsheet } from "../generated/prisma/client.js";

// Repository das planilhas (o "R" do CMSR): a única camada que lê a tabela spreadsheets.
export interface SpreadsheetsRepository {
  findAll(): Promise<Spreadsheet[]>;
  findById(id: string): Promise<Spreadsheet | null>;
}

export class PrismaSpreadsheetsRepository implements SpreadsheetsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findAll() {
    return this.prisma.spreadsheet.findMany({ orderBy: { name: "asc" } });
  }

  findById(id: string) {
    return this.prisma.spreadsheet.findUnique({ where: { id } });
  }
}
