import { describe, expect, it } from "vitest";
import { linhasDeDrift } from "./drift.js";

describe("linhasDeDrift", () => {
  it("não acha drift quando a saída do diff é vazia", () => {
    expect(linhasDeDrift("")).toEqual([]);
    expect(linhasDeDrift("-- This is an empty migration.\n\n")).toEqual([]);
  });

  it("ignora o DROP INDEX dos dois índices em SQL cru", () => {
    const saida = `-- DropIndex
DROP INDEX "chunks_embedding_hnsw_idx";

-- DropIndex
DROP INDEX "chunks_tsv_idx";
`;
    expect(linhasDeDrift(saida)).toEqual([]);
  });

  it("aponta uma coluna a mais no schema sem migração", () => {
    const saida = `-- AlterTable
ALTER TABLE "editais" ADD COLUMN "nova" TEXT;
DROP INDEX "chunks_tsv_idx";`;
    expect(linhasDeDrift(saida)).toEqual([`ALTER TABLE "editais" ADD COLUMN "nova" TEXT;`]);
  });

  it("aponta o DROP de um índice desconhecido", () => {
    const saida = `DROP INDEX "chunks_embedding_hnsw_idx";
DROP INDEX "editais_uf_idx";`;
    expect(linhasDeDrift(saida)).toEqual([`DROP INDEX "editais_uf_idx";`]);
  });
});
