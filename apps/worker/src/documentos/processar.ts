import type { PrismaClient } from "@radar/db";
import type { MotivoErro } from "@radar/shared";
import type { Logger } from "../log.js";
import { comArquivoBaixado, type OpcoesDownload } from "./baixar.js";
import { DocumentoInvalidoError } from "./erros.js";
import { extrairPaginas, semTexto } from "./extrair.js";

export interface DepsProcessar {
  db: PrismaClient;
  download: OpcoesDownload;
  minCaracteresPorPagina: number;
  log: Logger;
}

export type ResultadoProcessamento =
  | { resultado: "extraido"; paginas: number }
  | { resultado: "reaproveitado"; paginas: number; deDocumentoId: string }
  | { resultado: "documento-inexistente" };

/**
 * Baixa o PDF de um documento e grava o texto de cada página.
 * `pendente → baixado` (hash e total de páginas) `→ extraido`.
 *
 * Idempotente: rodar de novo substitui as páginas numa transação, nunca duplica.
 * Se outro documento com o mesmo hash já foi extraído, copia as páginas dele (INSERT…SELECT) sem extrair.
 * Erros finais viram `DocumentoInvalidoError`; quem chama grava o `erro` (ver `marcarErro`).
 */
export async function processarDocumento(documentoId: string, deps: DepsProcessar): Promise<ResultadoProcessamento> {
  const { db } = deps;
  const doc = await db.documento.findUnique({ where: { id: documentoId }, select: { id: true, urlOrigem: true } });
  if (!doc) return { resultado: "documento-inexistente" }; // o edital foi apagado entre o enfileiramento e agora

  return await comArquivoBaixado(doc.urlOrigem, deps.download, async (arquivo) => {
    const gemeo = await db.documento.findFirst({
      where: { hashSha256: arquivo.sha256, status: "extraido", id: { not: doc.id } },
      select: { id: true, totalPaginas: true },
    });
    if (gemeo) {
      const copiadas = await db.$transaction(async (tx) => {
        await tx.pagina.deleteMany({ where: { documentoId: doc.id } });
        const n = await tx.$executeRaw`
          INSERT INTO paginas (id, documento_id, numero, texto)
          SELECT gen_random_uuid(), ${doc.id}::uuid, numero, texto FROM paginas WHERE documento_id = ${gemeo.id}::uuid`;
        await tx.documento.update({
          where: { id: doc.id },
          data: { status: "extraido", hashSha256: arquivo.sha256, totalPaginas: gemeo.totalPaginas, motivoErro: null },
        });
        return n;
      });
      deps.log("info", "documento reaproveitado pelo hash", { documentoId: doc.id, deDocumentoId: gemeo.id });
      return { resultado: "reaproveitado" as const, paginas: copiadas, deDocumentoId: gemeo.id };
    }

    const { paginas } = await extrairPaginas(arquivo.caminho);
    await db.documento.update({
      where: { id: doc.id },
      data: { status: "baixado", hashSha256: arquivo.sha256, totalPaginas: paginas.length, motivoErro: null },
    });
    if (semTexto(paginas, deps.minCaracteresPorPagina)) {
      throw new DocumentoInvalidoError(
        "PDF_SEM_TEXTO",
        `PDF com média abaixo de ${deps.minCaracteresPorPagina} caracteres por página (precisaria de OCR)`,
      );
    }
    await db.$transaction(async (tx) => {
      await tx.pagina.deleteMany({ where: { documentoId: doc.id } });
      await tx.pagina.createMany({
        data: paginas.map((texto, i) => ({ documentoId: doc.id, numero: i + 1, texto })),
      });
      await tx.documento.update({ where: { id: doc.id }, data: { status: "extraido" } });
    });
    return { resultado: "extraido" as const, paginas: paginas.length };
  });
}

/** Grava o fim da linha: `status = erro` e o motivo. */
export async function marcarErro(db: PrismaClient, documentoId: string, motivo: MotivoErro): Promise<void> {
  // updateMany: se o documento foi apagado nesse meio tempo, não há o que marcar (e não é erro).
  await db.documento.updateMany({ where: { id: documentoId }, data: { status: "erro", motivoErro: motivo } });
}
