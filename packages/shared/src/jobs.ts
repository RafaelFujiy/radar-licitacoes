import { z } from "zod";

/** Nomes das filas BullMQ e dos jobs: o worker e quem enfileira precisam concordar. */
export const FILA_INGESTAO = "ingestao";
export const FILA_DOCUMENTOS = "documentos";
export const FILA_INDEXACAO = "indexacao";
export const JOB_BUSCAR_EDITAIS_DO_DIA = "buscar-editais-do-dia";
export const JOB_BAIXAR_DOCUMENTO = "baixar-documento";
export const JOB_INDEXAR_DOCUMENTO = "indexar-documento";

/** Payload do job `baixar-documento` (processado pelo worker de documentos). O `jobId` do job é o mesmo id. */
export const BaixarDocumentoJobSchema = z.object({
  documentoId: z.uuid(),
});
export type BaixarDocumentoJob = z.infer<typeof BaixarDocumentoJobSchema>;

/** Payload do job `indexar-documento` (fila `indexacao`). O `jobId` do job é o id do documento. */
export const IndexarDocumentoJobSchema = z.object({
  documentoId: z.uuid(),
});
export type IndexarDocumentoJob = z.infer<typeof IndexarDocumentoJobSchema>;
