import { parseArgs } from "node:util";
import { criarModeloEmbedding, criarServicoIa, loadIaConfig } from "@radar/ai";
import { criarClienteDb } from "@radar/db";
import { ConfigError, FILA_INDEXACAO } from "@radar/shared";
import { QueueEvents } from "bullmq";
import { loadWorkerConfig } from "./config.js";
import { criarFilas } from "./filas/filas.js";
import { opcoesRedis } from "./filas/redis.js";
import { criarWorkerIndexacao } from "./indexacao/worker.js";
import { solicitarIndexacao } from "./indexacao/solicitar.js";
import { log } from "./log.js";

/**
 * `pnpm indexar --edital <id>`: indexa na hora os documentos `extraido` de um edital.
 * Enfileira (como a API fará depois) e processa com um worker próprio neste processo, esperando terminar,
 * então não precisa do `worker` rodando. Mostra o que enfileirou e o que ficou de cada documento.
 */
async function main(): Promise<number> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== "--"),
    options: { edital: { type: "string" } },
    strict: true,
  });
  if (!values.edital) {
    log("error", "Informe o edital: pnpm indexar --edital <id>");
    return 2;
  }
  const config = loadWorkerConfig();
  const iaConfig = loadIaConfig();
  const conexao = opcoesRedis(config.REDIS_URL);
  const db = criarClienteDb(config.DATABASE_URL);
  const filas = criarFilas(
    conexao,
    { cron: config.INGESTAO_CRON, tz: config.INGESTAO_TZ, tentativas: 1, backoffMs: 1000 },
    undefined,
    { tentativas: config.INDEXACAO_TENTATIVAS, backoffMs: config.INDEXACAO_BACKOFF_MS },
  );
  const eventos = new QueueEvents(FILA_INDEXACAO, { connection: conexao });
  const worker = criarWorkerIndexacao(
    conexao,
    {
      db,
      ia: criarServicoIa({
        db,
        modelos: { embedding: criarModeloEmbedding(iaConfig) },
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
  try {
    await eventos.waitUntilReady();
    const pendentes = new Set<string>();
    let falhas = 0;
    let terminou!: () => void;
    const acabou = new Promise<void>((resolve) => (terminou = resolve));
    const concluir = (jobId: string, falhou: boolean): void => {
      if (!pendentes.delete(jobId)) return;
      if (falhou) falhas += 1;
      if (pendentes.size === 0) terminou();
    };
    eventos.on("completed", ({ jobId }) => concluir(jobId, false));
    eventos.on("failed", ({ jobId }) => concluir(jobId, true));

    const ids = await solicitarIndexacao(values.edital, { db, fila: filas.indexacao });
    log("info", `enfileirados ${ids.length} documento(s) do edital ${values.edital}`, { documentos: ids });
    if (ids.length === 0) return 0;
    ids.forEach((id) => pendentes.add(id));
    await acabou;

    const documentos = await db.documento.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
    for (const d of documentos) log("info", `documento ${d.id}: ${d.status}`);
    return falhas === 0 ? 0 : 1;
  } finally {
    await worker.close();
    await eventos.close();
    await Promise.all([filas.ingestao.close(), filas.documentos.close(), filas.indexacao.close(), db.$disconnect()]);
  }
}

main().then(
  (codigo) => process.exit(codigo),
  (erro: unknown) => {
    const msg = erro instanceof Error ? erro.message : String(erro);
    log("error", erro instanceof ConfigError ? msg : `indexação falhou: ${msg}`);
    process.exit(1);
  },
);
