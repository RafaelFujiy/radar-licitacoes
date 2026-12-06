import type { PrismaClient } from "@radar/db";
import { JOB_INDEXAR_DOCUMENTO, type IndexarDocumentoJob } from "@radar/shared";
import type { Queue } from "bullmq";

/**
 * Gatilho da indexação sob demanda (ADR 0004): enfileira os documentos `extraido` do edital.
 * O `jobId` é o id do documento, então pedir duas vezes não duplica o job enquanto ele existe.
 * Devolve os ids enfileirados. Quem chama (comando, e depois as rotas dos cards #19 e #21) decide quando.
 */
export async function solicitarIndexacao(
  editalId: string,
  deps: { db: PrismaClient; fila: Queue<IndexarDocumentoJob> },
): Promise<string[]> {
  const documentos = await deps.db.documento.findMany({
    where: { editalId, status: "extraido" },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  for (const { id } of documentos) await deps.fila.add(JOB_INDEXAR_DOCUMENTO, { documentoId: id }, { jobId: id });
  return documentos.map((d) => d.id);
}
