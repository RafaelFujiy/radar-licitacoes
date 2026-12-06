import { criarModeloEmbedding, criarServicoIa, loadIaConfig, type IaConfig, type ModeloEmbedding } from "@radar/ai";
import { criarClienteDb } from "@radar/db";
import { ConfigError } from "@radar/shared";
import { loadWorkerConfig, type WorkerConfig } from "./config.js";
import { criarFilas, registrarAgendamentoIngestao } from "./filas/filas.js";
import { opcoesRedis } from "./filas/redis.js";
import { criarWorkerDocumentos } from "./documentos/worker.js";
import { criarWorkerIndexacao } from "./indexacao/worker.js";
import { criarWorkerIngestao } from "./ingestao/worker.js";
import { log } from "./log.js";
import { criarPncpCliente } from "./pncp/fabrica.js";

/** Processo do worker: sobe o consumidor da fila `ingestao`, registra o agendamento e desliga limpo. */
let config: WorkerConfig;
let iaConfig: IaConfig;
let embedding: ModeloEmbedding;
try {
  config = loadWorkerConfig();
  iaConfig = loadIaConfig();
  // O worker só embeda: exige a OPENAI_API_KEY, e a do chat (Anthropic) não é necessária para subir.
  embedding = criarModeloEmbedding(iaConfig);
} catch (err) {
  if (err instanceof ConfigError) {
    log("error", err.message);
    process.exit(1);
  }
  throw err;
}

const conexao = opcoesRedis(config.REDIS_URL);
const opcoesFila = {
  cron: config.INGESTAO_CRON,
  tz: config.INGESTAO_TZ,
  tentativas: config.INGESTAO_TENTATIVAS,
  backoffMs: config.INGESTAO_BACKOFF_MS,
};
const db = criarClienteDb(config.DATABASE_URL);
const filas = criarFilas(
  conexao,
  opcoesFila,
  {
    tentativas: config.DOCUMENTOS_TENTATIVAS,
    backoffMs: config.DOCUMENTOS_BACKOFF_MS,
  },
  {
    tentativas: config.INDEXACAO_TENTATIVAS,
    backoffMs: config.INDEXACAO_BACKOFF_MS,
  },
);
const workerIngestao = criarWorkerIngestao(
  conexao,
  { db, pncp: criarPncpCliente(config), filaDocumentos: filas.documentos, log },
  config.INGESTAO_TZ,
);

const workerDocumentos = criarWorkerDocumentos(
  conexao,
  {
    db,
    download: { tamanhoMaxBytes: config.DOCUMENTOS_TAMANHO_MAX_BYTES, timeoutMs: config.DOCUMENTOS_TIMEOUT_MS },
    minCaracteresPorPagina: config.DOCUMENTOS_MIN_CARACTERES_POR_PAGINA,
    log,
  },
  { concorrencia: config.DOCUMENTOS_CONCORRENCIA },
);

const workerIndexacao = criarWorkerIndexacao(
  conexao,
  {
    db,
    ia: criarServicoIa({
      db,
      modelos: { embedding },
      tetoDiarioMicrodolares: iaConfig.IA_TETO_DIARIO_MICRODOLARES,
    }),
    chunker: {
      alvoTokens: config.INDEXACAO_CHUNK_TOKENS,
      sobreposicaoPercentual: config.INDEXACAO_SOBREPOSICAO_PERCENTUAL,
    },
    loteEmbeddings: config.INDEXACAO_LOTE_EMBEDDINGS,
    log,
  },
  { concorrencia: config.INDEXACAO_CONCORRENCIA },
);

await registrarAgendamentoIngestao(filas.ingestao, opcoesFila);
log("info", `worker pronto (ingestão "${config.INGESTAO_CRON}" ${config.INGESTAO_TZ})`);

let encerrando = false;
async function encerrar(sinal: string): Promise<void> {
  if (encerrando) return;
  encerrando = true;
  log("info", `encerrando (${sinal})`);
  try {
    // Primeiro o worker (esperam o job em andamento), depois as filas e o banco.
    await Promise.all([workerIngestao.close(), workerDocumentos.close(), workerIndexacao.close()]);
    await Promise.all([filas.ingestao.close(), filas.documentos.close(), filas.indexacao.close()]);
    await db.$disconnect();
    log("info", "worker encerrado");
    process.exit(0);
  } catch (erro) {
    log("error", `falha ao encerrar: ${erro instanceof Error ? erro.message : String(erro)}`);
    process.exit(1);
  }
}
for (const sinal of ["SIGINT", "SIGTERM"] as const) process.once(sinal, () => void encerrar(sinal));
