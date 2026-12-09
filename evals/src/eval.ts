import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { ConfigError } from "@radar/shared";
import { loadIaConfigDoEval } from "./config.js";
import { conferirContraEditais, DatasetInvalidoError, lerDataset } from "./dataset.js";
import { EditalExportadoSchema, type EditalExportado } from "./edital.js";
import { executarEval } from "./executar.js";
import { LIMIAR_NOTA, passouNoLimiar } from "./metricas.js";
import { ARQUIVO_DATASET, ARQUIVO_RELATORIO, ARQUIVO_ULTIMO, PASTA_EDITAIS } from "./pastas.js";
import { montarRelatorio } from "./relatorio.js";
import { ResultadoEvalSchema, type ResultadoEval } from "./resultado.js";

async function lerJson(caminho: string): Promise<unknown> {
  return JSON.parse(await readFile(caminho, "utf8")) as unknown;
}

async function lerAnterior(): Promise<ResultadoEval | null> {
  try {
    return ResultadoEvalSchema.parse(await lerJson(ARQUIVO_ULTIMO));
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`evals/resultados/ultimo.json inválido: ${erro instanceof Error ? erro.message : String(erro)}`, {
      cause: erro,
    });
  }
}

/**
 * `pnpm eval [--salvar]`: roda as perguntas de `evals/dataset.json` contra o pipeline real e escreve
 * `evals/resultados/relatorio.md`. Sai com 1 se a nota ficar abaixo do limiar e com 2 se o eval nem pôde rodar
 * (dataset ainda com exemplo, edital sem exportar, chave ausente). `--salvar` atualiza o `ultimo.json`.
 */
async function main(): Promise<number> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== "--"),
    options: { salvar: { type: "boolean", default: false } },
    strict: true,
  });

  const dataset = lerDataset(await lerJson(ARQUIVO_DATASET));
  const ia = loadIaConfigDoEval();

  const editais = new Map<string, EditalExportado>();
  for (const arquivo of new Set(dataset.map((p) => p.editalArquivo))) {
    try {
      editais.set(arquivo, EditalExportadoSchema.parse(await lerJson(`${PASTA_EDITAIS}${arquivo}`)));
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code === "ENOENT") {
        throw new DatasetInvalidoError(
          `Edital evals/editais/${arquivo} não existe. Exporte com: pnpm --filter @radar/evals exportar -- <editalId>`,
        );
      }
      throw erro;
    }
  }

  conferirContraEditais(dataset, editais);

  const anterior = await lerAnterior();
  const resultado = await executarEval({ dataset, editais, ia, log: (m) => console.info(m) });

  const relatorio = montarRelatorio({ resultado, anterior, dataset, limiar: LIMIAR_NOTA });
  await mkdir(dirname(ARQUIVO_RELATORIO), { recursive: true });
  await writeFile(ARQUIVO_RELATORIO, relatorio);
  console.info(`\n${relatorio}`);
  console.info("Relatório em evals/resultados/relatorio.md");

  if (values.salvar) {
    await writeFile(ARQUIVO_ULTIMO, `${JSON.stringify(resultado, null, 2)}\n`);
    console.info("Referência atualizada: evals/resultados/ultimo.json");
  }
  return passouNoLimiar(resultado.resumo.nota) ? 0 : 1;
}

main().then(
  (codigo) => process.exit(codigo),
  (erro: unknown) => {
    const claro = erro instanceof DatasetInvalidoError || erro instanceof ConfigError;
    console.error(
      claro ? erro.message : `eval falhou: ${erro instanceof Error ? (erro.stack ?? erro.message) : String(erro)}`,
    );
    process.exit(2);
  },
);
