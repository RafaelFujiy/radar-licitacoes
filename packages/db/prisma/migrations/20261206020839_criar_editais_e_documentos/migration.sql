-- CreateEnum
CREATE TYPE "status_processamento" AS ENUM ('pendente', 'baixado', 'extraido', 'indexado', 'erro');

-- CreateTable
CREATE TABLE "editais" (
    "id" UUID NOT NULL,
    "pncp_id" TEXT NOT NULL,
    "portal_origem" TEXT NOT NULL,
    "link_origem" TEXT NOT NULL,
    "orgao" TEXT NOT NULL,
    "objeto" TEXT NOT NULL,
    "modalidade" TEXT NOT NULL,
    "uf" CHAR(2) NOT NULL,
    "valor_estimado_centavos" BIGINT,
    "data_publicacao" TIMESTAMPTZ(6) NOT NULL,
    "data_abertura" TIMESTAMPTZ(6),
    "status_processamento" "status_processamento" NOT NULL DEFAULT 'pendente',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "editais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documentos" (
    "id" UUID NOT NULL,
    "edital_id" UUID NOT NULL,
    "url_origem" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "hash_sha256" CHAR(64),
    "total_paginas" INTEGER,
    "status" "status_processamento" NOT NULL DEFAULT 'pendente',
    "motivo_erro" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "documentos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "editais_pncp_id_key" ON "editais"("pncp_id");

-- CreateIndex
CREATE INDEX "documentos_hash_sha256_idx" ON "documentos"("hash_sha256");

-- CreateIndex
CREATE UNIQUE INDEX "documentos_edital_id_url_origem_key" ON "documentos"("edital_id", "url_origem");

-- AddForeignKey
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_edital_id_fkey" FOREIGN KEY ("edital_id") REFERENCES "editais"("id") ON DELETE CASCADE ON UPDATE CASCADE;
