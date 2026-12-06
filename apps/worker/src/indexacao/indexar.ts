import type { PrismaClient } from "@radar/db";
import type { ServicoIa } from "@radar/ai";
import type { Logger } from "../log.js";
import { cortarEmChunks, type Chunk, type OpcoesChunker } from "./chunker.js";

export interface DepsIndexar {
  db: PrismaClient;
  ia: Pick<ServicoIa, "gerarEmbeddings">;
  chunker: OpcoesChunker;
  /** Quantos textos vão em cada chamada de embedding. */
  loteEmbeddings: number;
  log: Logger;
}

export type ResultadoIndexacao =
  | { resultado: "indexado"; chunks: number; tokens: number; custoMicrodolares: bigint }
  | { resultado: "copiado"; chunks: number; deDocumentoId: string }
  | { resultado: "ignorado"; motivo: "documento-inexistente" | "status-nao-extraido" };

/** Formato textual que o pgvector aceita: `[0.1,0.2,...]`. Chega ao Postgres como parâmetro e é convertido por `::vector`. */
export function vetorParaSql(vetor: number[]): string {
  return `[${vetor.join(",")}]`;
}

/**
 * Transforma as páginas de um documento `extraido` em chunks com vetor e marca o documento `indexado`.
 *
 * - Só processa `extraido`; `indexado` (já feito) e os demais são ignorados, sem custo.
 * - Se outro documento com o mesmo hash já está `indexado`, copia os chunks dele (INSERT…SELECT), sem embedding.
 * - Senão corta, gera os embeddings em lotes (confere o teto e grava `uso_ia`) e, só depois de ter todos,
 *   troca os chunks numa transação: apaga os do documento, insere os novos e marca `indexado`.
 *   Falha no meio (rede, teto) não deixa nada pela metade e o documento continua `extraido`.
 */
export async function indexarDocumento(documentoId: string, deps: DepsIndexar): Promise<ResultadoIndexacao> {
  const { db } = deps;
  const doc = await db.documento.findUnique({
    where: { id: documentoId },
    select: { id: true, status: true, hashSha256: true },
  });
  if (!doc) return { resultado: "ignorado", motivo: "documento-inexistente" };
  if (doc.status !== "extraido") return { resultado: "ignorado", motivo: "status-nao-extraido" };

  if (doc.hashSha256) {
    const gemeo = await db.documento.findFirst({
      where: { hashSha256: doc.hashSha256, status: "indexado", id: { not: doc.id } },
      select: { id: true },
    });
    if (gemeo) {
      const copiados = await db.$transaction(async (tx) => {
        await tx.chunk.deleteMany({ where: { documentoId: doc.id } });
        const n = await tx.$executeRaw`
          INSERT INTO chunks (id, documento_id, pagina, ordem, conteudo, tokens, embedding)
          SELECT gen_random_uuid(), ${doc.id}::uuid, pagina, ordem, conteudo, tokens, embedding
          FROM chunks WHERE documento_id = ${gemeo.id}::uuid`;
        await tx.documento.update({ where: { id: doc.id }, data: { status: "indexado" } });
        return n;
      });
      deps.log("info", "documento indexado por cópia do hash", { documentoId: doc.id, deDocumentoId: gemeo.id });
      return { resultado: "copiado", chunks: copiados, deDocumentoId: gemeo.id };
    }
  }

  const paginas = await db.pagina.findMany({
    where: { documentoId: doc.id },
    orderBy: { numero: "asc" },
    select: { numero: true, texto: true },
  });
  const chunks = cortarEmChunks(paginas, deps.chunker);

  const vetores: number[][] = [];
  let custoMicrodolares = 0n;
  for (let i = 0; i < chunks.length; i += deps.loteEmbeddings) {
    const lote = chunks.slice(i, i + deps.loteEmbeddings);
    const embeddings = await deps.ia.gerarEmbeddings(lote.map((c) => c.conteudo));
    vetores.push(...embeddings.vetores);
    custoMicrodolares += embeddings.custoMicrodolares;
  }

  await db.$transaction(
    async (tx) => {
      await tx.chunk.deleteMany({ where: { documentoId: doc.id } });
      for (let i = 0; i < chunks.length; i += deps.loteEmbeddings) {
        await inserirChunks(
          tx,
          doc.id,
          chunks.slice(i, i + deps.loteEmbeddings),
          vetores.slice(i, i + deps.loteEmbeddings),
        );
      }
      await tx.documento.update({ where: { id: doc.id }, data: { status: "indexado" } });
    },
    { timeout: 60_000 },
  );
  const tokens = chunks.reduce((soma, c) => soma + c.tokens, 0);
  deps.log("info", "documento indexado", { documentoId: doc.id, chunks: chunks.length, tokens });
  return { resultado: "indexado", chunks: chunks.length, tokens, custoMicrodolares };
}

type Executor = Pick<PrismaClient, "$executeRaw">;

/** Um INSERT por lote: os campos viajam como arrays (`unnest`) e o vetor como texto, convertido por `::vector`. */
async function inserirChunks(tx: Executor, documentoId: string, chunks: Chunk[], vetores: number[][]): Promise<void> {
  if (chunks.length === 0) return;
  await tx.$executeRaw`
    INSERT INTO chunks (id, documento_id, pagina, ordem, conteudo, tokens, embedding)
    SELECT gen_random_uuid(), ${documentoId}::uuid, d.pagina, d.ordem, d.conteudo, d.tokens, d.embedding::vector
    FROM unnest(
      ${chunks.map((c) => c.pagina)}::int[],
      ${chunks.map((c) => c.ordem)}::int[],
      ${chunks.map((c) => c.conteudo)}::text[],
      ${chunks.map((c) => c.tokens)}::int[],
      ${vetores.map(vetorParaSql)}::text[]
    ) AS d(pagina, ordem, conteudo, tokens, embedding)`;
}
