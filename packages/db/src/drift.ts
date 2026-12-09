/** Índices criados em SQL cru que o Prisma não enxerga e que o diff sempre quer apagar. */
export const INDICES_EM_SQL_CRU = [
  {
    nome: "chunks_embedding_hnsw_idx",
    motivo: "HNSW (vector_cosine_ops) da busca semântica: o schema do Prisma não suporta índice HNSW.",
  },
  {
    nome: "chunks_tsv_idx",
    motivo: "GIN da busca textual no tsv: o schema do Prisma não suporta índice sobre coluna Unsupported.",
  },
] as const;

const ehDropDeIndiceConhecido = (linha: string): boolean =>
  INDICES_EM_SQL_CRU.some(({ nome }) => linha === `DROP INDEX "${nome}";`);

/**
 * Recebe o SQL de `prisma migrate diff` (banco migrado → schema.prisma) e devolve as linhas que sobram
 * depois de tirar comentários, linhas em branco e os `DROP INDEX` dos índices em SQL cru.
 * Lista vazia = sem drift.
 */
export function linhasDeDrift(saidaDoDiff: string): string[] {
  return saidaDoDiff
    .split("\n")
    .map((linha) => linha.trim())
    .filter((linha) => linha !== "" && !linha.startsWith("--") && !ehDropDeIndiceConhecido(linha));
}
