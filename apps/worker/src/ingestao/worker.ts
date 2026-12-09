import { FILA_INGESTAO, JOB_BUSCAR_EDITAIS_DO_DIA } from "@radar/shared";
import { Worker, type ConnectionOptions } from "bullmq";
import { diaAnterior, hojeNoFuso } from "./data.js";
import { ingerirPeriodo, type DepsIngestao } from "./ingerir.js";

/**
 * Worker da fila `ingestao`. O job agendado ingere ontem e hoje (fuso de Brasília): às 06:00 o "hoje"
 * ainda tem pouca coisa e o "ontem" pega o que foi publicado depois da rodada anterior.
 * Como a ingestão é idempotente, a sobreposição não custa nada além de requisições.
 * Erro lançado aqui faz o BullMQ reagendar o job com o backoff da fila.
 */
export function criarWorkerIngestao(conexao: ConnectionOptions, deps: DepsIngestao, fuso: string): Worker {
  const worker = new Worker(
    FILA_INGESTAO,
    async (job) => {
      if (job.name !== JOB_BUSCAR_EDITAIS_DO_DIA) throw new Error(`Job desconhecido na fila ingestao: ${job.name}`);
      const hoje = hojeNoFuso(new Date(), fuso);
      return ingerirPeriodo(diaAnterior(hoje), hoje, deps);
    },
    { connection: conexao },
  );
  worker.on("failed", (job, erro) => {
    deps.log("error", "job de ingestão falhou", {
      jobId: job?.id,
      tentativa: job?.attemptsMade,
      tentativasMax: job?.opts.attempts,
      erro: erro.message,
    });
  });
  // Sem este listener, um erro de conexão com o Redis derruba o processo (EventEmitter sem handler).
  worker.on("error", (erro) => deps.log("error", "erro no worker de ingestão", { erro: erro.message }));
  return worker;
}
