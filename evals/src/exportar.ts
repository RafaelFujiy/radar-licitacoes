import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { criarClienteDb } from "@radar/db";
import { ConfigError } from "@radar/shared";
import { exigirBancoLocal } from "./banco-local.js";
import { loadExportarConfig } from "./config.js";
import { EditalExportadoSchema, type EditalExportado } from "./edital.js";
import { PASTA_EDITAIS } from "./pastas.js";

/**
 * `pnpm --filter @radar/evals exportar -- <editalId> ...`: grava `evals/editais/<editalId>.json` com o órgão,
 * o objeto e o texto já extraído das páginas de cada documento do edital. Nunca o PDF.
 */
async function main(): Promise<number> {
  const { positionals } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== "--"),
    allowPositionals: true,
    strict: true,
  });
  if (positionals.length === 0) {
    console.error("Informe os editais: pnpm --filter @radar/evals exportar -- <editalId> [<editalId> ...]");
    return 2;
  }
  const { DATABASE_URL } = loadExportarConfig();
  exigirBancoLocal(DATABASE_URL);
  const db = criarClienteDb(DATABASE_URL);
  try {
    await mkdir(PASTA_EDITAIS, { recursive: true });
    let falhas = 0;
    for (const id of positionals) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) {
        console.error(`"${id}" não é um id de edital (uuid).`);
        falhas += 1;
        continue;
      }
      const edital = await db.edital.findUnique({
        where: { id },
        select: {
          id: true,
          orgao: true,
          objeto: true,
          documentos: {
            where: { paginas: { some: {} } },
            orderBy: { criadoEm: "asc" },
            select: { nome: true, paginas: { orderBy: { numero: "asc" }, select: { numero: true, texto: true } } },
          },
        },
      });
      if (!edital) {
        console.error(`Edital ${id} não encontrado no banco local.`);
        falhas += 1;
        continue;
      }
      const exportado: EditalExportado = EditalExportadoSchema.parse(edital);
      const arquivo = `${PASTA_EDITAIS}${id}.json`;
      await writeFile(arquivo, `${JSON.stringify(exportado, null, 2)}\n`);
      const paginas = exportado.documentos.reduce((n, d) => n + d.paginas.length, 0);
      console.info(
        `${id}: ${exportado.documentos.length} documento(s), ${paginas} página(s) → evals/editais/${id}.json`,
      );
    }
    return falhas === 0 ? 0 : 1;
  } finally {
    await db.$disconnect();
  }
}

main().then(
  (codigo) => process.exit(codigo),
  (erro: unknown) => {
    console.error(erro instanceof ConfigError || erro instanceof Error ? erro.message : String(erro));
    process.exit(2);
  },
);
