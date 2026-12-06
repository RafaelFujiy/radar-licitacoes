import { criarModeloChat, criarModeloEmbedding, criarServicoIa, loadIaConfig } from "@radar/ai";
import { criarClienteDb } from "@radar/db";
import { criarFilaIndexacao, opcoesRedis } from "@radar/filas";
import { ConfigError } from "@radar/shared";
import { buildApp } from "./app.js";
import { loadApiConfig, type ApiConfig } from "./config.js";
import { criarVerificacoes } from "./readiness.js";

let config: ApiConfig;
let iaConfig: ReturnType<typeof loadIaConfig>;
let modelos: Parameters<typeof criarServicoIa>[0]["modelos"];
try {
  config = loadApiConfig();
  iaConfig = loadIaConfig();
  // As duas chaves são conferidas aqui, no boot: sem elas a rota de perguntas não teria como responder.
  modelos = { chat: criarModeloChat(iaConfig), embedding: criarModeloEmbedding(iaConfig) };
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const { checks, fechar } = criarVerificacoes(config);
const db = criarClienteDb(config.DATABASE_URL);
const filaIndexacao = criarFilaIndexacao(opcoesRedis(config.REDIS_URL));
const app = buildApp({
  logger: { level: config.LOG_LEVEL },
  checks,
  db,
  arquivo: { tamanhoMaxBytes: config.DOCUMENTOS_TAMANHO_MAX_BYTES, timeoutMs: config.DOCUMENTOS_TIMEOUT_MS },
  perguntas: {
    ia: criarServicoIa({
      db,
      modelos,
      tetoDiarioMicrodolares: iaConfig.IA_TETO_DIARIO_MICRODOLARES,
      log: (nivel, msg, extra) => app.log[nivel](extra ?? {}, msg),
    }),
    filaIndexacao,
  },
  aoFechar: async () => {
    await filaIndexacao.close();
    await fechar();
    await db.$disconnect();
  },
});

try {
  await app.listen({ port: config.API_PORT, host: "127.0.0.1" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
