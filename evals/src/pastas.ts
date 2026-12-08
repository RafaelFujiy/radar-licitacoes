import { fileURLToPath } from "node:url";

/** Pasta `evals/` (um nível acima de `src/`). */
export const PASTA_EVALS = fileURLToPath(new URL("../", import.meta.url));
export const ARQUIVO_DATASET = `${PASTA_EVALS}dataset.json`;
export const PASTA_EDITAIS = `${PASTA_EVALS}editais/`;
export const ARQUIVO_ULTIMO = `${PASTA_EVALS}resultados/ultimo.json`;
export const ARQUIVO_RELATORIO = `${PASTA_EVALS}resultados/relatorio.md`;
