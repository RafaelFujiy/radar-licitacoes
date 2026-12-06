import {
  BaixarDocumentoJobSchema,
  FILA_DOCUMENTOS,
  JOB_BAIXAR_DOCUMENTO,
  type BaixarDocumentoJob,
} from "@radar/shared";
import { UnrecoverableError, Worker, type ConnectionOptions } from "bullmq";
import { DocumentoInvalidoError, DownloadFalhouError } from "./erros.js";
import { marcarErro, processarDocumento, type DepsProcessar } from "./processar.js";

export interface OpcoesWorkerDocumentos {
  concorrencia: number;
}

/**
 * Worker da fila `documentos` (job `baixar-documento`).
 *
 * - Falha de rede ou HTTP: relança, e o BullMQ tenta de novo com o backoff da fila. Na última tentativa
 *   o documento vira `erro` / `DOWNLOAD_FALHOU`.
 * - Formato errado, PDF sem texto, PDF corrompido, arquivo grande demais: erro final na hora
 *   (`UnrecoverableError` impede nova tentativa).
 * - Payload inválido: erro final; não há documento para marcar.
 */
export function criarWorkerDocumentos(
  conexao: ConnectionOptions,
  deps: DepsProcessar,
  opcoes: OpcoesWorkerDocumentos,
): Worker<BaixarDocumentoJob> {
  const worker = new Worker<BaixarDocumentoJob>(
    FILA_DOCUMENTOS,
    async (job) => {
      if (job.name !== JOB_BAIXAR_DOCUMENTO) throw new UnrecoverableError(`Job desconhecido: ${job.name}`);
      const payload = BaixarDocumentoJobSchema.safeParse(job.data);
      if (!payload.success) throw new UnrecoverableError(`Payload inválido: ${payload.error.message}`);
      const { documentoId } = payload.data;

      try {
        return await processarDocumento(documentoId, deps);
      } catch (erro) {
        if (erro instanceof DocumentoInvalidoError) {
          await marcarErro(deps.db, documentoId, erro.motivo);
          throw new UnrecoverableError(`${erro.motivo}: ${erro.message}`);
        }
        const ultimaTentativa = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
        if (erro instanceof DownloadFalhouError && ultimaTentativa) {
          await marcarErro(deps.db, documentoId, "DOWNLOAD_FALHOU");
        }
        throw erro;
      }
    },
    { connection: conexao, concurrency: opcoes.concorrencia },
  );
  worker.on("failed", (job, erro) => {
    deps.log("error", "job de documento falhou", {
      jobId: job?.id,
      tentativa: job?.attemptsMade,
      tentativasMax: job?.opts.attempts,
      erro: erro.message,
    });
  });
  worker.on("error", (erro) => deps.log("error", "erro no worker de documentos", { erro: erro.message }));
  return worker;
}
