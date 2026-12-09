-- Extensão do pgvector (o docker-compose já a cria; aqui garantimos em qualquer banco, inclusive o de teste).
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE "chunks" (
    "id" UUID NOT NULL,
    "documento_id" UUID NOT NULL,
    "pagina" INTEGER NOT NULL,
    "ordem" INTEGER NOT NULL,
    "conteudo" TEXT NOT NULL,
    "tokens" INTEGER NOT NULL,
    "embedding" vector(1536),
    "tsv" tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', "conteudo")) STORED,

    CONSTRAINT "chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chunks_documento_id_ordem_key" ON "chunks"("documento_id", "ordem");

-- Busca semântica: vizinho mais próximo aproximado por distância de cosseno (HNSW).
CREATE INDEX "chunks_embedding_hnsw_idx" ON "chunks" USING hnsw ("embedding" vector_cosine_ops);

-- Busca textual (palavras exatas, como número de item ou CNPJ).
CREATE INDEX "chunks_tsv_idx" ON "chunks" USING gin ("tsv");

-- AddForeignKey
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "documentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
