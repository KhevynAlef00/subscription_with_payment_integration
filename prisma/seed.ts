// npm run db:seed
//
// Cadastra as planilhas de exemplo na tabela spreadsheets (TDD-003 §17, ASM-006).
// Os arquivos ficam em assets/spreadsheets; o banco guarda só o nome e o
// caminho do arquivo.
//
// Pode rodar quantas vezes quiser: cada planilha tem um ID fixo, e o upsert
// atualiza a que já existe em vez de criar outra.
import { prisma } from "../src/shared/database/prisma.js";

const SPREADSHEETS = [
  { id: "6f1d8a52-3b7e-4c2a-9d41-2a7c5e8b1f01", name: "Planilha de alimentação", filePath: "planilha-alimentacao.xlsx" },
  { id: "6f1d8a52-3b7e-4c2a-9d41-2a7c5e8b1f02", name: "Planilha de treinos", filePath: "planilha-treinos.xlsx" },
];

async function seedSpreadsheets() {
  for (const spreadsheet of SPREADSHEETS) {
    await prisma.spreadsheet.upsert({
      where: { id: spreadsheet.id },
      create: spreadsheet,
      update: { name: spreadsheet.name, filePath: spreadsheet.filePath },
    });
    console.log(`Planilha pronta: ${spreadsheet.name} (${spreadsheet.filePath})`);
  }
}

try {
  await seedSpreadsheets();
} finally {
  await prisma.$disconnect();
}
