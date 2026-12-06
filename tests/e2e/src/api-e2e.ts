import { criarServicoIa } from "@radar/ai";
import { criarModelosFalsos } from "@radar/ai/testing";
import { buildApp } from "@radar/api/app";
import { criarClienteDb } from "@radar/db";
import { criarFilaIndexacao, opcoesRedis } from "@radar/filas";
import { PORTA_API, REDIS_URL_E2E, urlBancoE2e } from "./config.js";

/** Resposta fixa do modelo falso, em pedaços (para o streaming ter o que mostrar) e citando a página 1. */
export const PEDACOS_RESPOSTA = ["O prazo de entrega é ", "de 10 dias corridos ", "[p. 1]."];

/**
 * Boot da API só para o E2E: o mesmo `buildApp` de produção, com os modelos falsos no lugar do provedor.
 * O `server.ts` de produção não muda e este arquivo fica fora do build da API. Nenhuma rede, nenhuma chave.
 */
const db = criarClienteDb(urlBancoE2e());
const filaIndexacao = criarFilaIndexacao(opcoesRedis(REDIS_URL_E2E));
const { modelos } = criarModelosFalsos({ pedacos: PEDACOS_RESPOSTA });

const app = buildApp({
  logger: { level: "warn" },
  db,
  arquivo: { tamanhoMaxBytes: 1_000_000, timeoutMs: 1_000 },
  perguntas: {
    ia: criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 1_000_000 }),
    filaIndexacao,
  },
  aoFechar: async () => {
    await filaIndexacao.close();
    await db.$disconnect();
  },
});

await app.listen({ port: PORTA_API, host: "127.0.0.1" });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
