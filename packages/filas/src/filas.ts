import {
  FILA_DOCUMENTOS,
  FILA_INDEXACAO,
  FILA_INGESTAO,
  JOB_BAIXAR_DOCUMENTO,
  JOB_BUSCAR_EDITAIS_DO_DIA,
  type BaixarDocumentoJob,
  type IndexarDocumentoJob,
} from "@radar/shared";
import { Queue, type ConnectionOptions } from "bullmq";

export interface OpcoesIngestaoFila {
  cron: string;
  tz: string;
  tentativas: number;
  backoffMs: number;
}

/** O agendador é identificado por este id: registrar de novo atualiza em vez de duplicar. */
export const ID_AGENDADOR_INGESTAO = "ingestao-diaria";

export interface OpcoesDocumentosFila {
  tentativas: number;
  backoffMs: number;
}

export interface Filas {
  ingestao: Queue;
  documentos: Queue<BaixarDocumentoJob>;
  indexacao: Queue<IndexarDocumentoJob>;
}

/** Tentativas e backoff de documentos e indexação quando ninguém informa outros (iguais aos padrões do worker). */
export const OPCOES_FILA_PADRAO: OpcoesDocumentosFila = { tentativas: 3, backoffMs: 30_000 };

/**
 * Só a fila de indexação, para quem apenas a produz (a API). As opções de tentativa valem para os jobs
 * criados POR ESTA fila, então precisam ser as mesmas do worker.
 */
export function criarFilaIndexacao(
  conexao: ConnectionOptions,
  opcoes: OpcoesDocumentosFila = OPCOES_FILA_PADRAO,
): Queue<IndexarDocumentoJob> {
  return new Queue<IndexarDocumentoJob>(FILA_INDEXACAO, {
    connection: conexao,
    defaultJobOptions: {
      attempts: opcoes.tentativas,
      backoff: { type: "exponential", delay: opcoes.backoffMs },
      // Sem reter o job: o jobId é o id do documento, e um job guardado impediria pedir de novo
      // (por exemplo, no dia seguinte a um teto atingido). O estado final está em `documentos.status`.
      removeOnComplete: true,
      removeOnFail: true,
    },
  });
}

export function criarFilas(
  conexao: ConnectionOptions,
  opcoes: OpcoesIngestaoFila,
  documentos: OpcoesDocumentosFila = OPCOES_FILA_PADRAO,
  indexacao: OpcoesDocumentosFila = OPCOES_FILA_PADRAO,
): Filas {
  return {
    ingestao: new Queue(FILA_INGESTAO, {
      connection: conexao,
      defaultJobOptions: {
        attempts: opcoes.tentativas,
        // exponencial: espera base, 2x a base, 4x a base...
        backoff: { type: "exponential", delay: opcoes.backoffMs },
        removeOnComplete: { count: 30 },
        removeOnFail: { count: 100 },
      },
    }),
    documentos: new Queue<BaixarDocumentoJob>(FILA_DOCUMENTOS, {
      connection: conexao,
      defaultJobOptions: {
        attempts: documentos.tentativas,
        backoff: { type: "exponential", delay: documentos.backoffMs },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 1000 },
      },
    }),
    indexacao: criarFilaIndexacao(conexao, indexacao),
  };
}

/** Registra (ou atualiza) o job repetível `buscar-editais-do-dia`. Idempotente: pode rodar em todo boot. */
export async function registrarAgendamentoIngestao(fila: Queue, opcoes: OpcoesIngestaoFila): Promise<void> {
  await fila.upsertJobScheduler(
    ID_AGENDADOR_INGESTAO,
    { pattern: opcoes.cron, tz: opcoes.tz },
    { name: JOB_BUSCAR_EDITAIS_DO_DIA },
  );
}

/** Enfileira o download de um documento. O `jobId` é o id do documento: enfileirar duas vezes não duplica. */
export async function enfileirarDownload(fila: Queue<BaixarDocumentoJob>, documentoId: string): Promise<void> {
  await fila.add(JOB_BAIXAR_DOCUMENTO, { documentoId }, { jobId: documentoId });
}
