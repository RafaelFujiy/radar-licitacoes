import { TetoDiarioAtingidoError } from "@radar/ai";
import {
  FILA_INDEXACAO,
  IndexarDocumentoJobSchema,
  JOB_INDEXAR_DOCUMENTO,
  type IndexarDocumentoJob,
} from "@radar/shared";
import { UnrecoverableError, Worker, type ConnectionOptions } from "bullmq";
import { indexarDocumento, type DepsIndexar } from "./indexar.js";

export interface OpcoesWorkerIndexacao {
  concorrencia: number;
}

/**
 * Worker da fila `indexacao` (job `indexar-documento`).
 *
 * - Teto diário atingido: falha sem nova tentativa (`UnrecoverableError`); o documento continua `extraido`
 *   e pode ser solicitado de novo amanhã.
 * - Erro de rede ou do provedor: relança, e o BullMQ tenta de novo com o backoff da fila.
 * - Payload inválido: erro final.
 */
export function criarWorkerIndexacao(
  conexao: ConnectionOptions,
  deps: DepsIndexar,
  opcoes: OpcoesWorkerIndexacao,
): Worker<IndexarDocumentoJob> {
  const worker = new Worker<IndexarDocumentoJob>(
    FILA_INDEXACAO,
    async (job) => {
      if (job.name !== JOB_INDEXAR_DOCUMENTO) throw new UnrecoverableError(`Job desconhecido: ${job.name}`);
      const payload = IndexarDocumentoJobSchema.safeParse(job.data);
      if (!payload.success) throw new UnrecoverableError(`Payload inválido: ${payload.error.message}`);
      try {
        const r = await indexarDocumento(payload.data.documentoId, deps);
        // O valor de retorno vai para o Redis em JSON: bigint não serializa.
        return r.resultado === "indexado" ? { ...r, custoMicrodolares: r.custoMicrodolares.toString() } : r;
      } catch (erro) {
        if (erro instanceof TetoDiarioAtingidoError) throw new UnrecoverableError(erro.message);
        throw erro;
      }
    },
    { connection: conexao, concurrency: opcoes.concorrencia },
  );
  worker.on("failed", (job, erro) => {
    deps.log("error", "job de indexação falhou", {
      jobId: job?.id,
      tentativa: job?.attemptsMade,
      tentativasMax: job?.opts.attempts,
      erro: erro.message,
    });
  });
  worker.on("error", (erro) => deps.log("error", "erro no worker de indexação", { erro: erro.message }));
  return worker;
}
